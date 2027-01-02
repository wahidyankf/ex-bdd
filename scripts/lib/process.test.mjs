// Tests for the process helpers the gate scripts share: statuses as a shell reports them, and captured output.
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  capture,
  captureMerged,
  captureSync,
  envWithout,
  exitStatus,
  inherit,
  inheritSync,
  linesOf,
  rootFrom,
  stdio,
  stripTrailingNewlines,
} from "./process.mjs";

const EXIT_OK = 0;
const EXIT_CHILD = 5;
const EXIT_NOT_EXECUTABLE = 126;
const EXIT_NOT_FOUND = 127;
const EXIT_SIGTERM = 143;
const EXIT_SIGNALLED = 128;
const NODE = process.execPath;
const BOTH = String.raw`process.stdout.write("one\n"); process.stderr.write("two\n"); process.exitCode = 5;`;
const MORE_THAN_A_PIPE_HOLDS = 4_194_304;

/**
 * @param {import("node:test").TestContext} context
 * @returns {string}
 */
function scratch(context) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "process-test-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  return dir;
}

await describe("statuses and text", async () => {
  await test("a signal reads as 128 plus its number", () => {
    assert.equal(exitStatus(EXIT_CHILD, null), EXIT_CHILD);
    assert.equal(exitStatus(null, "SIGTERM"), EXIT_SIGTERM);
    assert.equal(exitStatus(null, null), EXIT_SIGNALLED);
  });

  await test("trailing newlines go and empty lines are dropped", () => {
    assert.equal(stripTrailingNewlines("a\n\n"), "a");
    assert.deepEqual(linesOf("a\n\nb\n"), ["a", "b"]);
  });

  await test("named variables are left out of a copy of the environment", () => {
    assert.deepEqual(envWithout({ A: "1", B: "2" }, ["A"]), { B: "2" });
  });

  await test("the default streams write to this process", (context) => {
    const out = context.mock.method(process.stdout, "write", () => true);
    const err = context.mock.method(process.stderr, "write", () => true);
    stdio.out("o");
    stdio.err("e");
    assert.deepEqual(out.mock.calls[0]?.arguments, ["o"]);
    assert.deepEqual(err.mock.calls[0]?.arguments, ["e"]);
    out.mock.restore();
    err.mock.restore();
  });
});

await describe("running a program", async () => {
  await test("capture keeps the status and each stream", async () => {
    const run = await capture(NODE, ["-e", BOTH]);
    assert.deepEqual(run, {
      status: EXIT_CHILD,
      stderr: "two\n",
      stdout: "one\n",
    });
    const sync = captureSync(NODE, ["-e", BOTH]);
    assert.deepEqual(sync, run);
  });

  await test("input reaches the program, and a program that ignores it still reports its status", async () => {
    const echo = "process.stdin.pipe(process.stdout);";
    const run = await capture(NODE, ["-e", echo], { input: "in" });
    assert.equal(run.stdout, "in");
    assert.equal(captureSync(NODE, ["-e", echo], { input: "in" }).stdout, "in");
    const ignored = await capture(NODE, ["-e", "process.exit(0)"], {
      input: "x".repeat(MORE_THAN_A_PIPE_HOLDS),
    });
    assert.equal(ignored.status, EXIT_OK);
  });

  await test("a program that is not there reads as 127, and one that cannot run as 126", async (context) => {
    const dir = scratch(context);
    /**
     * @param {string} command
     * @param {number} status
     * @param {RegExp} message
     */
    const reads = async (command, status, message) => {
      const run = await capture(command, []);
      assert.equal(run.status, status);
      assert.match(run.stderr, message);
      assert.equal(captureSync(command, []).status, status);
      const err = context.mock.method(process.stderr, "write", () => true);
      assert.equal(inheritSync(command, []), status);
      assert.equal(await inherit(command, []), status);
      err.mock.restore();
    };
    await reads("no-such-program-here", EXIT_NOT_FOUND, /command not found/u);
    await reads(dir, EXIT_NOT_EXECUTABLE, /EACCES|EPERM/u);
  });

  await test("an inherited run returns the program's status", async () => {
    const script = "process.exit(5)";
    assert.equal(inheritSync(NODE, ["-e", script]), EXIT_CHILD);
    assert.equal(await inherit(NODE, ["-e", script]), EXIT_CHILD);
  });

  await test("a merged capture holds both streams in the order they were written", async (context) => {
    const log = path.join(scratch(context), "log");
    assert.deepEqual(await captureMerged(NODE, ["-e", BOTH], { log }), {
      output: "one\ntwo\n",
      status: EXIT_CHILD,
    });
    const missing = await captureMerged("no-such-program-here", [], { log });
    assert.equal(missing.status, EXIT_NOT_FOUND);
    assert.match(missing.output, /command not found/u);
  });
});

await test("an entry works on the repository its argument names, or on its own", (context) => {
  const dir = realpathSync(scratch(context));
  assert.equal(rootFrom(["node", "entry", dir], "/no/such/own"), dir);
  assert.equal(rootFrom(["node", "entry"], dir), dir);
});
