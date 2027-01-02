// Regression: a staged path that .oxfmtrc.json ignores exits 0, while a real formatter error still fails. It runs the
// entry with the locked oxfmt, over a copy of the repository's own formatter settings.
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./lib/process.mjs";

const root = path.resolve(import.meta.dirname, "..");
const work = mkdtempSync(path.join(os.tmpdir(), "format-staged-test-"));
copyFileSync(
  path.join(root, ".oxfmtrc.json"),
  path.join(work, ".oxfmtrc.json"),
);
writeFileSync(path.join(work, "CHANGELOG.md"), "# Changelog\n");
writeFileSync(path.join(work, "broken.json"), '{ "broken": \n');

// A root test.after hook can run before the later top-level tests, so the fixtures go when the process ends.
process.on("exit", () => {
  rmSync(work, { force: true, recursive: true });
});

/**
 * @param {string} file
 * @returns {import("./lib/process.mjs").Captured}
 */
function format(file) {
  return captureSync(
    process.execPath,
    [path.join(root, "scripts/format-staged.mjs"), file],
    {
      cwd: work,
      env: {
        ...process.env,
        PATH: `${path.join(root, "node_modules/.bin")}${path.delimiter}${process.env.PATH}`,
      },
    },
  );
}

await test("an ignored staged path exits 0", () => {
  const run = format("CHANGELOG.md");
  assert.equal(run.status, 0, run.stderr);
});

await test("a file with a syntax error fails", () => {
  assert.notEqual(format("broken.json").status, 0);
});
