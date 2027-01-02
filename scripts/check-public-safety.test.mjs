// The gate's entry: it reads the surface from the environment, judges its own checkout, and refuses with status 2.
import path from "node:path";
import { test } from "node:test";
import { assertRun, runEntry } from "./lib/public-safety-test-harness.mjs";

const SCAN_ERROR = 2;
const ENTRY = path.join(import.meta.dirname, "check-public-safety.mjs");

/**
 * Runs the entry with a surface, and no declared message or range.
 * @param {string} [surface]
 * @returns {{ status: number, text: string }}
 */
function run(surface) {
  return runEntry(ENTRY, [], {
    env: {
      PUBLIC_SAFETY_BASE: undefined,
      PUBLIC_SAFETY_HEAD: undefined,
      PUBLIC_SAFETY_MESSAGE: undefined,
      RHINO_GATE_SURFACE: surface,
    },
  });
}

await test("090: no surface in the environment is a scan error that names the variable", () => {
  assertRun(run(), SCAN_ERROR, "RHINO_GATE_SURFACE");
});

await test("090: an empty surface is a scan error", () => {
  assertRun(run(""), SCAN_ERROR);
});

await test("090: a surface outside the closed set is a scan error", () => {
  assertRun(run("telepathy"), SCAN_ERROR);
});

await test("090: commit-msg with no declared message is a scan error", () => {
  assertRun(run("commit-msg"), SCAN_ERROR);
});
