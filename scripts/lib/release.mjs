// The release steps. The version and changelog must already be committed, and --check never publishes or pushes.
// `mix validate` runs its test on the CI matrix with the runner's preinstalled Node.js, so it uses built-ins only.
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { captureSync, inherit, linesOf, stdio, StopError } from "./process.mjs";
import { temporaryParent, withScratch } from "./scratch.mjs";

const USAGE = "Usage: node scripts/release.mjs <version> [--check]";
const VERSION_LINE = /^[ \t\v\f\r]*@version "(?<version>[^"]*)"/u;
const RELEASES = "https://github.com/wahidyankf/ex-bdd/releases/new?tag=";
const MAX_ARGUMENTS = 2;

/**
 * @typedef {{ root: string, env: NodeJS.ProcessEnv, io: typeof stdio }} Run
 * @typedef {Run & { version: string, tag: string, commit: string }} Release
 */

/**
 * @param {string} message
 * @returns {never}
 */
function fail(message) {
  throw new StopError(1, `Error: ${message}\n`);
}

/**
 * Runs Git and hands back what it did, with its stderr passed on.
 * @param {Run} run
 * @param {string[]} args
 * @returns {{ status: number, stdout: string }}
 */
function git({ root, env, io }, args) {
  const result = captureSync("git", args, { cwd: root, env });
  io.err(result.stderr);
  return { status: result.status, stdout: result.stdout.trim() };
}

/**
 * Runs Git, and ends the release with Git's status when it fails.
 * @param {Run} run
 * @param {string[]} args
 * @returns {string}
 */
function mustGit(run, args) {
  const result = git(run, args);
  if (result.status !== 0) {
    throw new StopError(result.status);
  }
  return result.stdout;
}

/**
 * Runs a program on this process's streams, and ends the release with its status when it fails.
 * @param {Run} run
 * @param {string} command
 * @param {string[]} args
 * @param {Record<string, string>} [extra]
 */
async function must({ root, env }, command, args, extra = {}) {
  const status = await inherit(command, args, {
    cwd: root,
    env: { ...env, ...extra },
  });
  if (status !== 0) {
    throw new StopError(status);
  }
}

/** @param {Release} release */
function assertClean(release) {
  if (git(release, ["branch", "--show-current"]).stdout !== "main") {
    fail("Releases must be on main");
  }
  if (git(release, ["rev-parse", "HEAD"]).stdout !== release.commit) {
    fail("HEAD changed during validation");
  }
  const status = git(release, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  if (status.status !== 0) {
    fail("cannot read the working tree status");
  }
  if (status.stdout !== "") {
    fail("Commit or remove all tracked and untracked changes first");
  }
}

/** @param {Release} release */
function assertTag(release) {
  const { tag, commit } = release;
  const ref = `refs/tags/${tag}`;
  if (
    git(release, ["show-ref", "--verify", "--quiet", ref]).status === 0 &&
    git(release, ["rev-parse", `${ref}^{commit}`]).stdout !== commit
  ) {
    fail(`Local tag ${tag} points to a different commit`);
  }
  // Check remote tags too, including the peeled commit of annotated tags, which Git lists last.
  const remote = mustGit(release, [
    "ls-remote",
    "--tags",
    "origin",
    ref,
    `${ref}^{}`,
  ]);
  const last = linesOf(remote).at(-1)?.split("\t", 1).join("");
  if (last !== undefined && last !== commit) {
    fail(`Remote tag ${tag} points to a different commit`);
  }
}

/** @param {Release} release */
function assertVersion({ root, version }) {
  let text;
  try {
    text = readFileSync(path.join(root, "mix.exs"), "utf8");
  } catch {
    fail("cannot read mix.exs");
  }
  const current = text
    .split("\n")
    .flatMap((line) => VERSION_LINE.exec(line)?.groups?.version ?? [])
    .join("\n");
  if (current !== version) {
    fail(`Version in mix.exs (${current}) does not match ${version}`);
  }
}

/**
 * Every entry below a directory. A symbolic link is an entry of its own and is not followed.
 * @param {string} dir
 * @returns {import("node:fs").Dirent[]}
 */
function entriesBelow(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? entriesBelow(path.join(dir, entry.name))
      : Object.assign(entry, { parentPath: dir }),
  );
}

/**
 * Inspects the actual Hex file selection, including ignored files. Every packaged byte must come from the release
 * commit, not a stray file under lib/ or docs/.
 * @param {Release} release
 * @param {string} scratch
 */
async function inspectPackage(release, scratch) {
  const { commit, env, io, root } = release;
  const tarball = path.join(scratch, "package.tar");
  const unpacked = path.join(scratch, "package");
  await must(release, "mix", ["hex.build", "--output", tarball], {
    MIX_ENV: "dev",
  });
  mkdirSync(unpacked);
  await must(release, "tar", [
    "-xf",
    tarball,
    "-C",
    scratch,
    "contents.tar.gz",
  ]);
  await must(release, "tar", [
    "-xzf",
    path.join(scratch, "contents.tar.gz"),
    "-C",
    unpacked,
  ]);
  const entries = entriesBelow(unpacked);
  const files = entries.filter((entry) => entry.isFile());
  if (files.length === 0) {
    fail("Package is empty");
  }
  for (const entry of files) {
    const file = path.join(entry.parentPath, entry.name);
    const name = path.relative(unpacked, file).split(path.sep).join("/");
    // Latin-1 maps each byte to one character, so equal text means equal bytes.
    const committed = captureSync("git", ["show", `${commit}:${name}`], {
      cwd: root,
      encoding: "latin1",
      env,
    });
    if (committed.status !== 0) {
      io.err(committed.stderr);
      fail(`Package file is not committed: ${name}`);
    }
    if (readFileSync(file, "latin1") !== committed.stdout) {
      fail(`Package differs from release commit: ${name}`);
    }
  }
  if (entries.some((entry) => entry.isSymbolicLink())) {
    fail("Package contains symbolic links");
  }
}

/**
 * Validates the checked-out commit, then publishes, tags, and pushes it unless only a check was asked.
 * @param {Release} release
 * @param {boolean} checkOnly
 */
async function publish(release, checkOnly) {
  const { commit, env, io, tag } = release;
  assertClean(release);
  assertVersion(release);
  assertTag(release);

  await must(release, "mix", ["validate"], { MIX_ENV: "test" });
  await withScratch(
    "release.",
    (scratch) => inspectPackage(release, scratch),
    temporaryParent(env, os.tmpdir()),
  );

  assertClean(release);
  assertTag(release);
  if (checkOnly) {
    io.out(`Release ${tag} validated; nothing published or pushed.\n`);
    return;
  }

  await must(release, "mix", ["hex.publish"], { MIX_ENV: "dev" });
  // Do not tag a changed checkout even if publishing succeeded.
  assertClean(release);
  const ref = `refs/tags/${tag}`;
  if (git(release, ["show-ref", "--verify", "--quiet", ref]).status !== 0) {
    await must(release, "git", ["tag", tag, commit]);
  }
  await must(release, "git", [
    "push",
    "--atomic",
    "origin",
    `${commit}:refs/heads/main`,
    ref,
  ]);
  io.out(`Release ${tag} complete!\n`);
  io.out(`Create GitHub release: ${RELEASES}${tag}\n`);
}

/**
 * Releases the version the arguments name from the repository at root.
 * @param {{ argv: readonly string[], root: string, env?: NodeJS.ProcessEnv, io?: typeof stdio }} options
 * @returns {Promise<number>}
 */
export async function runRelease({
  argv,
  root,
  env = process.env,
  io = stdio,
}) {
  try {
    const [version, flag] = argv;
    if (
      version === undefined ||
      argv.length > MAX_ARGUMENTS ||
      (flag !== undefined && flag !== "--check")
    ) {
      fail(USAGE);
    }
    const run = { env, io, root };
    const tag = `v${version}`;
    if (git(run, ["check-ref-format", `refs/tags/${tag}`]).status !== 0) {
      fail("Invalid release tag");
    }
    const commit = mustGit(run, ["rev-parse", "HEAD"]);
    await publish({ ...run, commit, tag, version }, flag === "--check");
    return 0;
  } catch (error) {
    if (!(error instanceof StopError)) {
      throw error;
    }
    io.err(error.message);
    return error.status;
  }
}
