// The tracked shape set matches the shapes it claims to, and leaves ordinary text alone. Every probe is assembled at
// run time, so this file holds no string its own gate would flag.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { appendFinding, batchesOf } from "./public-safety-screen.mjs";
import {
  assertAbsent,
  assertRun,
  runLeaf,
  standIn,
  tempDir,
} from "./public-safety-test-harness.mjs";

const CLEAN = 0;
const BLOCKED = 1;
const SCAN_ERROR = 2;
const LONG_NAME = 40_000;
const OCTETS = 200;
const SECOND_172 = 16;
const SECOND_100 = 64;

const octet = Math.floor(Math.random() * OCTETS) + 1;
const user = `synthetic-user-${octet}`;
/**
 * @param {(number | string)[]} parts
 * @returns {string}
 */
const address = (...parts) => parts.join(".");
const in172 = SECOND_172 + (octet % SECOND_172);
const in100 = SECOND_100 + (octet % SECOND_100);

/**
 * Screens a text with the tracked shape set.
 * @param {import("node:test").TestContext} t
 * @param {string} text
 * @returns {{ status: number, text: string }}
 */
function screen(t, text) {
  const probe = path.join(tempDir(t), "probe.txt");
  writeFileSync(probe, text);
  return runLeaf(["--surface", "logs", "--file", probe]);
}

/**
 * Asserts that a value blocks under a class, and that the output does not repeat the value.
 * @param {import("node:test").TestContext} t
 * @param {string} cls
 * @param {string} value
 */
function blocks(t, cls, value) {
  const result = screen(t, `notes referencing ${value} in passing\n`);
  assertRun(result, BLOCKED, cls);
  assertAbsent(value, result.text);
}

const SHAPES = [
  [
    "maintainer-path",
    "a Users home path",
    ["", "Users", user, "notes", ""].join("/"),
  ],
  ["maintainer-path", "a home path", ["", "home", user, "notes", ""].join("/")],
  ["internal-address", "a 10 range address", address("10", octet, 0, octet)],
  [
    "internal-address",
    "a 192.168 address",
    address("192", "168", octet, octet),
  ],
  [
    "internal-address",
    "a 172 range address",
    address("172", in172, octet, octet),
  ],
  [
    "internal-address",
    "a 100 range address",
    address("100", in100, octet, octet),
  ],
  ["internal-hostname", "a local hostname", `box${octet}.local`],
  ["internal-hostname", "an internal hostname", `box${octet}.internal`],
  [
    "internal-hostname",
    "a hostname with several labels",
    `box${octet}.rack${octet}.internal`,
  ],
];

await Promise.all(
  SHAPES.map(([cls = "", name = "", value = ""]) =>
    test(`080: ${name} blocks`, (t) => {
      blocks(t, cls, value);
    }),
  ),
);

await test("080: ordinary text passes the tracked shape set", (t) => {
  const result = screen(
    t,
    [
      "The documented form is a repository-relative path such as scripts/run.sh.",
      "A public address is ordinary content, and so is a version: 9.8.7.6, v9.8.7.",
      "A placeholder reads <private-host> or <repository-path>, never a real value.",
      // The literal is written out: if the hostname shape loses its anchor, this repository's own gate blocks this file.
      "Local overrides live in .env.local, which the ignore list already covers.",
      "",
    ].join("\n"),
  );
  assertRun(result, CLEAN);
});

const HOST_FORMS = [
  ["a prefix with host bits set", `${address("10", octet, 0, octet)}/24`],
  [
    "a network address without a prefix length",
    address("192", "168", octet, 0),
  ],
  ["an address with a port", `${address("172", in172, octet, octet)}:8080`],
  [
    "an address in a URL path",
    `http://${address("100", in100, octet, octet)}/health`,
  ],
  ["an address followed by a slash", `${address("10", octet, 0, octet)}/`],
];

await Promise.all(
  HOST_FORMS.map(([name = "", value = ""]) =>
    test(`140: ${name} blocks`, (t) => {
      blocks(t, "internal-address", value);
    }),
  ),
);

await test("140: private-range CIDR network prefixes pass", (t) => {
  const result = screen(
    t,
    [
      `docker network create --subnet ${address("172", in172, 0, 0)}/16 lab`,
      `block ${address("10", 0, 0, 0)}/8, ${address("172", "16", 0, 0)}/12, ${address("192", "168", 0, 0)}/16, and ${address("100", "64", 0, 0)}/10`,
      `podCIDR: "${address("10", octet, octet, 0)}/24"`,
      "",
    ].join("\n"),
  );
  assertRun(result, CLEAN);
});

const HOSTNAMES = [
  ["a hostname before a space", `box${octet}.local`],
  ["a hostname before a comma", `box${octet}.internal,`],
  ["a hostname with a port", `box${octet}.lan:22`],
  ["a deeper hostname in a URL", `box${octet}.rack${octet}.intranet/`],
];

await Promise.all(
  HOSTNAMES.map(([name = "", value = ""]) =>
    test(`150: ${name} blocks`, (t) => {
      const result = screen(t, `ssh to ${value} for the deploy\n`);
      assertRun(result, BLOCKED, "internal-hostname");
      assertAbsent(`box${octet}`, result.text);
    }),
  ),
);

await test("150: identifiers that continue past a suffix pass", (t) => {
  const result = screen(
    t,
    [
      "content = data.local_file.config.content",
      "let bound = listener.local_addr()?;",
      "return self.internal_state",
      "",
    ].join("\n"),
  );
  assertRun(result, CLEAN);
});

await test("a finding that cannot be recorded is a scan error", (t) => {
  const ledger = path.join(tempDir(t), "absent", "findings.txt");
  assert.throws(
    () => appendFinding(ledger, "maintainer-path", "x", 1),
    /cannot record a finding/u,
  );
});

await test("file names are split into runs that stay under the argument limit", () => {
  const name = "n".repeat(LONG_NAME);
  const batches = batchesOf([name, name, name]);
  assert.deepEqual(
    batches.map((batch) => batch.length),
    [1, 1, 1],
  );
  assert.deepEqual(batchesOf([]), []);
});

await test("a file search that fails blocks, and a binary match is reported at line 0", (t) => {
  const probe = path.join(tempDir(t), "probe.bin");
  writeFileSync(probe, `\0${["", "home", user, ""].join("/")}\n`);
  const args = ["--surface", "logs", "--file", probe];
  assertRun(runLeaf(args), BLOCKED, ":0");
  const PATH = standIn(t, [["-lE*|-lF*", "exit 2"]], "grep");
  assertRun(
    runLeaf(args, { env: { PATH } }),
    SCAN_ERROR,
    "term screening did not run",
  );
});

await test("a path that matches a shape is reported as a blocked path, never as itself", (t) => {
  const dir = tempDir(t);
  const named = `box${octet}.internal`;
  writeFileSync(path.join(dir, named), `${["", "home", user, ""].join("/")}\n`);
  const result = runLeaf(["--surface", "logs", "--file", named], { cwd: dir });
  assertRun(result, BLOCKED, "finding maintainer-path <blocked-path>:1");
  assertAbsent(named, result.text);
});
