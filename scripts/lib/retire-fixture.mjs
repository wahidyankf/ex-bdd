// Test support for the npm retirement: a stand-in home with one mise-managed Node image, mise, and project pin.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";

const SCRIPT = path.resolve(
  import.meta.dirname,
  "..",
  "retire-ci-node-npm.mjs",
);
const LIBRARY = path.join(import.meta.dirname, "retire-ci-node-npm.mjs");
export const WRAPPER_BODY = "#!/bin/sh\necho stand-in launcher\n";
export const WRAPPER_DIGEST = createHash("sha256")
  .update(WRAPPER_BODY)
  .digest("hex");
export const VERSION = "24.24.0";
export const NEW_VERSION = "24.99.1";
export const DIRECTORY_MODE = 0o755;
export const EXECUTABLE_MODE = 0o755;
export const FILE_MODE = 0o644;
export const PRIVATE_DIRECTORY_MODE = 0o700;
export const GROUP_WRITABLE_MODE = 0o775;
const GROUP_WRITE = 0o020;
const OTHER_WRITE = 0o002;
const BINARY_BASE = 2;
export const MARKER = ".ci-npm-retirement-pending";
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
export function groupOrOtherWritable(mode) {
  return hasBit(mode, GROUP_WRITE) || hasBit(mode, OTHER_WRITE);
}

/**
 * Whether a path exists without following a final symbolic link, as Path.is_symlink or lstat sees it.
 * @param {string} target
 * @returns {boolean}
 */
export function lexists(target) {
  return lstatSync(target, { throwIfNoEntry: false }) !== undefined;
}

/**
 * @param {string} target
 * @returns {boolean}
 */
export function isSymlink(target) {
  return lexists(target) && lstatSync(target).isSymbolicLink();
}

/**
 * @param {string} target
 * @returns {boolean}
 */
export function isFile(target) {
  return existsSync(target) && statSync(target).isFile();
}

/**
 * @param {string} target
 * @returns {boolean}
 */
export function isDirectory(target) {
  return existsSync(target) && statSync(target).isDirectory();
}

/** @typedef {Record<string, unknown>} Selection */

/**
 * Create target and any missing parents, each pinned to 0755 so the process umask cannot widen them.
 * @param {string} target
 * @returns {string}
 */
export function directory(target) {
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
export function write(target, text, mode = FILE_MODE) {
  writeFileSync(target, text);
  chmodSync(target, mode);
}

/** A stand-in Node image, mise, and project pin that one test edits and runs the retirement against. */
export class Retirement {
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
   * Return a copy of the script whose library's launcher allow-list holds only the given digests.
   * @param {...string} digests
   * @returns {string}
   */
  scriptAllowing(...digests) {
    const text = readFileSync(LIBRARY, "utf8");
    const start = text.indexOf(ALLOW_LIST_START);
    const end = text.indexOf(ALLOW_LIST_END, start) + ALLOW_LIST_END.length;
    const allowed = digests.map((digest) => `  "${digest}",\n`).join("");
    const copy = directory(path.join(this.home, "allowing", "lib"));
    const target = path.join(copy, "..", "retire-ci-node-npm.mjs");
    copyFileSync(SCRIPT, target);
    writeFileSync(
      path.join(copy, "retire-ci-node-npm.mjs"),
      `${text.slice(0, start)}${ALLOW_LIST_START}\n${allowed}]);\n${text.slice(end)}`,
    );
    return target;
  }
}

/**
 * @param {string} base
 * @returns {string}
 */
export function shimsOf(base) {
  return path.join(base, "..", "..", "..", "shims");
}
