// The script-coverage entry: an argument names the repository it measures, and the tests run under the umask 022,
// whatever the caller's umask is.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync, envWithout } from "./lib/process.mjs";

const ENTRY = path.join(import.meta.dirname, "check-script-coverage.mjs");
const ENV = envWithout(process.env, ["NODE_TEST_CONTEXT", "NODE_V8_COVERAGE"]);

/**
 * A repository with one production script and one test of it.
 * @param {import("node:test").TestContext} t
 * @param {string} check - the test's assertion
 * @returns {string}
 */
function repository(t, check) {
  const root = mkdtempSync(path.join(os.tmpdir(), "coverage-entry-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  mkdirSync(path.join(root, "scripts"));
  writeFileSync(path.join(root, "scripts", "a.mjs"), "export const a = 1;\n");
  writeFileSync(
    path.join(root, "scripts", "a.test.mjs"),
    `import assert from "node:assert/strict";\nimport { a } from "./a.mjs";\n${check}\n`,
  );
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ]) {
    const run = captureSync("git", ["-C", root, ...args], { env: ENV });
    assert.equal(run.status, 0, run.stderr);
  }
  return root;
}

/**
 * Runs the entry from a shell that sets a group-writable umask first.
 * @param {string} root
 * @returns {import("./lib/process.mjs").Captured}
 */
function entry(root) {
  return captureSync(
    "bash",
    ["-c", 'umask 002; exec "$0" "$@"', process.execPath, ENTRY, root],
    { cwd: os.tmpdir(), env: ENV },
  );
}

await test("the entry measures the repository its argument names, with its tests under umask 022", (t) => {
  const run = entry(
    repository(t, "assert.equal(process.umask(), 0o022);\nassert.equal(a, 1);"),
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /1 production file\(s\) at or above 99%/u);
});

await test("a failing test of that repository fails the entry", (t) => {
  assert.equal(entry(repository(t, "assert.equal(a, 2);")).status, 1);
});
