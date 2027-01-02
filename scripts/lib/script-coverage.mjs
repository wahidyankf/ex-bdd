// The script coverage gate: every tracked production script under scripts/ reaches the floor for its lines, branches,
// and functions under its tests, and none is missing from the report. The entry is scripts/check-script-coverage.mjs.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { captureSync, envWithout, inheritSync, stdio } from "./process.mjs";
import { makeScratch } from "./scratch.mjs";

export const FLOOR = 99;
const PERCENT = 100;
const LCOV_FIELDS = 2;
const EXIT_FAILED = 1;
const NESTED_RUN_VARIABLES = ["NODE_TEST_CONTEXT", "NODE_V8_COVERAGE"];
/** @type {readonly (keyof Measured)[]} */
const MEASURES = ["lines", "branches", "functions"];
const SCRIPT = /^scripts\/.+\.(?:[cm]?js|ts)$/u;
const TEST = /\.test\.(?:[cm]?js|ts)$/u;
// These test files measure no script, and each needs a toolchain its own gate provides, so that gate runs them: the
// package regression needs Elixir, and the Semgrep rule tests need the locked Python tooling.
const OWN_GATE_TESTS = new Set([
  "scripts/check-package.test.mjs",
  "scripts/semgrep/rules.test.mjs",
]);
/** @type {Readonly<Record<string, [keyof Measured, keyof Count]>>} */
const LCOV_COUNTS = {
  BRF: ["branches", "found"],
  BRH: ["branches", "hit"],
  FNF: ["functions", "found"],
  FNH: ["functions", "hit"],
  LF: ["lines", "found"],
  LH: ["lines", "hit"],
};

/**
 * @typedef {{ found: number, hit: number }} Count
 * @typedef {{ lines: Count, branches: Count, functions: Count }} Measured
 * @typedef {{ err: (text: string) => void, out: (text: string) => void }} Io
 * @typedef {(command: string, args: readonly string[], options: { cwd: string, env: NodeJS.ProcessEnv }) => number} Runner
 */

/**
 * The production scripts among the tracked files, and the test files the gate runs.
 * @param {readonly string[]} tracked
 * @returns {{ production: string[], tests: string[] }}
 */
export function ownedFiles(tracked) {
  const scripts = tracked.filter((name) => SCRIPT.test(name));
  return {
    production: scripts.filter((name) => !TEST.test(name)),
    tests: scripts.filter(
      (name) => TEST.test(name) && !OWN_GATE_TESTS.has(name),
    ),
  };
}

/** @returns {Measured} */
function emptyRecord() {
  return {
    branches: { found: 0, hit: 0 },
    functions: { found: 0, hit: 0 },
    lines: { found: 0, hit: 0 },
  };
}

/**
 * Reads an LCOV report into the found and hit counts of each file, keyed by the path the report names.
 * @param {string} text
 * @returns {Map<string, Measured>}
 */
export function parseLcov(text) {
  /** @type {Map<string, Measured>} */
  const records = new Map();
  let file = "";
  let current = emptyRecord();
  for (const line of text.split("\n")) {
    const [key = "", value = ""] = line.split(":", LCOV_FIELDS);
    if (key === "SF") {
      file = line.slice("SF:".length);
      current = emptyRecord();
    } else if (key === "end_of_record") {
      records.set(file, current);
    } else {
      const count = LCOV_COUNTS[key];
      if (count !== undefined) {
        current[count[0]][count[1]] = Number(value);
      }
    }
  }
  return records;
}

/**
 * One measure as a percentage, rounded down so that a figure below the floor never reads as the floor.
 * @param {Count} count
 * @returns {string}
 */
function percent({ found, hit }) {
  const tenths = 10;
  const value =
    found === 0
      ? PERCENT
      : Math.floor((PERCENT * tenths * hit) / found) / tenths;
  return `${value.toFixed(1)}%`;
}

/**
 * Judges each production file: it must appear in the report, and each measure must reach the floor. A count of nothing
 * is whole. The comparison is exact, so 98.9 percent fails and 99.0 percent passes.
 * @param {readonly string[]} production
 * @param {Map<string, Measured>} records
 * @returns {string[]}
 */
export function evaluateCoverage(production, records) {
  /** @type {string[]} */
  const findings = [];
  for (const name of production) {
    const record = records.get(name);
    if (record === undefined) {
      findings.push(`${name}: not in the coverage report (no test loaded it)`);
      continue;
    }
    for (const key of MEASURES) {
      const { found, hit } = record[key];
      if (hit * PERCENT < FLOOR * found) {
        findings.push(
          `${name}: ${key} ${percent(record[key])} is below ${FLOOR}%`,
        );
      }
    }
  }
  return findings;
}

/**
 * The records of an LCOV report, keyed by repository-relative names.
 * @param {string} root
 * @param {string} lcov
 * @returns {Map<string, Measured>}
 */
function readReport(root, lcov) {
  return new Map(
    [...parseLcov(readFileSync(lcov, "utf8"))].map(([reported, record]) => [
      path
        .relative(root, path.resolve(root, reported))
        .split(path.sep)
        .join("/"),
      record,
    ]),
  );
}

/**
 * Runs the tests with coverage, then prints each production file's figures and every finding.
 * @param {{ production: string[], tests: string[], root: string, scratch: string, run: Runner, io: Io }} plan
 * @returns {number}
 */
function measure({ production, tests, root, scratch, run, io }) {
  const lcov = path.join(scratch, "lcov.info");
  const status = run(
    process.execPath,
    [
      "--test",
      "--experimental-test-coverage",
      ...production.map((name) => `--test-coverage-include=${name}`),
      "--test-reporter=dot",
      "--test-reporter-destination=stdout",
      "--test-reporter=lcov",
      `--test-reporter-destination=${lcov}`,
      ...tests,
    ],
    // A run started inside another test run inherits its child markers, which silence the reports.
    { cwd: root, env: envWithout(process.env, NESTED_RUN_VARIABLES) },
  );
  if (!existsSync(lcov)) {
    io.err("script-coverage: no coverage report was written\n");
    return status === 0 ? EXIT_FAILED : status;
  }
  const records = readReport(root, lcov);
  for (const name of production) {
    const record = records.get(name);
    if (record !== undefined) {
      const figures = MEASURES.map(
        (key) => `${key} ${percent(record[key])}`,
      ).join(", ");
      io.out(`script-coverage: ${name}: ${figures}\n`);
    }
  }
  const findings = evaluateCoverage(production, records);
  for (const finding of findings) {
    io.err(`script-coverage: ${finding}\n`);
  }
  if (status !== 0) {
    return status;
  }
  if (findings.length > 0) {
    return EXIT_FAILED;
  }
  io.out(
    `script-coverage: ${production.length} production file(s) at or above ${FLOOR}% lines, branches, and functions\n`,
  );
  return 0;
}

/**
 * Runs the gate over one checkout.
 * @param {{ root: string, io?: Io, run?: Runner }} options
 * @returns {number}
 */
export function runScriptCoverage({ root, io = stdio, run = inheritSync }) {
  // A listing that fails must not read as an empty tree.
  const listing = captureSync("git", ["ls-files", "-z"], { cwd: root });
  if (listing.status !== 0) {
    io.err("script-coverage: cannot list the tracked files\n");
    return EXIT_FAILED;
  }
  const { production, tests } = ownedFiles(listing.stdout.split("\0"));
  if (production.length === 0 || tests.length === 0) {
    io.err(
      "script-coverage: the gate needs at least one test file and one production file\n",
    );
    return EXIT_FAILED;
  }
  const scratch = makeScratch("script-coverage.");
  try {
    return measure({
      io,
      production,
      root,
      run,
      scratch: scratch.dir,
      tests,
    });
  } finally {
    scratch.dispose();
  }
}
