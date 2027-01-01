// Tests for the tracked-path guard's own steps. Scripted Git and RHINO answers reach the failure paths that a healthy
// repository never hits; scripts/check-tracked-paths.test.mjs runs the guard over real fixture repositories.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./process.mjs";
import { runTrackedPathGuard } from "./tracked-paths.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const FAIL_INDEX = 3;
const FAIL_TRACKED = 4;
const FAIL_LISTED = 6;
const FAIL_REMOVED = 7;
const FAIL_INIT = 8;
const FAIL_VALIDATE = 9;

/** @typedef {{ status: number, stderr: string, stdout: string }} Reply */

/**
 * The name a scripted reply has for one command.
 * @param {string} command
 * @param {readonly string[]} args
 * @returns {string}
 */
function nameOf(command, args) {
  if (command.endsWith("rhino")) {
    return "validate";
  }
  if (args[0] === "rev-parse") {
    return args[1] === "--git-path" ? "indexed" : "selectors";
  }
  if (args[0] === "ls-files") {
    return args.includes("-z") ? "listed" : "tracked";
  }
  return args[0] === "update-index" ? "removed" : "init";
}

/**
 * Replies for the guard's Git and RHINO commands. A missing reply answers with success and no output.
 * @param {Record<string, Reply>} replies
 * @returns {{ capture: (command: string, args: readonly string[]) => Promise<Reply & { output: string }> }}
 */
function scripted(replies) {
  const success = { status: 0, stderr: "", stdout: "" };
  return {
    capture: (command, args) => {
      const reply = replies[nameOf(command, args)] ?? success;
      return Promise.resolve({ ...reply, output: reply.stdout + reply.stderr });
    },
  };
}

/**
 * Runs the guard with scripted commands in a fresh root that holds an index file.
 * @param {Record<string, Reply>} replies
 * @param {{ env?: NodeJS.ProcessEnv }} [options]
 * @returns {Promise<{ status: number, out: string[], err: string[] }>}
 */
async function guardWith(replies, options = {}) {
  const base = mkdtempSync(path.join(os.tmpdir(), "tracked-paths-lib-"));
  try {
    writeFileSync(path.join(base, "index"), "index bytes\n");
    /** @type {string[]} */
    const out = [];
    /** @type {string[]} */
    const err = [];
    const status = await runTrackedPathGuard({
      commands: scripted(replies),
      env: options.env ?? { ...process.env, TMPDIR: base },
      io: { err: (text) => err.push(text), out: (text) => out.push(text) },
      root: base,
    });
    return { err, out, status };
  } finally {
    rmSync(base, { force: true, recursive: true });
  }
}

const INDEXED = { status: 0, stderr: "", stdout: "index\n" };
const TRACKED = { status: 0, stderr: "", stdout: "README.md\n" };
const JUDGED = { status: 0, stderr: "", stdout: "checked 3 files\n" };

await test("an index path that cannot be read returns that status", async () => {
  const run = await guardWith({
    indexed: { status: FAIL_INDEX, stderr: "bad\n", stdout: "" },
  });
  assert.equal(run.status, FAIL_INDEX);
  assert.deepEqual(run.err, ["bad\n"]);
});

await test("a tracked list that cannot be read returns that status", async () => {
  const run = await guardWith({
    indexed: INDEXED,
    tracked: { status: FAIL_TRACKED, stderr: "", stdout: "" },
  });
  assert.equal(run.status, FAIL_TRACKED);
});

await test("without a usable scratch directory the guard fails closed", async () => {
  const run = await guardWith(
    { indexed: INDEXED, tracked: TRACKED },
    { env: { TMPDIR: "/no/such/dir/here" } },
  );
  assert.equal(run.status, 1);
  assert.match(run.err.join(""), /cannot create a scratch directory/u);
});

await test("an index that cannot be copied is named", async () => {
  const run = await guardWith({
    indexed: { status: 0, stderr: "", stdout: "missing-index\n" },
    tracked: TRACKED,
  });
  assert.equal(run.status, 1);
  assert.match(run.err.join(""), /cp: cannot copy missing-index/u);
});

await test("a failed selector listing keeps the variables and still runs", async () => {
  const run = await guardWith({
    indexed: INDEXED,
    selectors: { status: 1, stderr: "", stdout: "" },
    tracked: TRACKED,
    validate: JUDGED,
  });
  assert.equal(run.status, 0, run.err.join(""));
});

await test("a failed listing or removal in the copy returns that status", async () => {
  const listingFails = await guardWith({
    indexed: INDEXED,
    listed: { status: FAIL_LISTED, stderr: "", stdout: "" },
    tracked: TRACKED,
  });
  assert.equal(listingFails.status, FAIL_LISTED);
  const removalFails = await guardWith({
    indexed: INDEXED,
    removed: { status: FAIL_REMOVED, stderr: "", stdout: "" },
    tracked: TRACKED,
  });
  assert.equal(removalFails.status, FAIL_REMOVED);
});

await test("an empty Git directory that cannot be made returns that status", async () => {
  const run = await guardWith({
    indexed: INDEXED,
    init: { status: FAIL_INIT, stderr: "", stdout: "" },
    tracked: TRACKED,
  });
  assert.equal(run.status, FAIL_INIT);
});

await test("a refusal by env validate prints its report and keeps its status", async () => {
  const run = await guardWith({
    indexed: INDEXED,
    tracked: TRACKED,
    validate: {
      status: FAIL_VALIDATE,
      stderr: "refused\n",
      stdout: "report\n",
    },
  });
  assert.equal(run.status, FAIL_VALIDATE);
  assert.deepEqual(run.out, ["report\nrefused\n"]);
});

await test("a pass that judged no file counts only over an empty index", async () => {
  const empty = await guardWith({
    indexed: INDEXED,
    tracked: { status: 0, stderr: "", stdout: "" },
    validate: { status: 0, stderr: "", stdout: "no files\n" },
  });
  assert.equal(empty.status, 0);
  const nonEmpty = await guardWith({
    indexed: INDEXED,
    tracked: TRACKED,
    validate: { status: 0, stderr: "", stdout: "no files\n" },
  });
  assert.equal(nonEmpty.status, 1);
  assert.match(nonEmpty.err.join(""), /judged no file/u);
});

await test("an empty TMPDIR means /tmp", async () => {
  const run = await guardWith(
    { indexed: INDEXED, tracked: TRACKED, validate: JUDGED },
    { env: { TMPDIR: "" } },
  );
  assert.equal(run.status, 0, run.err.join(""));
});

await test("the entry passes the guard over this checkout", () => {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
  const run = captureSync(
    process.execPath,
    [path.join(root, "scripts/check-tracked-paths.mjs")],
    { env },
  );
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, "");
});
