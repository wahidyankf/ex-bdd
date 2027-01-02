// The public-safety gate, which decides what is outbound at each surface. The logic lives in
// scripts/lib/public-safety-check.mjs, and scripts/outbound-preflight.mjs is its leaf.
import { runCheck } from "./lib/public-safety-check.mjs";

process.exitCode = await runCheck({
  env: process.env,
  here: import.meta.dirname,
});
