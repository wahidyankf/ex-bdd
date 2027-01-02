// Test support for the release script: a real temporary Git repository with a local bare origin, and stand-ins for
// mix and for git push. No case reaches the network or publishes anything.
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { envWithout } from "./process.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const EXECUTABLE_MODE = 0o755;
const SCRIPTS = [
  "scripts/release.mjs",
  "scripts/lib/release.mjs",
  "scripts/lib/process.mjs",
  "scripts/lib/scratch.mjs",
];
// A push is recorded and never sent. Every other Git command reaches the real Git.
const GIT_STUB = [
  "#!/bin/sh",
  'if [ "$1" = push ]; then',
  '  echo "push $*" >>"$CALLS"',
  `  exit "\${FAIL_PUSH:-0}"`,
  "fi",
  `if [ "$1" = "\${FAIL_GIT:-}" ]; then`,
  '  echo "stub-git: $1 failed" >&2',
  "  exit 128",
  "fi",
  'exec "$REAL_GIT" "$@"',
  "",
].join("\n");
// MUTATION changes the checkout or the build while the release runs, and FAIL_COMMAND fails one mix task.
const MIX_STUB = [
  "#!/bin/sh",
  "set -eu",
  `echo "\${MIX_ENV:-unset} $*" >>"$CALLS"`,
  `[ "$1" != "\${FAIL_COMMAND:-}" ] || exit 1`,
  'if [ "$1" = validate ]; then',
  `  case "\${MUTATION:-}" in`,
  "  tracked) echo changed >>README.md ;;",
  "  untracked) echo stray >stray.txt ;;",
  "  ignored) echo stray >lib/stray.ex ;;",
  '  commit) "$REAL_GIT" commit --allow-empty -qm moved ;;',
  "  *) ;;",
  "  esac",
  "fi",
  'if [ "$1" = hex.publish ]; then',
  `  case "\${MUTATION:-}" in`,
  "  publish-dirties) echo changed >>README.md ;;",
  '  publish-tags) "$REAL_GIT" tag v1.0.0 ;;',
  "  *) ;;",
  "  esac",
  "fi",
  'if [ "$1" = hex.build ] && [ "$#" -gt 1 ]; then',
  "  build=$(mktemp -d)",
  `  case "\${PACKAGE:-}" in`,
  '  empty) tar -czf "$build/contents.tar.gz" -T /dev/null ;;',
  "  differs)",
  '    mkdir "$build/edit"',
  '    cp mix.exs "$build/edit/"',
  '    echo other >"$build/edit/README.md"',
  '    tar -czf "$build/contents.tar.gz" -C "$build/edit" mix.exs README.md',
  "    ;;",
  "  link)",
  '    mkdir -p "$build/edit"',
  '    cp mix.exs "$build/edit/"',
  '    ln -s mix.exs "$build/edit/alias.exs"',
  '    tar -czf "$build/contents.tar.gz" -C "$build/edit" mix.exs alias.exs',
  "    ;;",
  '  broken) echo "not gzip" >"$build/contents.tar.gz" ;;',
  '  *) tar -czf "$build/contents.tar.gz" mix.exs README.md lib ;;',
  "  esac",
  '  tar -cf "$3" -C "$build" contents.tar.gz',
  '  rm -rf "$build"',
  "fi",
  "",
].join("\n");

/**
 * @typedef {{
 *   base: string,
 *   repo: string,
 *   env: NodeJS.ProcessEnv,
 *   git: (...args: string[]) => string,
 *   append: (name: string, text: string) => void,
 *   put: (name: string, text: string) => void,
 *   calls: () => string,
 * }} Fixture
 */

/**
 * A clean repository on main, at version 1.0.0, with an origin that holds no tag.
 * @param {import("node:test").TestContext} context
 * @returns {Fixture}
 */
export function createFixture(context) {
  const base = mkdtempSync(path.join(os.tmpdir(), "release-test-"));
  context.after(() => {
    rmSync(base, { force: true, recursive: true });
  });
  const bin = path.join(base, "bin");
  const repo = path.join(base, "repo");
  const calls = path.join(base, "calls");
  mkdirSync(bin);
  for (const [name, text] of [
    ["git", GIT_STUB],
    ["mix", MIX_STUB],
  ]) {
    const target = path.join(bin, String(name));
    writeFileSync(target, String(text));
    chmodSync(target, EXECUTABLE_MODE);
  }
  writeFileSync(calls, "");
  const realGit = execFileSync("/bin/sh", ["-c", "command -v git"], {
    encoding: "utf8",
  }).trim();
  const selectors = Object.keys(process.env).filter((name) =>
    name.startsWith("GIT_"),
  );
  const env = {
    ...envWithout(process.env, [...selectors, "MIX_ENV"]),
    CALLS: calls,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    REAL_GIT: realGit,
    TMPDIR: base,
  };
  /**
   * @param {...string} args
   * @returns {string}
   */
  const git = (...args) =>
    execFileSync(realGit, args, { cwd: repo, encoding: "utf8", env }).trim();
  /**
   * @param {string} name
   * @param {string} text
   */
  const put = (name, text) => {
    mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    writeFileSync(path.join(repo, name), text);
  };
  mkdirSync(repo);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Release test");
  for (const name of SCRIPTS) {
    mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    copyFileSync(path.join(root, name), path.join(repo, name));
  }
  put("mix.exs", '@version "1.0.0"\n');
  put("lib/source.ex", "source\n");
  put("README.md", "readme\n");
  put(".gitignore", "lib/stray.ex\n");
  git("add", ".");
  git("commit", "-qm", "initial");
  const remote = path.join(base, "remote");
  git("init", "--bare", "-q", remote);
  git("remote", "add", "origin", remote);
  return {
    append: (name, text) => {
      writeFileSync(path.join(repo, name), text, { flag: "a" });
    },
    base,
    calls: () => readFileSync(calls, "utf8"),
    env,
    git,
    put,
    repo,
  };
}
