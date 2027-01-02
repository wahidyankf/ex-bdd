// Tests scripts/release.mjs in real temporary Git repositories, with Mix and push mocked. No network or publish. It runs
// on the CI matrix too, through `mix validate`, so it uses only Node built-ins.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { createFixture } from "./lib/release-fixture.mjs";
import { captureSync } from "./lib/process.mjs";

const PUBLISHED = /hex\.publish|^push /mu;

/**
 * Runs the fixture's copy of the script.
 * @param {import("./lib/release-fixture.mjs").Fixture} fixture
 * @param {string[]} args
 * @param {Record<string, string>} [env]
 * @returns {{ status: number, output: string }}
 */
function release(fixture, args, env = {}) {
  const run = captureSync(
    process.execPath,
    [path.join(fixture.repo, "scripts/release.mjs"), ...args],
    { cwd: fixture.repo, env: { ...fixture.env, ...env } },
  );
  return { output: run.stdout + run.stderr, status: run.status };
}

/**
 * A release that must fail, and must neither publish nor push.
 * @param {import("./lib/release-fixture.mjs").Fixture} fixture
 * @param {RegExp} reason
 * @param {{ version?: string, env?: Record<string, string> }} [options]
 */
function rejects(fixture, reason, { version = "1.0.0", env } = {}) {
  const run = release(fixture, [version], env);
  assert.equal(run.status, 1, run.output);
  assert.match(run.output, reason);
  assert.doesNotMatch(fixture.calls(), PUBLISHED, "published or pushed");
}

/**
 * @param {import("./lib/release-fixture.mjs").Fixture} fixture
 * @returns {string}
 */
function tags(fixture) {
  return fixture.git("tag", "--list");
}

const DIRTY = /Commit or remove all tracked and untracked changes first/u;

await test("dirty_tracked", (context) => {
  const fixture = createFixture(context);
  fixture.append("README.md", "dirty\n");
  rejects(fixture, DIRTY);
});

await test("dirty_staged", (context) => {
  const fixture = createFixture(context);
  fixture.append("README.md", "dirty\n");
  fixture.git("add", "README.md");
  rejects(fixture, DIRTY);
});

await test("dirty_untracked", (context) => {
  const fixture = createFixture(context);
  fixture.put("new.txt", "stray\n");
  rejects(fixture, DIRTY);
});

await test("dirty_ignored_package", (context) => {
  const fixture = createFixture(context);
  fixture.put("lib/stray.ex", "stray\n");
  rejects(fixture, /Package file is not committed: lib\/stray\.ex/u);
});

await test("wrong_branch", (context) => {
  const fixture = createFixture(context);
  fixture.git("checkout", "-qb", "feature");
  rejects(fixture, /Releases must be on main/u);
});

await test("wrong_version", (context) => {
  rejects(
    createFixture(context),
    /Version in mix\.exs \(1\.0\.0\) does not match 2\.0\.0/u,
    { version: "2.0.0" },
  );
});

await test("wrong_local_tag", (context) => {
  const fixture = createFixture(context);
  fixture.git("tag", "v1.0.0");
  fixture.git("commit", "--allow-empty", "-qm", "next");
  rejects(fixture, /Local tag v1\.0\.0 points to a different commit/u);
});

await test("wrong_remote_tag", (context) => {
  const fixture = createFixture(context);
  fixture.git("tag", "-a", "v1.0.0", "-m", "release");
  // The real Git sends the tag to the local bare origin; the stub would only record the push.
  const pushed = captureSync(
    String(fixture.env.REAL_GIT),
    ["push", "-q", "origin", "refs/tags/v1.0.0"],
    { cwd: fixture.repo, env: fixture.env },
  );
  assert.equal(pushed.status, 0, pushed.stderr);
  fixture.git("tag", "-d", "v1.0.0");
  fixture.git("commit", "--allow-empty", "-qm", "next");
  rejects(fixture, /Remote tag v1\.0\.0 points to a different commit/u);
});

/** @type {[string, RegExp][]} */
const MUTATIONS = [
  // The package check runs before the second clean check, and a changed packaged file fails it first.
  ["tracked", /Package differs from release commit: README\.md/u],
  ["untracked", DIRTY],
  ["ignored", /Package file is not committed: lib\/stray\.ex/u],
  ["commit", /HEAD changed during validation/u],
];
await Promise.all(
  MUTATIONS.map(([mutation, reason]) =>
    test(`mutation_${mutation}`, (context) => {
      rejects(createFixture(context), reason, {
        env: { MUTATION: mutation },
      });
    }),
  ),
);

await test("failure_validate", (context) => {
  rejects(createFixture(context), /^/u, {
    env: { FAIL_COMMAND: "validate" },
  });
});

await test("failure_hex.publish", (context) => {
  const fixture = createFixture(context);
  const run = release(fixture, ["1.0.0"], { FAIL_COMMAND: "hex.publish" });
  assert.equal(run.status, 1, run.output);
  assert.doesNotMatch(fixture.calls(), /^push /mu);
  assert.equal(tags(fixture), "");
});

// Fails any invocation of this task, including the release output path.
await test("failure_package_build", (context) => {
  rejects(createFixture(context), /^/u, {
    env: { FAIL_COMMAND: "hex.build" },
  });
});

await test("check_only", (context) => {
  const fixture = createFixture(context);
  const run = release(fixture, ["1.0.0", "--check"]);
  assert.equal(run.status, 0, run.output);
  assert.doesNotMatch(fixture.calls(), PUBLISHED);
  assert.equal(tags(fixture), "");
  assert.match(fixture.calls(), /^test validate$/mu);
  assert.match(
    run.output,
    /Release v1\.0\.0 validated; nothing published or pushed\./u,
  );
});

await Promise.all(
  ["new", "lightweight", "annotated"].map((tagType) =>
    test(`success_${tagType}`, (context) => {
      const fixture = createFixture(context);
      if (tagType === "lightweight") {
        fixture.git("tag", "v1.0.0");
      }
      if (tagType === "annotated") {
        fixture.git("tag", "-a", "v1.0.0", "-m", "release");
        captureSync(
          String(fixture.env.REAL_GIT),
          ["push", "-q", "origin", "refs/tags/v1.0.0"],
          { cwd: fixture.repo, env: fixture.env },
        );
      }
      const run = release(fixture, ["1.0.0"]);
      assert.equal(run.status, 0, run.output);
      assert.equal(
        fixture.git("rev-parse", "v1.0.0^{commit}"),
        fixture.git("rev-parse", "HEAD"),
      );
      assert.match(fixture.calls(), /^dev hex\.publish$/mu);
      assert.match(fixture.calls(), /^push push --atomic /mu);
      assert.ok(
        run.output.includes(
          "https://github.com/wahidyankf/ex-bdd/releases/new?tag=v1.0.0",
        ),
        run.output,
      );
      assert.doesNotMatch(run.output, /huddlz-hq/u);
    }),
  ),
);

await test("the script finds its own repository from any directory", (context) => {
  const fixture = createFixture(context);
  const run = captureSync(
    process.execPath,
    [path.join(fixture.repo, "scripts/release.mjs"), "1.0.0", "--check"],
    { cwd: import.meta.dirname, env: fixture.env },
  );
  assert.equal(run.status, 0, run.stderr);
});
