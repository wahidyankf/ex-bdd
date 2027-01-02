// The harness checks its own helpers, and a run started from a Git hook leaves the hook's repository untouched.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  assertAbsent,
  commitFiles,
  fixtureRepo,
  gitIn,
  inertCredential,
  runEntry,
  syntheticTerm,
  tempDir,
  writeTerms,
} from "./public-safety-test-harness.mjs";

const TOKEN_LENGTH = 40;

await test("harness: the helpers write the shapes the tests read, and assertAbsent fails on a hit", (t) => {
  const term = syntheticTerm();
  assert.ok(readFileSync(writeTerms(tempDir(t), term), "utf8").includes(term));
  assert.match(inertCredential(), /^ghp_/u);
  assert.equal(inertCredential().length, TOKEN_LENGTH);
  assert.throws(
    () => assertAbsent("needle", "a needle"),
    /6 chars, not shown/u,
  );
});

await test("130: a suite run under a hook's Git variables leaves the hook's repository untouched", (t) => {
  const host = fixtureRepo(t);
  commitFiles(host, {}, "fixture");
  const linked = `${host}-linked`;
  gitIn(host, ["worktree", "add", "-q", linked]);
  const gitDir = gitIn(linked, ["rev-parse", "--absolute-git-dir"]);
  const index = path.join(gitDir, "index");
  const before = readFileSync(index);

  // A probe shaped like every test that builds a fixture repository.
  const probe = path.join(tempDir(t), "probe.test.mjs");
  const harness = pathToFileURL(
    path.join(import.meta.dirname, "public-safety-test-harness.mjs"),
  );
  writeFileSync(
    probe,
    [
      'import { test } from "node:test";',
      `import { commitFiles, fixtureRepo } from "${harness.href}";`,
      'await test("fixture", (t) => { commitFiles(fixtureRepo(t), { "file.md": "ordinary text" }); });',
      "",
    ].join("\n"),
  );
  const result = runEntry("--test", ["--test-reporter=tap", probe], {
    env: {
      GIT_DIR: gitDir,
      GIT_INDEX_FILE: index,
      NODE_TEST_CONTEXT: undefined,
    },
  });
  assert.equal(result.status, 0, result.text);
  assert.match(result.text, /# pass 1\n# fail 0/u);
  assert.equal(gitIn(host, ["config", "--get", "core.bare"]), "false");
  assert.ok(
    readFileSync(index).equals(before),
    "a fixture reached the hook's index",
  );
});
