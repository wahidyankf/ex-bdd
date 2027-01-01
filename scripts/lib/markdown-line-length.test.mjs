// Tests for the Markdown line-length gate: it runs the locked markdownlint-cli2 from the repository root, so the
// repository's own settings decide, and a line past 120 columns fails.
import assert from "node:assert/strict";
import {
  copyFileSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runMarkdownLineLength } from "./markdown-line-length.mjs";
import { captureSync } from "./process.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const COLUMNS = 120;

await test("the linter runs from the root with no argument, and its status is the gate's", () => {
  /** @type {unknown[]} */
  const calls = [];
  const status = runMarkdownLineLength({
    root,
    run: (command, args, options) => {
      calls.push([command, args, options.cwd]);
      return 1;
    },
  });
  assert.equal(status, 1);
  assert.deepEqual(calls, [
    [path.join(root, "node_modules/.bin/markdownlint-cli2"), [], root],
  ]);
});

await test("a line of 120 columns passes and one of 121 fails, through the entry", (context) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "markdown-lines-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  symlinkSync(path.join(root, "node_modules"), path.join(dir, "node_modules"));
  copyFileSync(
    path.join(root, ".markdownlint-cli2.jsonc"),
    path.join(dir, ".markdownlint-cli2.jsonc"),
  );
  const page = path.join(dir, "page.md");
  writeFileSync(page, `${"a".repeat(COLUMNS)}\n`);
  const run = () =>
    runMarkdownLineLength({
      root: dir,
      run: (command, args, options) =>
        captureSync(command, args, options).status,
    });
  assert.equal(run(), 0);
  writeFileSync(page, `${"a".repeat(COLUMNS + 1)}\n`);
  assert.equal(run(), 1);
});

await test("the entry passes over this checkout", () => {
  const run = captureSync(
    process.execPath,
    [path.join(root, "scripts/check-markdown-line-length.mjs")],
    { cwd: os.tmpdir() },
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
