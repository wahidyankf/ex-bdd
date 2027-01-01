// Tests for the shell reading and the rarer file rules of the toolchain checker, run in process over small fixture
// trees. scripts/check-js-toolchain.test.mjs holds the rule-by-rule cases over the real entry.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { runJsToolchain } from "./js-toolchain.mjs";

// A hook that runs these tests names its own repository in these variables, which the fixtures must not inherit.
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) {
    Reflect.deleteProperty(process.env, name);
  }
}

const NESTING_PAST_THE_LIMIT = 18;
const BACKSLASH_POINT = 92;
const BACKSLASH = String.fromCodePoint(BACKSLASH_POINT);
const PAST_THE_COLUMNS = 120;

const CATEGORIES = [
  "correctness",
  "suspicious",
  "pedantic",
  "perf",
  "style",
  "restriction",
  "nursery",
]
  .map((name) => `    "${name}": "error"`)
  .join(",\n");

/**
 * An oxlint configuration with every category as error and the given members after them.
 * @param {...string} members
 * @returns {string}
 */
function oxlintrc(...members) {
  return `{\n  "categories": {\n${CATEGORIES}\n  }${members.map((member) => `,\n${member}`).join("")}\n}\n`;
}

/** @type {Readonly<Record<string, string>>} */
const CLEAN = {
  ".mise.toml":
    'node = "24.1.0"\npnpm = "10.1.0"\nerlang = "27.1"\nelixir = "1.17.0-otp-27"\n',
  ".oxlintrc.json": oxlintrc(),
  "package.json": JSON.stringify({
    devDependencies: { typescript: "5.0.0" },
    packageManager: "pnpm@10.1.0",
    scripts: { lint: "oxlint --type-aware --deny-warnings ." },
  }),
  "pnpm-lock.yaml": "",
  "pnpm-workspace.yaml": "minimumReleaseAge: 10080\n",
  "repo-config.yml": "  - id: js-typecheck\n",
  "tsconfig.json": JSON.stringify({
    compilerOptions: {
      allowJs: true,
      checkJs: true,
      noUncheckedIndexedAccess: true,
      strict: true,
    },
  }),
};

/**
 * Runs the checker over a tracked tree: the clean one with the given files added or replaced.
 * @param {import("node:test").TestContext} context
 * @param {Readonly<Record<string, string>>} files
 * @returns {{ status: number, findings: string[] }}
 */
function check(context, files) {
  const root = mkdtempSync(path.join(os.tmpdir(), "js-toolchain-"));
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });
  for (const [name, text] of Object.entries({ ...CLEAN, ...files })) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    writeFileSync(path.join(root, name), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A", "-f"], { cwd: root });
  let errors = "";
  const status = runJsToolchain({
    io: {
      err: (text) => {
        errors += text;
      },
      out: (text) => {
        assert.match(text, /^js-toolchain: /u);
      },
    },
    root,
  });
  return { findings: errors.split("\n").filter(Boolean), status };
}

/**
 * A workflow whose one job runs the given steps.
 * @param {...string} steps - the YAML of each step, on one line
 * @returns {string}
 */
function workflow(...steps) {
  const list = steps.map((step) => `      - ${step}\n`).join("");
  return `on: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n${list}`;
}

/**
 * @param {string} command
 * @returns {string}
 */
function runStep(command) {
  return `run: ${JSON.stringify(command)}`;
}

/** What the checker says about one run step, as one letter for each finding. */
const VERDICTS = [
  ["N", "runs npm or yarn"],
  ["P", "provisions Node.js without"],
  ["S", "in a form other than one simple command"],
  ["U", "installs without --frozen-lockfile"],
  ["X", "a shell command string the checker cannot read"],
];

/**
 * Wraps the command in the given number of shells, each reading the next one from a quoted argument.
 * @param {string} command
 * @param {number} shells
 * @returns {string}
 */
function nested(command, shells) {
  let text = command;
  for (let level = 0; level < shells; level += 1) {
    const escaped = text
      .replaceAll(BACKSLASH, `${BACKSLASH}${BACKSLASH}`)
      .replaceAll('"', `${BACKSLASH}"`);
    text = `bash -c "${escaped}"`;
  }
  return text;
}

/**
 * A command substitution inside another, to the given depth.
 * @param {string} command
 * @param {number} depth
 * @returns {string}
 */
function substituted(command, depth) {
  return `${"$(".repeat(depth)}${command}${")".repeat(depth)}`;
}

/** @type {[string, string][]} a command, and its verdict letters in order */
const COMMANDS = [
  // Words in front of the command.
  ["env -i pnpm install", "U"],
  ["env -- pnpm install", "U"],
  ["env -u NAME pnpm install", "U"],
  ["env --unknown pnpm install", ""],
  ['env -S "pnpm install"', "U"],
  ['env --split-string="pnpm install"', "U"],
  [String.raw`env -Spnpm\ install`, "U"],
  ["env -S", ""],
  ["sudo A=1 pnpm install", "U"],
  ["sudo -u root pnpm install", "U"],
  ["sudo -- pnpm install", "U"],
  ["time -p pnpm install", "U"],
  ["time -f x pnpm install", ""],
  ["command -v pnpm", ""],
  ["timeout -- 5 pnpm install", "U"],
  ["timeout -v 5 pnpm install", "U"],
  ["timeout -s KILL 5s pnpm install", "U"],
  ["timeout 5", ""],
  ["nice -- pnpm install", "U"],
  ["nice -n 5 pnpm install", "U"],
  ["nice -n 5", ""],
  ["flock -n /tmp/lock pnpm install", "U"],
  ["flock -w 1 -- /tmp/lock pnpm install", "U"],
  ['flock -c "pnpm install"', "U"],
  ['flock -w 1 -c "pnpm install"', "U"],
  ["flock /tmp/lock", ""],
  ["npx -p tool pnpm install", "U"],
  ['npx -c "pnpm install"', "U"],
  ['npx --yes --call="pnpm install"', "U"],
  ["npx --yes -- pnpm install", "U"],
  ["npx --yes", ""],
  ["pnpm -C dir exec npm install", "N"],
  ["pnpm exec --silent npm install", "N"],
  ["pnpm --filter a x npm ci", "N"],
  ["pnpm --filter a run build", ""],
  ["corepack --quiet pnpm install", "U"],
  ["corepack enable", ""],
  ["corepack", ""],
  ["watch -n 1 pnpm install", "U"],
  ["watch -- pnpm install", "U"],
  ["watch -n 1", ""],
  ["eval pnpm install", "U"],
  ["hippo run --class ephemeral -- pnpm install", "U"],
  ["hippo --help=false run --label=a -- pnpm install", "U"],
  ["hippo run --unknown -- pnpm install", ""],
  ["hippo run", ""],
  ["mise -C dir exec node@24 -- pnpm install", "PU"],
  ['mise x -c "pnpm install"', "PU"],
  ['mise exec --command="pnpm install"', "PU"],
  ["mise --unknown exec -- true", "P"],
  ["mise", ""],

  // Shells and what they read.
  ['bash -c "pnpm install"', "U"],
  ['bash --rcfile f -c "pnpm install"', "U"],
  ['bash --norc -eo pipefail -c "pnpm install"', "U"],
  ["bash -s", "X"],
  ["bash -", "X"],
  ["bash -n script.sh", ""],
  ["bash -- script.sh", ""],
  ["bash --version", ""],
  ["bash <<EOF\npnpm install\nEOF", "U"],
  ["bash <<-EOF\n\tpnpm install\n\tEOF", "U"],
  ["bash <<EOF\npnpm install", "U"],
  ["cat <<EOF\n\\$kept $(pnpm install) $name\nEOF", "U"],
  ["cat <<'EOF'\n$(pnpm install)\nEOF", ""],
  ["cat <<EOF\n$(echo\nEOF", "X"],
  ["bash -c '\"$COMMAND\" install'", "X"],

  // Substitutions and expansions.
  ["echo `pnpm install`", "U"],
  ["echo `echo a\\ b`", ""],
  ["echo `pnpm", "X"],
  ["echo $(pnpm install", "X"],
  ["echo ${name", "X"],
  [`echo \${name:-{a}}`, ""],
  [String.raw`echo $'a\'b'`, ""],
  ["echo $'abc", "X"],
  ["echo $ $1 $? $name", ""],
  [substituted("pnpm install", NESTING_PAST_THE_LIMIT), "X"],
  [nested("pnpm install", NESTING_PAST_THE_LIMIT), "X"],

  // Quotes, separators, and redirections.
  ["echo 'abc", "X"],
  ['echo "abc', "X"],
  ['echo "$(x"', "X"],
  ['echo "a\\\nb \\" c $name"', ""],
  ["true ;; pnpm install", "U"],
  ["true & pnpm install", "U"],
  ["true |& pnpm install", "U"],
  ["pnpm install &> log", "U"],
  ["pnpm install &>> log", "U"],
  ["pnpm install 2>&1", "U"],
  ['cat <<< "text" > out', ""],
  ["{ pnpm install; }", "U"],
  ["(cat << x)", ""],
  ["true # pnpm install", ""],
  ["echo a#b", ""],

  // Arithmetic.
  ["(( 1 + (2) ))", ""],
  ["(( \"1\" + '2' ))", ""],
  [String.raw`(( "a\"b" ))`, ""],
  ['(( "$name$(echo 1)" ))', ""],
  ["(( $name + $(pnpm install) ))", "U"],
  ["(( 'x", "X"],
  ['(( "x', "X"],
  ['(( "$(x', "X"],
  ["(( $(x", "X"],
  ["(( 1", ""],
  ["((echo a); (pnpm install))", "U"],

  // Options of pnpm in front of and after the command.
  ["pnpm --link-workspace-packages=deep install", "U"],
  ["pnpm --save-workspace-protocol=rolling install", "U"],
  ["pnpm --config.nodeLinker=hoisted install", "U"],
  ["pnpm --config.nodeLinker install", "U"],
  ["pnpm --engine-strict other install", ""],
  ["pnpm --engine-strict true install", "U"],
  ["pnpm --no-engine-strict install", "U"],
  ["pnpm --no-such-setting install", "U"],
  ["pnpm --child-concurrency 2 install", "U"],
  ["pnpm --minimum-release-age 1 install", "U"],
  ["pnpm --trust-policy other install", ""],
  ["pnpm --cache-dir -x install", "U"],
  ["pnpm --cache-dir", ""],
  ["pnpm -x install", "U"],
  ["pnpm -s install", "U"],
  ["pnpm -h install", ""],
  ["pnpm -Cdir install", "U"],
  ["pnpm --silent --help install", ""],
  ["pnpm with current install", "U"],
  ["pnpm with next install", ""],
  ["pnpm recursive pm install", "U"],
  ["pnpm m m install", ""],
  ["pnpm it --cpu x64 arm64 --frozen-lockfile", ""],
  ["pnpm install-test --unknown-flag --frozen-lockfile", "U"],
  ["pnpm install extra --frozen-lockfile", ""],
  ["pnpm install --frozen-lockfile -- more", ""],
  ["pnpm install --frozen-lockfile=false", "U"],
  ["pnpm install --frozen-lockfile=maybe", "U"],
  ["pnpm install --no-frozen-lockfile", "U"],
  ["pnpm install --frozen-lockfile --fix-lockfile", "U"],
  ["pnpm install --frozen-lockfile --no-fix-lockfile", ""],
  ["pnpm install --config.frozenLockfile=true", ""],

  // The one simple command a frozen install must be.
  ["A=1 pnpm install --frozen-lockfile", ""],
  ["env A=1 nice pnpm install --frozen-lockfile", ""],
  ['bash -c "pnpm install --frozen-lockfile"', ""],
  ["pnpm install --frozen-lockfile; true", "S"],
  ["flock lock pnpm install --frozen-lockfile", "S"],
  ["$TOOL pnpm install --frozen-lockfile", ""],
  ['bash -c "$(echo pnpm install --frozen-lockfile)"', ""],
];

await test("each shell command is read as the commands it runs", (context) => {
  const files = Object.fromEntries(
    COMMANDS.map(([command], at) => [
      `.github/workflows/case-${at}.yml`,
      workflow(runStep(command)),
    ]),
  );
  const { findings } = check(context, files);
  const actual = COMMANDS.map(([command], at) => {
    const own = findings.filter((line) =>
      line.includes(`.github/workflows/case-${at}.yml`),
    );
    const letters = VERDICTS.filter(([, words]) =>
      own.some((line) => line.includes(String(words))),
    ).map(([letter]) => letter);
    return [command, letters.join("")];
  });
  assert.deepEqual(actual, COMMANDS);
});

const RETIRE =
  'run: env -u NODE_OPTIONS node scripts/retire-ci-node-npm.mjs "$(command -v mise)"';
const SETUP = "uses: actions/setup-node@v4";

/**
 * A composite action with one step.
 * @param {string} step
 * @returns {string}
 */
function composite(step) {
  return `name: x\nruns:\n  using: composite\n  steps:\n    - ${step}\n`;
}

await describe("workflows and actions", async () => {
  await test("a frozen install after the retirement must be one readable command", (context) => {
    const installs = [
      "$TOOL install --frozen-lockfile",
      "A=1",
      "pnpm install --frozen-lockfile | tee log",
      nested("pnpm install --frozen-lockfile", NESTING_PAST_THE_LIMIT),
    ];
    const files = Object.fromEntries(
      installs.map((command, at) => [
        `.github/workflows/after-${at}.yml`,
        workflow(SETUP, RETIRE, runStep(command)),
      ]),
    );
    const { findings } = check(context, files);
    assert.deepEqual(
      installs.map(
        (_command, at) =>
          findings.filter(
            (line) =>
              line.includes(`after-${at}.yml job test`) &&
              line.includes("directly after the retirement step"),
          ).length,
      ),
      installs.map(() => 1),
    );
  });

  await test("a local action is checked wherever the step that names it finds it", (context) => {
    const { findings } = check(context, {
      ".github/actions/empty/action.yml": "name: x\n",
      ".github/workflows/local.yml": workflow(
        "uses: ./tools/one/",
        "uses: ./tools/two/action.yaml",
        "uses: ./tools/broken",
      ),
      "action.yml": "name: not referenced\n",
      "tools/broken/action.yml": "name: x\n",
      "tools/one/action.yml": composite(runStep("npm install")),
      "tools/two/action.yaml": composite("uses: ./tools/one"),
    });
    assert.deepEqual(findings.toSorted(), [
      "rule 4: .github/actions/empty/action.yml is not a composite action with a runs mapping",
      "rule 4: tools/broken/action.yml is not a composite action with a runs mapping",
      "rule 4: tools/one/action.yml runs npm or yarn",
    ]);
  });

  await test("a merge key may name a list of mappings", (context) => {
    const { findings } = check(context, {
      ".github/workflows/merge.yml": [
        "on: push",
        "x-a: &a",
        "  runs-on: ubuntu-latest",
        "x-b: &b",
        "  steps:",
        "    - run: npm install",
        "jobs:",
        "  test:",
        "    <<: [*a, *b]",
        "",
      ].join("\n"),
    });
    assert.deepEqual(findings, [
      "rule 4: .github/workflows/merge.yml runs npm or yarn",
    ]);
  });
});

await describe("files and configuration", async () => {
  await test("a clean tree passes", (context) => {
    assert.deepEqual(check(context, {}), { findings: [], status: 0 });
  });

  await test("each retired file and setting is named", (context) => {
    const { findings, status } = check(context, {
      ".mise.toml": `${CLEAN[".mise.toml"]}# ${"x".repeat(PAST_THE_COLUMNS)}\n`,
      ".node-version": "24\n",
      ".prettierrc": "{}\n",
      "eslint-suppressions.json": "{}\n",
      "package.json": JSON.stringify({
        devDependencies: { typescript: "5.0.0" },
        packageManager: "pnpm@10.1.0",
        scripts: { lint: "oxlint --type-aware --deny-warnings ." },
        volta: {},
      }),
      "repo-config.yml": "gates: []\n",
    });
    assert.equal(status, 1);
    assert.deepEqual(findings.toSorted(), [
      "rule 15: repo-config.yml has no js-typecheck gate entry",
      "rule 6: .mise.toml:5 runs past 120 columns",
      "rule 6: .node-version is tracked",
      "rule 6: package.json has a volta field",
      "rule 8: eslint-suppressions.json is a bulk suppression or baseline file",
      "rule 9: .prettierrc configures a formatter or linter the convention retires",
    ]);
  });

  await test("a Node pin that is not one exact version is refused", (context) => {
    const { findings } = check(context, { ".mise.toml": 'node = "24"\n' });
    assert.deepEqual(findings, [
      "rule 6: .mise.toml must pin node to one exact version",
    ]);
  });

  const noHeading = "turns a rule off with no class heading above it";
  /** @type {[string, string, string[]][]} */
  const configurations = [
    [
      "a heading that names no class",
      oxlintrc('  // (z) other\n  "a": "off"'),
      [
        ".oxlintrc.json:11 opens a heading that is not one of the classes (a) to (e)",
        `.oxlintrc.json:12 ${noHeading}`,
      ],
    ],
    [
      "a blank line above",
      oxlintrc('  // (a) why\n\n  "a": "off"'),
      [`.oxlintrc.json:13 ${noHeading}`],
    ],
    [
      "a setting above",
      oxlintrc('  "b": "error",\n  "a": "off"'),
      [`.oxlintrc.json:12 ${noHeading}`],
    ],
    [
      "an off rule on the first line",
      '"a": "off"\n',
      [`.oxlintrc.json:1 ${noHeading}`],
    ],
    [
      "only comments above",
      '// note\n"a": "off"\n',
      [`.oxlintrc.json:2 ${noHeading}`],
    ],
    [
      "a reason of two lines",
      oxlintrc('  // (a) why\n  // one\n  // two\n  "a": "off"'),
      [".oxlintrc.json:14 has a reason that runs past one line"],
    ],
    [
      "no reason under a heading",
      oxlintrc('  // (a) why\n  "a": "off"'),
      [".oxlintrc.json:12 has no one-line reason directly above it"],
    ],
    [
      "a class (c) rule at the top level",
      oxlintrc('  // (c) why\n  // one\n  "a": "off"'),
      [".oxlintrc.json:13 is a class (c) rule outside a scoped override"],
    ],
    ["containers without keys", oxlintrc('  "x": { { }, [ ] }'), []],
  ];
  await Promise.all(
    configurations.map(([name, text, expected]) =>
      test(`${name} is judged`, (context) => {
        const { findings } = check(context, { ".oxlintrc.json": text });
        const own = findings.filter(
          (line) => !line.startsWith("rule 7: the oxlint category"),
        );
        assert.deepEqual(
          own,
          expected.map((words) => `rule 13: ${words}`),
        );
      }),
    ),
  );
});
