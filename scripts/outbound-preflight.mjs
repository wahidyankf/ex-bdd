// The public-safety leaf, which screens outbound content. The logic lives in scripts/lib/public-safety-preflight.mjs.
import path from "node:path";
import { runPreflightCli } from "./lib/public-safety-preflight.mjs";

const FIRST_ARGUMENT = 2;

process.exitCode = await runPreflightCli({
  argv: process.argv.slice(FIRST_ARGUMENT),
  cwd: process.cwd(),
  defaultTerms: path.join(
    import.meta.dirname,
    "public-safety",
    "shape-terms.txt",
  ),
  env: process.env,
});
