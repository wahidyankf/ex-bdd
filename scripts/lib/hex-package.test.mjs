// Tests for the Hex package check. A stub mix stands in for Hex and hands the check a tarball that the test builds with
// the real tar, so each finding is reached without Elixir. scripts/check-package.test.mjs runs the real toolchain.
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { runPackageCheck } from "./hex-package.mjs";
import { captureSync } from "./process.mjs";

const root = path.resolve(import.meta.dirname, "..", "..");
const EXECUTABLE_MODE = 0o755;
const EXIT_TAR_UNREADABLE = 2;
const REQUIRED = [
  "mix.exs",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  ".formatter.exs",
  "lib/ex_bdd.ex",
  "docs/getting-started.md",
];
const SUCCESS = "check-package: package.tar lists the declared files\n";
const STUB = [
  "#!/bin/sh",
  `printf '%s\\n' "$*" >>"\${STUB_CALLS}"`,
  `if [ "\${STUB_FAIL:-}" = "$1" ]; then`,
  '  echo "stub-mix: registry entry is not cached"',
  '  echo "stub-mix: on stderr" >&2',
  "  exit 1",
  "fi",
  `if [ "$1" = hex.build ] && [ -n "\${STUB_PACKAGE:-}" ]; then`,
  `  cp "\${STUB_PACKAGE}" "$3"`,
  "fi",
  "",
].join("\n");

/**
 * @param {string} dir
 * @param {readonly string[]} args
 */
function tar(dir, args) {
  const run = captureSync("tar", args, { cwd: dir });
  assert.equal(run.status, 0, run.stderr);
}

/**
 * @typedef {{
 *   files?: Record<string, string>,
 *   without?: string,
 *   links?: Record<string, string>,
 *   outer?: string[],
 * }} Package
 */

/**
 * Builds a directory with a stub mix and the tarball it hands out.
 * @param {import("node:test").TestContext} context
 * @param {Package} [shape]
 * @returns {{ dir: string, env: NodeJS.ProcessEnv, calls: () => string[] }}
 */
function stage(
  context,
  {
    files = {},
    without,
    links = {},
    outer = ["metadata.config", "contents.tar.gz"],
  } = {},
) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "hex-package-test-"));
  context.after(() => {
    rmSync(dir, { force: true, recursive: true });
  });
  const contents = path.join(dir, "contents");
  const all = {
    ...Object.fromEntries(REQUIRED.map((name) => [name, "text\n"])),
    ...files,
  };
  for (const [name, text] of Object.entries(all)) {
    if (name !== without) {
      mkdirSync(path.dirname(path.join(contents, name)), { recursive: true });
      writeFileSync(path.join(contents, name), text);
    }
  }
  for (const [name, target] of Object.entries(links)) {
    symlinkSync(target, path.join(contents, name));
  }
  const release = path.join(dir, "release");
  mkdirSync(release);
  tar(contents, [
    "-czf",
    path.join(release, "contents.tar.gz"),
    ...readdirSync(contents),
  ]);
  writeFileSync(path.join(release, "metadata.config"), "{}\n");
  tar(release, ["-cf", path.join(dir, "built.tar"), ...outer]);
  mkdirSync(path.join(dir, "bin"));
  writeFileSync(path.join(dir, "bin", "mix"), STUB);
  chmodSync(path.join(dir, "bin", "mix"), EXECUTABLE_MODE);
  const log = path.join(dir, "calls");
  return {
    calls: () => readFileSync(log, "utf8").trim().split("\n"),
    dir,
    env: {
      ...process.env,
      PATH: `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}`,
      STUB_CALLS: log,
      STUB_PACKAGE: path.join(dir, "built.tar"),
      TMPDIR: dir,
    },
  };
}

/**
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} env
 * @returns {Promise<{ status: number, out: string, err: string }>}
 */
async function check(dir, env) {
  let out = "";
  let err = "";
  const status = await runPackageCheck({
    env,
    io: {
      err: (text) => {
        err += text;
      },
      out: (text) => {
        out += text;
      },
    },
    root: dir,
  });
  return { err, out, status };
}

await describe("a package that holds what mix.exs declares", async () => {
  await test("passes with one line, from the lock alone, and leaves nothing behind", async (context) => {
    const staged = stage(context);
    const run = await check(staged.dir, staged.env);
    assert.deepEqual(run, { err: "", out: SUCCESS, status: 0 });
    const calls = staged.calls();
    assert.equal(calls[0], "deps.get --check-locked");
    assert.match(calls[1] ?? "", /^hex\.build --output .+\/package\.tar$/u);
    assert.deepEqual(
      readdirSync(staged.dir).filter((name) =>
        name.startsWith("check-package."),
      ),
      [],
    );
  });

  await test("passes with links that stay inside the package or leave it for the network", async (context) => {
    const page = [
      "[a](getting-started.md) [b](./getting-started.md#top) [c](../README.md?raw=1)",
      "[d](https://example.invalid/x) [e](mailto:x@example.invalid) [f](/rooted) [g](#here)",
      '[h](sub/../getting-started.md) [i](../docs//getting-started.md "title")',
      "[j]: ../LICENSE",
      "  [k]:\t../mix.exs#x",
      "",
    ].join("\n");
    const staged = stage(context, { files: { "docs/links.md": page } });
    const run = await check(staged.dir, staged.env);
    assert.equal(run.status, 0, run.err);
  });

  await test("passes through the entry", (context) => {
    const staged = stage(context);
    const run = captureSync(
      process.execPath,
      [path.join(root, "scripts/check-package.mjs")],
      { env: staged.env },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout, SUCCESS);
  });
});

await describe("a step that fails", async () => {
  await Promise.all(
    [
      ["deps.get", "mix deps.get --check-locked"],
      ["hex.build", "mix hex.build"],
    ].map(([step, label]) =>
      test(`${label} names itself and prints what it wrote`, async (context) => {
        const staged = stage(context);
        const run = await check(staged.dir, {
          ...staged.env,
          STUB_FAIL: step,
        });
        assert.equal(run.status, 1);
        assert.equal(
          run.err,
          `check-package: ${label} failed. Its output:\nstub-mix: registry entry is not cached\nstub-mix: on stderr\n`,
        );
      }),
    ),
  );

  await test("a build that writes no tarball is refused", async (context) => {
    const staged = stage(context);
    const run = await check(staged.dir, { ...staged.env, STUB_PACKAGE: "" });
    assert.equal(run.status, 1);
    assert.equal(
      run.err,
      "check-package: expected exactly one tarball in the build output, found 0\n",
    );
  });

  await test("a tarball that tar cannot read keeps tar's status", async (context) => {
    const staged = stage(context);
    writeFileSync(path.join(staged.dir, "built.tar"), "not a tar\n");
    const run = await check(staged.dir, staged.env);
    assert.equal(run.status, EXIT_TAR_UNREADABLE);
  });

  await test("a contents archive that tar cannot unpack keeps tar's status", async (context) => {
    const staged = stage(context);
    const release = path.join(staged.dir, "release");
    writeFileSync(path.join(release, "contents.tar.gz"), "not gzip\n");
    tar(release, [
      "-cf",
      path.join(staged.dir, "built.tar"),
      "metadata.config",
      "contents.tar.gz",
    ]);
    const run = await check(staged.dir, staged.env);
    assert.equal(run.status, EXIT_TAR_UNREADABLE);
  });
});

await describe("a package that is wrong", async () => {
  await Promise.all(
    ["metadata.config", "contents.tar.gz"].map((member) =>
      test(`a tarball without ${member} is not a Hex package`, async (context) => {
        const outer = ["metadata.config", "contents.tar.gz"].filter(
          (name) => name !== member,
        );
        const staged = stage(context, { outer });
        const run = await check(staged.dir, staged.env);
        assert.equal(run.status, 1);
        assert.equal(
          run.err,
          `check-package: package.tar is not a Hex package tarball (missing ${member})\n`,
        );
      }),
    ),
  );

  await Promise.all(
    REQUIRED.map((member) =>
      test(`a package without ${member} is refused`, async (context) => {
        const staged = stage(context, { without: member });
        const run = await check(staged.dir, staged.env);
        assert.equal(run.status, 1);
        assert.equal(
          run.err,
          `check-package: package.tar does not list ${member}\n`,
        );
      }),
    ),
  );

  await test("every link from a docs page to a file outside the package is named", async (context) => {
    const page = [
      "[out](../../repo-config.yml) [gone](missing.md#a)",
      "[above](../../../x) [root](..) [escaped](../../README.md)",
      "[r]: ../scripts/README.md",
      "",
    ].join("\n");
    const staged = stage(context, { files: { "docs/zz-probe.md": page } });
    const run = await check(staged.dir, staged.env);
    assert.equal(run.status, 1);
    assert.equal(run.out, "");
    const targets = [
      "../../repo-config.yml",
      "missing.md",
      "../../../x",
      "..",
      "../../README.md",
      "../scripts/README.md",
    ];
    assert.equal(
      run.err,
      targets
        .map(
          (target) =>
            `check-package: docs/zz-probe.md links to ${target}, which package.tar does not contain\n`,
        )
        .join(""),
    );
  });

  await test("a docs page that cannot be read is reported, and its links are not judged", async (context) => {
    const staged = stage(context, { links: { "docs/dangling.md": "nowhere" } });
    const run = await check(staged.dir, staged.env);
    assert.equal(run.status, 0, run.err);
    assert.match(run.err, /dangling\.md/u);
  });
});
