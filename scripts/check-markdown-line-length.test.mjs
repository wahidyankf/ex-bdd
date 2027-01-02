// The markdown-line-length entry: it lints its own checkout, wherever it is started, and passes the linter's status on.
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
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

const LINTER_STATUS = 3;
const MODE_EXECUTABLE = 0o755;
const FILES = [
  "check-markdown-line-length.mjs",
  "lib/markdown-line-length.mjs",
  "lib/process.mjs",
];

await test("the entry runs the linter of its own checkout there, and exits with its status", (t) => {
  const dir = realpathSync(
    mkdtempSync(path.join(os.tmpdir(), "markdown-entry-")),
  );
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  const checkout = path.join(dir, "checkout");
  mkdirSync(path.join(checkout, "scripts", "lib"), { recursive: true });
  mkdirSync(path.join(checkout, "node_modules", ".bin"), { recursive: true });
  for (const file of FILES) {
    copyFileSync(
      path.join(import.meta.dirname, file),
      path.join(checkout, "scripts", file),
    );
  }
  const linter = path.join(
    checkout,
    "node_modules",
    ".bin",
    "markdownlint-cli2",
  );
  const seen = path.join(dir, "seen");
  writeFileSync(linter, `#!/bin/sh\npwd >"${seen}"\nexit ${LINTER_STATUS}\n`);
  chmodSync(linter, MODE_EXECUTABLE);

  const run = captureSync(
    process.execPath,
    [path.join(checkout, "scripts", "check-markdown-line-length.mjs")],
    { cwd: dir },
  );
  assert.equal(run.status, LINTER_STATUS, run.stderr);
  assert.equal(readFileSync(seen, "utf8").trim(), checkout);
});
