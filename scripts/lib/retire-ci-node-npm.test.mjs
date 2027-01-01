// Tests for the refusals of the npm retirement that scripts/retire-ci-node-npm.test.mjs does not reach: each unsafe
// state of the stand-in image, and the failures that only a changed system call can produce.
import assert from "node:assert/strict";
import fs, {
  chmodSync,
  mkdirSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { describe, test } from "node:test";
import childProcess from "node:child_process";
import {
  directory,
  EXECUTABLE_MODE,
  GROUP_WRITABLE_MODE,
  groupOrOtherWritable,
  isSymlink,
  lexists,
  MARKER,
  PRIVATE_DIRECTORY_MODE,
  Retirement,
  shimsOf,
  WRAPPER_BODY,
  WRAPPER_DIGEST,
  write,
} from "./retire-fixture.mjs";
import { runRetirement, WRAPPERS } from "./retire-ci-node-npm.mjs";

/**
 * Makes the environment of this process hold exactly the given variables. It is changed key by key, because a program
 * started here inherits the real environment, not a replacement object.
 * @param {NodeJS.ProcessEnv} env
 */
function setEnvironment(env) {
  for (const name of Object.keys(process.env)) {
    Reflect.deleteProperty(process.env, name);
  }
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined) {
      process.env[name] = value;
    }
  }
}

/**
 * Runs the retirement in this process, under the fixture's environment and working directory.
 * @param {Retirement} r
 * @param {{ selection?: unknown, argv?: string[] }} [options]
 * @returns {{ status: number, out: string, err: string }}
 */
function retire(r, { selection = [r.selection()], argv = [r.mise] } = {}) {
  const saved = { cwd: process.cwd(), env: { ...process.env } };
  let out = "";
  let err = "";
  setEnvironment({ ...r.env, TEST_SELECTION: JSON.stringify(selection) });
  process.chdir(r.home);
  try {
    const status = runRetirement(argv, {
      err: (text) => {
        err += text;
      },
      out: (text) => {
        out += text;
      },
    });
    return { err, out, status };
  } finally {
    setEnvironment(saved.env);
    process.chdir(saved.cwd);
  }
}

/**
 * The run must refuse with the reason and leave the npx launcher.
 * @param {Retirement} r
 * @param {string | RegExp} reason
 * @param {Parameters<typeof retire>[1]} [options]
 */
function refuses(r, reason, options) {
  const run = retire(r, options);
  assert.equal(run.status, 1, run.out + run.err);
  assert.match(run.err, /^npm retirement refused: /u);
  if (typeof reason === "string") {
    assert.equal(run.err, `npm retirement refused: ${reason}\n`);
  } else {
    assert.match(run.err, reason);
  }
  assert.equal(isSymlink(path.join(r.image, "bin/npx")), true);
}

/**
 * Replaces one function of a built-in module for the rest of the test.
 * @param {import("node:test").TestContext} context
 * @param {object} module
 * @param {string} name
 * @param {(real: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown} replacement
 */
function replace(context, module, name, replacement) {
  /** @type {unknown} */
  const real = Reflect.get(module, name);
  assert.ok(typeof real === "function", `${name} is not a function`);
  /** @type {(...args: unknown[]) => unknown} */
  const call = (...args) => Reflect.apply(real, module, args);
  Reflect.set(module, name, replacement(call));
  syncBuiltinESMExports();
  context.after(() => {
    Reflect.set(module, name, real);
    syncBuiltinESMExports();
  });
}

/**
 * An error as the operating system reports one.
 * @param {string} code
 * @param {number} errno
 * @param {Record<string, string>} [where]
 * @returns {Error}
 */
function systemError(code, errno, where = {}) {
  return Object.assign(new Error(code), { code, errno, ...where });
}

const DENIED = -13;
const MISSING = -2;
const EXISTS = -17;
const WORLD_WRITABLE_MODE = 0o777;
const TIMED_OUT = -110;

/**
 * Adds the shims directory beside the image, holding a shim that points at mise.
 * @param {Retirement} r
 * @returns {string}
 */
function withShim(r) {
  const shims = directory(shimsOf(r.image));
  symlinkSync(r.mise, path.join(shims, "npm"));
  return shims;
}

await describe("arguments and environment", async () => {
  await test("anything but one absolute mise path is refused", (context) => {
    const r = new Retirement(context);
    for (const argv of [[], ["mise"], [r.mise, r.mise]]) {
      refuses(r, "absolute mise executable required", { argv });
    }
  });

  await test("a missing HOME is named", (context) => {
    const r = new Retirement(context);
    delete r.env.HOME;
    refuses(r, "'HOME'");
  });

  await test("a data directory that is relative or climbs is refused", (context) => {
    const r = new Retirement(context);
    r.env.HOME = "";
    refuses(r, "invalid mise data directory");
    r.env.HOME = r.home;
    r.env.MISE_DATA_DIR = "data/mise";
    refuses(r, "invalid mise data directory");
    r.env.MISE_DATA_DIR = `${r.home}/x/../y`;
    refuses(r, "invalid mise data directory");
  });

  await test("a Windows host is refused before any removal", (context) => {
    const r = new Retirement(context);
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    assert.ok(platform);
    Object.defineProperty(process, "platform", { value: "win32" });
    context.after(() => {
      Object.defineProperty(process, "platform", platform);
    });
    refuses(r, "safe removal unavailable");
  });

  await test("a process without a user id fails loudly", (context) => {
    const r = new Retirement(context);
    replace(context, process, "getuid", () => () => {
      // A platform without user ids answers with nothing.
    });
    assert.throws(() => retire(r), /the process has no user id/u);
  });
});

await describe("the selection", async () => {
  await test("a selection that is not one record is refused", (context) => {
    const r = new Retirement(context);
    for (const selection of [{}, [1], [null], [[]]]) {
      refuses(r, "one active Node selection required", { selection });
    }
  });

  await test("a selection without a project source or path is refused", (context) => {
    const r = new Retirement(context);
    for (const source of [
      null,
      { path: r.config, type: "tool-versions" },
      { path: 1, type: "mise.toml" },
    ]) {
      refuses(r, "project mise configuration required", {
        selection: [{ ...r.selection(), source }],
      });
    }
  });

  await test("a source that is relative or missing is not the project pin", (context) => {
    const r = new Retirement(context);
    for (const source of [".mise.toml", path.join(r.home, "gone/.mise.toml")]) {
      refuses(r, "unexpected Node selection source", {
        selection: [
          { ...r.selection(), source: { path: source, type: "mise.toml" } },
        ],
      });
    }
  });

  await test("an install path that is not absolute text is refused", (context) => {
    const r = new Retirement(context);
    for (const installPath of [1, "node"]) {
      refuses(r, "unexpected Node install path", {
        selection: [{ ...r.selection(), install_path: installPath }],
      });
    }
  });

  await test("a source whose root cannot be resolved stays as written", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "realpathSync", (real) => (target, options) => {
      if (String(target).startsWith("/gone") || target === "/") {
        throw systemError("ENOENT", MISSING);
      }
      return real(target, options);
    });
    refuses(r, "unexpected Node selection source", {
      selection: [
        {
          ...r.selection(),
          source: { path: "/gone/.mise.toml", type: "mise.toml" },
        },
      ],
    });
  });

  await test("a resolution that fails for another reason is not swallowed", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "realpathSync", (real) => (target, options) => {
      if (String(target).startsWith("/gone")) {
        throw new TypeError("not a system error");
      }
      return real(target, options);
    });
    assert.throws(
      () =>
        retire(r, {
          selection: [
            {
              ...r.selection(),
              source: { path: "/gone/.mise.toml", type: "mise.toml" },
            },
          ],
        }),
      /not a system error/u,
    );
  });
});

await describe("the install tree", async () => {
  await test("a data directory another user may write is refused", (context) => {
    const r = new Retirement(context);
    chmodSync(path.join(r.home, ".local/share/mise"), GROUP_WRITABLE_MODE);
    refuses(r, "unsafe directory");
  });

  await test("a version that is not a directory cannot be repaired", (context) => {
    const r = new Retirement(context);
    renameSync(r.image, `${r.image}.moved`);
    write(r.image, "not a directory");
    const run = retire(r);
    assert.equal(
      run.err,
      "npm retirement refused: unsafe permission repair target\n",
    );
  });

  await test("a repair target that changes underneath is refused", (context) => {
    const r = new Retirement(context);
    chmodSync(r.image, GROUP_WRITABLE_MODE);
    const { fstatSync } = fs;
    replace(context, fs, "fstatSync", () => (descriptor) => {
      const info = fstatSync(Number(descriptor));
      return { dev: info.dev, ino: info.ino + 1, mode: info.mode };
    });
    refuses(r, "permission repair target changed");
  });

  await test("a version directory every user may write is repaired first", (context) => {
    const r = new Retirement(context);
    chmodSync(r.image, WORLD_WRITABLE_MODE);
    assert.equal(retire(r).status, 0);
    assert.equal(groupOrOtherWritable(statSync(r.image).mode), false);
  });

  await test("a Node binary another user may write is refused", (context) => {
    const r = new Retirement(context);
    chmodSync(path.join(r.image, "bin/node"), GROUP_WRITABLE_MODE);
    refuses(r, "unsafe Node binary");
  });

  await test("a Node that reports another version is refused", (context) => {
    const r = new Retirement(context);
    write(
      path.join(r.image, "bin/node"),
      "#!/bin/sh\necho v0.0.0\n",
      EXECUTABLE_MODE,
    );
    refuses(r, "unexpected Node version");
  });

  await test("a Node ended by a signal reports the negative status", (context) => {
    const r = new Retirement(context);
    write(
      path.join(r.image, "bin/node"),
      "#!/bin/sh\nkill -9 $$\n",
      EXECUTABLE_MODE,
    );
    refuses(r, /returned non-zero exit status -9\./u);
  });

  await test("a Node that cannot start is reported with its path", (context) => {
    const r = new Retirement(context);
    write(
      path.join(r.image, "bin/node"),
      "#!/no/such/interpreter\n",
      EXECUTABLE_MODE,
    );
    refuses(r, /\[Errno 2\] No such file or directory: /u);
  });

  await test("a program that ends with no status and no signal reads as status 0", (context) => {
    const r = new Retirement(context);
    replace(context, childProcess, "spawnSync", () => () => ({
      signal: null,
      status: null,
    }));
    refuses(r, /returned non-zero exit status 0\./u);
  });

  await test("a program that outlives its limit is reported as timed out", (context) => {
    const r = new Retirement(context);
    replace(context, childProcess, "spawnSync", () => () => ({
      error: systemError("ETIMEDOUT", TIMED_OUT),
      signal: null,
      status: null,
    }));
    refuses(r, /Command '\['.*'\]' timed out after undefined seconds/u);
  });
});

await describe("the marker and quarantine", async () => {
  /** @type {[string, (r: Retirement, marker: string) => void, string][]} */
  const states = [
    [
      "a marker that is a link",
      (r, marker) => symlinkSync(r.home, marker),
      "unsafe marker",
    ],
    [
      "a marker that is not private",
      (_r, marker) => {
        directory(marker);
      },
      "unexpected marker contents",
    ],
    [
      "a marker that holds something else",
      (_r, marker) => {
        mkdirSync(marker, PRIVATE_DIRECTORY_MODE);
        write(path.join(marker, "other"), "x");
      },
      "unexpected marker contents",
    ],
    [
      "a quarantine that is a link",
      (r, marker) => {
        mkdirSync(marker, PRIVATE_DIRECTORY_MODE);
        symlinkSync(r.home, path.join(marker, "npm"));
      },
      "unsafe quarantine",
    ],
    [
      "a quarantine beside the package",
      (_r, marker) => {
        mkdirSync(marker, PRIVATE_DIRECTORY_MODE);
        directory(path.join(marker, "npm"));
      },
      "duplicate npm tree",
    ],
    [
      "a quarantine beside a dangling package link",
      (r, marker) => {
        mkdirSync(marker, PRIVATE_DIRECTORY_MODE);
        const target = path.join(r.image, "lib/node_modules/npm");
        renameSync(target, path.join(marker, "npm"));
        symlinkSync("gone", target);
      },
      "duplicate npm tree",
    ],
  ];
  await Promise.all(
    states.map(([name, arrange, reason]) =>
      test(`${name} is refused`, (context) => {
        const r = new Retirement(context);
        arrange(r, path.join(r.image, MARKER));
        refuses(r, reason);
      }),
    ),
  );

  await test("a marker that cannot be made is reported", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "mkdirSync", () => (target) => {
      throw systemError("EACCES", DENIED, { path: String(target) });
    });
    refuses(r, /\[Errno 13\] Permission denied: '.*pending'/u);
  });

  await test("a marker path that exists and is no directory is reported", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "mkdirSync", () => () => {
      throw systemError("EEXIST", EXISTS);
    });
    refuses(r, /\[Errno 17\] File already exists/u);
  });
});

await describe("the package and launchers", async () => {
  const packagePath = "lib/node_modules/npm";

  await test("a package that is a link is refused", (context) => {
    const r = new Retirement(context);
    const target = path.join(r.image, packagePath);
    renameSync(target, `${target}.moved`);
    symlinkSync(`${target}.moved`, target);
    refuses(r, "unsafe package");
  });

  await test("a manifest that is no plain file or names another package is refused", (context) => {
    const r = new Retirement(context);
    const manifest = path.join(r.image, packagePath, "package.json");
    write(manifest, '{"name":"other"}');
    refuses(r, "unexpected npm package");
    unlinkSync(manifest);
    mkdirSync(manifest);
    refuses(r, "unexpected npm package");
  });

  await test("a manifest that is not UTF-8 is named, quotes included", (context) => {
    const r = new Retirement(context);
    const manifest = path.join(r.image, packagePath, "package.json");
    fs.writeFileSync(manifest, "\u{FF}\u{FE}", "latin1");
    refuses(r, `'utf-8' codec can't decode the contents of '${manifest}'`);
  });

  await test("a launcher link that points elsewhere is refused", (context) => {
    const r = new Retirement(context);
    unlinkSync(path.join(r.image, "bin/npm"));
    symlinkSync("../elsewhere", path.join(r.image, "bin/npm"));
    refuses(r, "unexpected launcher link");
  });

  await test("a regular npx is never removed", (context) => {
    const r = new Retirement(context);
    const npx = path.join(r.image, "bin/npx");
    unlinkSync(npx);
    write(npx, WRAPPER_BODY, EXECUTABLE_MODE);
    assert.equal(
      retire(r).err,
      "npm retirement refused: unexpected launcher\n",
    );
  });

  await test("a listed npm launcher is removed, and a second link to it is not", (context) => {
    const r = new Retirement(context);
    WRAPPERS.add(WRAPPER_DIGEST);
    context.after(() => {
      WRAPPERS.delete(WRAPPER_DIGEST);
    });
    const npm = path.join(r.image, "bin/npm");
    unlinkSync(npm);
    write(npm, WRAPPER_BODY, EXECUTABLE_MODE);
    chmodSync(npm, GROUP_WRITABLE_MODE);
    fs.linkSync(npm, `${npm}.other`);
    refuses(r, "unexpected launcher");
    unlinkSync(`${npm}.other`);
    assert.equal(retire(r).out, "bundled npm retired\n");
    assert.equal(lexists(npm), false);
  });

  await test("an image with nothing left to retire is reported as retired", (context) => {
    const r = new Retirement(context);
    assert.equal(retire(r).status, 0);
    assert.equal(retire(r).out, "bundled npm retired\n");
  });
});

await describe("the shims", async () => {
  await test("a shims directory that is a link is refused", (context) => {
    const r = new Retirement(context);
    symlinkSync(r.home, path.resolve(shimsOf(r.image)));
    refuses(r, "unsafe shims directory");
  });

  await test("a mise executable another user may write is refused", (context) => {
    const r = new Retirement(context);
    withShim(r);
    chmodSync(r.mise, GROUP_WRITABLE_MODE);
    refuses(r, "unsafe mise executable");
  });

  await test("a mise executable this user cannot execute is refused", (context) => {
    const r = new Retirement(context);
    withShim(r);
    replace(context, fs, "accessSync", () => () => {
      throw systemError("EACCES", DENIED);
    });
    refuses(r, "unsafe mise executable");
  });

  await test("a shim that cannot be inspected is reported", (context) => {
    const r = new Retirement(context);
    const shims = withShim(r);
    replace(context, fs, "lstatSync", (real) => (target, options) => {
      if (String(target).startsWith(`${path.resolve(shims)}/`)) {
        throw systemError("EACCES", DENIED);
      }
      return real(target, options);
    });
    refuses(r, "[Errno 13] Permission denied");
  });

  await test("shims that survive their removal are refused", (context) => {
    const r = new Retirement(context);
    withShim(r);
    replace(context, fs, "unlinkSync", (real) => (target) => {
      if (!String(target).includes("/shims/")) {
        real(target);
      }
    });
    const run = retire(r);
    assert.equal(run.err, "npm retirement refused: mise shims remain\n");
  });
});

await describe("system errors", async () => {
  await Promise.all(
    ["statSync", "lstatSync"].map((name) =>
      test(`a ${name} that fails for another reason than absence is reported`, (context) => {
        const r = new Retirement(context);
        replace(context, fs, name, (real) => (target, options) => {
          if (String(target).endsWith(MARKER)) {
            throw systemError("EACCES", DENIED, { path: String(target) });
          }
          return real(target, options);
        });
        refuses(r, /\[Errno 13\] Permission denied: /u);
      }),
    ),
  );

  await Promise.all(
    ["ENOENT", "EACCES"].map((code) =>
      test(`a marker lookup that fails with ${code} while it is made is not read as a directory`, (context) => {
        const r = new Retirement(context);
        let failing = false;
        replace(context, fs, "mkdirSync", () => () => {
          failing = true;
          throw systemError("EEXIST", EXISTS);
        });
        replace(context, fs, "statSync", (real) => (target, options) => {
          if (failing && String(target).endsWith(MARKER)) {
            throw systemError(code, code === "ENOENT" ? MISSING : DENIED);
          }
          return real(target, options);
        });
        refuses(r, /\[Errno (?:13|17)\]/u);
      }),
    ),
  );

  await test("a rename that fails names both paths with Python's quoting", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "renameSync", () => () => {
      throw systemError("EACCES", DENIED, {
        dest: "it's",
        path: String.raw`a\'"`,
      });
    });
    const expected = String.raw`npm retirement refused: [Errno 13] Permission denied: 'a\\\'"' -> "it's"`;
    assert.equal(retire(r).err, `${expected}\n`);
  });

  await test("an error that is not a system error is not reported as a refusal", (context) => {
    const r = new Retirement(context);
    replace(context, fs, "renameSync", () => () => {
      throw new RangeError("unexpected");
    });
    assert.throws(() => retire(r), RangeError);
  });
});
