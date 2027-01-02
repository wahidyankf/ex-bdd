// What every stage shares: an unexpected failure and an interrupt both end in a refusal with status 2.
import assert from "node:assert/strict";
import process from "node:process";
import { test } from "node:test";
import {
  guarded,
  newScope,
  run,
  withInterruptWatch,
} from "./public-safety-scan.mjs";

const SCAN_ERROR = 2;

/**
 * A scope whose output is kept.
 * @returns {{ errors: string[], scope: ReturnType<typeof newScope> }}
 */
function scopeWithOutput() {
  /** @type {string[]} */
  const errors = [];
  /** @type {string[]} */
  const outputs = [];
  const scope = newScope({
    cwd: import.meta.dirname,
    env: process.env,
    sinks: {
      err: (text) => errors.push(text),
      out: (text) => outputs.push(text),
    },
  });
  return { errors, scope };
}

await test("a failure nobody named still refuses, without its message", async () => {
  const { errors, scope } = scopeWithOutput();
  const status = await guarded(scope, () =>
    Promise.reject(new Error("private detail")),
  );
  assert.equal(status, SCAN_ERROR);
  assert.deepEqual(errors, [
    "[public-safety] blocked scan-error the scan failed unexpectedly\n",
  ]);
});

await test("a signal received during the watch refuses the next child run, and the watch ends", async () => {
  const { errors, scope } = scopeWithOutput();
  const before = process.listenerCount("SIGHUP");
  const status = await withInterruptWatch(scope, () =>
    guarded(scope, async () => {
      process.emit("SIGHUP");
      await run(scope, "true", []);
      return 0;
    }),
  );
  assert.equal(status, SCAN_ERROR);
  assert.match(errors.join(""), /interrupted before the scan completed/u);
  assert.equal(process.listenerCount("SIGHUP"), before);
});
