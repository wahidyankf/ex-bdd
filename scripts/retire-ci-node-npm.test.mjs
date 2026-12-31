// Copyright (c) 2024 Micah Woods
// Tests for retire-ci-node-npm.mjs, run by CI as: umask 022; node --test scripts/retire-ci-node-npm.test.mjs.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const SCRIPT = path.join(import.meta.dirname, "retire-ci-node-npm.mjs");
const WRAPPER_BODY = "#!/bin/sh\necho stand-in launcher\n";
const WRAPPER_DIGEST = createHash("sha256").update(WRAPPER_BODY).digest("hex");
const VERSION = "24.24.0";
const NEW_VERSION = "24.99.1";
const DIRECTORY_MODE = 0o755;
const EXECUTABLE_MODE = 0o755;
const FILE_MODE = 0o644;
const PRIVATE_DIRECTORY_MODE = 0o700;
const GROUP_WRITABLE_MODE = 0o775;
const GROUP_WRITE = 0o020;
const OTHER_WRITE = 0o002;
const BINARY_BASE = 2;
const MARKER = ".ci-npm-retirement-pending";
const ALLOW_LIST_START = "const WRAPPERS = new Set([";
const ALLOW_LIST_END = "\n]);\n";

/**
 * Whether a mode has the bit whose place value is bit, read by arithmetic because the lint rule forbids bitwise operators.
 * @param {number} mode
 * @param {number} bit
 * @returns {boolean}
 */
function hasBit(mode, bit) {
  return Math.floor(mode / bit) % BINARY_BASE === 1;
}

/**
 * @param {number} mode
 * @returns {boolean}
 */
function groupOrOtherWritable(mode) {
  return hasBit(mode, GROUP_WRITE) || hasBit(mode, OTHER_WRITE);
}

/**
 * @param {unknown} error
 * @returns {string | undefined}
 */
function codeOf(error) {
  return error instanceof Error &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

/**
 * Whether a path exists without following a final symbolic link, as Path.is_symlink or lstat sees it.
 * @param {string} target
 * @returns {boolean}
 */
function lexists(target) {
  try {
    lstatSync(target);
    return true;
  } catch (error) {
    if (codeOf(error) === "ENOENT") {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function isSymlink(target) {
  return lexists(target) && lstatSync(target).isSymbolicLink();
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function isFile(target) {
  return existsSync(target) && statSync(target).isFile();
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function isDirectory(target) {
  return existsSync(target) && statSync(target).isDirectory();
}

/** @typedef {Record<string, unknown>} Selection */

/**
 * Create target and any missing parents, each pinned to 0755 so the process umask cannot widen them.
 * @param {string} target
 * @returns {string}
 */
function directory(target) {
  /** @type {string[]} */
  const missing = [];
  let current = target;
  while (!existsSync(current)) {
    missing.push(current);
    current = path.dirname(current);
  }
  for (const made of missing.toReversed()) {
    mkdirSync(made);
    chmodSync(made, DIRECTORY_MODE);
  }
  return target;
}

/**
 * Write a fixture file and pin its mode, so the process umask cannot widen it.
 * @param {string} target
 * @param {string} text
 * @param {number} [mode]
 */
function write(target, text, mode = FILE_MODE) {
  writeFileSync(target, text);
  chmodSync(target, mode);
}

/** A stand-in Node image, mise, and project pin that one test edits and runs the retirement against. */
class Retirement {
  /**
   * Build a home with one mise-managed Node image and a stand-in mise executable.
   * @param {import("node:test").TestContext} t
   */
  constructor(t) {
    const temp = mkdtempSync(path.join(os.tmpdir(), "retire-ci-node-npm-"));
    t.after(() => {
      rmSync(temp, { force: true, recursive: true });
    });
    this.home = realpathSync(temp);
    this.version = VERSION;
    this.config = path.join(this.home, ".mise.toml");
    write(this.config, `[tools]\nnode = "${this.version}"\n`);
    this.image = path.join(
      this.home,
      ".local/share/mise/installs/node",
      this.version,
    );
    directory(path.join(this.image, "bin"));
    directory(path.join(this.image, "lib/node_modules/npm"));
    directory(path.join(this.home, ".local/share/mise"));
    write(
      path.join(this.image, "lib/node_modules/npm/package.json"),
      '{"name":"npm"}',
    );
    write(
      path.join(this.image, "bin/node"),
      `#!/bin/sh\necho v${VERSION}\n`,
      EXECUTABLE_MODE,
    );
    for (const name of ["npm", "npx"]) {
      symlinkSync(
        `../lib/node_modules/npm/bin/${name}-cli.js`,
        path.join(this.image, "bin", name),
      );
    }
    this.mise = path.join(this.home, "mise");
    this.writeMise();
    /** @type {Record<string, string | undefined>} */
    this.env = {
      ...process.env,
      HOME: this.home,
      PATH: "/usr/bin:/bin",
      TEST_IMAGE: this.image,
    };
    delete this.env.MISE_DATA_DIR;
    delete this.env.XDG_DATA_HOME;
    delete this.env.NODE_OPTIONS;
  }

  /**
   * Write the stand-in mise, which answers ls, where, and reshim.
   * @param {string} [reshim]
   */
  writeMise(reshim = ":") {
    write(
      this.mise,
      [
        "#!/bin/sh",
        'case "$1" in',
        String.raw`ls) printf "%s\n" "$TEST_SELECTION" ;;`,
        String.raw`where) printf "%s\n" "$TEST_IMAGE" ;;`,
        `reshim) ${reshim} ;;`,
        "*) exit 1 ;;",
        "esac",
        "",
      ].join("\n"),
      EXECUTABLE_MODE,
    );
  }

  /**
   * The mise selection record that the stand-in mise reports for this image.
   * @returns {Selection}
   */
  selection() {
    return {
      active: true,
      install_path: this.image,
      installed: true,
      requested_version: this.version,
      source: { path: this.config, type: "mise.toml" },
      version: this.version,
    };
  }

  /**
   * Run the script with the given selection, or with the default selection for this image.
   * @param {Selection[]} [selection]
   * @param {string} [script]
   * @returns {import("node:child_process").SpawnSyncReturns<string>}
   */
  runScript(selection = [this.selection()], script = SCRIPT) {
    const env = { ...this.env, TEST_SELECTION: JSON.stringify(selection) };
    return spawnSync(process.execPath, [script, this.mise], {
      cwd: this.home,
      encoding: "utf8",
      env,
    });
  }

  /**
   * Return a copy of the script whose launcher allow-list holds only the given digests.
   * @param {...string} digests
   * @returns {string}
   */
  scriptAllowing(...digests) {
    const text = readFileSync(SCRIPT, "utf8");
    const start = text.indexOf(ALLOW_LIST_START);
    const end = text.indexOf(ALLOW_LIST_END, start) + ALLOW_LIST_END.length;
    const allowed = digests.map((digest) => `  "${digest}",\n`).join("");
    const target = path.join(this.home, "retire-with-allow-list.mjs");
    writeFileSync(
      target,
      `${text.slice(0, start)}${ALLOW_LIST_START}\n${allowed}]);\n${text.slice(end)}`,
    );
    return target;
  }
}

/**
 * @param {string} base
 * @returns {string}
 */
function shimsOf(base) {
  return path.join(base, "..", "..", "..", "shims");
}

// Port of test_removes_bundled_tools_and_is_idempotent.
await test("removes bundled tools and is idempotent", (t) => {
  const r = new Retirement(t);
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), false);
  assert.equal(isSymlink(path.join(r.image, "bin/npx")), false);
  assert.equal(isFile(path.join(r.image, "bin/node")), true);
  assert.equal(r.runScript().status, 0);
});

// Port of test_repin_retires_only_the_selected_image.
await test("a repinned Node version retires its own image and leaves the old one untouched", (t) => {
  const r = new Retirement(t);
  const oldImage = r.image;
  r.version = NEW_VERSION;
  r.image = path.join(path.dirname(oldImage), NEW_VERSION);
  cpSync(oldImage, r.image, { recursive: true, verbatimSymlinks: true });
  write(
    path.join(r.image, "bin/node"),
    `#!/bin/sh\necho v${NEW_VERSION}\n`,
    EXECUTABLE_MODE,
  );
  write(r.config, `[tools]\nnode = "${r.version}"\n`);
  r.env.TEST_IMAGE = r.image;
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), false);
  assert.equal(lexists(path.join(r.image, "lib/node_modules/npm")), false);
  assert.equal(isSymlink(path.join(oldImage, "bin/npm")), true);
  assert.equal(isDirectory(path.join(oldImage, "lib/node_modules/npm")), true);
});

// Port of test_selection_requires_one_exact_active_project_pin.
await test("every malformed or inactive selection is refused and changes nothing", (t) => {
  const r = new Retirement(t);
  const selection = r.selection();
  const one = "one active Node selection required";
  const exact = "exact installed Node selection required";
  const source = "unexpected Node selection source";
  /** @type {[Selection[], string][]} */
  const invalidSelections = [
    [[], one],
    [[selection, selection], one],
    [[{ ...selection, requested_version: "24" }], exact],
    [[{ ...selection, requested_version: "24", version: "24" }], exact],
    [[{ ...selection, installed: false }], exact],
    [[{ ...selection, active: false }], exact],
    [
      [
        {
          ...selection,
          source: { path: path.join(r.home, "other.toml"), type: "mise.toml" },
        },
      ],
      source,
    ],
  ];
  for (const [invalid, reason] of invalidSelections) {
    const label = JSON.stringify(invalid);
    const result = r.runScript(invalid);
    assert.notEqual(result.status, 0, label);
    assert.ok(
      result.stderr.includes(`npm retirement refused: ${reason}`),
      label + result.stderr,
    );
    assert.equal(isSymlink(path.join(r.image, "bin/npm")), true, label);
    assert.equal(
      isDirectory(path.join(r.image, "lib/node_modules/npm")),
      true,
      label,
    );
  }
});

// Port of test_selection_install_path_must_agree_with_where.
await test("a selection whose install path differs from mise where is refused before changes", (t) => {
  const r = new Retirement(t);
  const result = r.runScript([{ ...r.selection(), install_path: r.home }]);
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes(
      "npm retirement refused: unexpected Node install path",
    ),
    result.stderr,
  );
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), true);
  assert.equal(isDirectory(path.join(r.image, "lib/node_modules/npm")), true);
});

// Port of test_stale_owned_shims_are_removed_without_package.
await test("shims that point at mise are removed even when the npm package is already gone", (t) => {
  const r = new Retirement(t);
  assert.equal(r.runScript().status, 0);
  const shims = directory(shimsOf(r.image));
  for (const name of ["npm", "npx"]) {
    symlinkSync(r.mise, path.join(shims, name));
  }
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(shims, "npm")), false);
  assert.equal(isSymlink(path.join(shims, "npx")), false);
});

// Port of test_foreign_shim_refuses_before_changes.
await test("a shim that points anywhere else refuses the run before any file changes", (t) => {
  const r = new Retirement(t);
  const shims = directory(shimsOf(r.image));
  symlinkSync("/bin/sh", path.join(shims, "npm"));
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes("npm retirement refused: unexpected mise shim"),
    result.stderr,
  );
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), true);
});

// Port of test_group_writable_owned_image_is_repaired.
await test("a group-writable image that this user owns is repaired and then retired", (t) => {
  const r = new Retirement(t);
  chmodSync(r.image, GROUP_WRITABLE_MODE);
  assert.equal(r.runScript().status, 0);
  assert.equal(groupOrOtherWritable(statSync(r.image).mode), false);
});

// Port of test_foreign_launcher_is_refused_before_changes.
await test("a launcher whose body is not a listed wrapper refuses the run before any file changes", (t) => {
  const r = new Retirement(t);
  const npm = path.join(r.image, "bin/npm");
  unlinkSync(npm);
  write(npm, "foreign", EXECUTABLE_MODE);
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes("npm retirement refused: unexpected launcher"),
    result.stderr,
  );
  assert.equal(isSymlink(path.join(r.image, "bin/npx")), true);
});

// Port of test_listed_regular_file_launcher_is_retired.
await test("a regular-file npm launcher is retired only when its digest is on the allow-list", (t) => {
  const r = new Retirement(t);
  const launcher = path.join(r.image, "bin/npm");
  unlinkSync(launcher);
  write(launcher, WRAPPER_BODY, EXECUTABLE_MODE);
  const refused = r.runScript();
  assert.notEqual(
    refused.status,
    0,
    "the shipped allow-list must not hold this body",
  );
  assert.ok(
    refused.stderr.includes("npm retirement refused: unexpected launcher"),
    refused.stderr,
  );
  assert.equal(isFile(launcher), true);
  const result = r.runScript(undefined, r.scriptAllowing(WRAPPER_DIGEST));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(lexists(launcher), false);
  assert.equal(isSymlink(path.join(r.image, "bin/npx")), false);
  assert.equal(lexists(path.join(r.image, "lib/node_modules/npm")), false);
  assert.equal(isFile(path.join(r.image, "bin/node")), true);
});

// Port of test_non_object_package_manifest_is_refused_cleanly.
await test("a manifest that is not a JSON object is refused with a message and no traceback", (t) => {
  const r = new Retirement(t);
  const manifest = path.join(r.image, "lib/node_modules/npm/package.json");
  /** @type {[string, string | undefined][]} */
  const manifestCases = [
    ["[]", "unexpected npm package"],
    ['"npm"', "unexpected npm package"],
    ["1", "unexpected npm package"],
    ["null", "unexpected npm package"],
    ["{", undefined],
  ];
  for (const [body, reason] of manifestCases) {
    write(manifest, body);
    const result = r.runScript();
    assert.notEqual(result.status, 0, body);
    assert.ok(
      result.stderr.includes("npm retirement refused: "),
      result.stderr,
    );
    if (reason !== undefined) {
      assert.ok(
        result.stderr.includes(`npm retirement refused: ${reason}`),
        result.stderr,
      );
    }
    assert.equal(result.stderr.includes("Traceback"), false, result.stderr);
    assert.equal(/\n\s+at /u.test(result.stderr), false, result.stderr);
    assert.equal(isSymlink(path.join(r.image, "bin/npm")), true);
    assert.equal(isDirectory(path.join(r.image, "lib/node_modules/npm")), true);
  }
  write(manifest, '{"name":"npm"}');
});

// Port of test_external_image_is_refused.
await test("a mise data directory outside the home's standard layout is refused", (t) => {
  const r = new Retirement(t);
  r.env.MISE_DATA_DIR = path.join(r.home, "other");
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes(
      "npm retirement refused: unexpected Node install path",
    ),
    result.stderr,
  );
  assert.equal(isSymlink(path.join(r.image, "bin/npx")), true);
});

// Port of test_symlinked_data_ancestor_is_supported.
await test("a symlinked ancestor of the mise data directory is followed and the run succeeds", (t) => {
  const r = new Retirement(t);
  const alias = path.join(r.home, "ancestor-alias");
  symlinkSync(path.join(r.home, ".local"), alias, "dir");
  r.env.MISE_DATA_DIR = path.join(alias, "share/mise");
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), false);
});

// Port of test_custom_mise_data_directory_is_supported.
await test("a custom MISE_DATA_DIR is used for the install and the shims", (t) => {
  const r = new Retirement(t);
  const old = path.join(r.home, ".local/share/mise");
  const created = path.join(r.home, "custom-data");
  renameSync(old, created);
  r.image = path.join(created, "installs/node", VERSION);
  r.env.MISE_DATA_DIR = created;
  r.env.TEST_IMAGE = r.image;
  const shims = directory(path.join(created, "shims"));
  symlinkSync(r.mise, path.join(shims, "npm"));
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(shims, "npm")), false);
});

// Port of test_foreign_shim_after_reshim_is_not_removed.
await test("a foreign shim that mise reshim creates is left alone and the run refuses", (t) => {
  const r = new Retirement(t);
  const shims = directory(shimsOf(r.image));
  r.writeMise('ln -s /bin/sh "$MISE_SHIMS/npm"');
  r.env.MISE_SHIMS = shims;
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes("npm retirement refused: unexpected mise shim"),
    result.stderr,
  );
  assert.equal(readlinkSync(path.join(shims, "npm")), "/bin/sh");
  assert.equal(isDirectory(path.join(r.image, MARKER)), true);
});

// Port of test_xdg_data_directory_is_supported.
await test("an XDG_DATA_HOME data directory is used when MISE_DATA_DIR is unset", (t) => {
  const r = new Retirement(t);
  const old = path.join(r.home, ".local/share/mise");
  const created = path.join(r.home, "xdg/mise");
  directory(path.dirname(created));
  renameSync(old, created);
  r.image = path.join(created, "installs/node", VERSION);
  r.env.XDG_DATA_HOME = path.dirname(created);
  r.env.TEST_IMAGE = r.image;
  assert.equal(r.runScript().status, 0);
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), false);
});

// Port of test_failed_reshim_is_retried.
await test("a failed reshim leaves the marker, and a later run finishes the retirement", (t) => {
  const r = new Retirement(t);
  r.writeMise("exit 9");
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes("returned non-zero exit status 9."),
    result.stderr,
  );
  assert.equal(isDirectory(path.join(r.image, MARKER)), true);
  r.writeMise();
  assert.equal(r.runScript().status, 0);
  assert.equal(lexists(path.join(r.image, MARKER)), false);
});

// Port of test_partial_quarantine_is_recovered.
await test("a quarantine left by an interrupted run is removed and the marker is cleared", (t) => {
  const r = new Retirement(t);
  const marker = path.join(r.image, MARKER);
  mkdirSync(marker, PRIVATE_DIRECTORY_MODE);
  renameSync(
    path.join(r.image, "lib/node_modules/npm"),
    path.join(marker, "npm"),
  );
  unlinkSync(path.join(marker, "npm/package.json"));
  assert.equal(r.runScript().status, 0);
  assert.equal(lexists(marker), false);
});

// New in the port, with no Python counterpart: Node reads NODE_OPTIONS before this file runs, so the script refuses.
await test("NODE_OPTIONS in the environment refuses the run before any file changes", (t) => {
  const r = new Retirement(t);
  r.env.NODE_OPTIONS = "--no-warnings";
  const result = r.runScript();
  assert.notEqual(result.status, 0);
  assert.ok(
    result.stderr.includes("npm retirement refused: NODE_OPTIONS is set"),
    result.stderr,
  );
  assert.equal(isSymlink(path.join(r.image, "bin/npm")), true);
});
