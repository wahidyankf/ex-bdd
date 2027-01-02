// Running programs for the gate scripts, with the exit statuses a shell reports. No call goes through a shell. The
// release and package checks import this with the Node.js a CI runner preinstalls, so it uses built-in modules only.
import { spawn, spawnSync } from "node:child_process";
import { closeSync, openSync, readFileSync, realpathSync } from "node:fs";
import { constants } from "node:os";

const EXIT_NOT_EXECUTABLE = 126;
const EXIT_NOT_FOUND = 127;
const SIGNAL_EXIT_BASE = 128;
// A tracked-file listing or a committed file outgrows the default 1 MiB child-process buffer.
const CAPTURE_BYTES = 536_870_912;
// The process arguments start with the runtime and the script.
const FIRST_ARGUMENT = 2;

/** The streams a check writes its findings and its pass line to. */
export const stdio = {
  /** @param {string} text */
  err: (text) => {
    process.stderr.write(text);
  },
  /** @param {string} text */
  out: (text) => {
    process.stdout.write(text);
  },
};

/** A step that ends the run with a status, and with a message unless the failed program has already printed one. */
export class StopError extends Error {
  /**
   * @param {number} status
   * @param {string} [text]
   */
  constructor(status, text = "") {
    super(text);
    this.name = "StopError";
    this.status = status;
  }
}

/**
 * The status and output of a program that ran to its end.
 * @typedef {{ status: number, stdout: string, stderr: string }} Captured
 */
/**
 * @typedef {{ cwd?: string, env?: NodeJS.ProcessEnv }} Place
 */

/**
 * Returns a copy of an environment without the named variables.
 * @param {NodeJS.ProcessEnv} env
 * @param {readonly string[]} names
 * @returns {NodeJS.ProcessEnv}
 */
export function envWithout(env, names) {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !names.includes(name)),
  );
}

/**
 * Turns a child's exit into the status a shell reports: a signal reads as 128 plus its number.
 * @param {number | null} status
 * @param {NodeJS.Signals | null} signal
 * @returns {number}
 */
export function exitStatus(status, signal) {
  if (status !== null) {
    return status;
  }
  return SIGNAL_EXIT_BASE + (signal === null ? 0 : constants.signals[signal]);
}

/**
 * Removes the trailing newlines of a text, as a shell command substitution does.
 * @param {string} text
 * @returns {string}
 */
export function stripTrailingNewlines(text) {
  return text.replace(/\n+$/u, "");
}

/**
 * Splits a text into its non-empty lines.
 * @param {string} text
 * @returns {string[]}
 */
export function linesOf(text) {
  return text.split("\n").filter((line) => line !== "");
}

/**
 * The status and message a shell gives a program that could not start.
 * @param {string} command
 * @param {Error & { code?: string }} error
 * @returns {{ status: number, message: string }}
 */
function startFailure(command, error) {
  return error.code === "ENOENT"
    ? { message: `${command}: command not found\n`, status: EXIT_NOT_FOUND }
    : {
        message: `${command}: ${error.message}\n`,
        status: EXIT_NOT_EXECUTABLE,
      };
}

/**
 * Waits for a started program to end, and reports a program that never started to onFailure.
 * @param {string} command
 * @param {import("node:child_process").ChildProcess} child
 * @param {(message: string) => void} onFailure
 * @returns {Promise<number>}
 */
function ending(command, child, onFailure) {
  return new Promise((resolve) => {
    child.on("error", (error) => {
      const failure = startFailure(command, error);
      onFailure(failure.message);
      resolve(failure.status);
    });
    child.on("close", (status, signal) => {
      resolve(exitStatus(status, signal));
    });
  });
}

/**
 * Runs a program and collects its status and output. The caller decides where its stderr goes.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {Place & { input?: string | Buffer, encoding?: "utf8" | "latin1" }} [options] - latin1 keeps every byte as it is
 * @returns {Promise<Captured>}
 */
export async function capture(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: "pipe",
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding(options.encoding ?? "utf8");
  child.stderr.setEncoding(options.encoding ?? "utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  // A child that exits before it reads its input closes its stdin with an error. The child's status decides.
  child.stdin.on("error", () => null);
  child.stdin.end(options.input ?? "");
  const status = await ending(command, child, (message) => {
    stderr += message;
  });
  return { status, stderr, stdout };
}

/**
 * Runs a program with both of its streams in one file, so their order is kept, and returns that text.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {Place & { log: string }} options
 * @returns {Promise<{ status: number, output: string }>}
 */
export async function captureMerged(command, args, { log, cwd, env }) {
  const file = openSync(log, "w");
  let failed = "";
  try {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ["inherit", file, file],
    });
    const status = await ending(command, child, (message) => {
      failed = message;
    });
    return { output: readFileSync(log, "utf8") + failed, status };
  } finally {
    closeSync(file);
  }
}

/**
 * Runs a program that writes straight to this process's streams, without blocking signal handlers.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {Place} [options]
 * @returns {Promise<number>} the program's status
 */
export function inherit(command, args, options = {}) {
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: "inherit",
  });
  return ending(command, child, stdio.err);
}

/**
 * Runs a program, waits for it, and collects its status and output.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {Place & { input?: string, encoding?: "utf8" | "latin1" }} [options] - latin1 keeps every byte as it is
 * @returns {Captured}
 */
export function captureSync(command, args, options = {}) {
  const run = spawnSync(command, args, {
    cwd: options.cwd,
    encoding: options.encoding ?? "utf8",
    env: options.env,
    input: options.input ?? "",
    maxBuffer: CAPTURE_BYTES,
  });
  if (run.error !== undefined) {
    const failure = startFailure(command, run.error);
    return { status: failure.status, stderr: failure.message, stdout: "" };
  }
  return {
    status: exitStatus(run.status, run.signal),
    stderr: run.stderr,
    stdout: run.stdout,
  };
}

/**
 * Runs a program, waits for it, and lets it write straight to this process's streams.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {Place} [options]
 * @returns {number} the program's status
 */
export function inheritSync(command, args, options = {}) {
  const run = spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio: "inherit",
  });
  if (run.error !== undefined) {
    const failure = startFailure(command, run.error);
    stdio.err(failure.message);
    return failure.status;
  }
  return exitStatus(run.status, run.signal);
}

/**
 * The real path of the repository an entry works on: the one its first argument names, which the tests use, or its own.
 * @param {readonly string[]} argv - the arguments of the process
 * @param {string} own
 * @returns {string}
 */
export function rootFrom(argv, own) {
  return realpathSync(argv[FIRST_ARGUMENT] ?? own);
}
