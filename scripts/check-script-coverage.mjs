#!/usr/bin/env node
// The script-coverage gate. The logic lives in scripts/lib/script-coverage.mjs. An argument names another repository
// root, which the tests use.
import path from "node:path";
import { rootFrom } from "./lib/process.mjs";
import { runScriptCoverage } from "./lib/script-coverage.mjs";

// The retirement tests build mise-style trees that must not be group-writable, whatever the caller's umask is.
const TEST_UMASK = 0o022;
process.umask(TEST_UMASK);
const root = rootFrom(process.argv, path.resolve(import.meta.dirname, ".."));
process.exitCode = runScriptCoverage({ root });
