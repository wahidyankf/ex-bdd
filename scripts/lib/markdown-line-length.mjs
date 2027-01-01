// Enforces the 120-character Markdown line length across the whole tree. The rule covers every line, tables and code
// blocks included. .markdownlint-cli2.jsonc enables MD013 alone, so this gate judges nothing else.
import path from "node:path";
import { inheritSync } from "./process.mjs";

/**
 * Runs the locked markdownlint-cli2 from the repository root.
 * @param {{ root: string, run?: (command: string, args: readonly string[], options: { cwd: string }) => number }} options
 * @returns {number}
 */
export function runMarkdownLineLength({ root, run = inheritSync }) {
  return run(path.join(root, "node_modules/.bin/markdownlint-cli2"), [], {
    cwd: root,
  });
}
