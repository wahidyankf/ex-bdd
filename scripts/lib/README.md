# Script Libraries

The logic of the scripts in [scripts](../README.md), with the tests of that logic and the fixtures those tests share.

- [exemption-proofs.mjs](exemption-proofs.mjs): reads the feature files and fails closed on a missing or stale proof.
- [exemption-proofs.test.mjs](exemption-proofs.test.mjs): tests each finding and the entry script.
- [format-staged.mjs](format-staged.mjs): gives each selected path to its formatter.
- [format-staged.test.mjs](format-staged.test.mjs): tests the dispatch, the skipped paths, and the first failure.
- [hex-package.mjs](hex-package.mjs): builds the Hex tarball and judges its files and docs links.
- [hex-package.test.mjs](hex-package.test.mjs): tests each finding with a stub Mix and real tar.
- [js-toolchain.mjs](js-toolchain.mjs): the JavaScript toolchain rules.
- [markdown-line-length.mjs](markdown-line-length.mjs): runs the locked Markdown linter from the repository root.
- [markdown-line-length.test.mjs](markdown-line-length.test.mjs): tests the 120-column limit and the entry.
- [process.mjs](process.mjs): runs programs without a shell, with the exit statuses a shell reports.
- [process.test.mjs](process.test.mjs): tests statuses, captured output, and programs that cannot start.
- [release.mjs](release.mjs): the release steps.
- [release.test.mjs](release.test.mjs): tests each way a release stops.
- [release-fixture.mjs](release-fixture.mjs): the temporary repository and mocks the release tests share.
- [retire-ci-node-npm.mjs](retire-ci-node-npm.mjs): the npm and npx retirement and its refusals.
- [retire-ci-node-npm.test.mjs](retire-ci-node-npm.test.mjs): tests each unsafe state and system failure.
- [retire-fixture.mjs](retire-fixture.mjs): the stand-in Node image the retirement tests share.
- [scratch.mjs](scratch.mjs): a scratch directory that is removed on every way out, a signal included.
- [scratch.test.mjs](scratch.test.mjs): tests that removal.
- [script-coverage.mjs](script-coverage.mjs): the 99% floor for each production script.
- [script-coverage.test.mjs](script-coverage.test.mjs): tests that an uncovered branch or an unloaded file fails.
- [shell-lint.mjs](shell-lint.mjs): the pinned ShellCheck and shfmt lint, with its file listing and fail-closed rules.
- [shell-lint.test.mjs](shell-lint.test.mjs): tests the shell lint with stubbed tools for each failure path.
- [tracked-paths.mjs](tracked-paths.mjs): the tracked-path guard.
- [tracked-paths.test.mjs](tracked-paths.test.mjs): tests the guard's failure paths with scripted commands.
