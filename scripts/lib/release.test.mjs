// Tests for the release steps' own failure paths, run in process over the fixture repositories that
// scripts/release.test.mjs drives as a script.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { runRelease } from "./release.mjs";
import { createFixture } from "./release-fixture.mjs";
import { captureSync } from "./process.mjs";

const EXIT_GIT = 128;
const EXIT_TAR = 2;

/** The checkout as the fixture made it. */
function unchanged() {
  // The case changes only what the stand-in mix does.
}

/**
 * @param {import("./release-fixture.mjs").Fixture} fixture
 * @param {string[]} argv
 * @param {Record<string, string>} [env]
 * @returns {Promise<{ status: number, out: string, err: string }>}
 */
async function release(fixture, argv, env = {}) {
  let out = "";
  let err = "";
  const status = await runRelease({
    argv,
    env: { ...fixture.env, ...env },
    io: {
      err: (text) => {
        err += text;
      },
      out: (text) => {
        out += text;
      },
    },
    root: fixture.repo,
  });
  return { err, out, status };
}

await describe("arguments", async () => {
  await test("the entry refuses a call without a version before it reads anything", () => {
    const run = captureSync(process.execPath, [
      path.resolve(import.meta.dirname, "..", "release.mjs"),
    ]);
    assert.equal(run.status, 1);
    assert.equal(
      run.stderr,
      "Error: Usage: node scripts/release.mjs <version> [--check]\n",
    );
  });

  await test("anything but a version and an optional --check is refused", async (context) => {
    const fixture = createFixture(context);
    const refused = [[], ["1.0.0", "--chek"], ["1.0.0", "--check", "x"]];
    const runs = await Promise.all(
      refused.map((argv) => release(fixture, argv)),
    );
    for (const run of runs) {
      assert.equal(run.status, 1);
      assert.equal(
        run.err,
        "Error: Usage: node scripts/release.mjs <version> [--check]\n",
      );
    }
    assert.equal(fixture.calls(), "");
  });

  await test("a version that makes no tag name is refused", async (context) => {
    const run = await release(createFixture(context), ["1..0"]);
    assert.equal(run.status, 1);
    assert.equal(run.err, "Error: Invalid release tag\n");
  });
});

await describe("a repository that cannot be read", async () => {
  await test("a failed Git command keeps its status", async (context) => {
    await Promise.all(
      ["rev-parse", "ls-remote"].map(async (task) => {
        const fixture = createFixture(context);
        const run = await release(fixture, ["1.0.0"], { FAIL_GIT: task });
        assert.equal(run.status, EXIT_GIT);
        assert.equal(run.err, `stub-git: ${task} failed\n`);
      }),
    );
  });

  await test("an unreadable status, branch, or mix.exs stops the release", async (context) => {
    /** @type {[string, RegExp][]} */
    const failures = [
      ["status", /cannot read the working tree status/u],
      ["branch", /Releases must be on main/u],
    ];
    await Promise.all(
      failures.map(async ([task, reason]) => {
        const broken = createFixture(context);
        const run = await release(broken, ["1.0.0"], { FAIL_GIT: task });
        assert.equal(run.status, 1);
        assert.match(run.err, reason);
      }),
    );
    const fixture = createFixture(context);
    rmSync(path.join(fixture.repo, "mix.exs"));
    fixture.git("commit", "-qam", "no mix.exs");
    const run = await release(fixture, ["1.0.0"]);
    assert.equal(run.status, 1);
    assert.match(run.err, /cannot read mix\.exs/u);
  });
});

await describe("the package", async () => {
  /** @type {[string, number, RegExp][]} */
  const shapes = [
    ["empty", 1, /Error: Package is empty/u],
    ["differs", 1, /Package differs from release commit: README\.md/u],
    ["link", 1, /Package file is not committed|symbolic links/u],
    ["broken", EXIT_TAR, /^$/u],
  ];
  await Promise.all(
    shapes.map(([shape, status, reason]) =>
      test(`a ${shape} package is refused`, async (context) => {
        const fixture = createFixture(context);
        const run = await release(fixture, ["1.0.0"], { PACKAGE: shape });
        assert.equal(run.status, status, run.err);
        assert.match(run.err, reason);
        assert.doesNotMatch(fixture.calls(), /hex\.publish/u);
      }),
    ),
  );

  await test("a package that holds a symbolic link to a committed file is refused", async (context) => {
    const fixture = createFixture(context);
    writeFileSync(path.join(fixture.repo, "README.md"), "readme\n");
    const run = await release(fixture, ["1.0.0"], { PACKAGE: "link" });
    assert.equal(run.err, "Error: Package contains symbolic links\n");
  });
});

await describe("a release that does not match the checkout", async () => {
  /** @type {[string, (fixture: import("./release-fixture.mjs").Fixture) => void, Record<string, string>, RegExp][]} */
  const states = [
    [
      "a local tag on another commit",
      (fixture) => {
        fixture.git("tag", "v1.0.0");
        fixture.git("commit", "--allow-empty", "-qm", "next");
      },
      {},
      /Local tag v1\.0\.0 points to a different commit/u,
    ],
    [
      "a remote tag on another commit",
      (fixture) => {
        fixture.git("tag", "-a", "v1.0.0", "-m", "release");
        execFileSync(
          String(fixture.env.REAL_GIT),
          ["push", "-q", "origin", "refs/tags/v1.0.0"],
          { cwd: fixture.repo, env: fixture.env },
        );
        fixture.git("tag", "-d", "v1.0.0");
        fixture.git("commit", "--allow-empty", "-qm", "next");
      },
      {},
      /Remote tag v1\.0\.0 points to a different commit/u,
    ],
    [
      "another version in mix.exs",
      (fixture) => {
        fixture.put("mix.exs", '@version "2.0.0"\n');
        fixture.git("commit", "-qam", "next version");
      },
      {},
      /Version in mix\.exs \(2\.0\.0\) does not match 1\.0\.0/u,
    ],
    [
      "a commit made during validation",
      unchanged,
      { MUTATION: "commit" },
      /HEAD changed during validation/u,
    ],
    [
      "a packaged file that is not committed",
      unchanged,
      { MUTATION: "ignored" },
      /Package file is not committed: lib\/stray\.ex/u,
    ],
  ];
  await Promise.all(
    states.map(([name, arrange, env, reason]) =>
      test(`${name} stops the release`, async (context) => {
        const fixture = createFixture(context);
        arrange(fixture);
        const run = await release(fixture, ["1.0.0"], env);
        assert.equal(run.status, 1);
        assert.match(run.err, reason);
        assert.doesNotMatch(fixture.calls(), /hex\.publish/u);
      }),
    ),
  );

  await test("a failure that is not a release step is not swallowed", async (context) => {
    const fixture = createFixture(context);
    await assert.rejects(
      runRelease({
        argv: ["1.0.0", "--check"],
        env: fixture.env,
        io: {
          err: (text) => {
            assert.equal(text, "");
          },
          out: () => {
            throw new RangeError("closed stream");
          },
        },
        root: fixture.repo,
      }),
      RangeError,
    );
  });
});

await describe("publishing", async () => {
  await test("a check validates and stops before publishing", async (context) => {
    const fixture = createFixture(context);
    const run = await release(fixture, ["1.0.0", "--check"]);
    assert.equal(run.status, 0, run.err);
    assert.equal(
      run.out,
      "Release v1.0.0 validated; nothing published or pushed.\n",
    );
    assert.doesNotMatch(fixture.calls(), /hex\.publish/u);
  });

  await test("a release publishes, tags, and pushes the validated commit", async (context) => {
    const fixture = createFixture(context);
    const run = await release(fixture, ["1.0.0"]);
    const head = fixture.git("rev-parse", "HEAD");
    assert.equal(run.status, 0, run.err);
    assert.equal(fixture.git("rev-parse", "v1.0.0"), head);
    assert.ok(
      fixture
        .calls()
        .includes(
          `push push --atomic origin ${head}:refs/heads/main refs/tags/v1.0.0`,
        ),
    );
    assert.match(run.out, /Release v1\.0\.0 complete!/u);
  });

  await test("a tag that appears while publishing is left as it is", async (context) => {
    const fixture = createFixture(context);
    const run = await release(fixture, ["1.0.0"], {
      MUTATION: "publish-tags",
    });
    assert.equal(run.status, 0, run.err);
  });

  await test("a checkout changed by publishing is not tagged", async (context) => {
    const fixture = createFixture(context);
    const run = await release(fixture, ["1.0.0"], {
      MUTATION: "publish-dirties",
    });
    assert.equal(run.status, 1);
    assert.equal(fixture.git("tag", "--list"), "");
  });

  await test("a failed push keeps its status and claims no success", async (context) => {
    const fixture = createFixture(context);
    const run = await release(fixture, ["1.0.0"], { FAIL_PUSH: "1" });
    assert.equal(run.status, 1);
    assert.doesNotMatch(run.out, /complete/u);
  });
});
