// Tests for scripts/check-js-toolchain.mjs: an oxlint rule with options needs a one-line reason directly above it (rule 13).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";

const repoRoot = path.resolve(import.meta.dirname, "..");
const checkScript = path.join(repoRoot, "scripts", "check-js-toolchain.mjs");
/** @type {string[]} */
const scratchDirs = [];

after(() => {
  for (const dir of scratchDirs) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * A git environment without the GIT_* variables a hook exports, so the temporary repository is its own.
 * @returns {Record<string, string>}
 */
function isolatedEnv() {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && !key.startsWith("GIT_")) {
      env[key] = value;
    }
  }
  return env;
}

/**
 * Runs the check over a temporary tracked tree whose only interesting file is .oxlintrc.json.
 * @param {string} oxlintrc
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
function runCheck(oxlintrc) {
  const dir = mkdtempSync(path.join(tmpdir(), "js-toolchain-check-"));
  scratchDirs.push(dir);
  mkdirSync(path.join(dir, "scripts"));
  copyFileSync(
    checkScript,
    path.join(dir, "scripts", "check-js-toolchain.mjs"),
  );
  writeFileSync(path.join(dir, ".oxlintrc.json"), oxlintrc, "utf8");
  writeFileSync(path.join(dir, "package.json"), "{}\n", "utf8");
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ]) {
    const git = spawnSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      env: isolatedEnv(),
    });
    assert.equal(git.status, 0, git.stderr);
  }
  return spawnSync(process.execPath, ["scripts/check-js-toolchain.mjs"], {
    cwd: dir,
    encoding: "utf8",
    env: isolatedEnv(),
  });
}

/**
 * @param {string} oxlintrc
 * @returns {number} the one-based line of the rule that carries the options object
 */
function ruleLine(oxlintrc) {
  const lines = oxlintrc.split("\n");
  const found = lines.findIndex((line) =>
    line.includes("eslint/no-magic-numbers"),
  );
  assert.notEqual(found, -1, "the fixture names no rule");
  return found + 1;
}

/**
 * @param {string} oxlintrc
 * @returns {string} the finding a rule without a reason must produce
 */
function missingReasonFinding(oxlintrc) {
  return `rule 13: .oxlintrc.json:${ruleLine(oxlintrc)} has no one-line reason directly above it`;
}

const WITHOUT_REASON = `{
  "rules": {
    "eslint/no-magic-numbers": [
      "error",
      { "ignore": [-1, 0, 1] }
    ]
  }
}
`;

const WITH_REASON = `{
  "rules": {
    // Relaxed for structural numbers only.
    "eslint/no-magic-numbers": [
      "error",
      { "ignore": [-1, 0, 1] }
    ]
  }
}
`;

const OBJECT_FORM_PLUGIN = `{
  "jsPlugins": [
    {
      "name": "example",
      "specifier": "example-plugin"
    }
  ],
  "rules": {
    // Relaxed for structural numbers only.
    "eslint/no-magic-numbers": [
      "error",
      { "ignore": [-1, 0, 1] }
    ]
  }
}
`;

const ARRAY_OF_OBJECTS_OPTION = `{
  "rules": {
    // Relaxed for the generated fixtures only.
    "eslint/no-magic-numbers": [
      "error",
      {
        "patterns": [
          { "group": "generated" }
        ]
      }
    ]
  }
}
`;

const OVERRIDE_WITHOUT_REASON = `{
  "overrides": [
    {
      "files": ["**/*.ts"],
      "rules": {
        "eslint/no-magic-numbers": ["error", { "ignore": [-1, 0, 1] }]
      }
    }
  ]
}
`;

const OVERRIDE_WITH_REASON = `{
  "overrides": [
    {
      "files": ["**/*.ts"],
      "rules": {
        // Relaxed for the typed fixtures only.
        "eslint/no-magic-numbers": ["error", { "ignore": [-1, 0, 1] }]
      }
    }
  ]
}
`;

await describe("js toolchain check, rule 13", async () => {
  await test("an options object without a reason fails the check", () => {
    const result = runCheck(WITHOUT_REASON);
    assert.notEqual(result.status, 0, result.stderr);
    assert.ok(
      result.stderr.includes(missingReasonFinding(WITHOUT_REASON)),
      result.stderr,
    );
  });

  await test("an options object with a reason above it raises no rule 13 finding", () => {
    const result = runCheck(WITH_REASON);
    assert.ok(!result.stderr.includes("rule 13"), result.stderr);
  });

  await test("an object-form jsPlugins entry is plugin configuration, not a rule", () => {
    const result = runCheck(OBJECT_FORM_PLUGIN);
    assert.ok(!result.stderr.includes("rule 13"), result.stderr);
  });

  await test("a rule option holding an array of objects is not a rule of its own", () => {
    const result = runCheck(ARRAY_OF_OBJECTS_OPTION);
    assert.ok(!result.stderr.includes("rule 13"), result.stderr);
  });

  await test("an options rule under an overrides entry without a reason fails", () => {
    const result = runCheck(OVERRIDE_WITHOUT_REASON);
    assert.ok(
      result.stderr.includes(missingReasonFinding(OVERRIDE_WITHOUT_REASON)),
      result.stderr,
    );
  });

  await test("an options rule under an overrides entry with a reason passes", () => {
    const result = runCheck(OVERRIDE_WITH_REASON);
    assert.ok(!result.stderr.includes("rule 13"), result.stderr);
  });
});

/**
 * Runs the check over a temporary tracked tree holding the given files. package.json defaults to an empty object.
 * @param {Record<string, string>} files
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
function runCheckFiles(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "js-toolchain-check-"));
  scratchDirs.push(dir);
  mkdirSync(path.join(dir, "scripts"));
  copyFileSync(
    checkScript,
    path.join(dir, "scripts", "check-js-toolchain.mjs"),
  );
  for (const [name, text] of Object.entries({
    "package.json": "{}\n",
    ...files,
  })) {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    writeFileSync(path.join(dir, name), text, "utf8");
  }
  for (const args of [
    ["init", "-q"],
    ["add", "-A"],
  ]) {
    const git = spawnSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      env: isolatedEnv(),
    });
    assert.equal(git.status, 0, git.stderr);
  }
  return spawnSync(process.execPath, ["scripts/check-js-toolchain.mjs"], {
    cwd: dir,
    encoding: "utf8",
    env: isolatedEnv(),
  });
}

const PNPM_PACKAGE = JSON.stringify({ packageManager: "pnpm@12.29.0" });
const PNPM_LOCK = "lockfileVersion: '9.0'\n";
const MISE_OK =
  '[tools]\nerlang = "29.1.2"\nelixir = "1.20.4-otp-29"\nnode = "24.24.0"\npnpm = "12.29.0"\n';

await describe("js toolchain check, rules 1, 2, and 6", async () => {
  await test("a packageManager that is not an exact pnpm pin fails rule 1", () => {
    const result = runCheckFiles({
      "package.json": JSON.stringify({ packageManager: "pnpm@^12.29.0" }),
    });
    assert.notEqual(result.status, 0);
    assert.ok(
      result.stderr.includes(
        "rule 1: package.json packageManager must name one exact pnpm version",
      ),
      result.stderr,
    );
  });

  await test("an npm lock file tracked beside pnpm-lock.yaml fails rule 2", () => {
    const result = runCheckFiles({
      "package-lock.json": "{}\n",
      "package.json": PNPM_PACKAGE,
      "pnpm-lock.yaml": PNPM_LOCK,
    });
    assert.notEqual(result.status, 0);
    assert.ok(
      result.stderr.includes("rule 2: package-lock.json is tracked"),
      result.stderr,
    );
  });

  await test("a second mise config beside .mise.toml fails rule 6", () => {
    const result = runCheckFiles({
      ".mise.toml": MISE_OK,
      "mise.toml": '[tools]\nerlang = "29.1.2"\n',
      "package.json": PNPM_PACKAGE,
      "pnpm-lock.yaml": PNPM_LOCK,
    });
    assert.notEqual(result.status, 0);
    assert.ok(
      result.stderr.includes(
        "rule 6: mise.toml duplicates .mise.toml; keep one mise config",
      ),
      result.stderr,
    );
  });

  await test(".mise.toml without the erlang pin fails rule 6", () => {
    const result = runCheckFiles({
      ".mise.toml":
        '[tools]\nelixir = "1.20.4-otp-29"\nnode = "24.24.0"\npnpm = "12.29.0"\n',
      "package.json": PNPM_PACKAGE,
      "pnpm-lock.yaml": PNPM_LOCK,
    });
    assert.notEqual(result.status, 0);
    assert.ok(
      result.stderr.includes(
        "rule 6: .mise.toml must pin erlang and elixir (with its -otp- suffix) to exact versions",
      ),
      result.stderr,
    );
  });
});

await describe("js toolchain check, remaining rule groups", async () => {
  /** @type {[string, Record<string, string>, string][]} */
  const cases = [
    [
      "3",
      { "pnpm-workspace.yaml": "minimumReleaseAge: 1\n" },
      "minimumReleaseAge to 10080",
    ],
    [
      "4",
      { ".github/workflows/test.yml": "- run: pnpm install\n" },
      "installs without --frozen-lockfile",
    ],
    [
      "6",
      { ".github/workflows/test.yml": "node-version: 24\n" },
      "sets a Node.js version outside mise",
    ],
    ["7", { "package.json": PNPM_PACKAGE }, "lint script must pass"],
    [
      "8",
      // Construct the invalid directive in the temporary tracked file only.
      { "example.mjs": ["// oxlint", "disable\n"].join("-") },
      "disable directive without one rule and a reason",
    ],
    [
      "9",
      {
        "package.json": JSON.stringify({
          devDependencies: { prettier: "3.0.0" },
          packageManager: "pnpm@12.29.0",
        }),
      },
      "a formatter or linter the convention retires",
    ],
    [
      "14",
      { ".mise.toml": MISE_OK, Dockerfile: "FROM node:24.22.3\n" },
      "not the .mise.toml node version",
    ],
    [
      "15",
      {
        "repo-config.yml": "id: js-typecheck\n",
        "tsconfig.json": '{"compilerOptions":{"strict":false}}\n',
      },
      "compilerOptions.strict to true",
    ],
  ];
  await Promise.all(
    cases.map(([rule, files, expected]) =>
      test(`rule ${rule} rejects its invalid input`, () => {
        const result = runCheckFiles(files);
        assert.notEqual(result.status, 0);
        assert.ok(
          result.stderr.includes(`rule ${rule}:`) &&
            result.stderr.includes(expected),
          result.stderr,
        );
      }),
    ),
  );
});

await test("mise actions install only Node and pnpm", () => {
  const workflow = readFileSync(
    path.join(repoRoot, ".github/workflows/pr-quality-gate.yml"),
    "utf8",
  );
  const actions =
    workflow.match(
      /- uses: jdx\/mise-action@[^\n]+\n\s+with:\n\s+version: [^\n]+\n\s+install_args: node pnpm/gu,
    ) ?? [];
  const expectedJobCount = 4;
  assert.equal(actions.length, expectedJobCount);
});
