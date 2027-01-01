#!/usr/bin/env node
// The exemption-proofs gate. The logic lives in scripts/lib/exemption-proofs.mjs. An argument names another repository
// root, which the tests use.
import fs from "node:fs";
import path from "node:path";
import { runExemptionProofs } from "./lib/exemption-proofs.mjs";

const root = fs.realpathSync(
  process.argv[2] ?? path.resolve(import.meta.dirname, ".."),
);
process.exitCode = runExemptionProofs({ root });
