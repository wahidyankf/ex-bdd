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
- [public-safety-check.mjs](public-safety-check.mjs): the public-safety gate: what is outbound at each surface.
- [public-safety-check.test.mjs](public-safety-check.test.mjs): tests the gate's surfaces, listings, refs, and a large
  tree.
- [public-safety-credential.mjs](public-safety-credential.mjs): the TruffleHog scan and its canary.
- [public-safety-credential.test.mjs](public-safety-credential.test.mjs): tests non-disclosure, finding names, scanner
  faults, and an interrupt.
- [public-safety-history.mjs](public-safety-history.mjs): the lines each commit of a range adds.
- [public-safety-history.test.mjs](public-safety-history.test.mjs): tests ranges, merges, renames, binary files, and Git
  failures.
- [public-safety-inputs.mjs](public-safety-inputs.mjs): the leaf's arguments and lists.
- [public-safety-inputs.test.mjs](public-safety-inputs.test.mjs): tests arguments, file lists, and name lists.
- [public-safety-preflight.mjs](public-safety-preflight.mjs): the leaf: the stages of one scan and its verdict.
- [public-safety-preflight.test.mjs](public-safety-preflight.test.mjs): tests matches, clean input, and every surface.
- [public-safety-scan.mjs](public-safety-scan.mjs): the refusal, child runs, the interrupt watch, and the output.
- [public-safety-scan.test.mjs](public-safety-scan.test.mjs): tests unexpected failures and interrupts.
- [public-safety-scanner.mjs](public-safety-scanner.mjs): the pinned scanner, its digests, and its cache.
- [public-safety-scanner.test.mjs](public-safety-scanner.test.mjs): tests the cache entry, its stamp, and each way the
  bootstrap fails.
- [public-safety-screen.mjs](public-safety-screen.mjs): term screening and findings.
- [public-safety-screen.test.mjs](public-safety-screen.test.mjs): tests the tracked shape set.
- [public-safety-terms.mjs](public-safety-terms.mjs): the term set and its validation.
- [public-safety-terms.test.mjs](public-safety-terms.test.mjs): tests each way a term set is refused.
- [public-safety-test-harness.mjs](public-safety-test-harness.mjs): helpers the public-safety tests share.
- [public-safety-test-harness.test.mjs](public-safety-test-harness.test.mjs): tests those helpers, and isolation from a
  Git hook.
- [public-safety-text.mjs](public-safety-text.mjs): byte strings, lists, and the added lines of a diff.
- [public-safety-text.test.mjs](public-safety-text.test.mjs): tests the edge cases of those helpers.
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
