// The leaf's entry: it screens with the shape set beside it, reads relative paths from where it is started, and exits
// with the verdict.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertRun,
  runEntry,
  tempDir,
} from "./lib/public-safety-test-harness.mjs";

const BLOCKED = 1;
const ENTRY = path.join(import.meta.dirname, "outbound-preflight.mjs");
// Assembled at run time so this file never carries the shape it tests.
const HOME_PATH = ["", "home", "fixtureuser", "notes", ""].join("/");

await test("the entry screens a relative path with the tracked shape set, from any directory", (t) => {
  const dir = tempDir(t);
  writeFileSync(path.join(dir, "notes.txt"), `see ${HOME_PATH}\n`);
  const result = runEntry(ENTRY, ["--surface", "diff", "--file", "notes.txt"], {
    cwd: dir,
  });
  assertRun(result, BLOCKED, "finding maintainer-path notes.txt:1");
});
