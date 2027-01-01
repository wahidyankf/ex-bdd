// The exemption-proof gate: every scenario that is exempt from a test level names the test that proves it instead. A
// comment line directly above each "@<level>-exempt" tag reads
//   # Exemption(<level>): <reason>; alternative-proof: <test file>::<test name>
// The named file must be a tracked test file that declares that test. Every e2e reason must be a row of the reason
// table. The check fails closed when it cannot list or read its input.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const EXIT_FINDINGS = 1;
const REASON_TABLE = "specs/e2e-exemption-reasons.tsv";
const TABLE_LEVEL = "e2e";
const ROW_FIELDS = 2;

const FEATURE_FILE = /^specs\/.*\.feature(?:\.md)?$/u;
const TEST_FILE = /^test\/.*_test\.exs$/u;
// A tag line of a feature file, or of a Markdown feature, where each tag is inline code.
const TAG_LINE = /^\s*`?@/u;
const TAG = /@[^\s`]+/gu;
const EXEMPT_TAG = /^@(?<level>.+)-exempt$/u;
const COMMENT_START = /^\s*#\s*Exemption\(/u;
const COMMENT =
  /^\s*# Exemption\((?<level>[^)]+)\): (?<reason>\S.*?); alternative-proof: (?<target>.*\S)\s*$/u;
const HEREDOC_OPEN = /(?:"""|''')\s*$/u;
const HEREDOC_CLOSE = /^\s*(?:"""|''')/u;
const DECLARED_TEST = /^\s*test\s+"(?<name>(?:[^"\\]|\\.)*)"/u;
const ESCAPE = /\\(?<character>.)/gu;

/**
 * @typedef {{ out: (text: string) => void, err: (text: string) => void }} Io
 * @typedef {{ level: string, reason: string, target: string, at: string }} Exemption
 * @typedef {{ exemptions: Exemption[], findings: string[] }} Scan
 */

/** @type {Io} */
const DEFAULT_IO = {
  err: (text) => process.stderr.write(text),
  out: (text) => process.stdout.write(text),
};

/**
 * @param {string} root
 * @param {string} name
 * @returns {string | null} The text, or null when the file cannot be read.
 */
function readText(root, name) {
  try {
    return readFileSync(path.join(root, name), "utf8");
  } catch {
    return null;
  }
}

/**
 * The tracked files, or null when Git cannot list them.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[] | null}
 */
function trackedFiles(root, env) {
  const listing = spawnSync("git", ["-C", root, "ls-files", "-z"], {
    encoding: "utf8",
    env,
  });
  if (listing.status !== 0) {
    return null;
  }
  return listing.stdout.split("\0").filter((name) => name !== "");
}

/**
 * The levels a line exempts through its tags.
 * @param {string} line
 * @returns {string[]}
 */
function exemptLevels(line) {
  if (!TAG_LINE.test(line)) {
    return [];
  }
  return (line.match(TAG) ?? []).flatMap((tag) => {
    const level = EXEMPT_TAG.exec(tag)?.groups?.level;
    return level === undefined ? [] : [level];
  });
}

/**
 * Pairs the comment lines of one feature file with the tags directly below them, one to one.
 * @param {string} name
 * @param {string} text
 * @returns {Scan}
 */
function scanFeature(name, text) {
  /** @type {Scan} */
  const scan = { exemptions: [], findings: [] };
  /** @type {Exemption[]} */
  let waiting = [];
  const unpaired = () => {
    for (const { at, level } of waiting) {
      scan.findings.push(
        `${at}: Exemption(${level}) line has no @${level}-exempt tag directly below`,
      );
    }
    waiting = [];
  };
  for (const [index, line] of text.split("\n").entries()) {
    const at = `${name}:${index + 1}`;
    if (COMMENT_START.test(line)) {
      const groups = COMMENT.exec(line)?.groups;
      if (groups === undefined) {
        scan.findings.push(`${at}: malformed exemption line`);
        continue;
      }
      const { level = "", reason = "", target = "" } = groups;
      waiting.push({ at, level, reason, target });
      continue;
    }
    for (const level of exemptLevels(line)) {
      const found = waiting.findLastIndex((entry) => entry.level === level);
      if (found === -1) {
        scan.findings.push(
          `${at}: @${level}-exempt has no "# Exemption(${level}):" line directly above`,
        );
        continue;
      }
      scan.exemptions.push(...waiting.splice(found, 1));
    }
    unpaired();
  }
  unpaired();
  return scan;
}

/**
 * The names of the tests a test file declares. A heredoc or a comment declares none.
 * @param {string} text
 * @returns {Set<string>}
 */
function declaredTests(text) {
  /** @type {Set<string>} */
  const names = new Set();
  let inHeredoc = false;
  for (const line of text.split("\n")) {
    if (inHeredoc) {
      inHeredoc = !HEREDOC_CLOSE.test(line);
      continue;
    }
    const name = DECLARED_TEST.exec(line)?.groups?.name;
    if (name !== undefined) {
      names.add(name.replaceAll(ESCAPE, "$<character>"));
    }
    inHeredoc = HEREDOC_OPEN.test(line);
  }
  return names;
}

/**
 * Why an exemption's alternative proof does not hold, or null when it does.
 * @param {string} root
 * @param {Set<string>} tracked
 * @param {Exemption} exemption
 * @returns {string | null}
 */
function proofFinding(root, tracked, { at, target }) {
  const separator = target.indexOf("::");
  if (separator === -1) {
    return `${at}: alternative-proof "${target}" names no test; write <test file>::<test name>`;
  }
  const file = target.slice(0, separator);
  const name = target.slice(separator + "::".length);
  if (!TEST_FILE.test(file) || !tracked.has(file)) {
    return `${at}: ${file} is not a tracked test file under test/`;
  }
  const text = readText(root, file);
  if (text === null) {
    return `${at}: cannot read ${file}`;
  }
  if (!declaredTests(text).has(name)) {
    return `${at}: ${file} declares no test "${name}"`;
  }
  return null;
}

/**
 * The reasons of the table, each with its line number, and the rows that are not a reason, a tab, and a verdict.
 * @param {string} text
 * @returns {{ reasons: Map<string, number>, findings: string[] }}
 */
function readTable(text) {
  /** @type {Map<string, number>} */
  const reasons = new Map();
  /** @type {string[]} */
  const findings = [];
  for (const [index, line] of text.split("\n").entries()) {
    if (line === "") {
      continue;
    }
    const at = `${REASON_TABLE}:${index + 1}`;
    const fields = line.split("\t");
    const [reason = ""] = fields;
    if (fields.length !== ROW_FIELDS || fields.some((field) => !field.trim())) {
      findings.push(`${at}: malformed row; write the reason, a tab, a verdict`);
    } else if (reasons.has(reason)) {
      findings.push(`${at}: repeated reason "${reason}"`);
    } else {
      reasons.set(reason, index + 1);
    }
  }
  return { findings, reasons };
}

/**
 * Compares the e2e reasons the scenarios give with the rows of the reason table.
 * @param {string} root
 * @param {Exemption[]} exemptions
 * @returns {string[]}
 */
function tableFindings(root, exemptions) {
  const text = readText(root, REASON_TABLE);
  if (text === null) {
    return [`cannot read ${REASON_TABLE}`];
  }
  const { findings, reasons } = readTable(text);
  const used = new Set(
    exemptions
      .filter(({ level }) => level === TABLE_LEVEL)
      .map(({ reason }) => reason),
  );
  for (const reason of used) {
    if (!reasons.has(reason)) {
      findings.push(
        `${TABLE_LEVEL} reason "${reason}" has no row in ${REASON_TABLE}`,
      );
    }
  }
  for (const [reason, line] of reasons) {
    if (!used.has(reason)) {
      findings.push(
        `${REASON_TABLE}:${line}: no scenario uses the reason "${reason}"`,
      );
    }
  }
  return findings;
}

/**
 * @param {number} count
 * @param {string} noun
 * @returns {string}
 */
function counted(count, noun) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * Prints each finding and returns the failing status.
 * @param {Io} io
 * @param {string[]} findings
 * @returns {number}
 */
function report(io, findings) {
  for (const finding of findings) {
    io.err(`check-exemption-proofs: ${finding}\n`);
  }
  return EXIT_FINDINGS;
}

/**
 * Checks every exemption of the tracked feature files.
 * @param {{ root: string, env?: NodeJS.ProcessEnv, io?: Io }} options
 * @returns {number}
 */
export function runExemptionProofs({
  root,
  env = process.env,
  io = DEFAULT_IO,
}) {
  const files = trackedFiles(root, env);
  if (files === null) {
    return report(io, ["cannot list the tracked files"]);
  }
  const features = files.filter((name) => FEATURE_FILE.test(name));
  if (features.length === 0) {
    return report(io, ["no tracked feature file under specs/"]);
  }

  /** @type {Exemption[]} */
  const exemptions = [];
  /** @type {string[]} */
  const findings = [];
  for (const name of features) {
    const text = readText(root, name);
    if (text === null) {
      findings.push(`cannot read ${name}`);
      continue;
    }
    const scan = scanFeature(name, text);
    exemptions.push(...scan.exemptions);
    findings.push(...scan.findings);
  }

  const tracked = new Set(files);
  for (const exemption of exemptions) {
    const finding = proofFinding(root, tracked, exemption);
    if (finding !== null) {
      findings.push(finding);
    }
  }
  findings.push(...tableFindings(root, exemptions));

  if (findings.length > 0) {
    report(io, findings);
    io.err(`check-exemption-proofs: ${counted(findings.length, "finding")}\n`);
    return EXIT_FINDINGS;
  }
  io.out(
    `check-exemption-proofs: ${counted(exemptions.length, "exemption")} in ${counted(features.length, "feature file")} name a test that exists\n`,
  );
  return 0;
}
