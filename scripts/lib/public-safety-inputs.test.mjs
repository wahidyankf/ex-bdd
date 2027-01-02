// A NUL-delimited list is as much an input as a single file: every entry is screened, a finding names the entry as it
// is listed, and a list that cannot be trusted is a scan error rather than a smaller scan.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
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
const CLEAN_DOC = "docs/clean.md";
const ODD_DOC = "docs/odd dir/a:b notes.md";
const NOT_UTF8 = 255;

/**
 * A directory with two documents, one carrying the term, and a way to screen a list written beside them.
 * @param {import("node:test").TestContext} t
 * @returns {{ repo: string, term: string, terms: string, screenList: (flag: string, entries: readonly string[]) => { status: number, text: string } }}
 */
function fixture(t) {
  const dir = tempDir(t);
  const term = syntheticTerm();
  const terms = writeTerms(dir, term);
  const repo = path.join(dir, "repo");
  mkdirSync(path.join(repo, "docs", "odd dir"), { recursive: true });
  writeFileSync(path.join(repo, CLEAN_DOC), "ordinary text\n");
  writeFileSync(path.join(repo, ODD_DOC), `first line\nnotes about ${term}\n`);
  const list = path.join(dir, "inputs.list");
  return {
    repo,
    screenList: (flag, entries) => {
      writeFileSync(list, entries.map((entry) => `${entry}\0`).join(""));
      return runLeaf(["--surface", "baseline", "--terms", terms, flag, list], {
        cwd: repo,
      });
    },
    term,
    terms,
  };
}

await test("110: a listed input carrying a term blocks and is named as listed, spaces and colons included", (t) => {
  const { screenList, term } = fixture(t);
  const result = screenList("--file-list", [CLEAN_DOC, ODD_DOC]);
  assertRun(result, BLOCKED, ` ${ODD_DOC}:2`);
  assert.ok(!result.text.includes(` ${CLEAN_DOC}:`), result.text);
  assertAbsent(term, result.text);
});

await test("110: a list of clean entries passes", (t) => {
  assertRun(fixture(t).screenList("--file-list", [CLEAN_DOC]), CLEAN);
});

await test("110: a listed input that cannot be read is a scan error", (t) => {
  const result = fixture(t).screenList("--file-list", [
    CLEAN_DOC,
    "docs/missing.md",
  ]);
  assertRun(result, SCAN_ERROR);
});

await test("110: an empty list gives no outbound input, which is a scan error", (t) => {
  assertRun(fixture(t).screenList("--file-list", []), SCAN_ERROR);
});

await test("110: a names list is screened as text, one name per line", (t) => {
  const { screenList, term } = fixture(t);
  const result = screenList("--names-list", [
    CLEAN_DOC,
    `notes-${term}/readme.md`,
  ]);
  assertRun(result, BLOCKED, "<baseline-names-1>:2");
  assertAbsent(term, result.text);
});

/** @type {[string[], string][]} */
const ARGUMENT_FAULTS = [
  [["--surface", "commit", "--nope"], "unrecognized argument"],
  [["--surface", "commit", "--file"], "--file needs a value"],
  [["--text", "ordinary"], "--surface is required"],
  [["--surface", "commit", "--file", ""], "input file is not readable"],
  [
    ["--surface", "commit", "--file", "absent.md"],
    "input file is not readable",
  ],
  [
    ["--surface", "commit", "--file-list", "absent"],
    "input list is not readable",
  ],
  [
    ["--surface", "commit", "--file-list", "docs"],
    "input list is not readable",
  ],
  [
    ["--surface", "commit", "--names-list", "absent"],
    "names list is not readable",
  ],
  [
    ["--surface", "commit", "--names-list", "docs"],
    "names list is not readable",
  ],
];

await Promise.all(
  ARGUMENT_FAULTS.map(([args, refusal]) =>
    test(`arguments ${args.join(" ")} are refused: ${refusal}`, (t) => {
      const { repo, terms } = fixture(t);
      const result = runLeaf(["--terms", terms, ...args], { cwd: repo });
      assertRun(result, SCAN_ERROR, refusal);
    }),
  ),
);

await test("text given before the surface is labelled as an input, and an empty names list adds nothing", (t) => {
  const { repo, term, terms } = fixture(t);
  const list = path.join(repo, "none.list");
  writeFileSync(list, "");
  const result = runLeaf(
    [
      "--terms",
      terms,
      "--names-list",
      list,
      "--text",
      term,
      "--surface",
      "ref",
    ],
    { cwd: repo },
  );
  assertRun(result, BLOCKED, "<input-text-1>:1");
});

await test(
  "a listed name that is not UTF-8 is screened through a copy, and a missing one refuses",
  { skip: os.platform() === "darwin" },
  (t) => {
    const { repo, term, terms } = fixture(t);
    const name = Buffer.concat([Buffer.from("odd-"), Buffer.from([NOT_UTF8])]);
    writeFileSync(Buffer.concat([Buffer.from(`${repo}/`), name]), `${term}\n`);
    const list = path.join(repo, "bytes.list");
    writeFileSync(list, Buffer.concat([name, Buffer.from("\0")]));
    const args = ["--surface", "diff", "--terms", terms, "--file-list", list];
    assertRun(
      runLeaf(args, { cwd: repo }),
      BLOCKED,
      "finding maintainer-path odd-",
    );
    writeFileSync(list, Buffer.concat([name, Buffer.from("-gone\0")]));
    assertRun(
      runLeaf(args, { cwd: repo }),
      SCAN_ERROR,
      "input file is not readable",
    );
  },
);

await test("a file that cannot be hard-linked is copied for the credential scan", (t) => {
  const { terms } = fixture(t);
  // A system file of another owner, which the host refuses to hard-link.
  const result = runLeaf([
    "--surface",
    "diff",
    "--terms",
    terms,
    "--file",
    "/etc/hosts",
  ]);
  assertRun(result, CLEAN);
});

await test("an input that vanishes before staging is a scan error", (t) => {
  const { repo, terms } = fixture(t);
  const PATH = standIn(
    t,
    [["-lE*", `rm -f "${path.join(repo, CLEAN_DOC)}"; exit 1`]],
    "grep",
  );
  const result = runLeaf(
    ["--surface", "diff", "--terms", terms, "--file", CLEAN_DOC],
    { cwd: repo, env: { PATH } },
  );
  assertRun(result, SCAN_ERROR, "cannot stage an outbound input");
});
