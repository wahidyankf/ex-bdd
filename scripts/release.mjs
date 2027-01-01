#!/usr/bin/env node
// Releases a version. The logic lives in scripts/lib/release.mjs. It releases the repository it lives in, from any
// directory.
import fs from "node:fs";
import path from "node:path";
import { runRelease } from "./lib/release.mjs";

const FIRST_ARGUMENT = 2;
const root = fs.realpathSync(path.resolve(import.meta.dirname, ".."));
process.exitCode = await runRelease({
  argv: process.argv.slice(FIRST_ARGUMENT),
  env: process.env,
  root,
});
