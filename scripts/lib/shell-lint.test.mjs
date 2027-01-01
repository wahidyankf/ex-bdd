// Tests for the shell lint gates: the pinned version, the fail-closed listing, the shell-file rule, and the lint arguments.
// Stubbed commands reach the failure paths a healthy toolchain never hits.
import assert from "node:assert/strict";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import {
  EXIT_UNUSABLE,
  isShellFile,
  pinnedVersion,
  runShellLint,
} from "./shell-lint.mjs";
import { captureSync } from "./process.mjs";

const EXIT_OK = 0;
const EXECUTABLE_MODE = 0o755;
const EXIT_NOT_FOUND = 127;
const EXIT_GIT_FAILED = 128;

/**
 * @typedef {{ status: number, stdout: string, stderr: string }} Answer
 * @typedef {{ cmd: string, args: string[] }} Call
 * @typedef {{ version?: Answer, listing?: Answer, lint?: number }} Answers
 */

/**
 * @param {number} status
 * @param {string} [stdout]
 * @param {string} [stderr]
 * @returns {Answer}
 */
function result(status, stdout = "", stderr = "") {
  return { status, stderr, stdout };
}

/**
 * A temporary repository root whose .mise.toml pins both tools.
 * @returns {string}
 */
function fixtureRoot() {
  const root = mkdtempSync(path.join(os.tmpdir(), "shell-lint-"));
  writeFileSync(
    path.join(root, ".mise.toml"),
    '[tools]\nshellcheck = "0.11.0"\nshfmt = "3.14.1"\n',
  );
  return root;
}

/**
 * @param {string} root
 * @param {Record<string, string>} files
 * @returns {void}
 */
function writeTree(root, files) {
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
}

/**
 * A recording io and command set. The commands answer from the given table, and every call is kept.
 * @param {Answers} answers
 * @returns {{
 *   calls: Call[],
 *   err: string[],
 *   io: { out: (text: string) => void, err: (text: string) => void },
 *   commands: {
 *     captureSync: (cmd: string, args: string[]) => Answer,
 *     inheritSync: (cmd: string, args: string[]) => number,
 *   },
 * }}
 */
function fakes(answers) {
  /** @type {Call[]} */
  const calls = [];
  /** @type {string[]} */
  const err = [];
  /** @type {string[]} */
  const out = [];
  /** @type {{ captureSync: (cmd: string, args: string[]) => Answer, inheritSync: (cmd: string, args: string[]) => number }} */
  const commands = {
    captureSync(cmd, args) {
      calls.push({ args, cmd });
      if (cmd === "git") {
        return answers.listing ?? result(EXIT_OK);
      }
      return answers.version ?? result(EXIT_OK);
    },
    inheritSync(cmd, args) {
      calls.push({ args, cmd });
      return answers.lint ?? EXIT_OK;
    },
  };
  /** @type {{ out: (text: string) => void, err: (text: string) => void }} */
  const io = {
    err: (text) => {
      err.push(text);
    },
    out: (text) => {
      out.push(text);
    },
  };
  return { calls, commands, err, io };
}

await describe("the pinned version", async () => {
  await test("is read from the tool table of .mise.toml", () => {
    const root = fixtureRoot();
    try {
      assert.equal(pinnedVersion(root, "shellcheck"), "0.11.0");
      assert.equal(pinnedVersion(root, "shfmt"), "3.14.1");
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("fails when .mise.toml does not pin the tool", () => {
    const root = fixtureRoot();
    try {
      assert.throws(
        () => pinnedVersion(root, "hadolint"),
        /no pinned hadolint version/u,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});

await describe("the shell-file rule", async () => {
  await test("a .sh file, and an extensionless file with a shell shebang, are shell files", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "shell-files-"));
    try {
      writeTree(root, {
        "a.sh": "echo a\n",
        hook: "#!/usr/bin/env bash\nset -e\n",
        "plain.txt": "not a script\n",
        py: "#!/usr/bin/env python3\nprint(1)\n",
      });
      assert.equal(isShellFile(root, "a.sh"), true);
      assert.equal(isShellFile(root, "hook"), true);
      assert.equal(isShellFile(root, "plain.txt"), false);
      assert.equal(isShellFile(root, "py"), false);
      assert.equal(isShellFile(root, "missing.sh"), false);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});

await describe("the shell-file rule at its edges", async () => {
  await test("a shebang without a newline counts, and a directory never does", (context) => {
    const root = fixtureRoot();
    context.after(() => {
      rmSync(root, { force: true, recursive: true });
    });
    writeTree(root, { hook: "#!/bin/sh", "lib.sh/note": "text" });
    assert.equal(isShellFile(root, "hook"), true);
    assert.equal(isShellFile(root, "lib.sh"), false);
  });
});

await describe("the shell lint gate", async () => {
  await test("a ShellCheck of another release fails closed before any file is linted", () => {
    const root = fixtureRoot();
    const fake = fakes({
      version: result(EXIT_OK, "ShellCheck - tool\nversion: 0.10.0\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shellcheck",
        }),
        EXIT_UNUSABLE,
      );
      assert.equal(
        fake.calls.some(
          (call) =>
            call.cmd === "shellcheck" && call.args[0] === "--enable=all",
        ),
        false,
      );
      assert.match(
        fake.err.join(""),
        /found shellcheck 0\.10\.0; the gate pins 0\.11\.0/u,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("a missing shfmt reports its own status and lints nothing", () => {
    const root = fixtureRoot();
    const fake = fakes({
      version: result(EXIT_NOT_FOUND, "", "shfmt: not found\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shfmt",
        }),
        EXIT_NOT_FOUND,
      );
      assert.equal(
        fake.calls.some(
          (call) => call.cmd === "shfmt" && call.args[0] === "-d",
        ),
        false,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("a failed listing fails closed, even when the tool is right", () => {
    const root = fixtureRoot();
    const fake = fakes({
      listing: result(EXIT_GIT_FAILED, "", "fatal\n"),
      version: result(EXIT_OK, "v3.14.1\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shfmt",
        }),
        EXIT_UNUSABLE,
      );
      assert.equal(
        fake.calls.some(
          (call) => call.cmd === "shfmt" && call.args[0] === "-d",
        ),
        false,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("an empty listing fails closed", () => {
    const root = fixtureRoot();
    const fake = fakes({
      listing: result(EXIT_OK, "README.md\0"),
      version: result(EXIT_OK, "v3.14.1\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shfmt",
        }),
        EXIT_UNUSABLE,
      );
      assert.match(fake.err.join(""), /no tracked shell file was found/u);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("ShellCheck lints every tracked shell file with every check and external sources enabled", () => {
    const root = fixtureRoot();
    writeTree(root, {
      "hooks/pre": "#!/bin/sh\n:\n",
      "notes.md": "# n\n",
      "run.sh": "echo a\n",
    });
    const fake = fakes({
      listing: result(EXIT_OK, "run.sh\0hooks/pre\0notes.md\0"),
      version: result(EXIT_OK, "ShellCheck - tool\nversion: 0.11.0\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shellcheck",
        }),
        EXIT_OK,
      );
      const lint = fake.calls.find(
        (call) => call.cmd === "shellcheck" && call.args[0] === "--enable=all",
      );
      assert.deepEqual(lint?.args, [
        "--enable=all",
        "--external-sources",
        "--source-path=SCRIPTDIR",
        "run.sh",
        "hooks/pre",
      ]);
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });

  await test("a finding from the lint is the gate's status", () => {
    const root = fixtureRoot();
    writeTree(root, { "run.sh": "echo a\n" });
    const fake = fakes({
      lint: EXIT_UNUSABLE,
      listing: result(EXIT_OK, "run.sh\0"),
      version: result(EXIT_OK, "v3.14.1\n"),
    });
    try {
      assert.equal(
        runShellLint({
          commands: fake.commands,
          io: fake.io,
          root,
          tool: "shfmt",
        }),
        EXIT_UNUSABLE,
      );
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  });
});

/**
 * A fixture root that is a Git repository tracking one clean shell file, removed after the test.
 * @param {import("node:test").TestContext} context
 * @returns {string}
 */
function checkout(context) {
  const root = fixtureRoot();
  context.after(() => {
    rmSync(root, { force: true, recursive: true });
  });
  writeTree(root, { "run.sh": "#!/bin/sh\necho a\n" });
  captureSync("git", ["init", "-q", root]);
  captureSync("git", ["-C", root, "add", "run.sh"]);
  return root;
}

await describe("the real commands", async () => {
  const repository = path.resolve(import.meta.dirname, "..", "..");

  await test("a tool that is not on PATH fails with 127 and says so", (context) => {
    const root = checkout(context);
    const err = context.mock.method(process.stderr, "write", () => true);
    const status = runShellLint({
      env: { PATH: root },
      root,
      tool: "shellcheck",
    });
    err.mock.restore();
    assert.equal(status, EXIT_NOT_FOUND);
    assert.match(String(err.mock.calls[0]?.arguments[0]), /^shellcheck: /u);
  });

  await test("a lint that a signal ends fails the gate, and a clean one passes", (context) => {
    const root = checkout(context);
    const stub = path.join(root, "bin", "shfmt");
    writeTree(root, {
      "bin/shfmt": `#!/bin/sh
[ "$1" = --version ] && { echo v3.14.1; exit 0; }
exit "\${STUB_STATUS:-0}"
`,
    });
    chmodSync(stub, EXECUTABLE_MODE);
    const env = {
      ...process.env,
      PATH: `${path.dirname(stub)}${path.delimiter}${process.env.PATH}`,
    };
    const out = context.mock.method(process.stdout, "write", () => true);
    const passed = runShellLint({ env, root, tool: "shfmt" });
    out.mock.restore();
    assert.equal(passed, EXIT_OK);
    writeTree(root, {
      "bin/shfmt":
        '#!/bin/sh\n[ "$1" = --version ] && { echo v3.14.1; exit 0; }\nkill -9 $$\n',
    });
    assert.equal(runShellLint({ env, root, tool: "shfmt" }), EXIT_UNUSABLE);
  });

  await Promise.all(
    ["shellcheck", "shfmt"].map((tool) =>
      test(`the ${tool} entry passes over this checkout`, () => {
        const run = captureSync(process.execPath, [
          path.join(repository, `scripts/check-${tool}.mjs`),
        ]);
        assert.equal(run.status, 0, run.stdout + run.stderr);
      }),
    ),
  );
});
