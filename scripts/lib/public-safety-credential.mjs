// The credential scan and its canary. The scanner's raw output is held in memory, read by jq, and never written; only
// three fields survive. The canary proves detection and non-disclosure before any real input is read.
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { eachInTurn, run, scanError } from "./public-safety-scan.mjs";
import { appendFinding, screenPath } from "./public-safety-screen.mjs";
import { readFields } from "./public-safety-text.mjs";

const FINDINGS_STATUS = 183;
const RECORD_FIELDS = 3;
const INPUT_NAME = /^input-(?<index>[0-9]+)$/u;
const SCANNER_FLAGS = [
  "--json",
  "--no-verification",
  "--no-update",
  "--fail",
  "--fail-on-scan-errors",
];
const JQ_ARGS = [
  "-r",
  "-c",
  'select(type == "object" and has("DetectorName")) | [ .DetectorName, (.SourceMetadata.Data.Filesystem.file // "<unknown>"), (.SourceMetadata.Data.Filesystem.line // 0) ] | @tsv',
];
// A locally fabricated, unissued token. The fragments keep the whole marker out of committed sources.
const CANARY_FRAGMENTS = ["7mQ2vN9rA", "5xK8bT3wC", "6dR1zH4pF", "0sJ7uL2eV"];

/**
 * What a credential scan needs: the scope, the scanner, the term set, the inputs in staging order, and the ledger.
 * @typedef {{
 *   inputs: readonly import("./public-safety-screen.mjs").Input[],
 *   ledger: string,
 *   scanner: string,
 *   scope: import("./public-safety-scan.mjs").Scope,
 *   terms: readonly import("./public-safety-terms.mjs").Term[],
 * }} Scan
 */

/**
 * The label a scanner-reported file carries. The scanner reads a staged copy named input-N, which takes the label of
 * input N; any other name stands for itself. No directory is compared, because the scanner normalises the path.
 * @param {string} reported - the byte string the scanner reported
 * @param {readonly import("./public-safety-screen.mjs").Input[]} inputs
 * @returns {string}
 */
function inputLabel(reported, inputs) {
  const name = reported.slice(reported.lastIndexOf("/") + 1);
  const index = INPUT_NAME.exec(name)?.groups?.index;
  return (
    (index === undefined ? undefined : inputs[Number(index)])?.label ?? name
  );
}

/**
 * Scans a directory and records one finding for each credential reported. The scanner's status and jq's decide
 * together: a clean run and a finding run are the only ones accepted.
 * @param {Scan} scan
 * @param {string} dir
 */
export async function credentialScan(
  { scope, scanner, terms, inputs, ledger },
  dir,
) {
  const scanned = await run(scope, scanner, [
    "filesystem",
    dir,
    ...SCANNER_FLAGS,
  ]);
  const parsed = await run(scope, "jq", JQ_ARGS, { input: scanned.stdout });
  if (parsed.stderr !== "") {
    scanError("scanner output did not match the expected record shape");
  }
  const status = parsed.status === 0 ? scanned.status : parsed.status;
  if (status !== 0 && status !== FINDINGS_STATUS) {
    scanError("the credential scan did not complete");
  }
  await eachInTurn(parsed.stdout.split("\n"), async (line) => {
    const [detector = "", reported = "", count = ""] = readFields(
      line,
      RECORD_FIELDS,
    );
    if (detector === "") {
      return;
    }
    const shown = await screenPath(scope, terms, inputLabel(reported, inputs));
    appendFinding(ledger, detector, shown, count === "" ? 0 : count);
  });
}

/**
 * Proves the scanner detects a fabricated credential shape and does not disclose it. The canary keeps its own directory
 * and ledger, so the proof never becomes a finding. Each failure refuses before any real input is read.
 * @param {Scan} scan
 * @param {string} work - the scan's private working directory
 */
export async function runCanary(scan, work) {
  const dir = mkdtempSync(path.join(work, "canary."));
  const input = path.join(dir, "input");
  const ledger = path.join(dir, "findings.txt");
  const payload = CANARY_FRAGMENTS.join("");
  const value = `ghp_${payload}`;
  try {
    mkdirSync(input);
    writeFileSync(path.join(input, "canary.txt"), `${value}\n`);
    writeFileSync(ledger, "");
    try {
      await credentialScan({ ...scan, ledger }, input);
    } catch (error) {
      // An interrupt keeps its own refusal; any other failure means the scanner cannot be trusted.
      if (scan.scope.interrupt.seen) {
        throw error;
      }
      scanError(
        "the canary scan could not complete: the scanner cannot be trusted",
      );
    }
    const captured = readFileSync(ledger, "latin1");
    if (captured.includes(value) || captured.includes(payload)) {
      scanError(
        "the canary value reached the output: the sanitizer cannot be trusted",
      );
    }
    if (captured === "") {
      scanError(
        "the canary produced no detection: the scanner cannot be trusted",
      );
    }
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
}
