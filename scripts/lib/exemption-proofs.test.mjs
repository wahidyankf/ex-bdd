// Tests for the exemption-proof gate. Each case builds a small Git repository and runs the gate over it.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { runExemptionProofs } from "./exemption-proofs.mjs";

const EXIT_OK = 0;
const EXIT_FINDINGS = 1;
// The buffer a child process has by default, and a name long enough that some thousands of them overfill it.
const ONE_MEBIBYTE = 1_048_576;
const LONG_PART = 190;
const ENTRY = path.join(
  import.meta.dirname,
  "..",
  "check-exemption-proofs.mjs",
);
const REASON = "the library has no process boundary";
const TARGET = "test/integration/proof_test.exs";
const PROOF = `  # Exemption(e2e): ${REASON}; alternative-proof: ${TARGET}::it works`;

const FEATURE = [
  "Feature: Demo",
  "",
  PROOF,
  "  @e2e-exempt",
  "  Scenario: works",
  "    Given a step",
  "",
].join("\n");

const PROOF_TEST = [
  "defmodule ProofTest do",
  '  test "it works" do',
  "  end",
  "end",
  "",
].join("\n");

const VALID = {
  [TARGET]: PROOF_TEST,
  "specs/demo.feature": FEATURE,
  "specs/e2e-exemption-reasons.tsv": `${REASON}\taccepted\n`,
};

/**
 * The environment without the variables an outer Git process sets.
 * @returns {NodeJS.ProcessEnv}
 */
function cleanEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
  );
}

/**
 * Runs git in a fixture and returns its output.
 * @param {string} root
 * @param {string[]} args
 * @param {string} [input]
 * @returns {string}
 */
function git(root, args, input = "") {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: cleanEnv(),
    input,
  });
  assert.equal(result.status, EXIT_OK, result.stderr);
  return result.stdout;
}

/**
 * A temporary Git repository with the files tracked.
 * @param {import("node:test").TestContext} context
 * @param {Record<string, string>} files
 * @returns {string}
 */
function repository(context, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), "exemption-proofs-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });
  git(root, ["init", "--quiet"]);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  git(root, ["add", "--all"]);
  return root;
}

/**
 * Runs the entry script.
 * @param {string[]} args
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
function entry(args) {
  return spawnSync(process.execPath, [ENTRY, ...args], {
    encoding: "utf8",
    env: cleanEnv(),
  });
}

/**
 * Runs the gate over a repository and collects what it printed.
 * @param {string} root
 * @returns {{ status: number, out: string, err: string }}
 */
function gate(root) {
  const printed = { err: "", out: "" };
  const status = runExemptionProofs({
    io: {
      err: (text) => {
        printed.err += text;
      },
      out: (text) => {
        printed.out += text;
      },
    },
    root,
  });
  return { ...printed, status };
}

/**
 * Asserts that the gate fails over the files and reports the finding.
 * @param {import("node:test").TestContext} context
 * @param {Record<string, string>} files
 * @param {RegExp} finding
 */
function refuses(context, files, finding) {
  const run = gate(repository(context, files));
  assert.equal(run.status, EXIT_FINDINGS, run.out);
  assert.match(run.err, finding);
}

/**
 * The valid files with one feature file replaced.
 * @param {string} feature
 * @returns {Record<string, string>}
 */
function withFeature(feature) {
  return { ...VALID, "specs/demo.feature": feature };
}

await describe("a passing corpus", async () => {
  await test("a named test that exists passes", (context) => {
    const run = gate(repository(context, VALID));
    assert.equal(run.status, EXIT_OK, run.err);
    assert.match(run.out, /1 exemption in 1 feature file/u);
  });

  await test("a tracked list over one mebibyte is read whole", (context) => {
    const root = repository(context, VALID);
    const blob = git(root, ["hash-object", "-w", "--stdin"]).trim();
    // Index entries only: 6000 names of some 200 bytes each need no file.
    const names = Array.from(
      { length: 6000 },
      (_, index) => `filler/${"n".repeat(LONG_PART)}-${index}`,
    );
    assert.ok(names.join("\0").length > ONE_MEBIBYTE);
    git(
      root,
      ["update-index", "-z", "--index-info"],
      names.map((name) => `100644 ${blob}\t${name}\0`).join(""),
    );
    const run = gate(root);
    assert.equal(run.status, EXIT_OK, run.err);
  });

  await test("a Markdown feature carries backticked tags", (context) => {
    const markdown = [
      "# Feature: Demo",
      "",
      PROOF.trim(),
      "`@e2e-exempt` `@smoke`",
      "## Scenario: works",
      "",
    ].join("\n");
    const files = {
      [TARGET]: PROOF_TEST,
      "specs/demo.feature.md": markdown,
      "specs/e2e-exemption-reasons.tsv": `${REASON}\taccepted\n`,
    };
    const run = gate(repository(context, files));
    assert.equal(run.status, EXIT_OK, run.err);
  });

  await test("escaped quotes in a test name match the plain name", (context) => {
    const files = {
      ...withFeature(FEATURE.replace("::it works", '::it "really" works')),
      [TARGET]: PROOF_TEST.replace("it works", String.raw`it \"really\" works`),
    };
    const run = gate(repository(context, files));
    assert.equal(run.status, EXIT_OK, run.err);
  });

  await test("another level needs a proof and no reason row", (context) => {
    const other = `  # Exemption(load): no server; alternative-proof: ${TARGET}::it works`;
    // A lone "@" starts a tag line that holds no tag.
    const feature = FEATURE.replace(
      PROOF,
      `  @\n${other}\n  @load-exempt\n${PROOF}`,
    );
    const run = gate(repository(context, withFeature(feature)));
    assert.equal(run.status, EXIT_OK, run.err);
    assert.match(run.out, /2 exemptions in 1 feature file/u);
  });
});

await describe("a proof that does not hold", async () => {
  await test("a bare command is a finding", (context) => {
    const feature = FEATURE.replace(`${TARGET}::it works`, "test:integration");
    refuses(
      context,
      withFeature(feature),
      /specs\/demo\.feature:3: alternative-proof "test:integration" names no test/u,
    );
  });

  await test("a renamed test is a finding", (context) => {
    const files = {
      ...VALID,
      [TARGET]: PROOF_TEST.replace("it works", "it still works"),
    };
    refuses(context, files, /declares no test "it works"/u);
  });

  await test("a test that only a heredoc or a comment names is a finding", (context) => {
    const text = [
      "defmodule ProofTest do",
      '  @text ~S"""',
      '  test "it works" do',
      '  """',
      '  # test "it works" do',
      "end",
      "",
    ].join("\n");
    refuses(context, { ...VALID, [TARGET]: text }, /declares no test/u);
  });

  await test("a removed test file is a finding", (context) => {
    const { [TARGET]: _removed, ...files } = VALID;
    refuses(context, files, /is not a tracked test file/u);
  });

  await test("a file outside test/ is a finding", (context) => {
    const files = {
      ...withFeature(FEATURE.replace(TARGET, "lib/proof_test.exs")),
      "lib/proof_test.exs": PROOF_TEST,
    };
    refuses(context, files, /is not a tracked test file/u);
  });

  await test("a test file that cannot be read is a finding", (context) => {
    const root = repository(context, VALID);
    rmSync(path.join(root, TARGET));
    const run = gate(root);
    assert.equal(run.status, EXIT_FINDINGS);
    assert.match(run.err, /cannot read test\/integration\/proof_test\.exs/u);
  });
});

await describe("tags and comment lines", async () => {
  await test("an exempt tag without its comment line is a finding", (context) => {
    const feature = FEATURE.replace(PROOF, "  # a note");
    refuses(
      context,
      withFeature(feature),
      /demo\.feature:4: @e2e-exempt has no "# Exemption\(e2e\):" line directly above/u,
    );
  });

  await test("a comment line without its tag is a finding", (context) => {
    const feature = FEATURE.replace("  @e2e-exempt\n", "");
    refuses(
      context,
      withFeature(feature),
      /demo\.feature:3: Exemption\(e2e\) line has no @e2e-exempt tag directly below/u,
    );
  });

  await test("a second comment line for one tag is a finding", (context) => {
    const feature = FEATURE.replace(PROOF, `${PROOF}\n${PROOF}`);
    refuses(
      context,
      withFeature(feature),
      /demo\.feature:3: Exemption\(e2e\)/u,
    );
  });

  await test("a comment line at the end of a file is a finding", (context) => {
    refuses(
      context,
      withFeature(`${FEATURE}${PROOF}`),
      /has no @e2e-exempt tag/u,
    );
  });

  await test("a comment line without an alternative proof is a finding", (context) => {
    const feature = FEATURE.replace(PROOF, `  # Exemption(e2e): ${REASON}`);
    refuses(context, withFeature(feature), /malformed exemption line/u);
  });
});

await describe("the reason table", async () => {
  const TSV = "specs/e2e-exemption-reasons.tsv";

  await test("a reason without a row is a finding", (context) => {
    refuses(
      context,
      { ...VALID, [TSV]: "" },
      /e2e reason "the library has no process boundary" has no row/u,
    );
  });

  await test("a row no scenario uses is a finding", (context) => {
    const files = {
      ...VALID,
      [TSV]: `${REASON}\taccepted\nan old reason\taccepted\n`,
    };
    refuses(
      context,
      files,
      /tsv:2: no scenario uses the reason "an old reason"/u,
    );
  });

  await test("a row without a verdict is a finding", (context) => {
    refuses(
      context,
      { ...VALID, [TSV]: `${REASON}\n` },
      /tsv:1: malformed row/u,
    );
  });

  await test("a repeated row is a finding", (context) => {
    const row = `${REASON}\taccepted\n`;
    refuses(
      context,
      { ...VALID, [TSV]: `${row}${row}` },
      /tsv:2: repeated reason/u,
    );
  });

  await test("a missing table is a finding", (context) => {
    const { [TSV]: _removed, ...files } = VALID;
    refuses(context, files, /cannot read specs\/e2e-exemption-reasons\.tsv/u);
  });
});

await describe("input that cannot be checked fails closed", async () => {
  await test("no feature file is a finding", (context) => {
    const { "specs/demo.feature": _removed, ...files } = VALID;
    refuses(context, files, /no tracked feature file under specs\//u);
  });

  await test("an unreadable feature file is a finding", (context) => {
    const root = repository(context, VALID);
    rmSync(path.join(root, "specs/demo.feature"));
    symlinkSync("gone.feature", path.join(root, "specs/demo.feature"));
    const run = gate(root);
    assert.equal(run.status, EXIT_FINDINGS);
    assert.match(run.err, /cannot read specs\/demo\.feature/u);
  });

  await test("a failed file listing fails", (context) => {
    const root = mkdtempSync(path.join(os.tmpdir(), "exemption-proofs-bare-"));
    context.after(() => {
      rmSync(root, { force: true, recursive: true });
    });
    writeFileSync(path.join(root, ".git"), "gitdir: missing\n");
    const run = gate(root);
    assert.equal(run.status, EXIT_FINDINGS);
    assert.match(run.err, /cannot list the tracked files/u);
  });
});

await describe("the entry script", async () => {
  await test("exits 0 over a repository whose proofs hold", (context) => {
    const run = entry([repository(context, VALID)]);
    assert.equal(run.status, EXIT_OK, run.stderr);
    assert.match(run.stdout, /1 exemption/u);
  });

  await test("exits 1 and prints the finding", (context) => {
    const run = entry([repository(context, { ...VALID, [TARGET]: "" })]);
    assert.equal(run.status, EXIT_FINDINGS);
    assert.match(run.stderr, /declares no test/u);
  });

  await test("checks its own repository when no root is named", () => {
    const run = entry([]);
    assert.match(`${run.stdout}${run.stderr}`, /^check-exemption-proofs: /u);
  });
});
