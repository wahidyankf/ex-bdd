// The Semgrep rule tests. Each rule's fixture is held here as string data, written to a temporary directory beside a copy
// of the rule's YAML, and checked there by `semgrep --test`. The repository holds no fixture file, so its own scans read
// only code the project ships. A line marked `ruleid:` must be flagged, and a line marked `ok:` must not be.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(import.meta.dirname, "..", "..");
const rulesDir = path.join(root, "scripts", "semgrep", "rules");

// The credential line is assembled from fragments, so no literal credential sits in this tracked source for the
// repository's secret rule to read. The fragments join to the same fixture text at run time.
const credentialLine = [
  'export const apiKey = "api',
  "_key = '",
  "abcdefghijklmnopqrstuvwxyz0123",
  "'\";",
].join("");

/** @type {Record<string, string[]>} */
const FIXTURES = {
  "no-eval": [
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-eval",
    "export const first = (text) => eval(text);",
    "",
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ok: no-eval",
    "export const second = (text) => JSON.parse(text);",
  ],
  "no-function-constructor": [
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-function-constructor",
    "export const first = (text) => new Function(text);",
    "",
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-function-constructor",
    "export const second = (text) => Function(text);",
    "",
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ok: no-function-constructor",
    "export const third = (text) => text.length;",
  ],
  "no-hard-coded-secret": [
    "// ruleid: no-hard-coded-secret",
    credentialLine,
    "",
    "// ok: no-hard-coded-secret",
    'export const label = "api key is read at run time";',
  ],
  "no-shell-child-process": [
    'import { execFileSync, execSync, spawn } from "node:child_process";',
    "",
    "/**",
    " * @param {string} command",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-shell-child-process",
    "export const first = (command) => execSync(command);",
    "",
    "/**",
    " * @param {string} command",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-shell-child-process",
    'export const second = (command) => spawn("git", [command], { shell: true });',
    "",
    "// ok: no-shell-child-process",
    'export const third = () => execFileSync("git", ["status"]);',
  ],
  "no-unsafe-deserialization": [
    "/**",
    " * @param {{unserialize: (text: string) => unknown}} serial",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ruleid: no-unsafe-deserialization",
    "export const first = (serial, text) => serial.unserialize(text);",
    "",
    "/**",
    " * @param {string} text",
    " * @returns {unknown}",
    " */",
    "// ok: no-unsafe-deserialization",
    "export const second = (text) => JSON.parse(text);",
  ],
};

await test("every semgrep rule file has a fixture in this test, and no other", () => {
  const rules = readdirSync(rulesDir)
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => name.slice(0, -".yaml".length))
    .toSorted();
  assert.deepEqual(rules, Object.keys(FIXTURES).toSorted());
});

await test("every semgrep rule flags its ruleid lines and passes its ok lines", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "semgrep-rules-"));
  try {
    for (const [name, lines] of Object.entries(FIXTURES)) {
      copyFileSync(
        path.join(rulesDir, `${name}.yaml`),
        path.join(dir, `${name}.yaml`),
      );
      writeFileSync(path.join(dir, `${name}.mjs`), `${lines.join("\n")}\n`);
    }
    const result = spawnSync(
      "uv",
      [
        "run",
        "--locked",
        "semgrep",
        "--test",
        "--metrics=off",
        "--disable-version-check",
        dir,
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});
