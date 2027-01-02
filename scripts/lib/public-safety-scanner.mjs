// The pinned TruffleHog scanner: the approved digests, the platform it runs on, and the cache entry it lives in. A
// cache entry is verified against the digest of what was extracted, and a new entry is published in one rename.
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, scanError } from "./public-safety-scan.mjs";

const VERSION = "3.97.1";
const DOWNLOAD_SECONDS = "180";
const EXECUTABLE_NAME = "trufflehog";
const EXIT_NOT_FOUND = 127;
const TRAILING_NEWLINES = /\n+$/u;
const STAMP_NAME = "trufflehog.sha256";
const MACHINES = new Map([
  ["x64", "amd64"],
  ["arm64", "arm64"],
]);

// Digests are the GitHub release-asset API `digest` values for v3.97.1. No other source is approved, and a mismatch is
// a scan error rather than a warning.
const APPROVED_DIGESTS = new Map([
  [
    "darwin_amd64",
    "1515710bb16be5653ca9986c27ecd1a0e7536fc6e53ad46f7100992692f6a05f",
  ],
  [
    "darwin_arm64",
    "1af86cf30c1cc5c1735ec6af9292b399ec9bed3ff1b30be13fcbfd4a30ab449a",
  ],
  [
    "linux_amd64",
    "f863ea3a8d786f7d097870496c977944cce7372a2fe1e56707d965016e543ece",
  ],
  [
    "linux_arm64",
    "57bfcc0988aae3f2ef97e74abe1138cf37a8fbd84dd26299062c77a6a6b125dd",
  ],
]);

/**
 * The staging directory of an entry that is not yet published. The caller removes it when the scan ends.
 * @typedef {{ dir: string | undefined }} Stage
 */

/**
 * The platform the pinned release has a build for, and that build's approved digest. A platform without one refuses.
 * @param {string} system - as os.platform() names it
 * @param {string} arch - as os.arch() names it
 * @returns {{ name: string, digest: string }}
 */
export function pinnedBuild(system, arch) {
  const name = `${system}_${MACHINES.get(arch)}`;
  const digest = APPROVED_DIGESTS.get(name);
  if (digest === undefined) {
    scanError("unsupported platform: refusing to scan");
  }
  return { digest, name };
}

/**
 * Tells whether a path may be used in a mode.
 * @param {string} file
 * @param {number} mode
 * @returns {boolean}
 */
function allows(file, mode) {
  try {
    accessSync(file, mode);
    return true;
  } catch {
    return false;
  }
}

/**
 * The SHA-256 digest of a file, as shasum or, where there is none, sha256sum reports it.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} file
 * @param {string} refusal - what the refusal says when no digest can be read
 * @returns {Promise<string>}
 */
async function digestOf(scope, file, refusal) {
  const shasum = await run(scope, "shasum", ["-a", "256", file]);
  const reply =
    shasum.status === EXIT_NOT_FOUND
      ? await run(scope, "sha256sum", [file])
      : shasum;
  if (reply.status !== 0) {
    scanError(refusal);
  }
  return reply.stdout.split(" ", 1).join("");
}

/**
 * The digest a stamp records, with its trailing newlines dropped. A stamp that cannot be read records nothing.
 * @param {string} stamp
 * @returns {string}
 */
function recordedDigest(stamp) {
  try {
    return readFileSync(stamp, "latin1").replace(TRAILING_NEWLINES, "");
  } catch {
    return "";
  }
}

/**
 * Verifies a cache entry against its stamp. The stamp carries the digest approved at extraction, so a binary that
 * drifted from it drifted after approval. A missing stamp is refused, never downloaded again.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} dir - the entry's directory
 * @returns {Promise<string>} the scanner's path
 */
async function verifiedScanner(scope, dir) {
  const bin = path.join(dir, EXECUTABLE_NAME);
  const stamp = path.join(dir, STAMP_NAME);
  if (!allows(bin, constants.X_OK)) {
    scanError(
      "the scanner cache entry holds no executable scanner: remove the scanner cache directory and run again",
    );
  }
  if (!allows(stamp, constants.R_OK)) {
    scanError(
      "the cached scanner carries no record of what was extracted: remove the scanner cache directory and run again",
    );
  }
  const actual = await digestOf(scope, bin, "cannot digest the cached scanner");
  if (actual !== recordedDigest(stamp)) {
    scanError(
      "the cached scanner does not match what was extracted: refusing to run it",
    );
  }
  return bin;
}

/**
 * The cache root: the override, then the XDG cache, then the home cache.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string}
 */
function cacheRoot(env) {
  if (env.PUBLIC_SAFETY_CACHE) {
    return env.PUBLIC_SAFETY_CACHE;
  }
  if (env.XDG_CACHE_HOME) {
    return `${env.XDG_CACHE_HOME}/ose-public-safety`;
  }
  if (!env.HOME) {
    scanError("cannot locate the scanner cache: HOME is not set");
  }
  return `${env.HOME}/.cache/ose-public-safety`;
}

/**
 * Downloads the pinned release into the work directory and verifies it against the approved digest. This is the scan's
 * only network access.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} work
 * @param {{ name: string, digest: string }} build
 * @returns {Promise<string>} the tarball's path
 */
async function download(scope, work, { name, digest }) {
  const tarball = path.join(work, "trufflehog.tar.gz");
  const url = `https://github.com/trufflesecurity/trufflehog/releases/download/v${VERSION}/trufflehog_${VERSION}_${name}.tar.gz`;
  const fetched = await run(scope, "curl", [
    "-sSfL",
    "--max-time",
    DOWNLOAD_SECONDS,
    "-o",
    tarball,
    url,
  ]);
  if (fetched.status !== 0) {
    scanError("cannot download the pinned scanner");
  }
  const actual = await digestOf(
    scope,
    tarball,
    "cannot digest the downloaded scanner",
  );
  if (actual !== digest) {
    scanError("scanner digest mismatch: refusing to extract");
  }
  return tarball;
}

/**
 * Extracts and stamps the scanner in a fresh staging directory beside its final place, and verifies it there.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} tarball
 * @param {string} parent
 * @param {Stage} stage
 * @returns {Promise<string>} the staging directory
 */
async function extract(scope, tarball, parent, stage) {
  const staging = mkdtempSync(path.join(parent, ".stage."));
  stage.dir = staging;
  const staged = path.join(staging, EXECUTABLE_NAME);
  const extracted = await run(scope, "tar", [
    "-xzf",
    tarball,
    "-C",
    staging,
    EXECUTABLE_NAME,
  ]);
  if (extracted.status !== 0) {
    scanError("cannot extract the pinned scanner");
  }
  const marked = await run(scope, "chmod", ["+x", staged]);
  if (marked.status !== 0) {
    scanError("cannot make the scanner executable");
  }
  if (!allows(staged, constants.X_OK)) {
    scanError("the scanner is not executable after extraction");
  }
  const digest = await digestOf(
    scope,
    staged,
    "cannot record what was extracted",
  );
  writeFileSync(path.join(staging, STAMP_NAME), `${digest}\n`);
  await verifiedScanner(scope, staging);
  return staging;
}

/**
 * Publishes the staged entry with one rename, so the entry appears whole or not at all. A rename that lost a race lands
 * inside the winner's entry, and that copy is removed. An entry that is already there is used as it stands.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {Stage} stage
 * @param {string} staging
 * @param {string} dir
 */
async function publish(scope, stage, staging, dir) {
  try {
    // Clears an empty directory an earlier run left. A published entry holds two files, so this cannot remove one.
    rmdirSync(dir);
  } catch {
    // Not an empty directory: a published entry, or nothing at all. The check below decides.
  }
  if (existsSync(dir)) {
    rmSync(staging, { force: true, recursive: true });
    stage.dir = undefined;
    return;
  }
  const moved = await run(scope, "mv", ["--", staging, dir]);
  if (moved.status !== 0) {
    scanError("cannot publish the scanner cache entry");
  }
  stage.dir = undefined;
  rmSync(path.join(dir, path.basename(staging)), {
    force: true,
    recursive: true,
  });
}

/**
 * Finds the pinned scanner in the cache, or downloads, verifies, extracts, and publishes it once.
 * @param {import("./public-safety-scan.mjs").Scope} scope
 * @param {string} work - the scan's private working directory
 * @param {Stage} stage
 * @returns {Promise<string>} the scanner's path
 */
export async function bootstrapScanner(scope, work, stage) {
  const build = pinnedBuild(os.platform(), os.arch());
  const parent = `${cacheRoot(scope.env)}/trufflehog/${VERSION}`;
  const dir = `${parent}/${build.name}`;
  if (!allows(path.join(dir, EXECUTABLE_NAME), constants.X_OK)) {
    try {
      mkdirSync(parent, { recursive: true });
    } catch {
      scanError("cannot create the scanner cache");
    }
    const tarball = await download(scope, work, build);
    const staging = await extract(scope, tarball, parent, stage);
    await publish(scope, stage, staging, dir);
  }
  return verifiedScanner(scope, dir);
}
