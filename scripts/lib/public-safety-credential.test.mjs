// The credential scan: a finding names its input and discloses nothing, the canary must detect before real input is
// read, and every scanner fault refuses the scan and leaves no working directory behind.
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { captureSync } from "./process.mjs";
import {
  assertAbsent,
  assertRun,
  fileDigest,
  hostPlatform,
  inertCredential,
  pathWith,
  runLeaf,
  startLeaf,
  syntheticTerm,
  tempDir,
  waitFor,
  writeScript,
  writeTerms,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const BLOCKED = 1;
const SCAN_ERROR = 2;
const CLEAN_TEXT = "ordinary clean text";
const RETIRE_BOUND_MS = 5000;

/**
 * A directory with a synthetic term set, an inert credential, a scoped temporary directory, and a PATH directory whose
 * openssl records any call: a canary must never generate a key.
 * @param {import("node:test").TestContext} t
 * @returns {{ attempts: string, bin: string, dir: string, env: Record<string, string>, inert: string, marker: string, payload: string, scoped: string, term: string, terms: string }}
 */
function fixture(t) {
  const dir = tempDir(t);
  const term = syntheticTerm();
  const terms = writeTerms(dir, term);
  const scoped = path.join(dir, "preflight-tmp");
  const bin = path.join(dir, "bin");
  mkdirSync(scoped);
  const attempts = path.join(dir, "openssl-attempts");
  writeFileSync(attempts, "");
  writeScript(path.join(bin, "openssl"), [
    String.raw`printf "attempt\n" >>"$OPENSSL_ATTEMPTS"`,
    "exit 99",
  ]);
  const marker = inertCredential();
  const inert = path.join(dir, "inert.txt");
  writeFileSync(inert, `${marker}\n`);
  return {
    attempts,
    bin,
    dir,
    env: { OPENSSL_ATTEMPTS: attempts, PATH: pathWith(bin), TMPDIR: scoped },
    inert,
    marker,
    payload: marker.slice(marker.indexOf("_") + 1),
    scoped,
    term,
    terms,
  };
}

await test("060: a blocked run reproduces neither the credential, the term, nor raw scanner output", (t) => {
  const { dir, marker, payload, scoped, term, terms } = fixture(t);
  const notes = path.join(dir, "notes.txt");
  writeFileSync(notes, `deploy notes\n${marker}\nhost ${term} is the target\n`);
  const result = runLeaf(
    ["--surface", "release", "--terms", terms, "--file", notes],
    { env: { TMPDIR: scoped } },
  );
  assertRun(result, BLOCKED, "blocked");
  for (const hidden of [marker, payload, term]) {
    assertAbsent(hidden, result.text);
  }
  for (const raw of ['"Raw"', '"RawV2"', "SourceMetadata"]) {
    assert.ok(!result.text.includes(raw), result.text);
  }
  assert.deepEqual(readdirSync(scoped), []);
});

await test("100: a credential finding names its input as the caller gave it, never the staged copy", (t) => {
  const { dir, marker, terms } = fixture(t);
  const repo = path.join(dir, "repo");
  mkdirSync(path.join(repo, "docs"), { recursive: true });
  writeFileSync(path.join(repo, "docs", "clean.md"), "ordinary text\n");
  writeFileSync(
    path.join(repo, "docs", "rotation.md"),
    `rotation notes\n${marker}\n`,
  );
  // A TMPDIR ending in "/" puts "//" in the working directory, which the scanner normalises away.
  const result = runLeaf(
    [
      "--surface",
      "diff",
      "--terms",
      terms,
      "--file",
      "docs/clean.md",
      "--file",
      "docs/rotation.md",
    ],
    { cwd: repo, env: { TMPDIR: `${dir}/` } },
  );
  assertRun(result, BLOCKED, " docs/rotation.md:");
  for (const hidden of [" docs/clean.md:", "input-", dir]) {
    assert.ok(!result.text.includes(hidden), result.text);
  }
});

await test("170: the real scanner's canary passes clean input and generates no key", (t) => {
  const { attempts, env, terms } = fixture(t);
  const result = runLeaf(
    ["--surface", "commit", "--terms", terms, "--text", CLEAN_TEXT],
    { env },
  );
  assertRun(result, CLEAN);
  assert.equal(readFileSync(attempts, "utf8"), "");
});

await test("170: the real scanner detects the inert input, discloses nothing, and leaves no workspace", (t) => {
  const { attempts, env, inert, marker, payload, scoped, terms } = fixture(t);
  const result = runLeaf(
    ["--surface", "logs", "--terms", terms, "--file", inert],
    { env },
  );
  assertRun(result, BLOCKED);
  assertAbsent(marker, result.text);
  assertAbsent(payload, result.text);
  assert.deepEqual(readdirSync(scoped), []);
  assert.equal(readFileSync(attempts, "utf8"), "");
});

const FAULT_SCANNER = [
  'case "$CANARY_FAULT" in',
  "missing) exit 0 ;;",
  "missing-183) exit 183 ;;",
  "scanner-error) exit 42 ;;",
  String.raw`malformed) printf '{broken\n'; exit 183 ;;`,
  "*)",
  '  file=$(find "$2" -type f -name canary.txt -print -quit)',
  '  [[ -n "$file" ]] || exit 44',
  '  if [[ "$CANARY_FAULT" == signal ]]; then',
  '    [[ -s "$file" ]] || exit 45',
  String.raw`    printf '%s\n' "$$" >"$SCANNER_ACK"`,
  // A finite helper: the test signals the leaf while this acknowledged canary scan is still running.
  "    sleep 1",
  "    exit 143",
  "  fi",
  '  value=$(<"$file")',
  String.raw`  printf '%s\n' "$value" >"$FAULT_MARKER"`,
  String.raw`  printf '{"DetectorName":"Github","Raw":"%s","SourceMetadata":{"Data":{"Filesystem":{"file":"canary.txt","line":1}}}}\n' "$value"`,
  "  exit 183",
  "  ;;",
  "esac",
];
const FAULT_JQ = [
  'case "$CANARY_FAULT" in',
  "jq-error) exit 43 ;;",
  "passthrough) cat ;;",
  String.raw`payload-leak) env PATH="$REAL_PATH" "$REAL_JQ" -r '.Raw | sub("^[^_]*_"; "")' ;;`,
  '*) exec env PATH="$REAL_PATH" "$REAL_JQ" "$@" ;;',
  "esac",
];

/**
 * A scanner cache holding a faulty scanner with a true stamp, and a jq that can fail. These are isolated fault
 * fixtures, never a substitute for the real pinned scanner.
 * @param {import("node:test").TestContext} t
 * @returns {ReturnType<typeof fixture> & { ack: string, faultMarker: string }}
 */
function faultFixture(t) {
  const base = fixture(t);
  const { bin, dir, env } = base;
  const cache = path.join(dir, "fault-cache");
  const scanner = writeScript(
    path.join(cache, "trufflehog", "3.97.1", hostPlatform(), "trufflehog"),
    FAULT_SCANNER,
  );
  writeFileSync(`${scanner}.sha256`, `${fileDigest(scanner)}\n`);
  const realJq = captureSync("bash", ["-c", "command -v jq"]).stdout.trim();
  writeScript(path.join(bin, "jq"), FAULT_JQ);
  const marker = path.join(dir, "fault-marker");
  const ack = path.join(dir, "scanner-ack");
  return {
    ...base,
    ack,
    env: {
      ...env,
      FAULT_MARKER: marker,
      PUBLIC_SAFETY_CACHE: cache,
      REAL_JQ: realJq,
      REAL_PATH: process.env.PATH ?? "",
      SCANNER_ACK: ack,
    },
    faultMarker: marker,
  };
}

const FAULTS = [
  "missing",
  "missing-183",
  "scanner-error",
  "malformed",
  "jq-error",
  "passthrough",
  "payload-leak",
];

await Promise.all(
  FAULTS.map((fault) =>
    test(`170: the canary fault ${fault} is a scan error that discloses nothing`, (t) => {
      const { attempts, env, faultMarker, marker, payload, scoped, terms } =
        faultFixture(t);
      const result = runLeaf(
        ["--surface", "commit", "--terms", terms, "--text", CLEAN_TEXT],
        { env: { ...env, CANARY_FAULT: fault } },
      );
      assertRun(result, SCAN_ERROR, "scan-error");
      assertAbsent(marker, result.text);
      assertAbsent(payload, result.text);
      if (existsSync(faultMarker)) {
        const canary = readFileSync(faultMarker, "utf8").trim();
        assertAbsent(canary, result.text);
        assertAbsent(canary.slice(canary.indexOf("_") + 1), result.text);
      }
      assert.deepEqual(readdirSync(scoped), []);
      assert.equal(readFileSync(attempts, "utf8"), "");
    }),
  ),
);

/**
 * Tells whether a process is alive.
 * @param {number} pid
 * @returns {boolean}
 */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

await test("170: a terminated run refuses, retires its scanner, and leaves no workspace", async (t) => {
  const { ack, attempts, env, marker, payload, scoped, terms } =
    faultFixture(t);
  const { child, ended } = startLeaf(
    ["--surface", "commit", "--terms", terms, "--text", CLEAN_TEXT],
    { ...env, CANARY_FAULT: "signal" },
  );
  t.after(() => child.kill("SIGKILL"));
  assert.ok(
    await waitFor(
      () => existsSync(ack) && readFileSync(ack, "utf8").endsWith("\n"),
    ),
    "the signal scanner never acknowledged the fixture",
  );
  const scannerPid = Number(readFileSync(ack, "utf8"));
  assert.ok(alive(scannerPid), "the scanner retired before the signal");
  const signalled = Date.now();
  child.kill("SIGTERM");
  const result = await ended;
  assert.ok(
    Date.now() - signalled < RETIRE_BOUND_MS,
    "the interrupted leaf did not retire within the bound",
  );
  assert.equal(result.status, SCAN_ERROR, result.text);
  assertAbsent(marker, result.text);
  assertAbsent(payload, result.text);
  assert.deepEqual(readdirSync(scoped), []);
  assert.ok(!alive(scannerPid), "the interrupted scanner survived");
  assert.equal(readFileSync(attempts, "utf8"), "");
});
