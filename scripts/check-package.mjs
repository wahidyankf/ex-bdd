#!/usr/bin/env node
// The hex-package gate. The logic lives in scripts/lib/hex-package.mjs. It checks the repository it lives in, from any
// directory.
import fs from "node:fs";
import path from "node:path";
import { runPackageCheck } from "./lib/hex-package.mjs";

const root = fs.realpathSync(path.resolve(import.meta.dirname, ".."));
process.exitCode = await runPackageCheck({ env: process.env, root });
