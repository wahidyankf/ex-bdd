// The term set is validated before it is trusted: every fault is a scan error with status 2.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import {
  assertRun,
  runLeaf,
  standIn,
  tempDir,
} from "./public-safety-test-harness.mjs";

const SCAN_ERROR = 2;
const LONG_RUN = 40;

/**
 * Runs the leaf over an ordinary message with a term set of the given text.
 * @param {import("node:test").TestContext} t
 * @param {string} text
 * @returns {{ status: number, text: string }}
 */
function screenWith(t, text) {
  const terms = path.join(tempDir(t), "terms.txt");
  writeFileSync(terms, text);
  return runLeaf(["--surface", "commit", "--terms", terms, "--text", "hello"]);
}

await test("010: a term set that is not there blocks, and says so", (t) => {
  const missing = path.join(tempDir(t), "does-not-exist.txt");
  const result = runLeaf([
    "--surface",
    "commit",
    "--terms",
    missing,
    "--text",
    "an ordinary commit message",
  ]);
  assertRun(result, SCAN_ERROR, "term set");
  assert.match(result.text, /blocked/u);
});

await test("020: an empty term set blocks", (t) => {
  assertRun(screenWith(t, ""), SCAN_ERROR, "term set");
});

await test("020: a term set of comments and blank lines alone blocks", (t) => {
  assertRun(screenWith(t, "# just a comment\n\n   \n"), SCAN_ERROR);
});

await test("030: a line with two of the three fields blocks and names the line", (t) => {
  assertRun(screenWith(t, "maintainer-path\tliteral\n"), SCAN_ERROR, "line 1");
});

await test("030: a class outside the closed set blocks", (t) => {
  assertRun(screenWith(t, "not-a-real-class\tliteral\tvalue\n"), SCAN_ERROR);
});

await test("030: a kind outside the closed set blocks", (t) => {
  assertRun(
    screenWith(t, "maintainer-path\tsomething-else\tvalue\n"),
    SCAN_ERROR,
  );
});

await test("030: a regular expression that does not compile blocks", (t) => {
  assertRun(screenWith(t, "internal-hostname\tregex\t[unclosed\n"), SCAN_ERROR);
});

await test("030: a term set that carries a credential is malformed", (t) => {
  const value = ["ghp", "_", "0123456789", "abcdefghijklmnopqrstuvwxyz", "AB"];
  assertRun(
    screenWith(t, `maintainer-path\tliteral\t${value.join("")}\n`),
    SCAN_ERROR,
  );
});

const SET_FAULTS = [
  ["four fields", "maintainer-path\tliteral\tv\tw\n", "more than three fields"],
  ["a NUL byte", "maintainer-path\tliteral\tv\0\n", "carries a NUL byte"],
  [
    "an assignment",
    `maintainer-path\tliteral\t${["pass", "word = x"].join("")}\n`,
    "credential assignment",
  ],
  [
    "a connection string",
    `maintainer-path\tliteral\t${["scheme://u", "p@h"].join(":")}\n`,
    "connection string",
  ],
  [
    "an opaque run",
    `maintainer-path\tliteral\t${["aZ3kQ9mB7xL2vN8c", "R4tY6uW1eP5sD0fG"].join("")}\n`,
    "high-entropy",
  ],
];

await Promise.all(
  SET_FAULTS.map(([name = "", text = "", reason = ""]) =>
    test(`a term set with ${name} is malformed`, (t) => {
      assertRun(screenWith(t, text), SCAN_ERROR, reason);
    }),
  ),
);

await test("a long run of one character is not opaque", (t) => {
  assertRun(
    screenWith(t, `maintainer-path\tliteral\t${"a".repeat(LONG_RUN)}\n`),
    0,
  );
});

await test("an unnamed or unreadable term set blocks", (t) => {
  assertRun(
    runLeaf(["--surface", "commit", "--terms", "", "--text", "hello"]),
    SCAN_ERROR,
    "term set is absent",
  );
  assertRun(
    runLeaf(["--surface", "commit", "--terms", tempDir(t), "--text", "hello"]),
    SCAN_ERROR,
    "term set is unreadable",
  );
});

await test("term screening that cannot run blocks", (t) => {
  const PATH = standIn(t, [["-qE*", "exit 2"]], "grep");
  const result = runLeaf(["--surface", "commit", "--text", "hello"], {
    env: { PATH },
  });
  assertRun(result, SCAN_ERROR, "term screening did not run");
});
