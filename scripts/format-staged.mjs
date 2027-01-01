#!/usr/bin/env node
// The format-staged gate. The logic lives in scripts/lib/format-staged.mjs. Paths are relative to the working
// directory, which the gate sets to the repository root.
import { runFormatStaged } from "./lib/format-staged.mjs";

const FIRST_PATH_ARGUMENT = 2;
process.exitCode = runFormatStaged({
  files: process.argv.slice(FIRST_PATH_ARGUMENT),
});
