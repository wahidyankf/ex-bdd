// Verify the tracked-path guard against the repository's own declared policy: a forbidden path anywhere in the Git index
// is refused, whether it is staged or already committed, as a pull-request checkout has it. Each case runs in a fixture
// repository it creates and removes; the checkout under test is never written.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { captureSync } from "./lib/process.mjs";

const root = path.resolve(import.meta.dirname, "..");
const ENTRY = "scripts/check-tracked-paths.mjs";
const LIBRARIES = ["process.mjs", "scratch.mjs", "tracked-paths.mjs"];
const EXIT_REFUSED = 1;
const SHELL_SIGNAL_BASE = 128;
// The statuses a shell reports for each signal, which the signal exit must still produce.
const SHELL_STATUS = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 };
const FORBIDDEN = [
  ".env",
  "apps/web/.env.production",
  "apps/web/.env.example.local",
  "apps/.env.example/.env",
  "repo-config.local.yml",
  "nested/agent-context.local.yml",
  ".claude/agents/a.md",
  ".codex/agents/a.toml",
  ".opencode/agents/a.md",
  ".commandcode/agents/a.md",
  ".pi/agents/a.md",
  ".agents/agents/a/AGENT.md",
  "secrets/token",
  "apps/web/secrets/key",
  "credentials/key",
  "apps/web/credentials/deep/key",
  "secrets/.env.example",
  "apps/web/credentials/.env.example",
  "Secrets/.env.example",
  "apps/web/CREDENTIALS/.env.example",
  "SECRETS/token",
  "apps/web/Credentials/key",
  ".ENV",
  "apps/web/.Env.local",
  "Repo-Config.LOCAL.yml",
  ".Claude/Agents/a.md",
  ".PI/agents/a.md",
  "hippo.local.json",
  "tools/hippo.local.json",
  "Hippo.LOCAL.json",
  ".claude/settings.local.json",
  "apps/web/.claude/settings.local.json",
  ".commandcode/taste/taste.md",
  ".serena/memories/note.md",
  ".serena/cache/index",
  ".serena/project.local.yml",
  ".rhino-adapter-transaction-1/a.md",
  "nested/.rhino-adapter-transaction-1/a.md",
];
// A preload that stands in for what can happen while the guard copies the index. The mode is set per run: noop skips
// the copy, and signal:NAME sends that signal to the guard right after the copy.
const PRELOAD = [
  'import fs from "node:fs";',
  "const copy = fs.copyFileSync;",
  'const mode = process.env.TRACKED_PATHS_TEST_COPY ?? "";',
  "fs.copyFileSync = (...args) => {",
  '  if (mode === "noop") {',
  "    return;",
  "  }",
  "  copy(...args);",
  '  if (mode.startsWith("signal:")) {',
  '    process.kill(process.pid, mode.slice("signal:".length));',
  "  }",
  "};",
  "",
].join("\n");

const work = realpathSync(
  mkdtempSync(path.join(os.tmpdir(), "tracked-paths-test-")),
);
const preload = path.join(work, "preload.mjs");
writeFileSync(preload, PRELOAD);
const fixture = path.join(work, "repo");
const linked = path.join(work, "linked");
const otherIndex = path.join(work, "other-index");

/**
 * The environment of a test child: Git's selector variables and global config are removed.
 * @param {Record<string, string>} [extra]
 * @returns {NodeJS.ProcessEnv}
 */
function isolatedEnv(extra = {}) {
  const selectors = captureSync("git", [
    "rev-parse",
    "--local-env-vars",
  ]).stdout.split("\n");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !selectors.includes(name)),
  );
  return {
    ...env,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_SYSTEM: os.devNull,
    ...extra,
  };
}

/**
 * Runs git in the fixture with a test identity and no excludes file.
 * @param {string[]} args
 * @param {Record<string, string>} [extra]
 */
function git(args, extra = {}) {
  const run = captureSync(
    "git",
    [
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.invalid",
      "-c",
      "core.excludesFile=/dev/null",
      ...args,
    ],
    { cwd: fixture, env: isolatedEnv(extra) },
  );
  assert.equal(run.status, 0, run.stderr);
}

/**
 * Creates synthetic files in the fixture.
 * @param {string[]} paths
 */
function put(paths) {
  for (const name of paths) {
    mkdirSync(path.dirname(path.join(fixture, name)), { recursive: true });
    writeFileSync(path.join(fixture, name), "synthetic\n");
  }
}

/** Starts a fresh fixture repository holding the guard, its libraries, the policy, and the rhino wrapper. */
function reset() {
  rmSync(fixture, { force: true, recursive: true });
  rmSync(linked, { force: true, recursive: true });
  mkdirSync(path.join(fixture, "scripts", "lib"), { recursive: true });
  const names = [
    ENTRY,
    ...LIBRARIES.map((name) => `scripts/lib/${name}`),
    "repo-config.yml",
    "rhino",
    "rhino.lock",
  ];
  for (const name of names) {
    copyFileSync(path.join(root, name), path.join(fixture, name));
  }
  captureSync("git", ["init", "-q", fixture], { env: isolatedEnv() });
  put(["README.md"]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "fixture"]);
}

/** @param {string[]} paths */
function stage(paths) {
  put(paths);
  git(["add", "-f", "--", ...paths]);
}

/** @param {string[]} paths */
function commitPaths(paths) {
  stage(paths);
  git(["commit", "-q", "-m", "paths"]);
}

/**
 * Runs the fixture's guard from a directory.
 * @param {{ cwd?: string, env?: Record<string, string> }} [options]
 * @returns {{ status: number, output: string }}
 */
function runGuard({ cwd = fixture, env = {} } = {}) {
  const run = captureSync(
    process.execPath,
    ["--import", pathToFileURL(preload).href, ENTRY],
    { cwd, env: isolatedEnv(env) },
  );
  return { output: run.stdout + run.stderr, status: run.status };
}

/** @param {Record<string, string>} [env] */
function allows(env) {
  const run = runGuard({ env });
  assert.equal(run.status, 0, `refused with ${run.status}: ${run.output}`);
}

/**
 * The guard must exit 1 and name the path.
 * @param {string} forbidden
 * @param {{ cwd?: string, env?: Record<string, string> }} [options]
 */
function refuses(forbidden, options) {
  const run = runGuard(options);
  assert.equal(run.status, EXIT_REFUSED, run.output);
  assert.ok(
    run.output.includes(forbidden),
    `the finding does not name ${forbidden}: ${run.output}`,
  );
}

// A root test.after hook can run before the later top-level tests, so the fixtures go when the process ends.
process.on("exit", () => {
  rmSync(work, { force: true, recursive: true });
});

await test("the tracked-path guard is present", () => {
  assert.ok(existsSync(path.join(root, ENTRY)));
});

await test("a clean tree is allowed", () => {
  reset();
  allows();
});

await test("tracked example templates are allowed, at the root and beside a consumer", () => {
  reset();
  commitPaths([
    ".env.example",
    "apps/web/.env.example",
    "repo-config.local.example.yml",
    "hippo.local.json.example",
  ]);
  allows();
});

// The name is put in the index directly, so no file system has to hold bytes that are not UTF-8.
await test("a tracked example template under a directory that is not UTF-8 is allowed", () => {
  reset();
  const notUtf8 = 255;
  const entry = Buffer.concat([
    Buffer.from(
      `100644 ${captureSync("git", ["rev-parse", "HEAD:README.md"], { cwd: fixture, env: isolatedEnv() }).stdout.trim()}\tapps/web-`,
    ),
    Buffer.from([notUtf8]),
    Buffer.from("/.env.example\0"),
  ]);
  const fed = spawnSync("git", ["update-index", "-z", "--index-info"], {
    cwd: fixture,
    env: isolatedEnv(),
    input: entry,
  });
  assert.equal(fed.status, 0, String(fed.stderr));
  git(["commit", "-q", "-m", "template"]);
  allows();
});

await test("tracked tool configuration beside machine-local tool files is allowed", () => {
  reset();
  commitPaths([
    ".serena/project.yml",
    ".serena/README.md",
    ".commandcode/settings.json",
    ".claude/settings.json",
  ]);
  allows();
});

await test("ordinary files whose names only mention a protected folder are allowed", () => {
  reset();
  commitPaths(["docs/secrets.md", "src/credentials.go"]);
  allows();
});

await Promise.all(
  FORBIDDEN.map((forbidden) =>
    test(`${forbidden} committed with nothing staged is refused`, () => {
      reset();
      commitPaths([forbidden]);
      refuses(forbidden);
    }),
  ),
);

await test("a forced add before its commit is refused", () => {
  reset();
  stage([".env"]);
  refuses(".env");
});

await test("a forced add of the local resource policy before its commit is refused", () => {
  reset();
  stage(["hippo.local.json"]);
  refuses("hippo.local.json");
});

await test("a staged removal of a tracked forbidden path is allowed", () => {
  reset();
  commitPaths([".env"]);
  git(["rm", "-q", "--cached", ".env"]);
  allows();
});

// A partial commit hands its hook another index.
await test("the default index without the path is allowed, and the index that Git names is refused", () => {
  reset();
  copyFileSync(path.join(fixture, ".git/index"), otherIndex);
  put([".env"]);
  git(["add", "-f", ".env"], { GIT_INDEX_FILE: otherIndex });
  allows();
  refuses(".env", { env: { GIT_INDEX_FILE: otherIndex } });
});

await test("a hook environment that names the Git directory is refused", () => {
  reset();
  stage([".env"]);
  refuses(".env", {
    env: { GIT_DIR: path.join(fixture, ".git"), GIT_WORK_TREE: fixture },
  });
});

await test("a linked worktree is refused", () => {
  reset();
  commitPaths([".env"]);
  git(["worktree", "add", "-q", linked, "-b", "linked"]);
  refuses(".env", { cwd: linked });
});

await test("an unreadable index does not pass", () => {
  reset();
  writeFileSync(path.join(fixture, ".git/index"), "not an index\n");
  assert.notEqual(runGuard().status, 0, "an unreadable index passes");
});

/** @type {Array<"SIGHUP" | "SIGINT" | "SIGTERM">} */
const SIGNALS = ["SIGHUP", "SIGINT", "SIGTERM"];
await Promise.all(
  SIGNALS.map((signal) =>
    test(`${signal} during the check ends the run with its shell status`, () => {
      reset();
      commitPaths([".pi/agents/a.md"]);
      const run = runGuard({
        env: { TRACKED_PATHS_TEST_COPY: `signal:${signal}` },
      });
      assert.equal(run.status, SHELL_STATUS[signal], run.output);
      assert.equal(
        SHELL_SIGNAL_BASE + os.constants.signals[signal],
        SHELL_STATUS[signal],
      );
    }),
  ),
);

await test("a check that judged no file of a non-empty index is refused and says so", () => {
  reset();
  commitPaths([".pi/agents/a.md"]);
  const run = runGuard({ env: { TRACKED_PATHS_TEST_COPY: "noop" } });
  assert.equal(run.status, EXIT_REFUSED, run.output);
  assert.ok(run.output.includes("judged no file"), run.output);
});
