// What every stage of the public-safety scan shares: the refusal, the child runs, the interrupt watch, and the output.
import { capture } from "./process.mjs";

/** The prefix of every line the scan prints. */
export const SCAN_PREFIX = "[public-safety]";
/** The exit status of a scan that could not be trusted. */
export const EXIT_SCAN_ERROR = 2;
const UTF8 = new TextDecoder("utf-8", { fatal: true });
/** @type {readonly NodeJS.Signals[]} */
const WATCHED_SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"];

/** A refusal. The message names what could not be trusted and never a value. */
export class ScanError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "ScanError";
  }
}

/**
 * Refuses the scan: the caller reports the message as a scan error and exits with status 2.
 * @param {string} message
 * @returns {never}
 */
export function scanError(message) {
  throw new ScanError(message);
}

/**
 * Where a scan writes: findings and verdicts, as byte strings, to standard output, and refusals to standard error.
 * @typedef {{ out: (bytes: string) => void, err: (text: string) => void }} Sinks
 */

/**
 * The state one scan shares with its children.
 * @typedef {{ cwd: string, env: NodeJS.ProcessEnv, interrupt: { seen: boolean }, sinks: Sinks }} Scope
 */

/** @type {Sinks} */
const PROCESS_SINKS = {
  err: (text) => {
    process.stderr.write(text);
  },
  out: (bytes) => {
    process.stdout.write(bytes, "latin1");
  },
};

/**
 * Builds the scope a scan runs in.
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, sinks?: Sinks }} options
 * @returns {Scope}
 */
export function newScope({ cwd, env, sinks = PROCESS_SINKS }) {
  return { cwd, env, interrupt: { seen: false }, sinks };
}

/**
 * Prints a refusal to standard error.
 * @param {Scope} scope
 * @param {string} message
 */
export function refuse(scope, message) {
  scope.sinks.err(`${SCAN_PREFIX} blocked scan-error ${message}\n`);
}

/**
 * Runs a body and returns its status. A refusal, or any other failure, is printed and reads as status 2.
 * @param {Scope} scope
 * @param {() => Promise<number>} body
 * @returns {Promise<number>}
 */
export async function guarded(scope, body) {
  try {
    return await body();
  } catch (error) {
    refuse(
      scope,
      error instanceof ScanError
        ? error.message
        : "the scan failed unexpectedly",
    );
    return EXIT_SCAN_ERROR;
  }
}

/**
 * Runs a body while an interrupt is watched: a signal marks the scope, and the scan refuses once the program it waits
 * for has returned, as a shell trap does.
 * @template T - what the body resolves to
 * @param {Scope} scope
 * @param {() => Promise<T>} body
 * @returns {Promise<T>}
 */
export async function withInterruptWatch(scope, body) {
  const mark = () => {
    scope.interrupt.seen = true;
  };
  for (const name of WATCHED_SIGNALS) {
    process.on(name, mark);
  }
  try {
    return await body();
  } finally {
    for (const name of WATCHED_SIGNALS) {
      process.off(name, mark);
    }
  }
}

/**
 * Runs a program with no shell and returns its status and both streams as byte strings. An interrupt that arrived while
 * it ran refuses the scan.
 * @param {Scope} scope
 * @param {string} command
 * @param {readonly string[]} args
 * @param {{ input?: string }} [options] - the input is a byte string
 * @returns {Promise<import("./process.mjs").Captured>}
 */
export async function run(scope, command, args, options = {}) {
  const reply = await capture(command, args, {
    cwd: scope.cwd,
    encoding: "latin1",
    env: scope.env,
    input: Buffer.from(options.input ?? "", "latin1"),
  });
  if (scope.interrupt.seen) {
    scanError("interrupted before the scan completed");
  }
  return reply;
}

/**
 * The operating-system name of a byte string, or null when its bytes are not UTF-8. A name that is not UTF-8 has no
 * form a program can be given, so the scan reads it by its bytes instead.
 * @param {string} bytes
 * @returns {string | null}
 */
export function utf8NameOf(bytes) {
  try {
    return UTF8.decode(Buffer.from(bytes, "latin1"));
  } catch {
    return null;
  }
}

/**
 * Visits the next item of an iterator, then the one after it.
 * @template T - the item type
 * @param {Iterator<T>} iterator
 * @param {(item: T) => Promise<void>} visit
 * @returns {Promise<void>}
 */
async function visitNext(iterator, visit) {
  const step = iterator.next();
  if (step.done === true) {
    return;
  }
  await visit(step.value);
  await visitNext(iterator, visit);
}

/**
 * Visits the items one at a time, each after the one before has finished. A visit that refuses stops the walk.
 * @template T - the item type
 * @param {readonly T[]} items
 * @param {(item: T) => Promise<void>} visit
 * @returns {Promise<void>}
 */
export function eachInTurn(items, visit) {
  return visitNext(items[Symbol.iterator](), visit);
}
