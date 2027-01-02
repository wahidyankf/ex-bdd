// Term screening: every input is screened against every term, a prohibited path is named as a blocked path, and each
// finding is appended to the findings ledger.
import { appendFileSync } from "node:fs";
import {
  eachInTurn,
  run,
  scanError,
  SCAN_PREFIX,
} from "./public-safety-scan.mjs";
import { grepMatches } from "./public-safety-terms.mjs";
import { bytesOf, nulRecords } from "./public-safety-text.mjs";

const BLOCKED_PATH = "<blocked-path>";
const KIBIBYTE = 1024;
const ARGUMENT_KIBIBYTES = 64;
// The names one grep run takes stay well under the host's argument limit.
const ARGUMENT_BUDGET = ARGUMENT_KIBIBYTES * KIBIBYTE;
const GREP_ERROR = 2;
const DIGITS = /^[0-9]+$/u;

/**
 * An input the scan screens: its label is what a finding names, and its file is the path a program reads.
 * @typedef {{ label: string, file: string }} Input
 */

/**
 * Appends one finding to a ledger. A finding that cannot be recorded must not leave the verdict clean.
 * @param {string} ledger - the ledger's path
 * @param {string} detector
 * @param {string} shown - a byte string
 * @param {string | number} line
 */
export function appendFinding(ledger, detector, shown, line) {
  try {
    appendFileSync(
      ledger,
      bytesOf(`${SCAN_PREFIX} finding ${detector} ${shown}:${line}\n`),
    );
  } catch {
    scanError("cannot record a finding in the findings ledger");
  }
}

/**
 * The name a path is reported as: a path that holds a term is replaced by the blocked-path marker.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {readonly import("./public-safety-terms.mjs").Term[]} terms
 * @param {string} candidate - a byte string
 * @returns {Promise<string>}
 */
export async function screenPath(scope, terms, candidate) {
  const [term, ...rest] = terms;
  if (term === undefined) {
    return candidate;
  }
  const matched =
    term.kind === "literal"
      ? candidate.includes(term.value)
      : await grepMatches(scope, ["-qE", "-f", term.pattern], candidate);
  return matched ? BLOCKED_PATH : screenPath(scope, rest, candidate);
}

/**
 * Groups operating-system names into grep runs that stay under the argument budget.
 * @param {readonly string[]} files
 * @returns {string[][]}
 */
export function batchesOf(files) {
  /** @type {string[][]} */
  const batches = [];
  let size = ARGUMENT_BUDGET;
  for (const file of files) {
    const cost = Buffer.byteLength(file) + 1;
    if (size + cost > ARGUMENT_BUDGET) {
      batches.push([]);
      size = 0;
    }
    batches.at(-1)?.push(file);
    size += cost;
  }
  return batches;
}

/**
 * Runs grep over files. A grep error means a file was never screened, which refuses the scan.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {readonly string[]} args
 * @returns {Promise<string>} grep's output as a byte string
 */
async function grepFiles(scope, args) {
  const reply = await run(scope, "grep", args);
  if (reply.status >= GREP_ERROR) {
    scanError("term screening did not run");
  }
  return reply.stdout;
}

/**
 * Records the findings of one term in one matched input: one for each line, or line 0 for a binary match, which names
 * no line.
 * @param {{ scope: import("./public-safety-scan.mjs").Scope, terms: readonly import("./public-safety-terms.mjs").Term[], ledger: string, labels: Map<string, string> }} context
 * @param {import("./public-safety-terms.mjs").Term} term
 * @param {string} file - an operating-system name
 */
async function recordMatch(context, term, file) {
  const { scope, terms, ledger, labels } = context;
  // Every name grep reports is one the inputs named, so each has its label.
  const shown = await screenPath(scope, terms, String(labels.get(file)));
  const mode = term.kind === "regex" ? "-nE" : "-nF";
  const output = await grepFiles(scope, [mode, "-f", term.pattern, "--", file]);
  const lines = output
    .split("\n")
    .map((line) => line.split(":", 1).join(""))
    .filter((field) => DIGITS.test(field));
  for (const line of lines.length === 0 ? [0] : lines) {
    appendFinding(ledger, term.cls, shown, line);
  }
}

/**
 * Screens every input against every term. One grep run per term finds the inputs that match, and only those are read
 * again for their line numbers.
 * @param {{ scope: import("./public-safety-scan.mjs").Scope, terms: readonly import("./public-safety-terms.mjs").Term[], inputs: readonly Input[], ledger: string }} context
 */
export async function screenAllTerms({ scope, terms, inputs, ledger }) {
  const labels = new Map(inputs.map(({ file, label }) => [file, label]));
  const batches = batchesOf(inputs.map(({ file }) => file));
  await eachInTurn(terms, async (term) => {
    const mode = term.kind === "regex" ? "-lE" : "-lF";
    await eachInTurn(batches, async (batch) => {
      const output = await grepFiles(scope, [
        mode,
        "--null",
        "-f",
        term.pattern,
        "--",
        ...batch,
      ]);
      // Grep writes each name as the bytes it was given, which are UTF-8.
      await eachInTurn(nulRecords(output), async (record) => {
        const file = bytesOf(record).toString("utf8");
        await recordMatch({ labels, ledger, scope, terms }, term, file);
      });
    });
  });
}
