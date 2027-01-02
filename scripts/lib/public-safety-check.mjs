// The gate: decides what is outbound at each surface, collects it from Git, and hands it to the leaf. The leaf decides
// whether any of it is prohibited. The surface comes from the environment and is never inferred.
import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { temporaryParent } from "./scratch.mjs";
import {
  addRangeHistory,
  gitText,
  SCREENED_CHANGES,
} from "./public-safety-history.mjs";
import { runPreflight } from "./public-safety-preflight.mjs";
import {
  guarded,
  newScope,
  run,
  SCAN_PREFIX,
  scanError,
  withInterruptWatch,
} from "./public-safety-scan.mjs";
import {
  bytesOf,
  isCommitId,
  nulList,
  nulRecords,
} from "./public-safety-text.mjs";

const ABSENT_CODES = new Set(["ENOENT", "ENOTDIR", "ELOOP"]);
const TRAILING_NEWLINES = /\n+$/u;
const TREE = ["ls-files", "-z"];
const STAGED = ["diff", "--cached", "--name-only", "-z", SCREENED_CHANGES];

/** @typedef {(string | Buffer)[]} Args */

/**
 * The state of one gate run.
 * @typedef {{
 *   defaultTerms: string,
 *   env: NodeJS.ProcessEnv,
 *   listCount: number,
 *   lists: string,
 *   scope: import("./public-safety-scan.mjs").Scope,
 * }} Gate
 */

/**
 * Runs the leaf over the arguments. No argument means nothing to screen, which is clean.
 * @param {Gate} gate
 * @param {string} surface
 * @param {Args} args
 * @param {string} [cwd] - where relative paths are read from
 * @returns {Promise<number>}
 */
async function leaf({ defaultTerms, scope }, surface, args, cwd = scope.cwd) {
  if (args.length === 0) {
    return 0;
  }
  return runPreflight(["--surface", surface, ...args], {
    defaultTerms,
    scope: { ...scope, cwd },
  });
}

/**
 * Text arguments of the leaf, one per value.
 * @param {...(string | Buffer)} values
 * @returns {Args}
 */
function texts(...values) {
  return values.flatMap((value) => ["--text", value]);
}

/**
 * A list argument of the leaf, or no argument when there is no list.
 * @param {string} flag
 * @param {string | undefined} file
 * @returns {Args}
 */
function listed(flag, file) {
  return file === undefined ? [] : [flag, file];
}

/**
 * Tells whether a listed path names a regular file. A path that cannot be read at all refuses the scan.
 * @param {string} root
 * @param {string} record - a byte string
 * @returns {boolean}
 */
function isFile(root, record) {
  try {
    return statSync(
      Buffer.concat([Buffer.from(`${root}/`), bytesOf(record)]),
    ).isFile();
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : "";
    if (ABSENT_CODES.has(String(code))) {
      return false;
    }
    return scanError("cannot read a listed path's type");
  }
}

/**
 * Writes a list file for the leaf when it has entries.
 * @param {Gate} gate
 * @param {readonly string[]} entries
 * @returns {string | undefined}
 */
function writeList(gate, entries) {
  if (entries.length === 0) {
    return;
  }
  gate.listCount += 1;
  const file = path.join(gate.lists, `list-${gate.listCount}`);
  writeFileSync(file, nulList(entries));
  return file;
}

/**
 * Screens the paths a Git command lists: every file is content, and every path is a name. Paths go to the leaf in list
 * files, because one argument per path overflows the host's limit on a large tree. A failed listing refuses the scan.
 * @param {Gate} gate
 * @param {readonly string[]} listing - the Git arguments that list the paths
 * @param {string} surface
 * @returns {Promise<number>}
 */
async function screenPaths(gate, listing, surface) {
  const reply = await run(gate.scope, "git", listing);
  if (reply.status !== 0) {
    scanError("cannot list the paths to screen");
  }
  const names = nulRecords(reply.stdout);
  const files = names.filter((name) => isFile(gate.scope.cwd, name));
  return leaf(gate, surface, [
    ...listed("--file-list", writeList(gate, files)),
    ...listed("--names-list", writeList(gate, names)),
  ]);
}

/**
 * The branch name, or the short commit when HEAD is detached.
 * @param {Gate} gate
 * @returns {Promise<Buffer>}
 */
async function currentRef({ scope }) {
  const branch = await run(scope, "git", [
    "symbolic-ref",
    "--quiet",
    "--short",
    "HEAD",
  ]);
  if (branch.status === 0) {
    return bytesOf(branch.stdout.replace(TRAILING_NEWLINES, ""));
  }
  return bytesOf(
    await gitText(
      scope,
      ["rev-parse", "--short", "HEAD"],
      "cannot name the checked ref",
    ),
  );
}

/**
 * The ref name and head message, then the checked-out tree.
 * @param {Gate} gate
 * @returns {Promise<number>}
 */
async function screenHead(gate) {
  const ref = await currentRef(gate);
  // An unreadable message blocks the scan: an empty one would screen nothing for the commit.
  const message = await gitText(
    gate.scope,
    ["log", "-1", "--format=%B", "HEAD"],
    "cannot read the HEAD message",
  );
  const status = await leaf(gate, "ref", texts(ref, bytesOf(message)));
  return status === 0 ? screenPaths(gate, TREE, "baseline") : status;
}

/**
 * Screens a declared range: its IDs, its messages, the names it changes, and the lines each commit adds.
 * @param {Gate} gate
 * @param {string} base
 * @param {string} head
 * @returns {Promise<number>}
 */
async function screenRange(gate, base, head) {
  const ref = await leaf(gate, "ref", texts(base, head));
  if (ref !== 0) {
    return ref;
  }
  if (!isCommitId(base) || !isCommitId(head)) {
    scanError("range input is not a commit ID");
  }
  const messages = await gitText(
    gate.scope,
    ["log", "--format=%B", `${base}..${head}`],
    "cannot read the range's messages",
  );
  const commits = await leaf(gate, "commit", texts(bytesOf(messages)));
  if (commits !== 0) {
    return commits;
  }
  const { files, history, names } = await addRangeHistory(
    gate.scope,
    gate.lists,
    base,
    head,
  );
  const named = await leaf(gate, "diff", listed("--names-list", names));
  if (named !== 0) {
    return named;
  }
  // The leaf runs inside the history directory, so a finding is labelled <commit>/<path>:<line>.
  return leaf(gate, "diff", listed("--file-list", files), history);
}

/** @type {Readonly<Record<string, (gate: Gate) => Promise<number>>>} */
const DISPATCH = {
  "commit-msg": async (gate) => {
    const message = gate.env.PUBLIC_SAFETY_MESSAGE;
    if (message === undefined) {
      scanError("commit-msg received no declared message");
    }
    return leaf(gate, "commit", texts(message, await currentRef(gate)));
  },
  main: screenHead,
  // The tracked tree first: a leak already committed does not become safe because this change did not introduce it.
  "pre-commit": async (gate) => {
    const tracked = await screenPaths(gate, TREE, "baseline");
    return tracked === 0 ? screenPaths(gate, STAGED, "diff") : tracked;
  },
  "pre-push": async (gate) => {
    const { PUBLIC_SAFETY_BASE: base, PUBLIC_SAFETY_HEAD: head } = gate.env;
    if (!base || !head) {
      scanError("pre-push received no declared range");
    }
    return screenRange(gate, base, head);
  },
  "pull-request": async (gate) => {
    const {
      PUBLIC_SAFETY_BASE: base,
      PUBLIC_SAFETY_HEAD: head,
      PUBLIC_SAFETY_MESSAGE: message,
    } = gate.env;
    if (message !== undefined) {
      return leaf(gate, "commit", texts(message));
    }
    if (!base && !head) {
      return screenHead(gate);
    }
    if (!base || !head) {
      scanError("pull-request range is incomplete");
    }
    return screenRange(gate, base, head);
  },
};

/**
 * The dispatch of a surface named by the environment. A missing or unknown surface is a scan error, not a default.
 * @param {string} surface
 * @returns {(gate: Gate) => Promise<number>}
 */
function dispatchFor(surface) {
  if (surface === "") {
    scanError("RHINO_GATE_SURFACE is unset");
  }
  const dispatch = Object.hasOwn(DISPATCH, surface)
    ? DISPATCH[surface]
    : undefined;
  return dispatch ?? scanError("RHINO_GATE_SURFACE is not a known surface");
}

/**
 * Finds the repository and the surface, then screens it in a working directory that is removed on every way out.
 * @param {import("./public-safety-scan.mjs").Scope} base
 * @param {string} here - the scripts directory the entry is in
 * @returns {Promise<number>}
 */
async function gateRun(base, here) {
  const { env } = base;
  const root = await gitText(
    base,
    ["-C", here, "rev-parse", "--show-toplevel"],
    "not inside a Git repository",
  );
  const surface = env.RHINO_GATE_SURFACE ?? "";
  const dispatch = dispatchFor(surface);
  let lists;
  try {
    lists = mkdtempSync(
      path.join(temporaryParent(env), "public-safety-lists."),
    );
  } catch {
    scanError("cannot create a working directory");
  }
  try {
    const status = await dispatch({
      defaultTerms: path.join(here, "public-safety", "shape-terms.txt"),
      env,
      listCount: 0,
      lists,
      scope: { ...base, cwd: bytesOf(root).toString("utf8") },
    });
    if (status === 0) {
      base.sinks.out(`${SCAN_PREFIX} ${surface}: clean\n`);
    }
    return status;
  } finally {
    rmSync(lists, { force: true, recursive: true });
  }
}

/**
 * Runs the gate for the surface the environment names.
 * @param {{ env: NodeJS.ProcessEnv, here: string, sinks?: import("./public-safety-scan.mjs").Sinks }} input
 * @returns {Promise<number>}
 */
export function runCheck({ env, here, sinks }) {
  const scope = newScope({ cwd: here, env, sinks });
  return withInterruptWatch(scope, () =>
    guarded(scope, () => gateRun(scope, here)),
  );
}
