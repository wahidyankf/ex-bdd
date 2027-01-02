// Byte-level text helpers for the public-safety scan. Every byte of a file, a list, or a Git record is one character of
// a byte string (latin1), so comparisons and output keep the exact bytes.
import { scanError } from "./public-safety-scan.mjs";

const DECIMAL = 10;
const COMMIT_ID = /^[0-9a-fA-F]{7,64}$/u;
const LEADING_TABS = /^\t+/u;
const TRAILING_TABS = /\t+$/u;
const BINARY_NOTICE = "Binary files ";
const HUNK_HEADER = "@@ ";
const HUNK_START = /^@@ -[0-9,]+ \+/u;
const HUNK_FIELD_SEPARATOR = /[, ]/u;

/**
 * The byte string of a text as UTF-8 encodes it, for a value that arrives from the command line or the environment.
 * @param {string} text
 * @returns {string}
 */
export function utf8ByteString(text) {
  return Buffer.from(text, "utf8").toString("latin1");
}

/**
 * The bytes of a byte string.
 * @param {string} text
 * @returns {Buffer}
 */
export function bytesOf(text) {
  return Buffer.from(text, "latin1");
}

/**
 * The records of a NUL-delimited list. A last record without its NUL is a record too, and an empty one is none.
 * @param {string} text
 * @returns {string[]}
 */
export function nulRecords(text) {
  return text.split("\0").filter((record) => record !== "");
}

/**
 * Joins strings into the NUL-delimited form a list file holds.
 * @param {readonly string[]} items
 * @returns {Buffer}
 */
export function nulList(items) {
  return bytesOf(items.map((item) => `${item}\0`).join(""));
}

/**
 * Splits a line the way the shell's read builtin does with a tab as its only separator: leading tabs are dropped, a run
 * of tabs separates two fields, and the last field keeps the rest with its trailing tabs dropped.
 * @param {string} line
 * @param {number} count
 * @returns {string[]}
 */
export function readFields(line, count) {
  let rest = line.replace(LEADING_TABS, "");
  /** @type {string[]} */
  const fields = [];
  for (let index = 1; index < count; index += 1) {
    const tab = rest.indexOf("\t");
    if (tab === -1) {
      fields.push(rest);
      rest = "";
    } else {
      fields.push(rest.slice(0, tab));
      rest = rest.slice(tab).replace(LEADING_TABS, "");
    }
  }
  fields.push(rest.replace(TRAILING_TABS, ""));
  return fields;
}

/**
 * Tells whether a text is a commit ID: seven to sixty-four hexadecimal digits.
 * @param {string} text
 * @returns {boolean}
 */
export function isCommitId(text) {
  return COMMIT_ID.test(text);
}

/**
 * Reads one file's zero-context diff and returns the lines it adds, each at the line number it occupies after the
 * change, with blank lines between, so a finding names a real location. A binary change has no text to read. A hunk with
 * no start line refuses the scan, since its lines could not be placed.
 * @param {string} diff
 * @returns {{ binary: boolean, text: string }}
 */
export function addedLines(diff) {
  /** @type {Map<number, string>} */
  const added = new Map();
  let line = 0;
  let last = 0;
  let inHunk = false;
  for (const record of diff.split("\n")) {
    if (record.startsWith(BINARY_NOTICE)) {
      return { binary: true, text: "" };
    }
    if (record.startsWith(HUNK_HEADER)) {
      const [field = ""] = record
        .replace(HUNK_START, "")
        .split(HUNK_FIELD_SEPARATOR);
      line = Number.parseInt(field, DECIMAL);
      if (Number.isNaN(line)) {
        scanError("a diff hunk has no line number");
      }
      inHunk = true;
    } else if (inHunk && record.startsWith("+")) {
      added.set(line, record.slice(1));
      last = Math.max(last, line);
      line += 1;
    }
  }
  let text = "";
  for (let index = 1; index <= last; index += 1) {
    text += `${added.get(index) ?? ""}\n`;
  }
  return { binary: false, text };
}
