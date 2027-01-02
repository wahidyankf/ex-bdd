// The gate takes its surface from the environment and refuses to invent one. A tree of any size is screened, and a
// listing or a ref that cannot be read blocks the scan.
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./process.mjs";
import {
  assertRun,
  commitFiles,
  fixtureRepo,
  gitIn,
  ROOT,
  runEntry,
  runGate,
  standIn,
  tempDir,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const BLOCKED = 1;
const SCAN_ERROR = 2;
const NAME_LENGTH = 170;
const LIMIT_MULTIPLE = 2;
const LISTING_SURFACES = ["main", "pre-commit"];
const PAIR_BYTES = 380;
const FILE_CAP = 40_000;
const FALLBACK_ARG_MAX = 2_097_152;
const LONG_NAME = 5000;
const SHORT_ID = "0123456";
// Assembled at run time so this file never carries the shape it tests.
const HOME_PATH = ["", "Users", "fixtureuser", "notes"].join("/");

/**
 * A fixture repository with one clean commit.
 * @param {import("node:test").TestContext} t
 * @returns {string}
 */
function cleanRepo(t) {
  const repo = fixtureRepo(t);
  commitFiles(repo, { "notes.md": "ordinary text\n" }, "base");
  return repo;
}

await test("120: a tracked tree larger than the host's argument limit is still screened", (t) => {
  const repo = fixtureRepo(t);
  // The gate as a process of its own, because only a process has an argument limit.
  for (const name of ["check-public-safety.mjs", "outbound-preflight.mjs"]) {
    copyFileSync(
      path.join(ROOT, "scripts", name),
      path.join(repo, "scripts", name),
    );
  }
  cpSync(path.join(ROOT, "scripts", "lib"), path.join(repo, "scripts", "lib"), {
    recursive: true,
  });
  const limit =
    Number(captureSync("getconf", ["ARG_MAX"]).stdout) || FALLBACK_ARG_MAX;
  const count = Math.min(
    Math.floor((LIMIT_MULTIPLE * limit) / PAIR_BYTES) + 1,
    FILE_CAP,
  );
  mkdirSync(path.join(repo, "tree"));
  const name = "n".repeat(NAME_LENGTH);
  for (let index = 0; index < count; index += 1) {
    writeFileSync(
      path.join(repo, "tree", `${index}-${name}.md`),
      `ordinary text ${index}\n`,
    );
  }
  gitIn(repo, ["add", "-A"]);
  const result = runEntry(
    path.join(repo, "scripts", "check-public-safety.mjs"),
    [],
    {
      cwd: repo,
      env: { RHINO_GATE_SURFACE: "pre-commit" },
    },
  );
  assertRun(result, CLEAN, "pre-commit: clean");
});

await Promise.all(
  LISTING_SURFACES.map((surface) =>
    test(`190: a ${surface} listing that fails blocks the scan`, async (t) => {
      const repo = cleanRepo(t);
      const PATH = standIn(t, [
        ["ls-files*|diff*", 'echo "listing unavailable" >&2; exit 128'],
      ]);
      const result = await runGate(repo, { PATH, RHINO_GATE_SURFACE: surface });
      assertRun(result, SCAN_ERROR, "blocked scan-error");
      assert.ok(!result.text.includes(`${surface}: clean`), result.text);
    }),
  ),
);

await test("commit-msg screens the declared message", async (t) => {
  const repo = cleanRepo(t);
  const env = {
    PUBLIC_SAFETY_MESSAGE: "ordinary message",
    RHINO_GATE_SURFACE: "commit-msg",
  };
  assertRun(await runGate(repo, env), CLEAN, "commit-msg: clean");
  const leaky = { ...env, PUBLIC_SAFETY_MESSAGE: `see ${HOME_PATH}/` };
  assertRun(await runGate(repo, leaky), BLOCKED, "<commit-text-1>:1");
});

await test("pull-request screens a declared message alone", async (t) => {
  const result = await runGate(cleanRepo(t), {
    PUBLIC_SAFETY_MESSAGE: "ordinary message",
    RHINO_GATE_SURFACE: "pull-request",
  });
  assertRun(result, CLEAN, "pull-request: clean");
});

await test("pull-request with no range and main screen the ref, the head message, and the tree", async (t) => {
  const repo = cleanRepo(t);
  const baseline = await Promise.all(
    ["pull-request", "main"].map((surface) =>
      runGate(repo, { RHINO_GATE_SURFACE: surface }),
    ),
  );
  for (const result of baseline) {
    assertRun(result, CLEAN, "baseline: clean");
  }
  commitFiles(repo, { "leak.md": `${HOME_PATH}/\n` }, "leak");
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "main" }),
    BLOCKED,
    " leak.md:1",
  );
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "pre-commit" }),
    BLOCKED,
    " leak.md:1",
  );
  gitIn(repo, ["commit", "-q", "--allow-empty", "-m", `see ${HOME_PATH}/`]);
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "main" }),
    BLOCKED,
    "<ref-text-2>",
  );
});

await test("a detached HEAD is named by its short commit, and an unnamable one blocks", async (t) => {
  const repo = cleanRepo(t);
  gitIn(repo, ["checkout", "-q", "--detach"]);
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "main" }),
    CLEAN,
    "main: clean",
  );
  const PATH = standIn(t, [['"rev-parse --short HEAD"', "exit 128"]]);
  assertRun(
    await runGate(repo, { PATH, RHINO_GATE_SURFACE: "main" }),
    SCAN_ERROR,
    "cannot name the checked ref",
  );
});

await test("a head message that cannot be read blocks", async (t) => {
  const result = await runGate(fixtureRepo(t), { RHINO_GATE_SURFACE: "main" });
  assertRun(result, SCAN_ERROR, "cannot read the HEAD message");
});

await test("scripts outside a Git repository block", async (t) => {
  const dir = tempDir(t);
  mkdirSync(path.join(dir, "scripts"));
  assertRun(
    await runGate(dir, {
      GIT_CEILING_DIRECTORIES: dir,
      RHINO_GATE_SURFACE: "main",
    }),
    SCAN_ERROR,
    "not inside a Git repository",
  );
});

await test("a missing surface and an unknown one block", async (t) => {
  const repo = cleanRepo(t);
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: undefined }),
    SCAN_ERROR,
    "is unset",
  );
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "toString" }),
    SCAN_ERROR,
    "not a known surface",
  );
});

await test("a working directory that cannot be created blocks", async (t) => {
  const repo = cleanRepo(t);
  const TMPDIR = path.join(repo, "absent", "tmp");
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "main", TMPDIR }),
    SCAN_ERROR,
    "cannot create a working directory",
  );
});

await test("a tree with nothing tracked has nothing to screen", async (t) => {
  const repo = fixtureRepo(t);
  rmSync(path.join(repo, "scripts"), { recursive: true });
  mkdirSync(path.join(repo, "scripts"));
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "pre-commit" }),
    CLEAN,
    "pre-commit: clean",
  );
});

await test("a tracked path that is gone, or a link that loops, is screened as a name alone", async (t) => {
  const repo = cleanRepo(t);
  symlinkSync("loop", path.join(repo, "loop"));
  gitIn(repo, ["add", "-A"]);
  rmSync(path.join(repo, "notes.md"));
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "pre-commit" }),
    CLEAN,
    "pre-commit: clean",
  );
});

await test("a listed path whose type cannot be read blocks", async (t) => {
  const PATH = standIn(t, [
    ["ls-files*", `printf '%s\\0' ${"x".repeat(LONG_NAME)}; exit 0`],
  ]);
  assertRun(
    await runGate(cleanRepo(t), { PATH, RHINO_GATE_SURFACE: "pre-commit" }),
    SCAN_ERROR,
    "cannot read a listed path's type",
  );
});

await test("a file whose permissions forbid reading blocks", async (t) => {
  const repo = cleanRepo(t);
  const PATH = standIn(t, [
    ["ls-files*", String.raw`printf 'notes.md\0'; exit 0`],
  ]);
  chmodSync(path.join(repo, "notes.md"), 0);
  const result = await runGate(repo, {
    PATH,
    RHINO_GATE_SURFACE: "pre-commit",
  });
  // A superuser reads any file, so only the refusal of an ordinary account is observable.
  assert.equal(
    result.status,
    process.getuid?.() === 0 ? CLEAN : SCAN_ERROR,
    result.text,
  );
});

await test("pre-push without a range and an incomplete pull-request range block", async (t) => {
  const repo = cleanRepo(t);
  assertRun(
    await runGate(repo, { RHINO_GATE_SURFACE: "pre-push" }),
    SCAN_ERROR,
    "no declared range",
  );
  assertRun(
    await runGate(repo, {
      PUBLIC_SAFETY_BASE: SHORT_ID,
      RHINO_GATE_SURFACE: "pull-request",
    }),
    SCAN_ERROR,
    "range is incomplete",
  );
  assertRun(
    await runGate(repo, {
      PUBLIC_SAFETY_HEAD: SHORT_ID,
      RHINO_GATE_SURFACE: "pull-request",
    }),
    SCAN_ERROR,
    "range is incomplete",
  );
});

await test("a range input that is not a commit ID blocks, after it is screened as a ref", async (t) => {
  const repo = cleanRepo(t);
  const env = { PUBLIC_SAFETY_HEAD: "HEAD", RHINO_GATE_SURFACE: "pre-push" };
  assertRun(
    await runGate(repo, { ...env, PUBLIC_SAFETY_BASE: "main" }),
    SCAN_ERROR,
    "range input is not a commit ID",
  );
  assertRun(
    await runGate(repo, { ...env, PUBLIC_SAFETY_BASE: `${HOME_PATH}/` }),
    BLOCKED,
    "<ref-text-1>",
  );
});
