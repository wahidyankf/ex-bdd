// Tests for scripts/check-js-toolchain.mjs: an oxlint rule with options needs a one-line reason directly above it (rule 13).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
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
 * Inherit the ordinary process environment and bind Git to the isolated fixture only.
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} inheritedEnv
 * @returns {Record<string, string>}
 */
function isolatedEnv(dir, inheritedEnv) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const [key, value] of Object.entries(inheritedEnv)) {
    if (value !== undefined && !key.startsWith("GIT_")) {
      env[key] = value;
    }
  }
  return {
    ...env,
    GIT_CEILING_DIRECTORIES: dir,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_SYSTEM: devNull,
    GIT_DIR: path.join(dir, ".git"),
  };
}

/**
 * @param {string} dir
 * @param {Record<string, string>} env
 * @param {string[]} args
 * @returns {string}
 */
function runGit(dir, env, args) {
  const git = spawnSync("git", args, { cwd: dir, encoding: "utf8", env });
  assert.equal(git.status, 0, git.stderr);
  return git.stdout;
}

/**
 * Runs the check over a temporary tracked tree holding the given files. package.json defaults to an empty object.
 * @param {Record<string, string>} files
 * @param {NodeJS.ProcessEnv} inheritedEnv
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
function runCheckFiles(files, inheritedEnv = process.env) {
  const dir = realpathSync(
    mkdtempSync(path.join(tmpdir(), "js-toolchain-check-")),
  );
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
  const env = isolatedEnv(dir, inheritedEnv);
  // An uninitialized fixture has no top-level to verify yet; initialize only the named directory without templates.
  runGit(dir, env, ["init", "-q", "--template=", dir]);
  const topLevel = runGit(dir, env, ["rev-parse", "--show-toplevel"]);
  assert.equal(realpathSync(topLevel.trim()), dir, "fixture Git root mismatch");
  runGit(dir, env, ["add", "-A"]);
  return spawnSync(process.execPath, ["scripts/check-js-toolchain.mjs"], {
    cwd: dir,
    encoding: "utf8",
    env,
  });
}

/**
 * Runs the check over a temporary tracked tree whose only interesting file is .oxlintrc.json.
 * @param {string} oxlintrc
 * @param {NodeJS.ProcessEnv} inheritedEnv
 * @returns {import("node:child_process").SpawnSyncReturns<string>}
 */
function runCheck(oxlintrc, inheritedEnv = process.env) {
  return runCheckFiles({ ".oxlintrc.json": oxlintrc }, inheritedEnv);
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
  await test("class headings admit a through e and reject f", () => {
    for (const letter of ["a", "e", "f"]) {
      const result = runCheck(`{\n  // (${letter}) Example class.\n}\n`);
      const rejected = result.stderr.includes(
        "opens a heading that is not one of the classes",
      );
      assert.equal(rejected, letter === "f", result.stderr);
    }
  });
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

await test("fixture Git writes never invoke an inherited global clean filter", () => {
  const home = mkdtempSync(path.join(tmpdir(), "js-toolchain-home-"));
  scratchDirs.push(home);
  writeFileSync(path.join(home, ".gitattributes"), "*.json filter=fixture\n");
  writeFileSync(
    path.join(home, ".gitconfig"),
    String.raw`[core]
  attributesFile = ~/.gitattributes
[filter "fixture"]
  clean = touch \"$HOME/filter-ran\"; cat
`,
  );
  const result = runCheck(WITHOUT_REASON, {
    HOME: home,
    PATH: process.env.PATH,
    XDG_CONFIG_HOME: home,
  });
  assert.ok(result.stderr.includes(missingReasonFinding(WITHOUT_REASON)));
  assert.equal(existsSync(path.join(home, "filter-ran")), false);
});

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

/**
 * Splits a workflow into its step items. An item starts at a `- key:` line and runs to the next item, so each block is
 * one step in document order.
 * @param {string} workflow
 * @returns {{ line: number, indent: number, block: string[] }[]}
 */
function workflowItems(workflow) {
  const lines = workflow.split("\n");
  /** @type {{ line: number, indent: number }[]} */
  const starts = [];
  for (const [index, text] of lines.entries()) {
    if (/^ *- [A-Za-z][\w-]*:/u.test(text)) {
      starts.push({
        indent: text.length - text.trimStart().length,
        line: index + 1,
      });
    }
  }
  return starts.map((start, k) => {
    const next = starts[k + 1];
    const end = next === undefined ? lines.length : next.line - 1;
    return {
      block: lines.slice(start.line - 1, end),
      indent: start.indent,
      line: start.line,
    };
  });
}

/** Names the mise action outside a comment: each such step is a managed setup, whatever its install_args. */
const MISE_ACTION = /^(?!\s*#).*jdx\/mise-action/u;

const RETIREMENT_RUN =
  'run: python3 -I -B scripts/retire-ci-node-npm.py "$(command -v mise)"';

/**
 * Finds each managed Node setup (a step that uses jdx/mise-action, whatever its install_args) that the workflow does
 * not follow with the retirement step and then the frozen pnpm install, or whose retirement step an if: or
 * continue-on-error: key can skip.
 * @param {string} workflow
 * @returns {{ setups: number, problems: string[] }}
 */
function nodeSetupProblems(workflow) {
  const items = workflowItems(workflow);
  /** @type {string[]} */
  const problems = [];
  let setups = 0;
  for (const [k, item] of items.entries()) {
    if (!item.block.some((text) => MISE_ACTION.test(text))) {
      continue;
    }
    setups += 1;
    const [retirement, install] = items.slice(k + 1);
    if (
      retirement === undefined ||
      retirement.indent !== item.indent ||
      !retirement.block.some((text) => text.trim() === RETIREMENT_RUN)
    ) {
      problems.push(
        `line ${item.line}: the Node setup is not followed by the npm and npx retirement step`,
      );
    } else if (
      retirement.block.some((text) =>
        /^\s*(?:- )?(?:if|continue-on-error):/u.test(text),
      )
    ) {
      problems.push(
        `line ${retirement.line}: the retirement step has an if: or continue-on-error: key`,
      );
    }
    if (
      install === undefined ||
      install.indent !== item.indent ||
      !install.block.some((text) =>
        /^\s*(?:- )?run: .*pnpm install --frozen-lockfile/u.test(text),
      )
    ) {
      problems.push(
        `line ${item.line}: the Node setup is not followed by the frozen pnpm install`,
      );
    }
  }
  return { problems, setups };
}

await test("each managed Node setup retires the bundled package manager before project tooling", () => {
  const workflow = readFileSync(
    path.join(repoRoot, ".github/workflows/pr-quality-gate.yml"),
    "utf8",
  );
  const { setups, problems } = nodeSetupProblems(workflow);
  assert.ok(
    setups > 0,
    "the workflow holds no managed Node setup, so the check would pass vacuously",
  );
  assert.deepEqual(problems, []);
});
