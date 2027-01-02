// The term set: the shapes and literals the scan screens for. It is validated before it is trusted, and every failure
// is a scan error.
import {
  accessSync,
  constants,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { eachInTurn, run, scanError } from "./public-safety-scan.mjs";
import { bytesOf, readFields } from "./public-safety-text.mjs";

const TERM_CLASSES = new Set([
  "maintainer-path",
  "internal-address",
  "internal-hostname",
]);
const TERM_KINDS = new Set(["literal", "regex"]);

// A term set that carries a credential publishes it to anyone who reads the file, so such a term is malformed.
const CREDENTIAL_SHAPES = [
  {
    flags: "-qE",
    pattern:
      "(ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|xox[baprs]-|AKIA|ASIA|AIza|glpat-|dop_v1_|-----BEGIN)",
    reason: "value carries a known credential prefix",
  },
  {
    flags: "-qiE",
    pattern: String.raw`\b(pass(word)?|secret|token|api[_-]?key|private[_-]?key|credential)[[:space:]]*[:=]`,
    reason: "value looks like a credential assignment",
  },
  {
    flags: "-qE",
    pattern: "^[a-zA-Z][a-zA-Z0-9+.-]*://[^[:space:]/@]+:[^[:space:]/@]+@",
    reason: "value looks like a connection string",
  },
];
const OPAQUE_RUN = /[A-Za-z0-9+/=_-]{32,}/gu;
const HIGH_ENTROPY_BITS = 3.5;
const BLANK_LINE = /^[ \t\v\f\r]*$/u;
const COMMENT_LINE = /^[ \t\v\f\r]*#/u;
const TERM_FIELDS = 4;
const GREP_MATCH = 0;
const GREP_NO_MATCH = 1;

/**
 * A validated term. `pattern` is the file that holds the value as grep's pattern list.
 * @typedef {{ cls: string, kind: "literal" | "regex", pattern: string, value: string }} Term
 */

/**
 * Tells whether a grep run over the input matched. Status 1 is no match; any other failure refuses the scan, because a
 * value that was never screened must not read as clean.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {readonly string[]} args
 * @param {string} input - a byte string
 * @returns {Promise<boolean>}
 */
export async function grepMatches(scope, args, input) {
  const { status } = await run(scope, "grep", args, { input });
  if (status !== GREP_MATCH && status !== GREP_NO_MATCH) {
    scanError("term screening did not run");
  }
  return status === GREP_MATCH;
}

/**
 * Tells whether a value holds a long opaque run with enough Shannon entropy to look like a secret.
 * @param {string} value
 * @returns {boolean}
 */
export function hasHighEntropyRun(value) {
  return [...value.matchAll(OPAQUE_RUN)].some(([text]) => {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const character of text) {
      counts.set(character, (counts.get(character) ?? 0) + 1);
    }
    let bits = 0;
    for (const count of counts.values()) {
      const probability = count / text.length;
      bits -= probability * Math.log2(probability);
    }
    return bits >= HIGH_ENTROPY_BITS;
  });
}

/**
 * Refuses a term value that looks like a credential. The refusal names the line, never the value.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} value
 * @param {string} where - the start of the refusal
 */
async function rejectCredentialShaped(scope, value, where) {
  await eachInTurn(CREDENTIAL_SHAPES, async ({ flags, pattern, reason }) => {
    if (await grepMatches(scope, [flags, pattern], value)) {
      scanError(`${where}: ${reason}`);
    }
  });
  if (hasHighEntropyRun(value)) {
    scanError(`${where}: value contains a high-entropy opaque run`);
  }
}

/**
 * Checks one term line and returns the term it declares.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} raw
 * @param {{ where: string, pattern: string }} line - the start of a refusal, and the file for the term's value
 * @returns {Promise<Term>}
 */
async function termOf(scope, raw, { where, pattern }) {
  if (raw.includes("\0")) {
    scanError(`${where}: value carries a NUL byte`);
  }
  const [cls = "", kind = "", value = "", extra = ""] = readFields(
    raw,
    TERM_FIELDS,
  );
  if (extra !== "") {
    scanError(`${where}: more than three fields`);
  }
  if (cls === "" || kind === "" || value === "") {
    scanError(`${where}: three tab-separated fields are required`);
  }
  if (!TERM_CLASSES.has(cls)) {
    scanError(`${where}: unknown class`);
  }
  if (!TERM_KINDS.has(kind)) {
    scanError(`${where}: unknown kind`);
  }
  writeFileSync(pattern, bytesOf(`${value}\n`));
  if (kind === "regex") {
    const compiled = await run(scope, "grep", ["-E", "-f", pattern]);
    if (compiled.status > GREP_NO_MATCH) {
      scanError(`${where}: value is not a usable regular expression`);
    }
  }
  await rejectCredentialShaped(scope, value, where);
  return { cls, kind: kind === "regex" ? "regex" : "literal", pattern, value };
}

/**
 * The bytes of the term set, as a byte string. A set that is absent or cannot be read refuses the scan.
 * @param {string} file
 * @returns {string}
 */
function readTermSet(file) {
  if (!existsSync(file)) {
    scanError("term set is absent: publication is ineligible");
  }
  try {
    accessSync(file, constants.R_OK);
    return readFileSync(file, "latin1");
  } catch {
    return scanError("term set is unreadable: publication is ineligible");
  }
}

/**
 * Reads and validates the term set. Every line is checked in order, and the first fault refuses the scan.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} termsFile - the term set's path, resolved against the scope's directory when it is relative
 * @param {string} work - the scan's private working directory
 * @returns {Promise<Term[]>}
 */
export async function loadTerms(scope, termsFile, work) {
  const file = termsFile === "" ? "" : path.resolve(scope.cwd, termsFile);
  const lines = readTermSet(file).split("\n");
  /** @type {Term[]} */
  const terms = [];
  await eachInTurn([...lines.entries()], async ([index, raw]) => {
    if (BLANK_LINE.test(raw) || COMMENT_LINE.test(raw)) {
      return;
    }
    terms.push(
      await termOf(scope, raw, {
        pattern: path.join(work, `term-${terms.length + 1}.pattern`),
        where: `malformed term set at line ${index + 1}`,
      }),
    );
  });
  if (terms.length === 0) {
    scanError(
      "term set is empty: an empty set cannot be distinguished from having no private terms, so publication is ineligible",
    );
  }
  return terms;
}
