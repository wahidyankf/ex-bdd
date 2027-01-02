// Regression for the pinned HIPPO and RHINO wrappers when stat or a digest tool fails. Each case stages a wrapper with
// its own lock and fixture archive, runs it against a temporary cache, and puts fake stat, sha256sum, shasum, and curl
// first on PATH. No case reaches the network.
import assert from "node:assert/strict";
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./lib/process.mjs";

const root = path.resolve(import.meta.dirname, "..");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const EXECUTABLE_MODE = 0o755;
const EXIT_UNVERIFIED = 125;
const OLD_RELEASE_YEAR = 2001;
const FAKES = {
  curl: [
    "#!/bin/sh",
    "out=",
    'while [ "$#" -gt 0 ]; do',
    '  case "$1" in',
    "  -o | --output)",
    "    out=$2",
    "    shift",
    "    ;;",
    "  *) ;;",
    "  esac",
    "  shift",
    "done",
    `[ -n "\${out}" ] && [ -n "\${FAKE_ARCHIVE:-}" ] || exit 6`,
    `cp "\${FAKE_ARCHIVE}" "\${out}"`,
  ],
  sha256sum: [
    "#!/bin/sh",
    `case "\${FAKE_DIGEST_FAIL:-}" in`,
    'archive) case "$*" in *.tar.gz) exit 1 ;; *) ;; esac ;;',
    'published) case "$*" in */.rhino.*) exit 1 ;; *) ;; esac ;;',
    'installed) case "$*" in */hippo) exit 1 ;; *) ;; esac ;;',
    "*) ;;",
    "esac",
    `exec "\${REAL_HASH}" "$@"`,
  ],
  shasum: [
    "#!/bin/sh",
    `case "\${FAKE_DIGEST_FAIL:-}" in`,
    'archive) case "$*" in *.tar.gz) exit 1 ;; *) ;; esac ;;',
    "*) ;;",
    "esac",
    "shift 2",
    `exec "\${REAL_HASH}" "$@"`,
  ],
  stat: [
    "#!/bin/sh",
    'case "$*" in',
    `*%i*) [ "\${FAKE_STAT_FAIL:-}" != identity ] || exit 1 ;;`,
    `*%Y* | *%m*) [ "\${FAKE_STAT_FAIL:-}" != mtime ] || exit 1 ;;`,
    "*) ;;",
    "esac",
    `exec "\${REAL_STAT}" "$@"`,
  ],
};

const work = mkdtempSync(path.join(os.tmpdir(), "check-wrappers-"));
mkdirSync(path.join(work, "tmp"));
mkdirSync(path.join(work, "home"));

// A root test.after hook can run before the later top-level tests, so the fixtures go when the process ends.
process.on("exit", () => {
  rmSync(work, { force: true, recursive: true });
});

/**
 * Whether a path is a regular file, or a link to one, that this user may execute.
 * @param {string} target
 * @returns {boolean}
 */
function isProgram(target) {
  try {
    accessSync(target, constants.X_OK);
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

/**
 * The first program of that name on PATH.
 * @param {string} name
 * @returns {string}
 */
function onPath(name) {
  const found = (process.env.PATH ?? "")
    .split(path.delimiter)
    .map((dir) => path.join(dir, name))
    .find((candidate) => isProgram(candidate));
  assert.ok(found, `${name} is required`);
  return found;
}

const realStat = onPath("stat");
const realHash = onPath("sha256sum");

/**
 * A PATH directory holding every tool on the caller's PATH except the hidden one, with this suite's fakes in front.
 * @param {string} name
 * @param {string} hidden
 * @returns {string}
 */
function makeBin(name, hidden) {
  const dir = path.join(work, `bin-${name}`);
  mkdirSync(dir);
  const fakes = Object.entries(FAKES).filter(([tool]) => tool !== hidden);
  const taken = new Set([hidden, ...Object.keys(FAKES)]);
  for (const entry of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!existsSync(entry) || !statSync(entry).isDirectory()) {
      continue;
    }
    for (const tool of readdirSync(entry)) {
      if (!taken.has(tool) && isProgram(path.join(entry, tool))) {
        symlinkSync(path.join(entry, tool), path.join(dir, tool));
        taken.add(tool);
      }
    }
  }
  for (const [tool, lines] of fakes) {
    const target = path.join(dir, tool);
    writeFileSync(target, `${lines.join("\n")}\n`);
    chmodSync(target, EXECUTABLE_MODE);
  }
  return dir;
}

/**
 * A release archive holding one executable that reports the pinned identity, and the wrapper with its lock for it.
 * @param {"hippo" | "rhino"} binary
 * @param {string} version
 * @param {readonly string[]} platforms
 * @returns {{ archive: string, wrapper: string, identity: string }}
 */
function makeTool(binary, version, platforms) {
  const fixture = path.join(work, `fixture-${binary}`);
  const payload = path.join(fixture, "payload");
  mkdirSync(payload, { recursive: true });
  const identity = `{"schemaVersion":1,"version":"${version}","commit":"${COMMIT}"}`;
  writeFileSync(
    path.join(payload, binary),
    [
      "#!/bin/sh",
      `if [ "\${1:-}" = version ] && [ "\${2:-}" = --json ]; then`,
      `  printf '%s\\n' '${identity}'`,
      "  exit 0",
      "fi",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(path.join(payload, binary), EXECUTABLE_MODE);
  const archive = path.join(fixture, "release.tar.gz");
  assert.equal(
    captureSync("tar", ["-czf", archive, "-C", payload, binary]).status,
    0,
  );
  const [digest] = captureSync(realHash, [archive]).stdout.split(" ");
  const tool = path.join(work, `${binary}-tool`);
  mkdirSync(tool);
  copyFileSync(path.join(root, binary), path.join(tool, binary));
  chmodSync(path.join(tool, binary), EXECUTABLE_MODE);
  writeFileSync(
    path.join(tool, `${binary}.lock`),
    [
      `version=${version}`,
      `commit=${COMMIT}`,
      ...platforms.map((platform) => `${platform}=${digest}`),
      "",
    ].join("\n"),
  );
  return { archive, identity, wrapper: path.join(tool, binary) };
}

const hippo = makeTool("hippo", "v9.9.9", [
  "darwin-amd64",
  "darwin-arm64",
  "linux-amd64",
  "linux-arm64",
]);
const rhino = makeTool("rhino", "v1.2.3", [
  "aarch64-apple-darwin",
  "aarch64-unknown-linux-gnu",
  "x86_64-apple-darwin",
  "x86_64-unknown-linux-gnu",
]);

/**
 * @typedef {{ stat?: string, digest?: string, hidden?: string }} Faults
 */

/**
 * Runs a wrapper's version report against a temporary cache, with a cleared environment.
 * @param {ReturnType<typeof makeTool>} tool
 * @param {string} name
 * @param {Faults} faults
 * @returns {import("./lib/process.mjs").Captured}
 */
function runWrapper(
  tool,
  name,
  { stat = "none", digest = "none", hidden = "" },
) {
  const cache = path.join(work, `cache-${name}`);
  const bin = makeBin(name, hidden);
  if (name.startsWith("hippo")) {
    // An old, unclaimed release that retention may consider reclaiming.
    const old = path.join(cache, "v0.0.1");
    mkdirSync(old, { recursive: true });
    const when = new Date(OLD_RELEASE_YEAR, 0, 1);
    utimesSync(old, when, when);
  }
  return captureSync(tool.wrapper, ["version", "--json"], {
    env: {
      FAKE_ARCHIVE: tool.archive,
      FAKE_DIGEST_FAIL: digest,
      FAKE_STAT_FAIL: stat,
      HIPPO_INSTALL_CACHE: cache,
      HOME: path.join(work, "home"),
      PATH: bin,
      REAL_HASH: realHash,
      REAL_STAT: realStat,
      RHINO_INSTALL_CACHE: cache,
      TMPDIR: path.join(work, "tmp"),
    },
  });
}

/**
 * @param {ReturnType<typeof runWrapper>} run
 * @returns {string}
 */
function describeRun(run) {
  return `exited ${run.status}, stdout '${run.stdout}', stderr '${run.stderr}'`;
}

/**
 * A digest that cannot be computed exits 125 and says so, and runs no binary.
 * @param {ReturnType<typeof runWrapper>} run
 * @param {RegExp} [otherReason] - a reason the message must not give
 */
function uncomputed(run, otherReason) {
  assert.equal(run.status, EXIT_UNVERIFIED, describeRun(run));
  assert.match(run.stderr, /could not be computed/u);
  if (otherReason) {
    assert.doesNotMatch(run.stderr, otherReason);
  }
}

await test("hippo control: the pinned identity is reported", () => {
  const run = runWrapper(hippo, "hippo-control", {});
  assert.equal(run.status, 0, describeRun(run));
  assert.equal(run.stdout.trimEnd(), hippo.identity);
});

// A failed read of a file's identity or age must stop HIPPO the way it did before the stat helpers swallowed errors.
await test("hippo identity stat failure exits 1 with no binary output", () => {
  const run = runWrapper(hippo, "hippo-identity-stat", { stat: "identity" });
  assert.equal(run.status, 1, describeRun(run));
  assert.equal(run.stdout, "");
});

await test("hippo mtime stat failure during cache pruning exits 1 with no binary output", () => {
  const run = runWrapper(hippo, "hippo-mtime-stat", { stat: "mtime" });
  assert.equal(run.status, 1, describeRun(run));
  assert.equal(run.stdout, "");
});

await test("hippo archive digest failure exits 125 and is not called a mismatch", () => {
  uncomputed(
    runWrapper(hippo, "hippo-archive-digest", { digest: "archive" }),
    /checksum mismatch/u,
  );
});

await test("hippo installed-binary digest failure exits 125 with no binary output", () => {
  const run = runWrapper(hippo, "hippo-installed-digest", {
    digest: "installed",
  });
  uncomputed(run);
  assert.equal(run.stdout, "");
});

await test("rhino control: the pinned identity is reported", () => {
  const run = runWrapper(rhino, "rhino-control", {});
  assert.equal(run.status, 0, describeRun(run));
  assert.equal(run.stdout.trimEnd(), rhino.identity);
});

await test("rhino sha256sum failure exits 125 and is not called a mismatch", () => {
  uncomputed(
    runWrapper(rhino, "rhino-archive-digest", { digest: "archive" }),
    /does not match/u,
  );
});

await test("rhino shasum failure exits 125 and is not called a mismatch", () => {
  uncomputed(
    runWrapper(rhino, "rhino-shasum-digest", {
      digest: "archive",
      hidden: "sha256sum",
    }),
    /does not match/u,
  );
});

await test("rhino installed-binary digest failure exits 125 with no binary output", () => {
  const run = runWrapper(rhino, "rhino-published-digest", {
    digest: "published",
  });
  uncomputed(run);
  assert.equal(run.stdout, "");
});
