// The exemption-proofs entry: an argument names the repository it judges, and without one it judges its own checkout.
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./lib/process.mjs";

const ENTRY = path.join(import.meta.dirname, "check-exemption-proofs.mjs");
const FEATURE = "Feature: Demo\n\n  Scenario: works\n    Given a step\n";

/**
 * A fresh directory, removed when the test ends.
 * @param {import("node:test").TestContext} t
 * @returns {string}
 */
function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "exemption-entry-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

/**
 * The environment without the variables an outer Git process sets.
 * @returns {NodeJS.ProcessEnv}
 */
function cleanEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
}

/**
 * A repository that tracks the given feature text.
 * @param {string} root
 * @param {string} feature
 */
function repository(root, feature) {
  mkdirSync(path.join(root, "specs"), { recursive: true });
  writeFileSync(path.join(root, "specs", "demo.feature"), feature);
  writeFileSync(path.join(root, "specs", "e2e-exemption-reasons.tsv"), "");
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ]) {
    const run = captureSync("git", args, { cwd: root, env: cleanEnv() });
    assert.equal(run.status, 0, run.stderr);
  }
}

/**
 * Runs the entry from a directory that is not a repository.
 * @param {string} cwd
 * @param {readonly string[]} args
 * @returns {import("./lib/process.mjs").Captured}
 */
function entry(cwd, args) {
  return captureSync(process.execPath, [ENTRY, ...args], {
    cwd,
    env: cleanEnv(),
  });
}

await test("the argument names the repository, through a link too, and its findings fail the entry", (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, "repo");
  repository(root, FEATURE);
  symlinkSync(root, path.join(dir, "link"));
  assert.equal(entry(dir, [path.join(dir, "link")]).status, 0);
  repository(root, FEATURE.replace("  Scenario", "  @e2e-exempt\n  Scenario"));
  assert.equal(entry(dir, [root]).status, 1);
});

await test("with no argument the entry judges its own checkout, from any directory", (t) => {
  const run = entry(tempDir(t), []);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /exemption/u);
});
