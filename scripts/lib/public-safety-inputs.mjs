// The leaf's inputs: the command-line arguments, the text and name lists it stages, and the hard links or copies that
// give the scanner one directory of every input.
import {
  accessSync,
  constants,
  copyFileSync,
  linkSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { scanError, utf8NameOf } from "./public-safety-scan.mjs";
import { bytesOf, nulRecords, utf8ByteString } from "./public-safety-text.mjs";

// The surfaces the leaf accepts. A surface outside this set is refused rather than silently scanned.
const SURFACES = new Set([
  "baseline",
  "diff",
  "commit",
  "ref",
  "pull-request",
  "release",
  "logs",
]);
const FLAG_PAIR = 2;

/**
 * One argument of the leaf. A caller inside the gate passes a text it read from Git as bytes.
 * @typedef {string | Buffer} Argument
 */

/**
 * The state of one argument pass.
 * @typedef {{
 *   cwd: string,
 *   inputs: import("./public-safety-screen.mjs").Input[],
 *   namesCount: number,
 *   surface: string,
 *   termsFile: string,
 *   textCount: number,
 *   work: string,
 * }} Pass
 */

/**
 * A path as the shell reads it from the scan's directory. It is not normalised, so the operating system follows links.
 * @param {string} cwd
 * @param {string} file
 * @returns {string}
 */
function at(cwd, file) {
  return path.isAbsolute(file) ? file : `${cwd}/${file}`;
}

/**
 * Refuses unless a named file can be read.
 * @param {string} cwd
 * @param {string} file
 * @param {string} refusal
 */
function requireReadable(cwd, file, refusal) {
  try {
    accessSync(file === "" ? file : at(cwd, file), constants.R_OK);
  } catch {
    scanError(refusal);
  }
}

/**
 * Adds an input that is staged under the work directory and labelled by the surface named so far.
 * @param {Pass} pass
 * @param {string} name - the staged file's name
 * @param {Buffer} bytes
 */
function addStaged(pass, name, bytes) {
  const file = path.join(pass.work, name);
  writeFileSync(file, bytes);
  const surface = pass.surface === "" ? "input" : pass.surface;
  pass.inputs.push({ file, label: utf8ByteString(`<${surface}-${name}>`) });
}

/**
 * Stages a text argument as a file, with a newline after it.
 * @param {Pass} pass
 * @param {Argument} value
 */
function addText(pass, value) {
  pass.textCount += 1;
  addStaged(
    pass,
    `text-${pass.textCount}`,
    Buffer.concat([Buffer.from(value), Buffer.from("\n")]),
  );
}

/**
 * Adds a file the scan reads in place.
 * @param {Pass} pass
 * @param {Argument} value
 */
function addFile(pass, value) {
  const file = String(value);
  requireReadable(pass.cwd, file, "input file is not readable");
  pass.inputs.push({ file, label: utf8ByteString(file) });
}

/**
 * Adds one listed file. A name that is not UTF-8 cannot be given to a program, so its bytes are copied under a plain
 * name and screened there, and the input keeps the bytes as its label.
 * @param {Pass} pass
 * @param {string} entry - a byte string
 * @param {number} ordinal
 */
function addListed(pass, entry, ordinal) {
  const name = utf8NameOf(entry);
  if (name !== null) {
    requireReadable(pass.cwd, name, "input file is not readable");
    pass.inputs.push({ file: name, label: entry });
    return;
  }
  const copy = path.join(pass.work, `bytes-${ordinal}`);
  try {
    copyFileSync(
      Buffer.concat([Buffer.from(`${pass.cwd}/`), bytesOf(entry)]),
      copy,
    );
  } catch {
    scanError("input file is not readable");
  }
  pass.inputs.push({ file: copy, label: entry });
}

/**
 * The bytes of a list, as a byte string.
 * @param {Pass} pass
 * @param {Argument} value - the list's path
 * @param {string} refusal
 * @returns {string}
 */
function readList(pass, value, refusal) {
  const file = String(value);
  requireReadable(pass.cwd, file, refusal);
  try {
    return readFileSync(at(pass.cwd, file), "latin1");
  } catch {
    return scanError(refusal);
  }
}

/**
 * Adds every entry of a NUL-delimited list of files.
 * @param {Pass} pass
 * @param {Argument} value
 */
function addFileList(pass, value) {
  const entries = nulRecords(
    readList(pass, value, "input list is not readable"),
  );
  for (const [ordinal, entry] of entries.entries()) {
    addListed(pass, entry, ordinal);
  }
}

/**
 * Stages a names list as one text input holding one name per line. An empty list is no input.
 * @param {Pass} pass
 * @param {Argument} value
 */
function addNamesList(pass, value) {
  const names = readList(pass, value, "names list is not readable");
  pass.namesCount += 1;
  if (names !== "") {
    addStaged(
      pass,
      `names-${pass.namesCount}`,
      bytesOf(names.replaceAll("\0", "\n")),
    );
  }
}

/** @type {Readonly<Record<string, (pass: Pass, value: Argument) => void>>} */
const FLAGS = {
  "--file": addFile,
  "--file-list": addFileList,
  "--names-list": addNamesList,
  "--surface": (pass, value) => {
    pass.surface = String(value);
  },
  "--terms": (pass, value) => {
    pass.termsFile = String(value);
  },
  "--text": addText,
};

/**
 * Parses the leaf's arguments in order. Each flag takes one value. Every refusal here is a scan error.
 * @param {readonly Argument[]} argv
 * @param {{ cwd: string, work: string, defaultTerms: string }} context
 * @returns {{ surface: string, termsFile: string, inputs: import("./public-safety-screen.mjs").Input[] }}
 */
export function parseArguments(argv, { cwd, work, defaultTerms }) {
  /** @type {Pass} */
  const pass = {
    cwd,
    inputs: [],
    namesCount: 0,
    surface: "",
    termsFile: defaultTerms,
    textCount: 0,
    work,
  };
  for (let index = 0; index < argv.length; index += FLAG_PAIR) {
    const flag = String(argv[index]);
    const apply = Object.hasOwn(FLAGS, flag) ? FLAGS[flag] : undefined;
    if (apply === undefined) {
      scanError("unrecognized argument");
    }
    const value = argv[index + 1];
    if (value === undefined) {
      scanError(`${flag} needs a value`);
    }
    apply(pass, value);
  }
  if (pass.surface === "") {
    scanError("--surface is required");
  }
  if (!SURFACES.has(pass.surface)) {
    scanError("unsupported surface");
  }
  if (pass.inputs.length === 0) {
    scanError("no outbound input was given");
  }
  return pass;
}

/**
 * Hard-links each input into one directory the scanner reads, or copies it where a link cannot be made. The names there
 * carry no private material.
 * @param {string} work - the scan's private working directory
 * @param {string} cwd
 * @param {readonly import("./public-safety-screen.mjs").Input[]} inputs
 * @returns {string} the directory
 */
export function stageInputs(work, cwd, inputs) {
  const dir = path.join(work, "inputs");
  mkdirSync(dir);
  for (const [index, { file }] of inputs.entries()) {
    const source = at(cwd, file);
    const staged = path.join(dir, `input-${index}`);
    try {
      linkSync(source, staged);
    } catch {
      try {
        copyFileSync(source, staged);
      } catch {
        scanError("cannot stage an outbound input for scanning");
      }
    }
  }
  return dir;
}
