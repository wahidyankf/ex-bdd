// Regression for scripts/check-package.mjs with the real toolchain: Hex dependencies come from the lock only, so a lock
// that drifts from the declared dependencies fails the check. The cases run in a copy of the tree, never in the checkout.
// It needs Elixir and the network, so the script coverage gate leaves it to the check-package-tests gate.
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync, linesOf } from "./lib/process.mjs";

const root = path.resolve(import.meta.dirname, "..");
const EXECUTABLE_MODE = 0o755;

const work = mkdtempSync(path.join(os.tmpdir(), "check-package-test-"));
const listed = captureSync("git", ["ls-files", "-z"], { cwd: root });
assert.equal(listed.status, 0, listed.stderr);
for (const name of listed.stdout.split("\0").filter(Boolean)) {
  mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
  cpSync(path.join(root, name), path.join(work, name), {
    verbatimSymlinks: true,
  });
}
for (const name of ["deps", "_build"]) {
  cpSync(path.join(root, name), path.join(work, name), {
    preserveTimestamps: true,
    recursive: true,
    verbatimSymlinks: true,
  });
}

// A root test.after hook can run before the later top-level tests, so the fixtures go when the process ends.
process.on("exit", () => {
  rmSync(work, { force: true, recursive: true });
});

/**
 * @param {Record<string, string>} [env]
 * @returns {import("./lib/process.mjs").Captured}
 */
function check(env = {}) {
  return captureSync(
    process.execPath,
    [path.join(work, "scripts/check-package.mjs")],
    { cwd: work, env: { ...process.env, ...env } },
  );
}

await test("a consistent lock passes the check", () => {
  const run = check();
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

// A packaged docs page must not link to a file outside the package: HexDocs and the tarball's own copy would show a
// dead link.
await test("a packaged docs page that links outside the package fails and is named", () => {
  const probe = path.join(work, "docs/zz-probe-outside-link.md");
  writeFileSync(
    probe,
    "# Probe\n\nSee [the repository configuration](../../repo-config.yml).\n",
  );
  const run = check();
  rmSync(probe);
  assert.notEqual(run.status, 0, "the check passed");
  assert.match(run.stdout + run.stderr, /zz-probe-outside-link\.md/u);
});

// A failing step names itself and prints the output it captured: a mix error is written to stdout.
await test("a failing mix step names itself and prints its output", () => {
  const stub = path.join(work, "stub-bin");
  mkdirSync(stub);
  writeFileSync(
    path.join(stub, "mix"),
    '#!/bin/sh\necho "stub-mix: registry entry is not cached"\nexit 1\n',
  );
  chmodSync(path.join(stub, "mix"), EXECUTABLE_MODE);
  const run = check({
    PATH: `${stub}${path.delimiter}${process.env.PATH}`,
  });
  assert.notEqual(run.status, 0, "a failing mix step passed the check");
  assert.match(run.stderr, /mix deps\.get --check-locked/u);
  assert.match(run.stderr, /stub-mix: registry entry is not cached/u);
});

await test("a passing run prints only its success line", () => {
  const run = check();
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.equal(linesOf(run.stdout + run.stderr).length, 1, run.stdout);
});

// A restored deps directory with a cold Hex cache: CI restores deps from a cache keyed on mix.lock, but Hex's registry
// entries for those packages are not in that cache, so the check must pass from the lock without a warm registry.
await test("a restored deps directory with a cold Hex cache passes", () => {
  const cold = {
    HEX_HOME: path.join(work, "cold-hex"),
    MIX_HOME: path.join(work, "cold-mix"),
  };
  mkdirSync(cold.HEX_HOME);
  mkdirSync(cold.MIX_HOME);
  const installed = captureSync("mix", ["local.hex", "--force"], {
    cwd: work,
    env: { ...process.env, ...cold },
  });
  assert.equal(
    installed.status,
    0,
    "could not install Hex into the cold cache",
  );
  const run = check(cold);
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

await test("a lock that drifts from mix.exs fails", () => {
  const lock = path.join(work, "mix.lock");
  copyFileSync(lock, `${lock}.orig`);
  const kept = readFileSync(`${lock}.orig`, "utf8")
    .split("\n")
    .filter((line) => !line.startsWith('  "credo": '));
  writeFileSync(lock, kept.join("\n"));
  assert.notEqual(check().status, 0, "a drifted lock passed the check");
});
