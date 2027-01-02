// A scratch directory that is removed on every way out of a run, a signal included.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** @type {NodeJS.Signals[]} */
const SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"];

/**
 * Builds the handler for a signal: it cleans up, then lets the signal end the process with its default action, so the
 * shell reports the status for that signal.
 * @param {NodeJS.Signals} signal
 * @param {() => void} cleanup
 * @param {(pid: number, name: NodeJS.Signals) => void} [kill] - sends the signal once the listener is removed
 * @returns {() => void}
 */
export function signalHandler(
  signal,
  cleanup,
  kill = (pid, name) => process.kill(pid, name),
) {
  function onSignal() {
    cleanup();
    process.removeListener(signal, onSignal);
    kill(process.pid, signal);
  }
  return onSignal;
}

/**
 * Makes a scratch directory. It throws when the directory cannot be made.
 * @param {string} prefix
 * @param {string} [parent]
 * @returns {{ dir: string, dispose: () => void }}
 */
export function makeScratch(prefix, parent = os.tmpdir()) {
  const dir = mkdtempSync(path.join(parent, prefix));
  const remove = () => {
    rmSync(dir, { force: true, recursive: true });
  };
  const handlers = SIGNALS.map((signal) => ({
    handler: signalHandler(signal, remove),
    signal,
  }));
  for (const { handler, signal } of handlers) {
    process.on(signal, handler);
  }
  return {
    dir,
    dispose: () => {
      for (const { handler, signal } of handlers) {
        process.removeListener(signal, handler);
      }
      remove();
    },
  };
}

/**
 * The temporary directory an environment names. An unset or empty TMPDIR means the fallback, as in `${TMPDIR:-/tmp}`.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} [fallback]
 * @returns {string}
 */
export function temporaryParent(env, fallback = "/tmp") {
  const named = env.TMPDIR ?? "";
  return named === "" ? fallback : named;
}

/**
 * Runs the body with a scratch directory, and removes the directory when the body ends.
 * @template T - what the body resolves to
 * @param {string} prefix
 * @param {(dir: string) => Promise<T>} body
 * @param {string} [parent]
 * @returns {Promise<T>}
 */
export async function withScratch(prefix, body, parent) {
  const { dir, dispose } = makeScratch(prefix, parent);
  try {
    return await body(dir);
  } finally {
    dispose();
  }
}
