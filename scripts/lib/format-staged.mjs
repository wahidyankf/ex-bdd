// Formats only the paths the gate selected from the index or an immutable review range.
import { lstatSync } from "node:fs";
import { inheritSync } from "./process.mjs";

const ELIXIR_EXTENSIONS = [".ex", ".exs"];
const OXFMT_EXTENSIONS = [
  ".md",
  ".json",
  ".jsonc",
  ".yml",
  ".yaml",
  ".js",
  ".mjs",
  ".cjs",
  ".ts",
];

/**
 * Whether a selected path has anything to format. A selected path can be a deletion, and asking a formatter to read it
 * would turn a valid removal into a false pre-commit failure. A symbolic link counts even when its target is missing.
 * @param {string} file
 * @returns {boolean}
 */
function present(file) {
  try {
    lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * The formatter command for one path, or nothing for a type no formatter here owns.
 * @param {string} file
 * @returns {[string, string[]] | null}
 */
function formatterFor(file) {
  if (ELIXIR_EXTENSIONS.some((extension) => file.endsWith(extension))) {
    // The pre-commit hook holds the outer HIPPO boundary, and this call inherits its session as a nested guarded
    // call, so the Elixir formatter never runs outside one.
    const guard = ["run", "--class", "ephemeral", "--resource-tier", "light"];
    return [
      "./hippo",
      [...guard, "--disk-path", ".", "--", "mix", "format", file],
    ];
  }
  if (OXFMT_EXTENSIONS.some((extension) => file.endsWith(extension))) {
    // A path that .oxfmtrc.json ignores is skipped without failing the commit; a real formatter error still fails.
    return ["oxfmt", ["--no-error-on-unmatched-pattern", "--write", file]];
  }
  return null;
}

/**
 * Formats the selected paths. The first formatter failure stops the run with its status.
 * @param {{ files: readonly string[], run?: (command: string, args: readonly string[]) => number }} options
 * @returns {number}
 */
export function runFormatStaged({ files, run = inheritSync }) {
  for (const file of files) {
    const formatter = present(file) ? formatterFor(file) : null;
    if (formatter === null) {
      continue;
    }
    const status = run(...formatter);
    if (status !== 0) {
      return status;
    }
  }
  return 0;
}
