#!/usr/bin/env node
// The shellcheck gate: every tracked shell file passes the pinned ShellCheck, with every check enabled. The logic lives in scripts/lib/shell-lint.mjs.
import fs from "node:fs";
import path from "node:path";
import { runShellLint } from "./lib/shell-lint.mjs";

const root = fs.realpathSync(path.resolve(import.meta.dirname, ".."));
process.exitCode = runShellLint({ env: process.env, root, tool: "shellcheck" });
