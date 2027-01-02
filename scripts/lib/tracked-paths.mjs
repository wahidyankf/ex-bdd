// The tracked-path guard: refuses a forbidden path anywhere in the Git index. `env validate` judges the changes staged
// against HEAD, and a pull-request checkout stages nothing, so it is shown the whole index instead: a copy of it beside
// an empty Git directory, where every path is new. The patterns stay in `environment.staged` in repo-config.yml. Only
// names are judged; no file is opened for them.
import fs from "node:fs";
import path from "node:path";
import {
  capture,
  envWithout,
  linesOf,
  stdio,
  stripTrailingNewlines,
} from "./process.mjs";
import { makeScratch, temporaryParent } from "./scratch.mjs";

const EXIT_FAILURE = 1;
// `allowed` takes exact paths only, so the one template each consumer may keep leaves the copy first. A template in a
// protected folder stays, as the agent policy protects the whole folder.
const KEPT_PATHSPECS = [
  ":(glob)**/.env.example",
  ":(exclude,glob,icase)**/secrets/**",
  ":(exclude,glob,icase)**/credentials/**",
];

/**
 * The Git and RHINO commands a run uses. A test replaces them to reach the failure paths a healthy repository never
 * hits.
 * @typedef {{ capture: typeof capture }} Commands
 */

/**
 * The guard's steps once the scratch directory exists.
 * @param {{ root: string, env: NodeJS.ProcessEnv, io: typeof stdio, commands: Commands, scratch: string,
 *   indexPath: string, trackedAny: boolean }} run
 * @returns {Promise<number>}
 */
async function guard({
  root,
  env,
  io,
  commands,
  scratch,
  indexPath,
  trackedAny,
}) {
  const copyPath = path.join(scratch, "index");
  try {
    fs.copyFileSync(path.resolve(root, indexPath), copyPath);
  } catch {
    io.err(`cp: cannot copy ${indexPath}\n`);
    return EXIT_FAILURE;
  }
  const selectors = await commands.capture(
    "git",
    ["rev-parse", "--local-env-vars"],
    { cwd: root, env },
  );
  io.err(selectors.stderr);
  const scrubbed = envWithout(
    env,
    selectors.status === 0 ? linesOf(selectors.stdout) : [],
  );
  const copyEnv = { ...scrubbed, GIT_INDEX_FILE: copyPath };

  // A path need not be UTF-8, so the listing keeps every byte from one command to the next.
  const listed = await commands.capture(
    "git",
    ["ls-files", "-z", "--", ...KEPT_PATHSPECS],
    { cwd: root, encoding: "latin1", env: copyEnv },
  );
  io.err(listed.stderr);
  const removed = await commands.capture(
    "git",
    ["update-index", "-z", "--force-remove", "--stdin"],
    { cwd: root, env: copyEnv, input: Buffer.from(listed.stdout, "latin1") },
  );
  io.err(removed.stderr);
  // Either failure stops the run, the later one first, as a pipeline under pipefail does.
  const pipeline = removed.status === 0 ? listed.status : removed.status;
  if (pipeline !== 0) {
    return pipeline;
  }

  const emptyDir = path.join(scratch, "empty");
  const initialized = await commands.capture("git", ["init", "-q", emptyDir], {
    cwd: root,
    env: scrubbed,
  });
  io.err(initialized.stderr);
  if (initialized.status !== 0) {
    return initialized.status;
  }
  const validate = await commands.capture(
    path.join(root, "rhino"),
    ["env", "validate"],
    {
      cwd: root,
      env: {
        ...scrubbed,
        GIT_DIR: path.join(emptyDir, ".git"),
        GIT_INDEX_FILE: copyPath,
        GIT_WORK_TREE: root,
      },
    },
  );
  const report = stripTrailingNewlines(validate.stdout + validate.stderr);
  io.out(`${report}\n`);
  if (validate.status !== 0) {
    return validate.status;
  }
  // A pass that judged nothing is no pass while the index tracks files.
  if (trackedAny && !/checked [1-9][0-9]* /u.test(report)) {
    io.err("[tracked-paths] the guard judged no file of a non-empty index\n");
    return EXIT_FAILURE;
  }
  return 0;
}

/**
 * Refuses a forbidden path anywhere in the Git index of the checkout at root.
 * @param {{ root: string, env?: NodeJS.ProcessEnv, io?: typeof stdio, commands?: Commands }} options
 * @returns {Promise<number>}
 */
export async function runTrackedPathGuard({
  root,
  env = process.env,
  io = stdio,
  commands = { capture },
}) {
  // The index path and the tracked list are read before the Git variables are cleared, because a hook names the
  // index it is committing.
  const indexed = await commands.capture(
    "git",
    ["rev-parse", "--git-path", "index"],
    { cwd: root, env },
  );
  io.err(indexed.stderr);
  if (indexed.status !== 0) {
    return indexed.status;
  }
  const tracked = await commands.capture("git", ["ls-files"], {
    cwd: root,
    env,
  });
  io.err(tracked.stderr);
  if (tracked.status !== 0) {
    return tracked.status;
  }
  let scratch;
  try {
    scratch = makeScratch("tracked-paths.", temporaryParent(env));
  } catch {
    io.err("check-tracked-paths.mjs: cannot create a scratch directory\n");
    return EXIT_FAILURE;
  }
  try {
    return await guard({
      commands,
      env,
      indexPath: stripTrailingNewlines(indexed.stdout),
      io,
      root,
      scratch: scratch.dir,
      trackedAny: stripTrailingNewlines(tracked.stdout) !== "",
    });
  } finally {
    scratch.dispose();
  }
}
