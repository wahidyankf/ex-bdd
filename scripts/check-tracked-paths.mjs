#!/usr/bin/env node
// The tracked-paths gate: refuses a forbidden path anywhere in the Git index. The logic lives in
// scripts/lib/tracked-paths.mjs.
import fs from "node:fs";
import path from "node:path";
import { runTrackedPathGuard } from "./lib/tracked-paths.mjs";

const root = fs.realpathSync(path.resolve(import.meta.dirname, ".."));
process.exitCode = await runTrackedPathGuard({ env: process.env, root });
