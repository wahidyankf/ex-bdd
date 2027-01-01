// The shell lint gates: every tracked shell file passes a pinned ShellCheck or shfmt. The pin is read from .mise.toml,
// the one place this repository declares a tool version, so the gate and the toolchain cannot disagree.
import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

export const EXIT_UNUSABLE = 1;
const EXIT_NOT_FOUND = 127;
// A tracked file is shell when its name ends in .sh, or when its first line is a shell shebang (the Git hooks).
const SHELL_SHEBANG = /^#!.*[ \t\r\f\v/](?:ba|da|z|k)?sh(?:[ \t\r\f\v]|$)/u;
const SHELL_SUFFIX = ".sh";

/**
 * @typedef {{ status: number | null, stdout: string, stderr: string }} Captured
 * @typedef {{
 *   captureSync: (cmd: string, args: string[], options: { cwd: string, env: NodeJS.ProcessEnv }) => Captured,
 *   inheritSync: (cmd: string, args: string[], options: { cwd: string, env: NodeJS.ProcessEnv }) => number,
 * }} Commands
 * @typedef {{ out: (text: string) => void, err: (text: string) => void }} Io
 */

/**
 * Runs a command and captures its output. A command that cannot start reports its error as stderr and status 127.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
 * @returns {Captured}
 */
function captureSync(cmd, args, options) {
  const result = spawnSync(cmd, args, { ...options, encoding: "utf8" });
  if (result.error) {
    return {
      status: EXIT_NOT_FOUND,
      stderr: `${cmd}: ${result.error.message}\n`,
      stdout: "",
    };
  }
  return {
    status: result.status,
    stderr: result.stderr,
    stdout: result.stdout,
  };
}

/**
 * Runs a command with its output passed to this process, and returns its status.
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} options
 * @returns {number}
 */
function inheritSync(cmd, args, options) {
  const result = spawnSync(cmd, args, { ...options, stdio: "inherit" });
  return result.status ?? EXIT_UNUSABLE;
}

/** @type {Commands} */
const DEFAULT_COMMANDS = { captureSync, inheritSync };
/** @type {Io} */
const DEFAULT_IO = {
  err: (text) => process.stderr.write(text),
  out: (text) => process.stdout.write(text),
};

/**
 * The version a tool pins in the [tools] table of .mise.toml.
 * @param {string} root
 * @param {string} tool
 * @param {(file: string) => string} [readText]
 * @returns {string}
 */
export function pinnedVersion(
  root,
  tool,
  readText = (file) => readFileSync(file, "utf8"),
) {
  const text = readText(path.join(root, ".mise.toml"));
  const match = new RegExp(`^${tool}\\s*=\\s*"([^"]+)"\\s*$`, "mu").exec(text);
  const version = match?.[1];
  if (version === undefined) {
    throw new Error(`no pinned ${tool} version in .mise.toml`);
  }
  return version;
}

/**
 * The first line of a text, without its newline.
 * @param {string} text
 * @returns {string}
 */
function firstLine(text) {
  const newline = text.indexOf("\n");
  return newline === -1 ? text : text.slice(0, newline);
}

/**
 * Tells whether a tracked path is a shell file: a regular file, or a link to one, whose name ends in .sh or whose first
 * line is a shell shebang. A tracked path that is no longer on disk is not a file.
 * @param {string} root
 * @param {string} name
 * @returns {boolean}
 */
export function isShellFile(root, name) {
  let stats;
  try {
    stats = statSync(path.join(root, name));
  } catch {
    return false;
  }
  if (!stats.isFile()) {
    return false;
  }
  if (name.endsWith(SHELL_SUFFIX)) {
    return true;
  }
  return SHELL_SHEBANG.test(
    firstLine(readFileSync(path.join(root, name), "utf8")),
  );
}

/**
 * The version a tool reports for itself, in the form the pin is written in.
 * @param {"shellcheck" | "shfmt"} tool
 * @param {string} stdout
 * @returns {string}
 */
function installedVersion(tool, stdout) {
  if (tool === "shellcheck") {
    return stdout
      .split("\n")
      .filter((line) => line.startsWith("version: "))
      .map((line) => line.slice("version: ".length))
      .join("\n");
  }
  return stdout.trim().replace(/^v/u, "");
}

/**
 * The arguments that lint the listed files with the tool. ShellCheck runs with every optional check enabled and follows
 * sourced files; shfmt reports a file whose formatting differs from its output.
 * @param {"shellcheck" | "shfmt"} tool
 * @param {string[]} files
 * @returns {string[]}
 */
function lintArguments(tool, files) {
  if (tool === "shellcheck") {
    return [
      "--enable=all",
      "--external-sources",
      "--source-path=SCRIPTDIR",
      ...files,
    ];
  }
  return ["-d", ...files];
}

/**
 * Lints every tracked shell file with the pinned tool. A missing or other version of the tool, a failed or empty file
 * listing, and a finding each fail the gate.
 * @param {{ root: string, tool: "shellcheck" | "shfmt", env?: NodeJS.ProcessEnv, io?: Io, commands?: Commands }} options
 * @returns {number}
 */
export function runShellLint({
  root,
  tool,
  env = process.env,
  io = DEFAULT_IO,
  commands = DEFAULT_COMMANDS,
}) {
  const pin = pinnedVersion(root, tool);
  const version = commands.captureSync(tool, ["--version"], { cwd: root, env });
  if (version.status !== 0) {
    io.err(version.stderr);
    return version.status ?? EXIT_UNUSABLE;
  }
  const installed = installedVersion(tool, version.stdout);
  if (installed !== pin) {
    io.err(
      `check-${tool}: found ${tool} ${installed || "none"}; the gate pins ${pin}\n`,
    );
    return EXIT_UNUSABLE;
  }

  // A failed listing yields no files, and the empty check after it fails closed.
  const listing = commands.captureSync("git", ["ls-files", "-z"], {
    cwd: root,
    env,
  });
  io.err(listing.stderr);
  const listed = listing.status === 0 ? listing.stdout.split("\0") : [];
  const files = listed.filter((name) => name !== "" && isShellFile(root, name));
  if (files.length === 0) {
    io.err(`check-${tool}: no tracked shell file was found\n`);
    return EXIT_UNUSABLE;
  }

  const lint = commands.inheritSync(tool, lintArguments(tool, files), {
    cwd: root,
    env,
  });
  if (lint !== 0) {
    return lint;
  }
  io.out(`check-${tool}: ${files.length} shell files pass ${tool} ${pin}\n`);
  return 0;
}
