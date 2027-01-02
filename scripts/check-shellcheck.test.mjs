// The shellcheck entry: it lints the shell files of its own checkout, wherever it is started, with the shellcheck on PATH.
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./lib/process.mjs";
import { pinnedVersion } from "./lib/shell-lint.mjs";

const ENTRY = path.join(import.meta.dirname, "check-shellcheck.mjs");
const ROOT = realpathSync(path.resolve(import.meta.dirname, ".."));
const PIN = pinnedVersion(ROOT, "shellcheck");
const LINT_STATUS = 3;
const MODE_EXECUTABLE = 0o755;

/**
 * Runs the entry from outside the checkout, with a stand-in shellcheck that reports the pinned version, records where it ran
 * and with what, and exits with a status.
 * @param {import("node:test").TestContext} t
 * @param {number} status
 * @returns {{ run: import("./lib/process.mjs").Captured, seen: string[] }}
 */
function entry(t, status) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "shellcheck-entry-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const seen = path.join(dir, "seen");
  const stand = path.join(dir, "shellcheck");
  writeFileSync(
    stand,
    [
      "#!/bin/sh",
      `if [ "$1" = --version ]; then echo "version: ${PIN}"; exit 0; fi`,
      `{ pwd; printf '%s\\n' "$@"; } >"${seen}"`,
      `exit ${status}`,
      "",
    ].join("\n"),
  );
  chmodSync(stand, MODE_EXECUTABLE);
  const run = captureSync(process.execPath, [ENTRY], {
    cwd: dir,
    env: {
      ...process.env,
      PATH: `${dir}${path.delimiter}${process.env.PATH ?? ""}`,
    },
  });
  return { run, seen: readFileSync(seen, "utf8").split("\n") };
}

await test("the entry lints its own checkout's shell files with shellcheck", (t) => {
  const { run, seen } = entry(t, 0);
  assert.equal(run.status, 0, run.stderr);
  assert.equal(seen[0], ROOT);
  assert.ok(seen.includes("--enable=all"), seen.join(" "));
  assert.ok(seen.includes(".husky/pre-commit"), seen.join(" "));
  assert.ok(seen.includes("scripts/check-commit-message.sh"), seen.join(" "));
  assert.match(run.stdout, /shell files pass shellcheck/u);
});

await test("a shellcheck finding is the entry's status", (t) => {
  assert.equal(entry(t, LINT_STATUS).run.status, LINT_STATUS);
});
