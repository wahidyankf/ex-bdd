// The leaf: screens the given inputs against the term set and the credential scan, and gives one verdict. Exit 0 is
// clean, 1 is blocked, and 2 is a scan error. Nothing it prints holds a matched value.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryParent } from "./scratch.mjs";
import { credentialScan, runCanary } from "./public-safety-credential.mjs";
import { parseArguments, stageInputs } from "./public-safety-inputs.mjs";
import {
  EXIT_SCAN_ERROR,
  guarded,
  newScope,
  refuse,
  run,
  SCAN_PREFIX,
  withInterruptWatch,
} from "./public-safety-scan.mjs";
import { bootstrapScanner } from "./public-safety-scanner.mjs";
import { screenAllTerms } from "./public-safety-screen.mjs";
import { loadTerms } from "./public-safety-terms.mjs";

const EXIT_BLOCKED = 1;

/**
 * Sorts the ledger, counts its findings, and prints the verdict. An unsorted ledger still counts.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} ledger - the ledger's path
 * @param {string} surface
 * @returns {Promise<number>}
 */
async function verdict(scope, ledger, surface) {
  const sorted = await run(scope, "sort", ["-u", ledger]);
  const text =
    sorted.status === 0 ? sorted.stdout : readFileSync(ledger, "latin1");
  const findings = text.split("\n").length - 1;
  if (findings > 0) {
    scope.sinks.out(text);
    scope.sinks.err(
      `${SCAN_PREFIX} ${surface}: blocked, ${findings} finding(s); publication must not proceed\n`,
    );
    return EXIT_BLOCKED;
  }
  scope.sinks.out(`${SCAN_PREFIX} ${surface}: clean\n`);
  return 0;
}

/**
 * The stages of one run, in order: arguments, term set, scanner, canary, term screen, credential scan, verdict.
 * @param {{ scope: import("./public-safety-scan.mjs").Scope, work: string, stage: import("./public-safety-scanner.mjs").Stage }} context
 * @param {readonly import("./public-safety-inputs.mjs").Argument[]} argv
 * @param {string} defaultTerms
 * @returns {Promise<number>}
 */
async function screen({ scope, work, stage }, argv, defaultTerms) {
  const ledger = path.join(work, "findings.txt");
  writeFileSync(ledger, "");
  const { surface, termsFile, inputs } = parseArguments(argv, {
    cwd: scope.cwd,
    defaultTerms,
    work,
  });
  const terms = await loadTerms(scope, termsFile, work);
  const scanner = await bootstrapScanner(scope, work, stage);
  const scan = { inputs, ledger, scanner, scope, terms };
  await runCanary(scan, work);
  await screenAllTerms(scan);
  await credentialScan(scan, stageInputs(work, scope.cwd, inputs));
  return verdict(scope, ledger, surface);
}

/**
 * Runs one leaf screen. The working directory, outside the checkout, is removed however the run ends, and so is a
 * scanner's staging directory.
 * @param {readonly import("./public-safety-inputs.mjs").Argument[]} argv
 * @param {{ defaultTerms: string, scope: import("./public-safety-scan.mjs").Scope }} options
 * @returns {Promise<number>}
 */
export async function runPreflight(argv, { defaultTerms, scope }) {
  let work;
  try {
    work = mkdtempSync(path.join(temporaryParent(scope.env), "public-safety."));
  } catch {
    refuse(scope, "cannot create a working directory");
    return EXIT_SCAN_ERROR;
  }
  /** @type {import("./public-safety-scanner.mjs").Stage} */
  const stage = { dir: undefined };
  try {
    return await guarded(scope, () =>
      screen({ scope, stage, work }, argv, defaultTerms),
    );
  } finally {
    rmSync(work, { force: true, recursive: true });
    if (stage.dir !== undefined) {
      rmSync(stage.dir, { force: true, recursive: true });
    }
  }
}

/**
 * The command-line run, which watches for an interrupt.
 * @param {{ argv: readonly string[], cwd: string, defaultTerms: string, env: NodeJS.ProcessEnv }} input
 * @returns {Promise<number>}
 */
export function runPreflightCli({ argv, cwd, defaultTerms, env }) {
  const scope = newScope({ cwd, env });
  return withInterruptWatch(scope, () =>
    runPreflight(argv, { defaultTerms, scope }),
  );
}
