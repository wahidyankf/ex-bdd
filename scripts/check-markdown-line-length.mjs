#!/usr/bin/env node
// The markdown-line-length gate. The logic lives in scripts/lib/markdown-line-length.mjs.
import fs from "node:fs";
import path from "node:path";
import { runMarkdownLineLength } from "./lib/markdown-line-length.mjs";

const root = fs.realpathSync(path.resolve(import.meta.dirname, ".."));
process.exitCode = runMarkdownLineLength({ root });
