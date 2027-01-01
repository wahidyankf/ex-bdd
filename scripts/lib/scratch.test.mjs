// Tests for the scratch directory helper: it is removed on every way out, a signal included.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { signalHandler, temporaryParent, withScratch } from "./scratch.mjs";

const SIGNAL_TIMEOUT_MS = 10_000;
const DELIVERIES = 2;

await test("the directory exists during the body and is removed after it", async () => {
  let seen = "";
  const answer = await withScratch("scratch-test.", (dir) => {
    seen = dir;
    writeFileSync(path.join(dir, "f"), "x");
    return Promise.resolve("done");
  });
  assert.equal(answer, "done");
  assert.equal(existsSync(seen), false);
});

await test("the directory is removed when the body fails", async () => {
  let seen = "";
  await assert.rejects(
    withScratch("scratch-test.", (dir) => {
      seen = dir;
      return Promise.reject(new Error("boom"));
    }),
    /boom/u,
  );
  assert.equal(existsSync(seen), false);
});

await test("the parent is the one given", async () => {
  await withScratch(
    "scratch-test.",
    (dir) => {
      assert.equal(path.dirname(dir), os.tmpdir());
      return Promise.resolve();
    },
    os.tmpdir(),
  );
  await assert.rejects(
    withScratch("scratch-test.", () => Promise.resolve(), "/no/such/dir/here"),
    /ENOENT/u,
  );
});

await test("a signal removes the scratch directory and re-raises the signal with its default action", () => {
  /** @type {unknown[]} */
  const calls = [];
  const handler = signalHandler(
    "SIGHUP",
    () => calls.push("cleanup"),
    (pid, signal) => calls.push([pid, signal]),
  );
  handler();
  assert.deepEqual(calls, ["cleanup", [process.pid, "SIGHUP"]]);
});

await test(
  "the default signal handler runs its cleanup and passes the signal on to this process",
  { timeout: SIGNAL_TIMEOUT_MS },
  async () => {
    let cleaned = 0;
    let deliveries = 0;
    const heardTwice = Promise.withResolvers();
    const count = () => {
      deliveries += 1;
      if (deliveries === DELIVERIES) {
        heardTwice.resolve(deliveries);
      }
    };
    process.on("SIGCONT", count);
    process.on(
      "SIGCONT",
      signalHandler("SIGCONT", () => {
        cleaned += 1;
      }),
    );
    // A pending promise does not keep the event loop alive, so a timer holds it until the signal arrives.
    const deadline = setTimeout(
      heardTwice.reject,
      SIGNAL_TIMEOUT_MS,
      new Error("the signal was not heard twice"),
    );
    process.kill(process.pid, "SIGCONT");
    // The handler sends the signal again, so the counter hears it twice.
    assert.equal(await heardTwice.promise, DELIVERIES);
    clearTimeout(deadline);
    process.off("SIGCONT", count);
    assert.equal(cleaned, 1);
  },
);

await test("an unset or empty TMPDIR means the fallback", () => {
  assert.equal(temporaryParent({}), "/tmp");
  assert.equal(temporaryParent({ TMPDIR: "" }, "/else"), "/else");
  assert.equal(temporaryParent({ TMPDIR: "/named" }), "/named");
});
