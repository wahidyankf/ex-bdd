// The range history: every commit in a pushed or merged range is outbound on its own, because a later commit can delete
// a value that every clone still carries. Each commit contributes only the lines it added.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  eachInTurn,
  run,
  scanError,
  utf8NameOf,
} from "./public-safety-scan.mjs";
import {
  addedLines,
  bytesOf,
  isCommitId,
  nulList,
  nulRecords,
} from "./public-safety-text.mjs";

const SHORT_COMMIT_LENGTH = 12;
const TRAILING_NEWLINES = /\n+$/u;
/** The changes a listing screens: added, copied, modified, and renamed paths. */
export const SCREENED_CHANGES = "--diff-filter=ACMR";

/**
 * One changed path of a commit, as byte strings.
 * @typedef {{ old: string, next: string }} Change
 */

/**
 * The lists a range leaves for the leaf: the staged files in the history directory, and the names screened as text.
 * @typedef {{ files: string | undefined, history: string, names: string | undefined }} History
 */

/**
 * The commit a range step reads: its ID, its short label, and the diff its changes come from.
 * @typedef {{ id: string, short: string, diffArgs: readonly string[] }} Commit
 */

/**
 * Runs Git and returns its output without the trailing newlines. A failure refuses the scan.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {readonly string[]} args
 * @param {string} refusal
 * @returns {Promise<string>} a byte string
 */
export async function gitText(scope, args, refusal) {
  const reply = await run(scope, "git", args);
  if (reply.status !== 0) {
    scanError(refusal);
  }
  return reply.stdout.replace(TRAILING_NEWLINES, "");
}

/**
 * Parses the records of `git diff --name-status -z`: a status, a name, and for a rename the new name. A list that is
 * cut short refuses the scan.
 * @param {string} text
 * @returns {Change[]}
 */
export function parseChanges(text) {
  const truncated = "a commit's change list is truncated";
  const tokens = text.split("\0");
  if (tokens.pop() !== "") {
    scanError(truncated);
  }
  const take = tokens.values();
  const name = () => take.next().value ?? scanError(truncated);
  /** @type {Change[]} */
  const changes = [];
  for (const status of take) {
    const old = name();
    changes.push({ next: status.startsWith("R") ? name() : old, old });
  }
  return changes;
}

/**
 * The diff a commit's changes are read from. A merge contributes what it resolved beyond the automatic merge; any other
 * commit is compared with its first parent, or with the empty tree when it has none.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} id
 * @param {string} emptyTree
 * @returns {Promise<string[]>}
 */
async function diffFor(scope, id, emptyTree) {
  const verify = ["rev-parse", "--quiet", "--verify"];
  const merge = await run(scope, "git", [...verify, `${id}^2`]);
  if (merge.status === 0) {
    return ["show", "--format=", "--remerge-diff", id];
  }
  const parent = await run(scope, "git", [...verify, `${id}^1`]);
  const from =
    parent.status === 0
      ? parent.stdout.replace(TRAILING_NEWLINES, "")
      : emptyTree;
  return ["diff", from, id];
}

/**
 * The content of the blob a commit holds at a path. A path that is not UTF-8 has no name a program can be given, so its
 * object is found in the commit's tree.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} id
 * @param {string} name - a byte string
 * @returns {Promise<string>} a byte string
 */
async function blobOf(scope, id, name) {
  const refusal = "cannot read a binary addition";
  let object = `${id}:${utf8NameOf(name)}`;
  if (utf8NameOf(name) === null) {
    // A tree entry is "<mode> <type> <object>", a tab, and the path.
    const tree = await gitText(scope, ["ls-tree", "-z", "-r", id], refusal);
    const entry = nulRecords(tree).find((record) =>
      record.endsWith(`\t${name}`),
    );
    object = String(entry)
      .split("\t", 1)
      .join("")
      .split(" ")
      .slice(-1)
      .join("");
  }
  const blob = await run(scope, "git", ["cat-file", "blob", object]);
  if (blob.status !== 0) {
    scanError(refusal);
  }
  return blob.stdout;
}

/**
 * What a change adds: the lines its diff adds, or the whole blob for a binary change or a name that is not UTF-8.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {Commit} commit
 * @param {Change} change
 * @returns {Promise<string>} a byte string
 */
async function contentOf(scope, { id, diffArgs }, { old, next }) {
  const from = utf8NameOf(old);
  const to = utf8NameOf(next);
  if (from === null || to === null) {
    return blobOf(scope, id, next);
  }
  const diff = await run(scope, "git", [
    ...diffArgs,
    "-M",
    "-U0",
    "--no-color",
    "--no-ext-diff",
    "--no-textconv",
    "--",
    `:(literal)${from}`,
    `:(literal)${to}`,
  ]);
  if (diff.status !== 0) {
    scanError("cannot read a commit's additions");
  }
  const added = addedLines(diff.stdout);
  return added.binary ? blobOf(scope, id, next) : added.text;
}

/**
 * Stages what one change adds as `<commit>/<path>` under the history directory, and returns that entry. A change that
 * adds nothing leaves no file.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} history
 * @param {Commit} commit
 * @param {Change} change
 * @returns {Promise<string | undefined>}
 */
async function stageChange(scope, history, commit, change) {
  const entry = `${commit.short}/${change.next}`;
  const file = Buffer.concat([Buffer.from(`${history}/`), bytesOf(entry)]);
  const content = await contentOf(scope, commit, change);
  try {
    mkdirSync(file.subarray(0, file.lastIndexOf("/")), { recursive: true });
    writeFileSync(file, bytesOf(content));
  } catch {
    scanError("cannot stage a commit's additions");
  }
  if (content === "") {
    rmSync(file);
    return;
  }
  return entry;
}

/**
 * Writes a NUL-delimited list file when it has entries.
 * @param {string} file
 * @param {readonly string[]} entries
 * @returns {string | undefined} the file, or undefined for an empty list
 */
function listFile(file, entries) {
  if (entries.length === 0) {
    return;
  }
  writeFileSync(file, nulList(entries));
  return file;
}

/**
 * Reads the commits of a range one by one and stages the lines each adds.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} lists - the gate's working directory
 * @param {string} base
 * @param {string} head
 * @returns {Promise<History>}
 */
export async function addRangeHistory(scope, lists, base, head) {
  if (!isCommitId(base) || !isCommitId(head)) {
    scanError("range input is not a commit ID");
  }
  const commits = await gitText(
    scope,
    ["rev-list", "--reverse", `${base}..${head}`],
    "cannot list the range's commits",
  );
  const emptyTree = await gitText(
    scope,
    ["hash-object", "-t", "tree", "/dev/null"],
    "cannot resolve the empty tree",
  );
  const history = path.join(lists, "history");
  /** @type {string[]} */
  const files = [];
  /** @type {string[]} */
  const names = [];
  await eachInTurn(commits.split("\n").filter(Boolean), async (id) => {
    const commit = {
      diffArgs: await diffFor(scope, id, emptyTree),
      id,
      short: id.slice(0, SHORT_COMMIT_LENGTH),
    };
    const changed = await run(scope, "git", [
      ...commit.diffArgs,
      "-M",
      "--name-status",
      "-z",
      SCREENED_CHANGES,
    ]);
    if (changed.status !== 0) {
      scanError("cannot list a commit's changes");
    }
    await eachInTurn(parseChanges(changed.stdout), async (change) => {
      names.push(change.old, change.next);
      const entry = await stageChange(scope, history, commit, change);
      if (entry !== undefined) {
        files.push(entry);
      }
    });
  });
  return {
    files: listFile(path.join(lists, "files-range"), files),
    history,
    names: listFile(path.join(lists, "names-range"), names),
  };
}
