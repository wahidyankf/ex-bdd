// Shared helpers for the public-safety tests: how the entries run, and the synthetic values they screen. Every value a
// screen would flag is assembled at run time, so no test file carries one. Test code only.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { captureSync, exitStatus } from "./process.mjs";
import { runCheck } from "./public-safety-check.mjs";
import { pinnedBuild } from "./public-safety-scanner.mjs";

export const ROOT = path.resolve(import.meta.dirname, "..", "..");
export const LEAF = path.join(ROOT, "scripts", "outbound-preflight.mjs");
const ID_RADIX = 36;
const ID_LENGTH = 10;
const ID_START = 2;
const MODE_EXECUTABLE = 0o755;
const WAIT_TRIES = 300;
const WAIT_STEP_MS = 100;

// A Git hook hands its repository's location to every child process. Fixtures must not reach that repository, so every
// variable Git names as repository-local is dropped from a test child's environment.
const LOCAL_GIT_VARIABLES = new Set(
  captureSync("git", ["rev-parse", "--local-env-vars"]).stdout.split("\n"),
);

/**
 * The environment of a test child, without the repository-local Git variables or any global or system Git settings.
 * @param {Record<string, string | undefined>} [extra] - a value of undefined removes its variable
 * @returns {NodeJS.ProcessEnv}
 */
export function isolatedEnv(extra = {}) {
  const inherited = Object.entries(process.env).filter(
    ([name]) => !LOCAL_GIT_VARIABLES.has(name),
  );
  /** @type {Record<string, string | undefined>} */
  const merged = {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    ...extra,
  };
  return Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value !== undefined),
  );
}

/**
 * A fresh directory for one test, outside the repository and removed when the test ends.
 * @param {import("node:test").TestContext} t
 * @returns {string}
 */
export function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "public-safety-test-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}

/**
 * Runs a Node entry and returns its status and both streams, standard output first.
 * @param {string} entry
 * @param {readonly string[]} args
 * @param {{ cwd?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {{ status: number, text: string }}
 */
export function runEntry(entry, args, { cwd, env } = {}) {
  const { status, stdout, stderr } = captureSync(
    process.execPath,
    [entry, ...args],
    { cwd, env: isolatedEnv(env) },
  );
  return { status, text: stdout + stderr };
}

/**
 * Runs the leaf.
 * @param {readonly string[]} args
 * @param {{ cwd?: string, env?: Record<string, string | undefined> }} [options]
 * @returns {{ status: number, text: string }}
 */
export function runLeaf(args, options) {
  return runEntry(LEAF, args, options);
}

/**
 * A private term no other test run uses, so no real identifier is written into a test or its output.
 * @returns {string}
 */
export function syntheticTerm() {
  const id = Math.random().toString(ID_RADIX).slice(ID_START, ID_LENGTH);
  return `zz-synthetic-private-${id}`;
}

/**
 * Writes a synthetic term set: one literal term and one hostname expression.
 * @param {string} dir
 * @param {string} term
 * @returns {string} the term set's path
 */
export function writeTerms(dir, term) {
  const file = path.join(dir, "terms.txt");
  writeFileSync(
    file,
    [
      "# synthetic term set, generated per test run",
      ["maintainer-path", "literal", term].join("\t"),
      [
        "internal-hostname",
        "regex",
        String.raw`\bsynthetic-host-[0-9]{4}\.invalid\b`,
      ].join("\t"),
      "",
    ].join("\n"),
  );
  return file;
}

/**
 * A token with the shape the scanner detects. It was fabricated here and never issued by any service.
 * @returns {string}
 */
export function inertCredential() {
  return ["ghp", "_", "8nW3cP6aB", "4yL9dU2xD", "7eS0qJ5rG", "1tM8vK3fZ"].join(
    "",
  );
}

/**
 * Asserts that a text does not hold a value. A failure names only the value's length: naming the value would make a
 * failing test the disclosure the test exists to prevent.
 * @param {string} needle
 * @param {string} text
 */
export function assertAbsent(needle, text) {
  assert.ok(
    !text.includes(needle),
    `output disclosed a value it must never contain (${needle.length} chars, not shown)`,
  );
}

/**
 * Asserts that a run refused or passed with a status, and that its output holds a text.
 * @param {{ status: number, text: string }} result
 * @param {number} status
 * @param {string} [needle]
 */
export function assertRun(result, status, needle = "") {
  assert.equal(result.status, status, result.text);
  assert.ok(result.text.includes(needle), result.text);
}

/**
 * The platform name a scanner is cached under on this host.
 * @returns {string}
 */
export function hostPlatform() {
  return pinnedBuild(os.platform(), os.arch()).name;
}

/**
 * The SHA-256 digest of a file, as lowercase hexadecimal.
 * @param {string} file
 * @returns {string}
 */
export function fileDigest(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/**
 * Writes an executable Bash script, the form a stand-in on PATH takes.
 * @param {string} file
 * @param {readonly string[]} lines
 * @returns {string} the script's path
 */
export function writeScript(file, lines) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, ["#!/usr/bin/env bash", ...lines, ""].join("\n"));
  chmodSync(file, MODE_EXECUTABLE);
  return file;
}

/**
 * A PATH that looks in one directory first.
 * @param {string} dir
 * @returns {string}
 */
export function pathWith(dir) {
  return `${dir}${path.delimiter}${String(process.env.PATH)}`;
}

/**
 * Starts the leaf without waiting for it, for a test that signals it.
 * @param {readonly string[]} args
 * @param {Record<string, string>} env
 * @returns {{ child: import("node:child_process").ChildProcess, ended: Promise<{ status: number, text: string }> }}
 */
export function startLeaf(args, env) {
  const child = spawn(process.execPath, [LEAF, ...args], {
    env: isolatedEnv(env),
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  /** @param {Buffer} chunk */
  const collect = (chunk) => {
    text += String(chunk);
  };
  child.stdout.on("data", collect);
  child.stderr.on("data", collect);
  /** @type {Promise<{ status: number, text: string }>} */
  const ended = new Promise((resolve) => {
    child.on("close", (status, signal) => {
      resolve({ status: exitStatus(status, signal), text });
    });
  });
  return { child, ended };
}

/**
 * Waits, bounded, for a condition.
 * @param {() => boolean} done
 * @param {number} [tries]
 * @returns {Promise<boolean>} whether the condition held before the bound
 */
export async function waitFor(done, tries = WAIT_TRIES) {
  if (done() || tries === 0) {
    return done();
  }
  await sleep(WAIT_STEP_MS);
  return waitFor(done, tries - 1);
}

/**
 * Runs Git in a repository with a fixed identity, and returns its trimmed output.
 * @param {string} repo
 * @param {readonly string[]} args
 * @returns {string}
 */
export function gitIn(repo, args) {
  const run = captureSync(
    "git",
    [
      "-C",
      repo,
      "-c",
      "user.name=fixture",
      "-c",
      "user.email=fixture@example.invalid",
      ...args,
    ],
    { env: isolatedEnv() },
  );
  assert.equal(run.status, 0, run.stderr);
  return run.stdout.trim();
}

/**
 * A repository in a fresh directory, holding the tracked shape set where the gate reads it.
 * @param {import("node:test").TestContext} t
 * @returns {string}
 */
export function fixtureRepo(t) {
  const repo = path.join(tempDir(t), "repo");
  mkdirSync(path.join(repo, "scripts", "public-safety"), { recursive: true });
  copyFileSync(
    path.join(ROOT, "scripts", "public-safety", "shape-terms.txt"),
    path.join(repo, "scripts", "public-safety", "shape-terms.txt"),
  );
  const made = captureSync("git", ["init", "-q", "-b", "main", repo], {
    env: isolatedEnv(),
  });
  assert.equal(made.status, 0, made.stderr);
  return repo;
}

/**
 * Writes files of a repository, stages everything, commits, and returns the commit ID.
 * @param {string} repo
 * @param {Readonly<Record<string, string>>} files
 * @param {string} [message]
 * @returns {string}
 */
export function commitFiles(repo, files, message = "change") {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    writeFileSync(path.join(repo, name), text);
  }
  gitIn(repo, ["add", "-A"]);
  gitIn(repo, ["commit", "-q", "--allow-empty", "-m", message]);
  return gitIn(repo, ["rev-parse", "HEAD"]);
}

/**
 * Runs the gate of a fixture repository in this process.
 * @param {string} repo
 * @param {Record<string, string | undefined>} env
 * @returns {Promise<{ status: number, text: string }>}
 */
export async function runGate(repo, env) {
  let text = "";
  /** @param {string} chunk */
  const collect = (chunk) => {
    text += chunk;
  };
  const status = await runCheck({
    env: isolatedEnv(env),
    here: path.join(repo, "scripts"),
    sinks: { err: collect, out: collect },
  });
  return { status, text };
}

/**
 * A directory holding a program that answers each call whose arguments match a pattern with the given command, and
 * passes every other call to the real program.
 * @param {import("node:test").TestContext} t
 * @param {readonly (readonly [string, string])[]} rules - a Bash case pattern and the command it runs
 * @param {string} [name] - the program to stand in for
 * @returns {string} a PATH that looks in that directory first
 */
export function standIn(t, rules, name = "git") {
  const dir = tempDir(t);
  const real = captureSync("bash", ["-c", `command -v ${name}`]).stdout.trim();
  writeScript(path.join(dir, name), [
    'case "$*" in',
    ...rules.map(([pattern, command]) => `${pattern}) ${command} ;;`),
    "esac",
    `PATH="${String(process.env.PATH)}" exec "${real}" "$@"`,
  ]);
  return pathWith(dir);
}
