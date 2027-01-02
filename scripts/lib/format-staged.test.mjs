// Tests for the staged formatter's dispatch: which formatter each path gets, what is skipped, and the first failure.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runFormatStaged } from "./format-staged.mjs";

const EXIT_FORMATTER = 2;
const OXFMT_NAMES = [
  "a.md",
  "a.json",
  "a.jsonc",
  "a.yml",
  "a.yaml",
  "a.js",
  "a.mjs",
  "a.cjs",
  "a.ts",
];

/**
 * A directory that holds the named files.
 * @param {import("node:test").TestContext} context
 * @param {string[]} names
 * @returns {(name: string) => string}
 */
function tree(context, names) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "format-staged-lib-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  for (const name of names) {
    writeFileSync(path.join(dir, name), "x\n");
  }
  return (name) => path.join(dir, name);
}

/**
 * @param {number} [status]
 * @returns {{ calls: string[][], run: (command: string, args: readonly string[]) => number }}
 */
function recorder(status = 0) {
  /** @type {string[][]} */
  const calls = [];
  return {
    calls,
    run: (command, args) => {
      calls.push([command, ...args]);
      return status;
    },
  };
}

await test("each formattable path goes to oxfmt, and an unknown type goes nowhere", (context) => {
  const at = tree(context, [...OXFMT_NAMES, "a.sh", "a.tsx"]);
  const fake = recorder();
  const files = [...OXFMT_NAMES, "a.sh", "a.tsx"].map((name) => at(name));
  assert.equal(runFormatStaged({ files, run: fake.run }), 0);
  assert.deepEqual(
    fake.calls,
    OXFMT_NAMES.map((name) => [
      "oxfmt",
      "--no-error-on-unmatched-pattern",
      "--write",
      at(name),
    ]),
  );
});

await test("an Elixir path is formatted inside a guarded run", (context) => {
  const at = tree(context, ["a.ex", "b.exs"]);
  const fake = recorder();
  assert.equal(
    runFormatStaged({ files: [at("a.ex"), at("b.exs")], run: fake.run }),
    0,
  );
  assert.deepEqual(fake.calls[1], [
    "./hippo",
    "run",
    "--class",
    "ephemeral",
    "--resource-tier",
    "light",
    "--disk-path",
    ".",
    "--",
    "mix",
    "format",
    at("b.exs"),
  ]);
});

await test("a deleted path is skipped, and a dangling link still counts as present", (context) => {
  const at = tree(context, ["a.md"]);
  symlinkSync("gone", at("link.md"));
  const fake = recorder();
  assert.equal(
    runFormatStaged({
      files: [at("deleted.md"), at("a.md/under-a-file.md"), at("link.md")],
      run: fake.run,
    }),
    0,
  );
  assert.deepEqual(
    fake.calls.map((call) => call.at(-1)),
    [at("link.md")],
  );
});

await test("the first formatter failure stops the run with its status", (context) => {
  const at = tree(context, ["a.md", "b.md"]);
  const fake = recorder(EXIT_FORMATTER);
  assert.equal(
    runFormatStaged({ files: [at("a.md"), at("b.md")], run: fake.run }),
    EXIT_FORMATTER,
  );
  assert.equal(fake.calls.length, 1);
});
