// The leaf end to end: matching content blocks without reproducing it, clean content passes, and every surface of the
// closed set screens.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertAbsent,
  assertRun,
  runLeaf,
  standIn,
  syntheticTerm,
  tempDir,
  writeTerms,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const BLOCKED = 1;
const SCAN_ERROR = 2;
const SURFACES = [
  "baseline",
  "diff",
  "commit",
  "ref",
  "pull-request",
  "release",
  "logs",
];

/**
 * A directory with the synthetic term set, and a way to screen a text file written there.
 * @param {import("node:test").TestContext} t
 * @returns {{ dir: string, term: string, terms: string, screenFile: (surface: string, text: string) => { status: number, text: string } }}
 */
function fixture(t) {
  const dir = tempDir(t);
  const term = syntheticTerm();
  const terms = writeTerms(dir, term);
  const notes = path.join(dir, "notes.txt");
  return {
    dir,
    screenFile: (surface, text) => {
      writeFileSync(notes, text);
      return runLeaf(["--surface", surface, "--terms", terms, "--file", notes]);
    },
    term,
    terms,
  };
}

await test("040: content carrying a literal term blocks, naming its class and not the term", (t) => {
  const { screenFile, term } = fixture(t);
  const result = screenFile(
    "release",
    `release notes mentioning ${term} in passing\n`,
  );
  assertRun(result, BLOCKED, "maintainer-path");
  assertAbsent(term, result.text);
});

await test("040: a regular expression term matches the same way", (t) => {
  const { screenFile } = fixture(t);
  const host = ["synthetic-host-4242", "invalid"].join(".");
  const result = screenFile("release", `ssh to ${host} for the deploy\n`);
  assertRun(result, BLOCKED, "internal-hostname");
  assertAbsent(host, result.text);
});

await test("040: a name is outbound content too", (t) => {
  const { term, terms } = fixture(t);
  const result = runLeaf([
    "--surface",
    "ref",
    "--terms",
    terms,
    "--text",
    `feature/${term}`,
  ]);
  assertRun(result, BLOCKED);
  assertAbsent(term, result.text);
});

await test("050: clean content passes against the synthetic set", (t) => {
  const { screenFile } = fixture(t);
  assertRun(
    screenFile("commit", "Add a paragraph about ordinary things.\n"),
    CLEAN,
  );
});

await test("050: clean content passes against the tracked shape set, which loads", () => {
  const result = runLeaf([
    "--surface",
    "commit",
    "--text",
    "Add a paragraph about ordinary things.",
  ]);
  assertRun(result, CLEAN, "clean");
});

await Promise.all(
  SURFACES.flatMap((surface) => [
    test(`070: the ${surface} surface accepts clean text and says so`, (t) => {
      const { terms } = fixture(t);
      const result = runLeaf([
        "--surface",
        surface,
        "--terms",
        terms,
        "--text",
        "ordinary clean text",
      ]);
      assertRun(result, CLEAN, `${surface}: clean`);
    }),
    test(`070: the ${surface} surface blocks a term without printing it`, (t) => {
      const { term, terms } = fixture(t);
      const result = runLeaf([
        "--surface",
        surface,
        "--terms",
        terms,
        "--text",
        `about ${term}`,
      ]);
      assertRun(result, BLOCKED);
      assertAbsent(term, result.text);
    }),
  ]),
);

await test("070: a surface outside the closed set is a scan error", (t) => {
  const { terms } = fixture(t);
  const result = runLeaf([
    "--surface",
    "telepathy",
    "--terms",
    terms,
    "--text",
    "ordinary clean text",
  ]);
  assert.equal(result.status, SCAN_ERROR, result.text);
});

await test("070: a surface with no input is a scan error, not a pass", (t) => {
  const { terms } = fixture(t);
  assertRun(runLeaf(["--surface", "commit", "--terms", terms]), SCAN_ERROR);
});

await test("a working directory that cannot be created is a scan error", (t) => {
  const { dir, terms } = fixture(t);
  const result = runLeaf(
    ["--surface", "commit", "--terms", terms, "--text", "ordinary text"],
    { env: { TMPDIR: path.join(dir, "absent", "tmp") } },
  );
  assertRun(result, SCAN_ERROR, "cannot create a working directory");
});

await test("findings are still reported when sort fails", (t) => {
  const { term, terms } = fixture(t);
  const PATH = standIn(t, [["-u*", "exit 2"]], "sort");
  const result = runLeaf(
    ["--surface", "commit", "--terms", terms, "--text", `about ${term}`],
    { env: { PATH } },
  );
  assertRun(result, BLOCKED, "finding maintainer-path <commit-text-1>:1");
});
