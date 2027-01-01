// Copyright (c) 2024 Micah Woods
/**
 * Retire the bundled npm from the selected mise-managed CI Node image.
 *
 * CI runs `node scripts/retire-ci-node-npm.mjs "$(command -v mise)"` from the project root. That entry imports this
 * file by its relative path, and this file imports only Node built-in modules by their node: names, so no module is
 * looked up in NODE_PATH or the working directory. Node reads NODE_OPTIONS before either file runs, so the run refuses
 * to start when it is set.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  accessSync,
  closeSync,
  constants as fsConstants,
  fchmodSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { constants as osConstants } from "node:os";
import path from "node:path";
import { getSystemErrorMessage, TextDecoder } from "node:util";

const { posix } = path;
const stdio = {
  /** @param {string} text */
  err: (text) => {
    process.stderr.write(text);
  },
  /** @param {string} text */
  out: (text) => {
    process.stdout.write(text);
  },
};
// The digests of the npm launcher bodies that may be removed as regular files.
export const WRAPPERS = new Set([
  "b5b9e4ea55578d78472243a8c65cf0d27264a226d4596ea7203379b42a167192",
  "0a6f43cb58b81269aad0d3eff77f68b5d06ea7c241c199a63bee8b0dd337effc",
]);
const SEMVER = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/u;
// The place values of the group write and other write bits. The lint rule no-bitwise forbids the operators, so the mode
// bits are read and cleared with the arithmetic below, which gives the same results for these single bits.
const GROUP_WRITE = 0o020;
const OTHER_WRITE = 0o002;
const BINARY_BASE = 2;
// The low twelve bits of a mode: permission bits with the setuid, setgid, and sticky bits.
const MODE_LOW_BITS = 4096;
const PRIVATE_DIRECTORY = 0o700;
const RESHIM_TIMEOUT_SECONDS = 60;
const MS_PER_SECOND = 1000;
const MARKER_NAME = ".ci-npm-retirement-pending";
const ARGV_COUNT = 1;
const SELECTION_COUNT = 1;
const EXIT_REFUSED = 1;
const NOT_FOUND = "ENOENT";
const IGNORED_PATH_ERRORS = new Set(["ENOENT", "ENOTDIR", "EBADF", "ELOOP"]);

/**
 * A failure the script reports on stderr with its message, as Python's main reported a refusal, a missing variable
 * (KeyError), or a failed child process (subprocess error).
 */
class ReportedError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "ReportedError";
  }
}

/**
 * Whether a mode has the bit whose place value is bit. For a power of two, the arithmetic test equals the bitwise one.
 * @param {number} mode
 * @param {number} bit
 * @returns {boolean}
 */
function hasBit(mode, bit) {
  return Math.floor(mode / bit) % BINARY_BASE === 1;
}

/**
 * @param {number} mode
 * @returns {boolean} whether the group or other write bit is set
 */
function groupOrOtherWritable(mode) {
  return hasBit(mode, GROUP_WRITE) || hasBit(mode, OTHER_WRITE);
}

/**
 * The permission bits of a mode with the group and other write bits cleared.
 * @param {number} mode
 * @returns {number}
 */
function clearGroupOtherWrite(mode) {
  let cleared = mode % MODE_LOW_BITS;
  if (hasBit(cleared, GROUP_WRITE)) {
    cleared -= GROUP_WRITE;
  }
  if (hasBit(cleared, OTHER_WRITE)) {
    cleared -= OTHER_WRITE;
  }
  return cleared;
}

/**
 * @param {string} reason
 * @returns {never}
 */
function refuse(reason) {
  throw new ReportedError(reason);
}

/**
 * @param {unknown} error
 * @returns {error is NodeJS.ErrnoException}
 */
function isOsError(error) {
  return (
    error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    "errno" in error &&
    typeof error.errno === "number"
  );
}

/**
 * Whether an error is one that Python's pathlib reads as "the path is not there" for exists and is_symlink.
 * @param {unknown} error
 * @returns {boolean}
 */
function ignorableError(error) {
  return (
    isOsError(error) &&
    error.code !== undefined &&
    IGNORED_PATH_ERRORS.has(error.code)
  );
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function exists(target) {
  try {
    statSync(target);
    return true;
  } catch (error) {
    if (ignorableError(error)) {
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
  try {
    return lstatSync(target).isSymbolicLink();
  } catch (error) {
    if (ignorableError(error)) {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function isDirectory(target) {
  try {
    return statSync(target).isDirectory();
  } catch (error) {
    if (ignorableError(error)) {
      return false;
    }
    throw error;
  }
}

/**
 * @param {string} target
 * @returns {boolean}
 */
function canExecute(target) {
  try {
    accessSync(target, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** @returns {number} */
function currentUid() {
  const uid = process.getuid?.();
  if (uid === undefined) {
    throw new Error("the process has no user id");
  }
  return uid;
}

/**
 * The string that Python's Path would hold for text: empty and "." parts are dropped, and "" becomes ".".
 * @param {string} text
 * @returns {string}
 */
function pyPath(text) {
  const parts = text.split("/").filter((part) => part !== "" && part !== ".");
  if (text.startsWith("/")) {
    return `/${parts.join("/")}`;
  }
  return parts.length === 0 ? "." : parts.join("/");
}

/**
 * @param {string} text
 * @returns {string}
 */
function pyRepr(text) {
  if (text.includes("'") && !text.includes('"')) {
    return `"${text}"`;
  }
  const escaped = text
    .replaceAll("\\", String.raw`\\`)
    .replaceAll("'", String.raw`\'`);
  return `'${escaped}'`;
}

/**
 * @param {string[]} items
 * @returns {string}
 */
function pyListRepr(items) {
  return `[${items.map((item) => pyRepr(item)).join(", ")}]`;
}

/**
 * The text that Python's OSError printed: the positive errno, its message, and the path or paths involved.
 * @param {NodeJS.ErrnoException & {dest?: string}} error
 * @returns {string}
 */
function osErrorText(error) {
  const message = getSystemErrorMessage(Number(error.errno));
  const reason = message.charAt(0).toUpperCase() + message.slice(1);
  let where = "";
  if (error.path !== undefined) {
    where = `: ${pyRepr(error.path)}`;
  }
  if (error.dest !== undefined) {
    where += ` -> ${pyRepr(error.dest)}`;
  }
  return `[Errno ${-Number(error.errno)}] ${reason}${where}`;
}

/**
 * The reason to report for an error the script reports as Python's main did, or null for any other error.
 * @param {unknown} error
 * @returns {string | null}
 */
function reportedText(error) {
  if (error instanceof ReportedError || error instanceof SyntaxError) {
    return error.message;
  }
  if (isOsError(error)) {
    return osErrorText(error);
  }
  return null;
}

/**
 * The value of an environment variable, or the fallback when the variable is unset or empty, as Python's "or" read it.
 * @param {string | undefined} value
 * @param {string} fallback
 * @returns {string}
 */
function orFallback(value, fallback) {
  return value === undefined || value === "" ? fallback : value;
}

/**
 * @param {unknown} value
 * @returns {value is Readonly<Record<string, unknown>>}
 */
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} value
 * @returns {Readonly<Record<string, unknown>> | null}
 */
function jsonObject(value) {
  return isRecord(value) ? value : null;
}

/**
 * @param {string} name
 * @returns {string}
 */
function requiredVariable(name) {
  const value = process.env[name];
  if (value === undefined) {
    throw new ReportedError(pyRepr(name));
  }
  return value;
}

/**
 * The file's text, which must be valid UTF-8 as Python's read_text required.
 * @param {string} file
 * @returns {string}
 */
function readUtf8(file) {
  const bytes = readFileSync(file);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new ReportedError(
      `'utf-8' codec can't decode the contents of ${pyRepr(file)}`,
    );
  }
}

/**
 * Exit status of a finished child, negative for a signal, as Python's returncode was.
 * @param {import("node:child_process").SpawnSyncReturns<string>} result
 * @returns {number}
 */
function exitCodeOf(result) {
  if (result.status !== null) {
    return result.status;
  }
  return result.signal === null ? 0 : -osConstants.signals[result.signal];
}

/**
 * Run a program and return its standard output when captured. A failed exit, a timeout, or a missing program fails
 * the run, worded as Python's subprocess errors were. Without capture, the child inherits the standard streams.
 * @param {string} file
 * @param {string[]} args
 * @param {{capture: boolean, timeoutSeconds?: number}} options
 * @returns {string}
 */
function run(file, args, options) {
  const { capture, timeoutSeconds } = options;
  const result = spawnSync(file, args, {
    encoding: "utf8",
    killSignal: "SIGKILL",
    stdio: capture ? ["inherit", "pipe", "inherit"] : "inherit",
    timeout: timeoutSeconds === undefined ? 0 : timeoutSeconds * MS_PER_SECOND,
  });
  const command = pyListRepr([file, ...args]);
  if (result.error !== undefined) {
    if (isOsError(result.error) && result.error.code === "ETIMEDOUT") {
      throw new ReportedError(
        `Command '${command}' timed out after ${timeoutSeconds} seconds`,
      );
    }
    throw result.error;
  }
  if (result.status !== 0 || result.signal !== null) {
    throw new ReportedError(
      `Command '${command}' returned non-zero exit status ${exitCodeOf(result)}.`,
    );
  }
  return capture ? result.stdout : "";
}

/**
 * Resolve every symbolic link that exists and keep the rest of the path as written, as Python's non-strict resolve did.
 * @param {string} target
 * @returns {string}
 */
function resolveLenient(target) {
  /** @type {string[]} */
  const missing = [];
  let current = target;
  for (;;) {
    try {
      return posix.normalize(
        posix.join(realpathSync(current), ...missing.toReversed()),
      );
    } catch (error) {
      if (!isOsError(error)) {
        throw error;
      }
      const parent = posix.dirname(current);
      if (parent === current) {
        return posix.normalize(target);
      }
      missing.push(posix.basename(current));
      current = parent;
    }
  }
}

/**
 * The single active project Node selection: its version and install path.
 * @param {string} mise
 * @returns {[string, string]}
 */
function selectedNode(mise) {
  /** @type {unknown} */
  const loaded = JSON.parse(
    run(mise, ["ls", "--current", "--json", "node"], { capture: true }),
  );
  if (!Array.isArray(loaded) || loaded.length !== SELECTION_COUNT) {
    refuse("one active Node selection required");
  }
  const record = jsonObject(loaded[0]);
  if (record === null) {
    refuse("one active Node selection required");
  }
  const { version } = record;
  if (
    typeof version !== "string" ||
    !SEMVER.test(version) ||
    record.requested_version !== version ||
    record.installed !== true ||
    record.active !== true
  ) {
    refuse("exact installed Node selection required");
  }
  const source = jsonObject(record.source);
  if (source === null || source.type !== "mise.toml") {
    refuse("project mise configuration required");
  }
  const sourceText = source.path;
  if (typeof sourceText !== "string") {
    refuse("project mise configuration required");
  }
  const projectConfig = realpathSync(posix.join(process.cwd(), ".mise.toml"));
  if (
    !posix.isAbsolute(sourceText) ||
    resolveLenient(pyPath(sourceText)) !== projectConfig
  ) {
    refuse("unexpected Node selection source");
  }
  const installText = record.install_path;
  if (typeof installText !== "string" || !posix.isAbsolute(installText)) {
    refuse("unexpected Node install path");
  }
  return [version, pyPath(installText)];
}

/**
 * The mise data directory, with its parent resolved so that a symlinked ancestor is supported.
 * @returns {string}
 */
function dataDirectory() {
  const home = pyPath(requiredVariable("HOME"));
  const xdg = orFallback(process.env.XDG_DATA_HOME, `${home}/.local/share`);
  const data = pyPath(
    orFallback(process.env.MISE_DATA_DIR, `${pyPath(xdg)}/mise`),
  );
  if (
    !posix.isAbsolute(home) ||
    !posix.isAbsolute(data) ||
    data.split("/").includes("..")
  ) {
    refuse("invalid mise data directory");
  }
  return posix.join(realpathSync(posix.dirname(data)), posix.basename(data));
}

/**
 * The paths that one Node image and its retirement marker occupy.
 * @param {string} data
 * @param {string} version
 * @returns {{data: string, image: string, package: string, marker: string, quarantine: string}}
 */
function layoutFor(data, version) {
  const image = posix.join(data, "installs", "node", version);
  const marker = posix.join(image, MARKER_NAME);
  return {
    data,
    image,
    marker,
    package: posix.join(image, "lib/node_modules/npm"),
    quarantine: posix.join(marker, "npm"),
  };
}

/**
 * Refuse unless target is a real directory that this user owns and that no other user can write.
 * @param {string} target
 */
function ownedDirectory(target) {
  const info = lstatSync(target);
  if (
    !info.isDirectory() ||
    info.uid !== currentUid() ||
    groupOrOtherWritable(info.mode)
  ) {
    refuse("unsafe directory");
  }
}

/**
 * Clear the group and other write bits of an owned file or directory, refusing anything else.
 * @param {string} target
 * @param {boolean} directory
 */
function repairOwnedMode(target, directory) {
  const info = lstatSync(target);
  const validType = directory ? info.isDirectory() : info.isFile();
  if (
    !validType ||
    info.uid !== currentUid() ||
    (!directory && info.nlink !== 1)
  ) {
    refuse("unsafe permission repair target");
  }
  if (!groupOrOtherWritable(info.mode)) {
    return;
  }
  // The open flags are distinct single bits, so adding them gives the same value as combining them with a bitwise or.
  const flags =
    fsConstants.O_RDONLY +
    fsConstants.O_NOFOLLOW +
    (directory ? fsConstants.O_DIRECTORY : 0);
  const fd = openSync(target, flags);
  try {
    const current = fstatSync(fd);
    if (
      current.dev !== info.dev ||
      current.ino !== info.ino ||
      current.mode !== info.mode ||
      current.uid !== info.uid
    ) {
      refuse("permission repair target changed");
    }
    fchmodSync(fd, clearGroupOtherWrite(info.mode));
  } finally {
    closeSync(fd);
  }
}

/**
 * The npm and npx shims that point at mise, refusing any other shim.
 * @param {string} data
 * @param {string} mise
 * @returns {string[]}
 */
function inspectShims(data, mise) {
  const root = posix.join(data, "shims");
  if (isSymlink(root)) {
    refuse("unsafe shims directory");
  }
  if (!exists(root)) {
    return [];
  }
  ownedDirectory(root);
  const executable = realpathSync(mise);
  const info = statSync(executable);
  if (
    !info.isFile() ||
    (info.uid !== 0 && info.uid !== currentUid()) ||
    groupOrOtherWritable(info.mode) ||
    !canExecute(executable)
  ) {
    refuse("unsafe mise executable");
  }
  /** @type {string[]} */
  const found = [];
  for (const name of ["npm", "npx"]) {
    const entry = posix.join(root, name);
    let link;
    try {
      link = lstatSync(entry);
    } catch (error) {
      if (isOsError(error) && error.code === NOT_FOUND) {
        continue;
      }
      throw error;
    }
    if (
      !link.isSymbolicLink() ||
      link.uid !== currentUid() ||
      realpathSync(entry) !== executable
    ) {
      refuse("unexpected mise shim");
    }
    found.push(entry);
  }
  return found;
}

/**
 * Refuse unless the data directory and the Node image beneath it are owned directories.
 * @param {string} data
 * @param {string} image
 * @param {string} version
 */
function checkInstallTree(data, image, version) {
  ownedDirectory(data);
  let current = data;
  for (const part of ["installs", "node", version]) {
    current = posix.join(current, part);
    if (part === version) {
      repairOwnedMode(current, true);
    }
    ownedDirectory(current);
  }
  for (const part of ["bin", "lib", "lib/node_modules"]) {
    ownedDirectory(posix.join(image, part));
  }
}

/**
 * Refuse unless the Node binary is an owned regular file that reports the selected version.
 * @param {string} image
 * @param {string} version
 */
function checkNodeBinary(image, version) {
  const node = posix.join(image, "bin/node");
  const info = lstatSync(node);
  if (
    !info.isFile() ||
    info.uid !== currentUid() ||
    groupOrOtherWritable(info.mode)
  ) {
    refuse("unsafe Node binary");
  }
  if (run(node, ["--version"], { capture: true }).trim() !== `v${version}`) {
    refuse("unexpected Node version");
  }
}

/**
 * Refuse a marker or quarantine that an interrupted retirement could not have left behind.
 * @param {{package: string, marker: string, quarantine: string}} layout
 */
function checkMarker(layout) {
  if (isSymlink(layout.marker)) {
    refuse("unsafe marker");
  }
  if (exists(layout.marker)) {
    ownedDirectory(layout.marker);
    const mode = statSync(layout.marker).mode % MODE_LOW_BITS;
    if (
      mode !== PRIVATE_DIRECTORY ||
      readdirSync(layout.marker).some((name) => name !== "npm")
    ) {
      refuse("unexpected marker contents");
    }
  }
  if (isSymlink(layout.quarantine)) {
    refuse("unsafe quarantine");
  }
  if (exists(layout.quarantine)) {
    ownedDirectory(layout.quarantine);
    if (exists(layout.package) || isSymlink(layout.package)) {
      refuse("duplicate npm tree");
    }
  }
}

/**
 * Refuse a package that is a symlink, or whose manifest does not name the npm package.
 * @param {string} target
 */
function checkPackage(target) {
  if (isSymlink(target)) {
    refuse("unsafe package");
  }
  if (!exists(target)) {
    return;
  }
  ownedDirectory(target);
  const metadata = posix.join(target, "package.json");
  const info = lstatSync(metadata);
  if (
    !info.isFile() ||
    info.uid !== currentUid() ||
    groupOrOtherWritable(info.mode)
  ) {
    refuse("unexpected npm package");
  }
  /** @type {unknown} */
  const loaded = JSON.parse(readUtf8(metadata));
  const manifest = jsonObject(loaded);
  if (manifest === null || manifest.name !== "npm") {
    refuse("unexpected npm package");
  }
}

/**
 * The npm and npx launchers to retire, refusing any launcher that is not ours to remove.
 * @param {string} image
 * @returns {string[]}
 */
function launcherPaths(image) {
  /** @type {string[]} */
  const launchers = [];
  for (const name of ["npm", "npx"]) {
    const entry = posix.join(image, "bin", name);
    if (isSymlink(entry)) {
      if (
        readlinkSync(entry) !== `../lib/node_modules/npm/bin/${name}-cli.js`
      ) {
        refuse("unexpected launcher link");
      }
    } else if (exists(entry)) {
      const info = lstatSync(entry);
      const digest = createHash("sha256")
        .update(readFileSync(entry))
        .digest("hex");
      if (
        name !== "npm" ||
        !info.isFile() ||
        info.uid !== currentUid() ||
        info.nlink !== 1 ||
        !WRAPPERS.has(digest)
      ) {
        refuse("unexpected launcher");
      }
      repairOwnedMode(entry, false);
    } else {
      continue;
    }
    launchers.push(entry);
  }
  return launchers;
}

/**
 * Create the marker directory, accepting one that already exists as Python's mkdir(exist_ok=True) did.
 * @param {string} target
 */
function makeMarker(target) {
  try {
    mkdirSync(target, PRIVATE_DIRECTORY);
  } catch (error) {
    if (!(isOsError(error) && error.code === "EEXIST" && isDirectory(target))) {
      throw error;
    }
  }
}

/**
 * Remove the launchers, the npm tree, and the shims, leaving the marker until every step has finished.
 * @param {string} mise
 * @param {{data: string, package: string, marker: string, quarantine: string}} layout
 * @param {string[]} launchers
 */
function retire(mise, layout, launchers) {
  if (process.platform === "win32") {
    refuse("safe removal unavailable");
  }
  makeMarker(layout.marker);
  for (const launcher of launchers) {
    unlinkSync(launcher);
  }
  if (exists(layout.package)) {
    renameSync(layout.package, layout.quarantine);
  }
  if (exists(layout.quarantine)) {
    rmSync(layout.quarantine, { recursive: true });
  }
  run(mise, ["reshim"], {
    capture: false,
    timeoutSeconds: RESHIM_TIMEOUT_SECONDS,
  });
  for (const shim of inspectShims(layout.data, mise)) {
    unlinkSync(shim);
  }
  if (inspectShims(layout.data, mise).length > 0) {
    refuse("mise shims remain");
  }
  rmdirSync(layout.marker);
}

/**
 * Retire the bundled npm of the selected CI Node image.
 * @param {readonly string[]} args
 * @param {Io} io
 */
function retireSelected(args, io) {
  const nodeOptions = process.env.NODE_OPTIONS;
  if (nodeOptions !== undefined && nodeOptions !== "") {
    refuse("NODE_OPTIONS is set");
  }
  const [mise] = args;
  if (
    args.length !== ARGV_COUNT ||
    mise === undefined ||
    !posix.isAbsolute(mise)
  ) {
    refuse("absolute mise executable required");
  }
  const data = dataDirectory();
  const [version, installPath] = selectedNode(mise);
  const layout = layoutFor(data, version);
  const selected = pyPath(
    run(mise, ["where", "node"], { capture: true }).trim(),
  );
  if (
    realpathSync(installPath) !== layout.image ||
    realpathSync(selected) !== layout.image
  ) {
    refuse("unexpected Node install path");
  }
  checkInstallTree(data, layout.image, version);
  checkNodeBinary(layout.image, version);
  checkMarker(layout);
  checkPackage(layout.package);
  const shims = inspectShims(data, mise);
  const launchers = launcherPaths(layout.image);
  if (
    launchers.length > 0 ||
    exists(layout.package) ||
    exists(layout.marker) ||
    shims.length > 0
  ) {
    retire(mise, layout, launchers);
  }
  io.out("bundled npm retired\n");
}

/**
 * Retire the bundled npm, or refuse with a reason.
 * @param {readonly string[]} args - the absolute path of the mise executable, alone
 * @param {Io} [io]
 * @returns {number}
 */
export function runRetirement(args, io = stdio) {
  try {
    retireSelected(args, io);
  } catch (error) {
    const reason = reportedText(error);
    if (reason === null) {
      throw error;
    }
    io.err(`npm retirement refused: ${reason}\n`);
    return EXIT_REFUSED;
  }
  return 0;
}

/**
 * @typedef {{ err: (text: string) => void, out: (text: string) => void }} Io
 */
