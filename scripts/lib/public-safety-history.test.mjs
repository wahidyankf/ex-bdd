// A pushed range is screened commit by commit: a value one commit adds and the next deletes is still in history for
// every clone. Content the range did not add is not screened again.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";
import process from "node:process";
import { test } from "node:test";
import { addRangeHistory, parseChanges } from "./public-safety-history.mjs";
import { newScope } from "./public-safety-scan.mjs";
import {
  assertAbsent,
  assertRun,
  commitFiles,
  fixtureRepo,
  gitIn,
  isolatedEnv,
  runGate,
  standIn,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const BLOCKED = 1;
const SCAN_ERROR = 2;
const LONG_NAME = 300;
const SHORT_ID = "0123456";
const NOT_UTF8 = 255;
// Assembled at run time so this file never carries the shape it tests.
const HOME_PATH = ["", "Users", "fixtureuser", "notes"].join("/");
const HOSTNAME = ["box7", "local"].join(".");
const KEPT = `kept from before adoption: ${HOME_PATH}/\n`;
// A name that is not UTF-8, and a path with a tab whose end reads the same.
const ODD_NAME = Buffer.concat([
  Buffer.from("odd-"),
  Buffer.from([NOT_UTF8]),
  Buffer.from(".md"),
]);
const SHADOW_NAME = Buffer.concat([Buffer.from("a\t"), ODD_NAME]);

/**
 * Runs Git with bytes on its input, and returns its trimmed output.
 * @param {string} repo
 * @param {readonly string[]} args
 * @param {Buffer | string} input
 * @returns {string}
 */
function gitFed(repo, args, input) {
  const reply = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    env: isolatedEnv(),
    input,
  });
  assert.equal(reply.status, 0, reply.stderr);
  return reply.stdout.trim();
}

/**
 * Commits files whose names are bytes, through the index, so no file system has to hold such a name. The commit moves no
 * branch.
 * @param {string} repo
 * @param {readonly (readonly [Buffer, string])[]} files
 * @param {readonly string[]} [parents]
 * @returns {string} the commit ID
 */
function commitBytes(repo, files, parents = []) {
  const entries = files.map(([name, text]) => {
    const blob = gitFed(repo, ["hash-object", "-w", "--stdin"], text);
    return Buffer.concat([
      Buffer.from(`100644 ${blob}\t`),
      name,
      Buffer.from("\0"),
    ]);
  });
  gitFed(repo, ["update-index", "-z", "--index-info"], Buffer.concat(entries));
  return gitIn(repo, [
    "commit-tree",
    gitIn(repo, ["write-tree"]),
    "-m",
    "bytes",
    ...parents.flatMap((parent) => ["-p", parent]),
  ]);
}

/**
 * Screens a range of a repository on a surface.
 * @param {string} repo
 * @param {string} base
 * @param {string} head
 * @param {{ surface?: string, PATH?: string }} [options]
 * @returns {Promise<{ status: number, text: string }>}
 */
function screen(repo, base, head, { surface = "pre-push", PATH } = {}) {
  return runGate(repo, {
    PUBLIC_SAFETY_BASE: base,
    PUBLIC_SAFETY_HEAD: head,
    RHINO_GATE_SURFACE: surface,
    ...(PATH === undefined ? {} : { PATH }),
  });
}

/**
 * A clean change, then a path added and dropped again.
 * @param {import("node:test").TestContext} t
 * @returns {{ base: string, cleanHead: string, leakyHead: string, repo: string }}
 */
function history(t) {
  const repo = fixtureRepo(t);
  const base = commitFiles(repo, { "old.md": `${KEPT}second line\n` }, "base");
  const cleanHead = commitFiles(
    repo,
    {
      "new.md": "see ~/notes for details\n",
      "old.md": `${KEPT}edited second line\n`,
    },
    "portable change",
  );
  commitFiles(
    repo,
    { "new.md": `see ~/notes for details\nscratch ${HOME_PATH}/\n` },
    "add scratch",
  );
  const leakyHead = commitFiles(
    repo,
    { "new.md": "see ~/notes for details\n" },
    "drop scratch",
  );
  return { base, cleanHead, leakyHead, repo };
}

await test("160: untouched content and a ~/ path pass a pushed range", async (t) => {
  const { base, cleanHead, repo } = history(t);
  assertRun(await screen(repo, base, cleanHead), CLEAN, "pre-push: clean");
});

await test("160: a path added then deleted inside the range blocks at its line in that commit", async (t) => {
  const { base, leakyHead, repo } = history(t);
  const result = await screen(repo, base, leakyHead);
  assertRun(result, BLOCKED, "maintainer-path");
  assert.ok(result.text.includes("/new.md:2"), result.text);
  assertAbsent("fixtureuser", result.text);
});

await test("160: a range ending in a clean merge stays clean", async (t) => {
  const { cleanHead, leakyHead, repo } = history(t);
  gitIn(repo, ["checkout", "-q", "-b", "side", cleanHead]);
  commitFiles(repo, { "side.md": "side note\n" }, "side note");
  gitIn(repo, ["checkout", "-q", "main"]);
  gitIn(repo, ["merge", "-q", "--no-ff", "-m", "merge side", "side"]);
  assertRun(
    await screen(repo, leakyHead, gitIn(repo, ["rev-parse", "HEAD"])),
    CLEAN,
  );
});

await test("160: the pull-request surface replays the same range the same way", async (t) => {
  const { base, leakyHead, repo } = history(t);
  assertRun(
    await screen(repo, base, leakyHead, { surface: "pull-request" }),
    BLOCKED,
  );
});

await test("a range's message and its changed names are screened", async (t) => {
  const repo = fixtureRepo(t);
  const base = commitFiles(repo, {}, "base");
  const named = commitFiles(repo, { [HOSTNAME]: "ordinary\n" }, "name");
  assertRun(await screen(repo, base, named), BLOCKED, "<diff-names-1>:");
  const said = commitFiles(repo, {}, `ssh to ${HOSTNAME} now`);
  assertRun(await screen(repo, named, said), BLOCKED, "<commit-text-1>");
});

await test("a binary addition and a root commit are screened whole", async (t) => {
  const repo = fixtureRepo(t);
  const base = commitFiles(repo, {}, "base");
  const binary = commitFiles(
    repo,
    { "blob.bin": `\0${HOME_PATH}/\n` },
    "binary",
  );
  assertRun(await screen(repo, base, binary), BLOCKED, "/blob.bin:0");

  gitIn(repo, ["checkout", "-q", "--orphan", "unrelated"]);
  const root = commitFiles(repo, { "root.md": `${HOME_PATH}/\n` }, "root");
  assertRun(await screen(repo, base, root), BLOCKED, "/root.md:1");
});

await test("a rename is screened for the lines it adds, and a deletion or an empty file adds nothing", async (t) => {
  const repo = fixtureRepo(t);
  const base = commitFiles(repo, { "a.md": "one\ntwo\nthree\nfour\n" }, "base");
  gitIn(repo, ["mv", "a.md", "b.md"]);
  const renamed = commitFiles(
    repo,
    { "b.md": "one\ntwo\nthree\nfour\nfive\n" },
    "rename",
  );
  assertRun(await screen(repo, base, renamed), CLEAN);
  gitIn(repo, ["rm", "-q", "b.md"]);
  const deleted = commitFiles(repo, {}, "delete");
  assertRun(await screen(repo, renamed, deleted), CLEAN);
  assertRun(
    await screen(repo, deleted, commitFiles(repo, { "empty.md": "" }, "empty")),
    CLEAN,
  );
});

await test(
  "a new file under a name that is not UTF-8 is screened in a range and at pre-commit",
  { skip: os.platform() === "darwin" },
  async (t) => {
    const repo = fixtureRepo(t);
    const base = commitFiles(repo, {}, "base");
    const odd = Buffer.concat([
      Buffer.from(`${repo}/odd-`),
      Buffer.from([NOT_UTF8]),
      Buffer.from(".md"),
    ]);
    writeFileSync(odd, `${HOME_PATH}/\n`);
    const head = commitFiles(repo, {}, "odd name");
    assertRun(await screen(repo, base, head), BLOCKED, "maintainer-path");
    assertRun(
      await runGate(repo, { RHINO_GATE_SURFACE: "pre-commit" }),
      BLOCKED,
      "maintainer-path",
    );
  },
);

await test(
  "160: a name that is not UTF-8 is screened only for the lines a commit adds",
  { skip: os.platform() === "darwin" },
  async (t) => {
    const repo = fixtureRepo(t);
    const before = `kept ${HOME_PATH}/\nsecond\n`;
    const base = commitBytes(repo, [[ODD_NAME, before]]);
    const clean = commitBytes(
      repo,
      [[ODD_NAME, `${before}clean third\n`]],
      [base],
    );
    assertRun(await screen(repo, base, clean), CLEAN, "pre-push: clean");

    const leaky = commitBytes(
      repo,
      [[ODD_NAME, `${before}clean third\nscratch ${HOME_PATH}/\n`]],
      [clean],
    );
    const result = await screen(repo, clean, leaky);
    assertRun(result, BLOCKED, ".md:4");
    assert.ok(!result.text.includes(".md:1"), result.text);
    assertAbsent("fixtureuser", result.text);
  },
);

await test(
  "160: a binary addition under a name that is not UTF-8 is screened whole",
  { skip: os.platform() === "darwin" },
  async (t) => {
    const repo = fixtureRepo(t);
    const base = commitFiles(repo, {}, "base");
    const binary = commitBytes(repo, [[ODD_NAME, `\0${HOME_PATH}/\n`]], [base]);
    assertRun(await screen(repo, base, binary), BLOCKED, ".md:0");
  },
);

await test(
  "160: a path with a tab cannot stand in for a name that is not UTF-8",
  { skip: os.platform() === "darwin" },
  async (t) => {
    const repo = fixtureRepo(t);
    const base = commitBytes(repo, [[SHADOW_NAME, "clean\n"]]);
    const head = commitBytes(repo, [[ODD_NAME, `${HOME_PATH}/\n`]], [base]);
    assertRun(await screen(repo, base, head), BLOCKED, ".md:1");
  },
);

await test(
  "160: a merge screens what it resolved in a file whose name is not UTF-8",
  { skip: os.platform() === "darwin" },
  async (t) => {
    const repo = fixtureRepo(t);
    const kept = `kept ${HOME_PATH}/\n`;
    /**
     * @param {string} line
     * @param {readonly string[]} parents
     * @returns {string}
     */
    const withLine = (line, parents) =>
      commitBytes(repo, [[ODD_NAME, `${kept}${line}\n`]], parents);
    const base = withLine("middle", []);
    const sides = [withLine("ours", [base]), withLine("theirs", [base])];
    assertRun(await screen(repo, base, withLine("resolved", sides)), CLEAN);
    const result = await screen(
      repo,
      base,
      withLine(`resolved ${HOME_PATH}/`, sides),
    );
    assertRun(result, BLOCKED, ".md:2");
    assert.ok(!result.text.includes(".md:1"), result.text);
  },
);

const FAULTS = [
  ['"log --format=%B "*', "exit 1", "cannot read the range's messages"],
  ["rev-list*", "exit 1", "cannot list the range's commits"],
  ["hash-object*", "exit 1", "cannot resolve the empty tree"],
  ["*--name-status*", "exit 1", "cannot list a commit's changes"],
  ["*--name-status*", "printf M; exit 0", "change list is truncated"],
  [
    "*--name-status*",
    String.raw`printf 'M\0'; exit 0`,
    "change list is truncated",
  ],
  ["*-U0*", "exit 1", "cannot read a commit's additions"],
  [
    "*--name-status*",
    `printf 'A\\0%s\\0' "$(printf 'x%.0s' {1..${LONG_NAME}})"; exit 0`,
    "cannot stage a commit's additions",
  ],
];

await Promise.all(
  FAULTS.map(([pattern = "", command = "", refusal = ""]) =>
    test(`a range is blocked when Git fails: ${refusal} (${command.split(";", 1).join("")})`, async (t) => {
      const { base, cleanHead, repo } = history(t);
      const PATH = standIn(t, [[pattern, command]]);
      assertRun(
        await screen(repo, base, cleanHead, { PATH }),
        SCAN_ERROR,
        refusal,
      );
    }),
  ),
);

await test("a binary addition that cannot be read blocks", async (t) => {
  const repo = fixtureRepo(t);
  const base = commitFiles(repo, {}, "base");
  const head = commitFiles(repo, { "blob.bin": "\0binary" }, "binary");
  const PATH = standIn(t, [["cat-file*", "exit 1"]]);
  assertRun(
    await screen(repo, base, head, { PATH }),
    SCAN_ERROR,
    "cannot read a binary addition",
  );
});

await test("a change list that is cut short refuses, and a rename takes two names", () => {
  assert.deepEqual(parseChanges("R100\0a\0b\0M\0c\0"), [
    { next: "b", old: "a" },
    { next: "c", old: "c" },
  ]);
  assert.throws(() => parseChanges("R100\0a\0"), /truncated/u);
});

await test("staging a range refuses a name that is not a commit ID before it runs Git", async () => {
  const scope = newScope({ cwd: import.meta.dirname, env: process.env });
  await assert.rejects(
    addRangeHistory(scope, "unused", "main", SHORT_ID),
    /range input is not a commit ID/u,
  );
  await assert.rejects(
    addRangeHistory(scope, "unused", SHORT_ID, "HEAD"),
    /range input is not a commit ID/u,
  );
});
