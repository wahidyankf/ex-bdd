#!/usr/bin/env node
// Copyright (c) 2024 Micah Woods
// Retires the bundled npm from the selected CI Node image. The logic lives in scripts/lib/retire-ci-node-npm.mjs, which
// imports only Node built-in modules.
import { runRetirement } from "./lib/retire-ci-node-npm.mjs";

const FIRST_ARGUMENT = 2;
process.exitCode = runRetirement(process.argv.slice(FIRST_ARGUMENT));
