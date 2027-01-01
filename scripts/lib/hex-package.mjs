// The Hex package check: builds the tarball and proves it carries the files mix.exs declares. A consumer needs the
// tarball to hold the library, its metadata, and its guides, and each of those is easy to lose without noticing: a
// `files:` entry renamed without updating mix.exs, or a guide moved without updating the extras, ships a package that
// installs but does not document. The hex-package CI job runs it with the runner's preinstalled Node.js.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import path from "node:path";
import {
  capture,
  captureMerged,
  linesOf,
  stdio,
  StopError,
  stripTrailingNewlines,
} from "./process.mjs";
import { temporaryParent, withScratch } from "./scratch.mjs";

const OUTER_MEMBERS = ["metadata.config", "contents.tar.gz"];
const DECLARED_MEMBERS = [
  "mix.exs",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  ".formatter.exs",
  "lib/ex_bdd.ex",
  "docs/getting-started.md",
];
const DOCS_PAGE = /^docs\/.*\.md$/u;
// An inline link, and a reference definition at the start of a line. Neither target holds white space.
const INLINE_LINK = /\]\((?<target>[^) \t\v\f\r]+)/gu;
const REFERENCE_LINK =
  /^[ \t\v\f\r]*\[[^\]]+\]:[ \t\v\f\r]*(?<target>[^ \t\v\f\r]+)/u;
// A scheme or a leading slash makes the target something other than a file beside the page.
const OUTSIDE_TARGET = /^(?:[A-Za-z][A-Za-z0-9+.-]*:|\/)/u;

/**
 * @typedef {{ root: string, env: NodeJS.ProcessEnv, io: typeof stdio, tmp: string }} Check
 */

/**
 * Runs one step from the repository root with its output captured. A passing step prints nothing. A failing step names
 * itself and prints what it wrote.
 * @param {Check} check
 * @param {string} description
 * @param {string[]} args
 */
async function mix({ root, env, tmp }, description, args) {
  const run = await captureMerged("mix", args, {
    cwd: root,
    env,
    log: path.join(tmp, "step.log"),
  });
  if (run.status !== 0) {
    const output = stripTrailingNewlines(run.output);
    throw new StopError(
      1,
      `check-package: ${description} failed. Its output:\n${output}\n`,
    );
  }
}

/**
 * Runs tar, and ends the check with tar's status when it fails.
 * @param {Check} check
 * @param {string[]} args
 * @returns {Promise<string[]>} the lines tar printed
 */
async function tar({ env, io }, args) {
  const run = await capture("tar", args, { env });
  io.err(run.stderr);
  if (run.status !== 0) {
    throw new StopError(run.status);
  }
  return linesOf(run.stdout);
}

/**
 * The one tarball the build wrote.
 * @param {string} tmp
 * @returns {string}
 */
function builtTarball(tmp) {
  const found = readdirSync(tmp).filter(
    (name) => name.endsWith(".tar") && !name.startsWith("."),
  );
  const [first] = found;
  if (
    first === undefined ||
    found.length !== 1 ||
    !statSync(path.join(tmp, first)).isFile()
  ) {
    throw new StopError(
      1,
      `check-package: expected exactly one tarball in the build output, found ${found.length}\n`,
    );
  }
  return path.join(tmp, first);
}

/**
 * The first member the listing does not hold, at the top or under a directory.
 * @param {readonly string[]} listing
 * @param {readonly string[]} members
 * @returns {string | undefined}
 */
function missingFrom(listing, members) {
  return members.find(
    (member) =>
      !listing.some((line) => line === member || line.endsWith(`/${member}`)),
  );
}

/**
 * The target of each inline link, then of each reference link, in a Markdown text.
 * @param {string} text
 * @returns {string[]}
 */
function linkTargets(text) {
  const lines = text.split("\n");
  return [
    ...lines.flatMap((line) => [...line.matchAll(INLINE_LINK)]),
    // A match is an array itself, so it is wrapped: flatMap would otherwise spread it into its groups.
    ...lines.flatMap((line) => {
      const found = REFERENCE_LINK.exec(line);
      return found === null ? [] : [found];
    }),
  ].map((found) => String(found[1]));
}

/**
 * The package path a relative target names, or nothing when it climbs above the package root. The path is normalized
 * without touching the file system.
 * @param {string} pageDir
 * @param {string} target
 * @returns {string}
 */
function resolveLink(pageDir, target) {
  /** @type {string[]} */
  const segments = [];
  let escaped = false;
  for (const segment of `${pageDir}/${target}`.split("/")) {
    if (segment === "..") {
      escaped ||= segments.pop() === undefined;
    } else if (segment !== "" && segment !== ".") {
      segments.push(segment);
    }
  }
  return escaped ? "" : segments.join("/");
}

/**
 * A packaged docs page may link only to files the package carries. HexDocs renders each page from the tarball alone, so
 * a link that names a file outside it is a dead link there and in the tarball's own copy.
 * @param {string} contents - the unpacked package
 * @param {string} page
 * @param {typeof stdio} io
 * @returns {string[]} the targets the package does not hold
 */
function deadLinks(contents, page, io) {
  let text;
  try {
    text = readFileSync(path.join(contents, page), "utf8");
  } catch (error) {
    io.err(`check-package: cannot read ${page}: ${String(error)}\n`);
    return [];
  }
  return linkTargets(text)
    .filter((target) => !OUTSIDE_TARGET.test(target))
    .map((target) => target.split("#", 1).join("").split("?", 1).join(""))
    .filter((target) => {
      if (target === "") {
        return false;
      }
      const resolved = resolveLink(path.posix.dirname(page), target);
      return resolved === "" || !existsSync(path.join(contents, resolved));
    });
}

/**
 * Builds the package in the scratch directory and judges it.
 * @param {Check} check
 * @returns {Promise<number>}
 */
async function judge(check) {
  const { tmp, io } = check;
  // Hex dependencies come from the lock alone: `--check-locked` fails when the lock drifts from mix.exs, whether or
  // not the Hex registry is warm. The check runs online, because a restored deps directory does not carry the registry
  // entries that offline mode would need; the gate entry already declares that it needs network.
  await mix(check, "mix deps.get --check-locked", [
    "deps.get",
    "--check-locked",
  ]);
  await mix(check, "mix hex.build", [
    "hex.build",
    "--output",
    path.join(tmp, "package.tar"),
  ]);
  const tarball = builtTarball(tmp);
  const name = path.basename(tarball);

  // A Hex tarball wraps contents.tar.gz, which holds the files, beside its metadata.
  const outer = await tar(check, ["-tf", tarball]);
  const absent = missingFrom(outer, OUTER_MEMBERS);
  if (absent !== undefined) {
    throw new StopError(
      1,
      `check-package: ${name} is not a Hex package tarball (missing ${absent})\n`,
    );
  }
  await tar(check, ["-xf", tarball, "-C", tmp, "contents.tar.gz"]);
  const contents = path.join(tmp, "contents");
  mkdirSync(contents);
  const archive = path.join(tmp, "contents.tar.gz");
  await tar(check, ["-xzf", archive, "-C", contents]);
  const listing = await tar(check, ["-tzf", archive]);
  const undeclared = missingFrom(listing, DECLARED_MEMBERS);
  if (undeclared !== undefined) {
    throw new StopError(
      1,
      `check-package: ${name} does not list ${undeclared}\n`,
    );
  }

  const dead = listing
    .filter((line) => DOCS_PAGE.test(line))
    .flatMap((page) =>
      deadLinks(contents, page, io).map(
        (target) =>
          `check-package: ${page} links to ${target}, which ${name} does not contain\n`,
      ),
    );
  if (dead.length > 0) {
    throw new StopError(1, dead.join(""));
  }
  io.out(`check-package: ${name} lists the declared files\n`);
  return 0;
}

/**
 * Checks the package of the repository at root. The tarball is built into a scratch directory that is removed on every
 * way out, so the check leaves no artifact behind.
 * @param {{ root: string, env?: NodeJS.ProcessEnv, io?: typeof stdio }} options
 * @returns {Promise<number>}
 */
export async function runPackageCheck({ root, env = process.env, io = stdio }) {
  try {
    return await withScratch(
      "check-package.",
      (tmp) => judge({ env, io, root, tmp }),
      temporaryParent(env),
    );
  } catch (error) {
    if (!(error instanceof StopError)) {
      throw error;
    }
    io.err(error.message);
    return error.status;
  }
}
