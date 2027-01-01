#!/usr/bin/env node
// The js-toolchain gate. The logic lives in scripts/lib/js-toolchain.mjs. An argument names another repository root,
// which the tests use.
import path from "node:path";
import { runJsToolchain } from "./lib/js-toolchain.mjs";
import { rootFrom } from "./lib/process.mjs";

const root = rootFrom(process.argv, path.resolve(import.meta.dirname, ".."));
process.exitCode = runJsToolchain({ root });
