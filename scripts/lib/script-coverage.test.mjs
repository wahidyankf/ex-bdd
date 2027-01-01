// Tests for the script coverage gate: which files it owns, how it reads the LCOV report, and that the floor bites on an
// uncovered line, an uncovered branch, and a file that no test loads.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./process.mjs";
import {
  evaluateCoverage,
  FLOOR,
  ownedFiles,
  parseLcov,
  runScriptCoverage,
} from "./script-coverage.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const EXPECTED_FLOOR = 99;
const FINDING_COUNT = 2;
const RECORD_COUNT = 2;
const TESTS_STATUS = 3;
const LCOV_FLAG = "--test-reporter-destination=";
const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_NOSYSTEM: "1",
};

/**
 * A Git repository that tracks exactly the given files.
 * @param {import("node:test").TestContext} context
 * @param {Record<string, string>} files
 * @returns {string}
 */
function repository(context, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "script-coverage-test-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text);
  }
  captureSync("git", ["-C", dir, "init", "-q"], { env: GIT_ENV });
  captureSync("git", ["-C", dir, "add", "-A"], { env: GIT_ENV });
  return dir;
}

/** @returns {{ io: { out: (text: string) => void, err: (text: string) => void }, out: string[], err: string[] }} */
function collector() {
  /** @type {string[]} */
  const out = [];
  /** @type {string[]} */
  const err = [];
  return {
    err,
    io: { err: (text) => err.push(text), out: (text) => out.push(text) },
    out,
  };
}

const PASSING_TEST =
  'import { a } from "./a.mjs";\nif (a !== 1) throw new Error("bad");\n';

await test("the floor is 99 percent", () => {
  assert.equal(FLOOR, EXPECTED_FLOOR);
});

await test("every tracked script is production or a test, and only declared tests are left to their own gate", () => {
  const owned = ownedFiles([
    "scripts/a.mjs",
    "scripts/b.cjs",
    "scripts/lib/c.js",
    "scripts/lib/d.ts",
    "scripts/lib/c.test.mjs",
    "scripts/check-package.test.mjs",
    "scripts/semgrep/rules.test.mjs",
    "scripts/README.md",
    "scripts/x.sh",
    "lib/e.mjs",
  ]);
  assert.deepEqual(owned.production, [
    "scripts/a.mjs",
    "scripts/b.cjs",
    "scripts/lib/c.js",
    "scripts/lib/d.ts",
  ]);
  assert.deepEqual(owned.tests, ["scripts/lib/c.test.mjs"]);
});

await test("an LCOV report reads the found and hit counts of each file", () => {
  const records = parseLcov(
    "SF:/repo/scripts/a.mjs\nFNF:2\nFNH:2\nLF:4\nLH:4\nBRF:2\nBRH:1\nend_of_record\nSF:/repo/b.mjs\nend_of_record\n",
  );
  assert.deepEqual(records.get("/repo/scripts/a.mjs"), {
    branches: { found: 2, hit: 1 },
    functions: { found: 2, hit: 2 },
    lines: { found: 4, hit: 4 },
  });
  assert.equal(records.size, RECORD_COUNT);
});

await test("a file exactly at the floor passes, and one hit short of it fails", () => {
  const whole = { found: 1, hit: 1 };
  const atFloor = {
    branches: { found: 100, hit: 99 },
    functions: { found: 0, hit: 0 },
    lines: { found: 1000, hit: 990 },
  };
  assert.deepEqual(
    evaluateCoverage(["scripts/a.mjs"], new Map([["scripts/a.mjs", atFloor]])),
    [],
  );
  const findings = evaluateCoverage(
    ["scripts/a.mjs"],
    new Map([
      [
        "scripts/a.mjs",
        {
          branches: { found: 1000, hit: 989 },
          functions: { found: 2, hit: 1 },
          lines: whole,
        },
      ],
    ]),
  );
  assert.equal(findings.length, FINDING_COUNT);
  assert.match(
    findings[0] ?? "",
    /scripts\/a\.mjs: branches 98\.9% is below 99%/u,
  );
  assert.match(findings[1] ?? "", /functions 50\.0% is below 99%/u);
});

await test("a file that the report does not hold is a finding", () => {
  assert.deepEqual(evaluateCoverage(["scripts/never.mjs"], new Map()), [
    "scripts/never.mjs: not in the coverage report (no test loaded it)",
  ]);
});

await test("a covered tree passes and prints one line per file", (context) => {
  const dir = repository(context, {
    "scripts/a.mjs": "export const a = 1;\n",
    "scripts/a.test.mjs": PASSING_TEST,
  });
  const run = collector();
  assert.equal(
    runScriptCoverage({ io: run.io, root: dir }),
    0,
    run.err.join(""),
  );
  assert.match(
    run.out.join(""),
    /scripts\/a\.mjs: lines 100\.0%, branches 100\.0%, functions 100\.0%/u,
  );
  assert.match(run.out.join(""), /1 production file\(s\) at or above 99%/u);
});

await test("a production file that no test loads fails the gate", (context) => {
  const dir = repository(context, {
    "scripts/a.mjs": "export const a = 1;\n",
    "scripts/a.test.mjs": PASSING_TEST,
    "scripts/b.mjs": "export const b = 2;\n",
  });
  const run = collector();
  assert.equal(runScriptCoverage({ io: run.io, root: dir }), 1);
  assert.ok(
    run.err.join("").includes("scripts/b.mjs: not in the coverage report"),
    run.err.join(""),
  );
});

await test("an uncovered branch fails the gate", (context) => {
  const dir = repository(context, {
    "scripts/c.mjs":
      "export function c(x) {\n  if (x) {\n    return 1;\n  }\n  return 2;\n}\n",
    "scripts/c.test.mjs":
      'import { c } from "./c.mjs";\nif (c(true) !== 1) throw new Error("bad");\n',
  });
  const run = collector();
  assert.equal(runScriptCoverage({ io: run.io, root: dir }), 1);
  assert.ok(run.err.join("").includes("scripts/c.mjs: "), run.err.join(""));
});

await test("a failing test run keeps its own status", (context) => {
  const dir = repository(context, {
    "scripts/a.mjs": "export const a = 1;\n",
    "scripts/a.test.mjs": PASSING_TEST,
  });
  const run = collector();
  assert.equal(
    runScriptCoverage({
      io: run.io,
      root: dir,
      run: (_command, args) => {
        const report = args
          .findLast((arg) => arg.startsWith(LCOV_FLAG))
          ?.slice(LCOV_FLAG.length);
        writeFileSync(String(report), "");
        return TESTS_STATUS;
      },
    }),
    TESTS_STATUS,
  );
});

await test("a run that writes no report fails", (context) => {
  const dir = repository(context, {
    "scripts/a.mjs": "export const a = 1;\n",
    "scripts/a.test.mjs": PASSING_TEST,
  });
  const run = collector();
  assert.equal(runScriptCoverage({ io: run.io, root: dir, run: () => 0 }), 1);
  assert.match(run.err.join(""), /no coverage report was written/u);
});

await test("a tree with no test or no production file is refused before any test runs", (context) => {
  /** @type {Record<string, string>[]} */
  const trees = [
    { "scripts/a.mjs": "export const a = 1;\n" },
    { "scripts/a.test.mjs": "" },
  ];
  for (const files of trees) {
    const run = collector();
    assert.equal(
      runScriptCoverage({
        io: run.io,
        root: repository(context, files),
        run: () => assert.fail("no test may run"),
      }),
      1,
    );
    assert.match(run.err.join(""), /needs at least one/u);
  }
});

await test("a failed file listing fails closed", (context) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "script-coverage-bare-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  writeFileSync(path.join(dir, ".git"), "gitdir: missing\n");
  const run = collector();
  assert.equal(runScriptCoverage({ io: run.io, root: dir }), 1);
  assert.match(run.err.join(""), /cannot list the tracked files/u);
});

await test("the entry runs the gate over its own checkout", (context) => {
  const dir = repository(context, {
    "scripts/a.mjs": "export const a = 1;\n",
    "scripts/a.test.mjs": PASSING_TEST,
  });
  const run = captureSync(
    process.execPath,
    [path.join(root, "scripts/check-script-coverage.mjs"), dir],
    { env: process.env },
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1 production file\(s\)/u);
});
