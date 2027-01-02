// A scanner cache never exposes a scanner without its stamp. The entry is extracted and stamped in a staging directory
// and published with one rename, so an overlapping, killed, or race-losing run never leaves a scanner at the cache path
// without its record. A cache hit is verified against its stamp.
//
// Offline: a fake curl writes dummy bytes, a fake digest tool answers the approved digest for that tarball, and a fake
// tar puts a stub scanner in place and can hold, which pauses a real run between extraction and stamping. Every wait is
// bounded, and a test signals only a process it started.
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pinnedBuild } from "./public-safety-scanner.mjs";
import {
  LEAF,
  assertRun,
  fileDigest,
  pathWith,
  runLeaf,
  standIn,
  startLeaf,
  syntheticTerm,
  tempDir,
  waitFor,
  writeScript,
  writeTerms,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const SCAN_ERROR = 2;
const VERSION = "3.97.1";
const MODE_EXECUTABLE = 0o755;
const MODE_PLAIN = 0o644;
const DIGEST_LENGTH = 64;
const ZERO_DIGEST = "0".repeat(DIGEST_LENGTH);
const { digest: APPROVED, name: PLATFORM } = pinnedBuild(
  os.platform(),
  os.arch(),
);

/**
 * @typedef {{
 *   args: string[],
 *   env: Record<string, string>,
 *   final: string,
 *   mark: (name: string) => string,
 *   parent: string,
 *   run: (extra?: Record<string, string | undefined>) => { status: number, text: string },
 *   seed: (stamp?: string) => void,
 *   startHeld: () => Promise<ReturnType<typeof startLeaf>>,
 * }} Scenario
 */

// It finds the inert canary and nothing else, and follows the scanner's contract: JSON records and status 183.
const STUB_SCANNER = [
  "set -uo pipefail",
  'dir=""',
  'for arg in "$@"; do [[ -d "$arg" ]] && dir="$arg"; done',
  "found=0",
  "while IFS= read -r file; do",
  `  line=$(grep -nE -- 'ghp_[A-Za-z0-9_]{36,255}' "$file" 2>/dev/null | head -1 | cut -d: -f1)`,
  '  [[ -z "$line" ]] && continue',
  "  found=1",
  String.raw`  printf '{"DetectorName":"Github","SourceMetadata":{"Data":{"Filesystem":{"file":"%s","line":%s}}}}\n' "$file" "$line"`,
  'done < <(find "$dir" -type f 2>/dev/null | sort)',
  '[[ "$found" -eq 1 ]] && exit 183',
  "exit 0",
];

// Records that a download was attempted and writes dummy bytes to the output.
const FAKE_CURL = [
  ': >"$FAKE_SCENARIO/curl-called"',
  'out=""',
  "while [[ $# -gt 0 ]]; do",
  '  if [[ "$1" == -o ]]; then out=$2; shift; fi',
  "  shift",
  "done",
  '[[ -n "$out" ]] || exit 2',
  String.raw`printf 'not a real archive\n' >"$out"`,
];
// Answers the leaf's one extraction and hands every other call to the real tar.
const FAKE_TAR = [
  'if [[ "$1" != -xzf || "$3" != -C || "$5" != trufflehog ]]; then exec env PATH="$FAKE_ORIG_PATH" tar "$@"; fi',
  "dest=$4",
  'case "$FAKE_TAR_MODE" in',
  'tar-fail) printf partial >"$dest/trufflehog"; exit 1 ;;',
  'dangling) ln -s "$FAKE_SCENARIO/absent" "$dest/trufflehog"; exit 0 ;;',
  "esac",
  'cp "$STUB" "$dest/trufflehog" || exit 1',
  'if [[ "$FAKE_TAR_MODE" == hold ]] && mkdir "$FAKE_SCENARIO/first-extraction" 2>/dev/null; then',
  // The binary is in place and not yet stamped. It resumes on release, and exits when the leaf that started it is gone.
  '  : >"$FAKE_SCENARIO/extracted"',
  "  for ((i = 0; i < 600; i++)); do",
  '    [[ -e "$FAKE_SCENARIO/release" ]] && exit 0',
  '    kill -0 "$PPID" 2>/dev/null || exit 1',
  "    sleep 0.1",
  "  done",
  "  exit 1",
  "fi",
  "exit 0",
];
// The pinned tarball gets the approved digest, or an override. A staged scanner's digest can be made to fail.
const FAKE_DIGEST = [
  'name=$(basename "$0")',
  'last=""',
  "for arg; do last=$arg; done",
  'case "$last" in',
  String.raw`*/trufflehog.tar.gz) printf '%s  %s\n' "$FAKE_TARBALL_DIGEST" "$last"; exit 0 ;;`,
  '*/trufflehog) [[ "$FAKE_DIGEST_FAIL" == 1 ]] && exit 1 ;;',
  "esac",
  'exec env PATH="$FAKE_ORIG_PATH" "$name" "$@"',
];
// With FAKE_MV_RACE=1, the first publish loses a race: a complete winning run publishes just before this rename.
const FAKE_MV = [
  'case "$*" in',
  "*.stage.*)",
  '  if [[ "$FAKE_MV_RACE" == 1 ]] && mkdir "$FAKE_SCENARIO/mv-raced" 2>/dev/null; then',
  `    "$NODE" "$PREFLIGHT" --surface commit --terms "$TERMS" --text 'ordinary clean text' >"$FAKE_SCENARIO/winner-output" 2>&1`,
  '    printf %s "$?" >"$FAKE_SCENARIO/winner-exit"',
  "  fi",
  "  ;;",
  "esac",
  'exec env PATH="$FAKE_ORIG_PATH" mv "$@"',
];

/**
 * One scenario's cache and fake tools, so no scenario can observe another's extraction.
 * @param {import("node:test").TestContext} t
 * @returns {Scenario}
 */
function scenario(t) {
  const dir = tempDir(t);
  const terms = writeTerms(dir, syntheticTerm());
  const bin = path.join(dir, "fake-bin");
  writeScript(path.join(bin, "curl"), FAKE_CURL);
  writeScript(path.join(bin, "tar"), FAKE_TAR);
  writeScript(path.join(bin, "shasum"), FAKE_DIGEST);
  writeScript(path.join(bin, "sha256sum"), FAKE_DIGEST);
  writeScript(path.join(bin, "mv"), FAKE_MV);
  const stub = writeScript(path.join(dir, "stub-scanner"), STUB_SCANNER);
  const cache = path.join(dir, "cache");
  const parent = path.join(cache, "trufflehog", VERSION);
  const final = path.join(parent, PLATFORM);
  const env = {
    FAKE_DIGEST_FAIL: "0",
    FAKE_MV_RACE: "0",
    FAKE_ORIG_PATH: process.env.PATH ?? "",
    FAKE_SCENARIO: dir,
    FAKE_TARBALL_DIGEST: APPROVED,
    FAKE_TAR_MODE: "normal",
    NODE: process.execPath,
    PATH: pathWith(bin),
    PREFLIGHT: LEAF,
    PUBLIC_SAFETY_CACHE: cache,
    STUB: stub,
    TERMS: terms,
  };
  const args = [
    "--surface",
    "commit",
    "--terms",
    terms,
    "--text",
    "ordinary clean text",
  ];
  return {
    args,
    env,
    final,
    /**
     * @param {string} name
     * @returns {string}
     */
    mark: (name) => path.join(dir, name),
    parent,
    /**
     * @param {Record<string, string | undefined>} [extra]
     * @returns {{ status: number, text: string }}
     */
    run: (extra = {}) => runLeaf(args, { env: { ...env, ...extra } }),
    /**
     * Places an entry at the cache path, stamped with the given text, or not stamped at all.
     * @param {string} [stamp]
     */
    seed: (stamp) => {
      mkdirSync(final, { recursive: true });
      const scanner = path.join(final, "trufflehog");
      copyFileSync(stub, scanner);
      chmodSync(scanner, MODE_EXECUTABLE);
      if (stamp !== undefined) {
        writeFileSync(`${scanner}.sha256`, stamp);
      }
    },
    /**
     * Starts a run whose first extraction is held, and waits for it to reach extraction.
     * @returns {Promise<ReturnType<typeof startLeaf>>}
     */
    startHeld: async () => {
      const held = startLeaf(args, { ...env, FAKE_TAR_MODE: "hold" });
      t.after(() => held.child.kill("SIGKILL"));
      assert.ok(
        await waitFor(() => existsSync(path.join(dir, "extracted"))),
        "the held run never reached extraction",
      );
      return held;
    },
  };
}

/**
 * The staging directories left in the version directory.
 * @param {string} parent
 * @returns {string[]}
 */
function staged(parent) {
  return existsSync(parent)
    ? readdirSync(parent).filter((name) => name.startsWith(".stage."))
    : [];
}

/**
 * Asserts that the published entry holds exactly its scanner and its stamp, and that nothing else is beside it.
 * @param {{ final: string, parent: string }} paths
 */
function assertPublished({ final, parent }) {
  assert.deepEqual(readdirSync(final).toSorted(), [
    "trufflehog",
    "trufflehog.sha256",
  ]);
  assert.equal(
    readFileSync(path.join(final, "trufflehog.sha256"), "utf8").trim(),
    fileDigest(path.join(final, "trufflehog")),
  );
  assert.deepEqual(readdirSync(parent), [PLATFORM]);
}

await test("180: a first run downloads once and publishes a stamped entry with nothing left staged", (t) => {
  const s = scenario(t);
  assertRun(s.run(), CLEAN);
  assert.ok(existsSync(s.mark("curl-called")), "a first run did not download");
  assertPublished(s);
});

await test("180: a run overlapping one paused before stamping completes, and so does the paused run", async (t) => {
  const s = scenario(t);
  const held = await s.startHeld();
  assert.ok(
    !existsSync(path.join(s.final, "trufflehog")),
    "a scanner is at the cache path without its stamp",
  );
  assertRun(s.run(), CLEAN);
  writeFileSync(s.mark("release"), "");
  const result = await held.ended;
  assert.equal(result.status, CLEAN, result.text);
  assertPublished(s);
});

await test("180: a run that loses the publish race discards its copy and keeps the winner's entry", (t) => {
  const s = scenario(t);
  assertRun(s.run({ FAKE_MV_RACE: "1" }), CLEAN);
  assert.ok(existsSync(s.mark("mv-raced")), "the race was never injected");
  assert.equal(readFileSync(s.mark("winner-exit"), "utf8"), "0");
  assertPublished(s);
});

await test("180: a run killed before stamping leaves no entry, and a fresh run bootstraps", async (t) => {
  const s = scenario(t);
  const held = await s.startHeld();
  held.child.kill("SIGKILL");
  await held.ended;
  assert.ok(
    !existsSync(s.final),
    "a killed run left an entry at the cache path",
  );
  assertRun(s.run(), CLEAN);
  assert.deepEqual(readdirSync(s.final).toSorted(), [
    "trufflehog",
    "trufflehog.sha256",
  ]);
  assert.equal(
    readFileSync(path.join(s.final, "trufflehog.sha256"), "utf8").trim(),
    fileDigest(path.join(s.final, "trufflehog")),
  );
});

await test("180: a run terminated before stamping refuses, publishes nothing, and removes its staging", async (t) => {
  const s = scenario(t);
  const held = await s.startHeld();
  // The leaf refuses only once the extraction it waits for returns, so the hold is released after the signal.
  held.child.kill("SIGTERM");
  writeFileSync(s.mark("release"), "");
  const result = await held.ended;
  assertRun(result, SCAN_ERROR, "scan-error interrupted");
  assert.ok(!existsSync(s.final), "a terminated run published a scanner");
  assert.deepEqual(staged(s.parent), []);
});

/** @type {[string, Record<string, string>, string][]} */
const REFUSED = [
  [
    "a failed extraction",
    { FAKE_TAR_MODE: "tar-fail" },
    "cannot extract the pinned scanner",
  ],
  [
    "a dangling extraction",
    { FAKE_TAR_MODE: "dangling" },
    "cannot make the scanner executable",
  ],
  [
    "a failed stamp digest",
    { FAKE_DIGEST_FAIL: "1" },
    "cannot record what was extracted",
  ],
  [
    "a tarball digest mismatch",
    { FAKE_TARBALL_DIGEST: ZERO_DIGEST },
    "digest mismatch",
  ],
];

await Promise.all(
  REFUSED.map(([name, extra, needle]) =>
    test(`180: ${name} is refused and leaves no entry and no staging`, (t) => {
      const s = scenario(t);
      const result = s.run(extra);
      assertRun(result, SCAN_ERROR, "scan-error");
      assertRun(result, SCAN_ERROR, needle);
      assert.ok(!existsSync(s.final), "an entry is at the cache path");
      assert.deepEqual(staged(s.parent), []);
    }),
  ),
);

await test("180: a scanner with no stamp is refused, not downloaded again, and not stamped", (t) => {
  const s = scenario(t);
  s.seed();
  assertRun(s.run(), SCAN_ERROR, "carries no record");
  assert.ok(!existsSync(s.mark("curl-called")), "the run went to the network");
  assert.ok(
    !existsSync(path.join(s.final, "trufflehog.sha256")),
    "the scanner was stamped",
  );
});

await test("180: a stamp that does not match its scanner is refused and left as it was", (t) => {
  const s = scenario(t);
  s.seed(`${ZERO_DIGEST}\n`);
  assertRun(s.run(), SCAN_ERROR, "does not match what was extracted");
  assert.ok(!existsSync(s.mark("curl-called")), "the run went to the network");
  assert.equal(
    readFileSync(path.join(s.final, "trufflehog.sha256"), "utf8"),
    `${ZERO_DIGEST}\n`,
  );
});

await test("180: a stamped entry whose digest matches is used without a download", (t) => {
  const s = scenario(t);
  s.seed();
  writeFileSync(
    path.join(s.final, "trufflehog.sha256"),
    `${fileDigest(path.join(s.final, "trufflehog"))}\n`,
  );
  assertRun(s.run(), CLEAN);
  assert.ok(!existsSync(s.mark("curl-called")), "the run went to the network");
  assertPublished(s);
});

await test("180: an empty platform directory left by an earlier run does not block publication", (t) => {
  const s = scenario(t);
  mkdirSync(s.final, { recursive: true });
  assertRun(s.run(), CLEAN);
  assertPublished(s);
});

await test("a platform outside the pinned matrix is refused", () => {
  assert.throws(() => pinnedBuild("win32", "x64"), /unsupported platform/u);
  assert.throws(() => pinnedBuild("linux", "riscv64"), /unsupported platform/u);
});

const CACHE_HOMES = [
  ["XDG_CACHE_HOME", "ose-public-safety"],
  ["HOME", path.join(".cache", "ose-public-safety")],
];

await Promise.all(
  CACHE_HOMES.map(([variable = "", below = ""]) =>
    test(`without a named cache the scanner goes under ${variable}`, (t) => {
      const s = scenario(t);
      const home = tempDir(t);
      // HOME stays as it is in the first case: the tools on PATH may need it, and the named directory must win.
      const env = {
        PUBLIC_SAFETY_CACHE: undefined,
        XDG_CACHE_HOME: undefined,
        [variable]: home,
      };
      assertRun(s.run(env), CLEAN);
      assert.ok(
        existsSync(path.join(home, below, "trufflehog", VERSION, PLATFORM)),
      );
    }),
  ),
);

await test("with no cache location at all the scan is refused", (t) => {
  const s = scenario(t);
  const result = s.run({
    HOME: undefined,
    PUBLIC_SAFETY_CACHE: undefined,
    XDG_CACHE_HOME: undefined,
  });
  assertRun(result, SCAN_ERROR, "HOME is not set");
});

await test("without shasum the digests come from sha256sum", (t) => {
  const s = scenario(t);
  const PATH = `${standIn(t, [["*", "exit 127"]], "shasum").split(path.delimiter)[0]}${path.delimiter}${s.env.PATH}`;
  assertRun(s.run({ PATH }), CLEAN);
  assertPublished(s);
});

const BOOTSTRAP_FAULTS = [
  [
    "a failed download",
    "curl",
    "*",
    "exit 22",
    "cannot download the pinned scanner",
  ],
  [
    "a failed tarball digest",
    "shasum",
    "*trufflehog.tar.gz",
    "exit 1",
    "cannot digest the downloaded scanner",
  ],
  [
    "a failed chmod",
    "chmod",
    "*",
    "exit 1",
    "cannot make the scanner executable",
  ],
  [
    "a chmod that changes nothing",
    "chmod",
    "*",
    '/bin/chmod -x "$2"; exit 0',
    "not executable after extraction",
  ],
  [
    "a failed publish",
    "mv",
    "*",
    "exit 1",
    "cannot publish the scanner cache entry",
  ],
];

await Promise.all(
  BOOTSTRAP_FAULTS.map(
    ([name = "", program = "", pattern = "", command = "", refusal = ""]) =>
      test(`${name} is refused and leaves no entry and no staging`, (t) => {
        const s = scenario(t);
        const [bin = ""] = standIn(t, [[pattern, command]], program).split(
          path.delimiter,
        );
        const result = s.run({ PATH: `${bin}${path.delimiter}${s.env.PATH}` });
        assertRun(result, SCAN_ERROR, refusal);
        assert.ok(!existsSync(s.final), "an entry is at the cache path");
        assert.deepEqual(staged(s.parent), []);
      }),
  ),
);

await test("a cache that cannot be created is refused", (t) => {
  const s = scenario(t);
  const file = path.join(tempDir(t), "file");
  writeFileSync(file, "");
  assertRun(
    s.run({ PUBLIC_SAFETY_CACHE: file }),
    SCAN_ERROR,
    "cannot create the scanner cache",
  );
});

await test("a cache entry whose scanner is not executable is refused", (t) => {
  const s = scenario(t);
  s.seed();
  chmodSync(path.join(s.final, "trufflehog"), MODE_PLAIN);
  assertRun(s.run(), SCAN_ERROR, "holds no executable scanner");
  assert.deepEqual(staged(s.parent), []);
});

await test("a cached scanner that cannot be digested is refused", (t) => {
  const s = scenario(t);
  s.seed(`${ZERO_DIGEST}\n`);
  const [bin = ""] = standIn(t, [["*", "exit 1"]], "shasum").split(
    path.delimiter,
  );
  const result = s.run({ PATH: `${bin}${path.delimiter}${s.env.PATH}` });
  assertRun(result, SCAN_ERROR, "cannot digest the cached scanner");
});

await test("a stamp that cannot be read records nothing, so the scanner is refused", (t) => {
  const s = scenario(t);
  s.seed();
  mkdirSync(path.join(s.final, "trufflehog.sha256"));
  assertRun(s.run(), SCAN_ERROR, "does not match what was extracted");
});
