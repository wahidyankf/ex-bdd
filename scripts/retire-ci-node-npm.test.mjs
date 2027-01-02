// Copyright (c) 2024 Micah Woods
// Tests for retire-ci-node-npm.mjs, run by CI as: umask 022; node --test scripts/retire-ci-node-npm.test.mjs.
import assert from "node:assert/strict";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  readlinkSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  WRAPPER_BODY,
  WRAPPER_DIGEST,
  VERSION,
  NEW_VERSION,
  EXECUTABLE_MODE,
  PRIVATE_DIRECTORY_MODE,
  GROUP_WRITABLE_MODE,
  MARKER,
  groupOrOtherWritable,
  lexists,
  isSymlink,
  isFile,
  isDirectory,
  directory,
  write,
  shimsOf,
  Retirement,
} from "./lib/retire-fixture.mjs";

/** @typedef {import("./lib/retire-fixture.mjs").Selection} Selection */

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
