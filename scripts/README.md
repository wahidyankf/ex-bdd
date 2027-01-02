# Scripts

Repository tooling: the checks the gates run, the release helper, and their tests. Each Node file here is a thin entry
over a library in [lib/](lib/README.md). `script-coverage` holds every production script to 99%. The shell files that
remain are listed, with their disposition, in [the stack page](../docs/reference/stack.md#shell).

- [check_cck.exs](check_cck.exs): verifies the CCK fixture manifest; with `main`, it detects drift.
- [check-commit-message.sh](check-commit-message.sh): gives commitlint the message from a hook or a PR range.
- [check-exemption-proofs.mjs](check-exemption-proofs.mjs): checks that every exempt scenario names a test that exists.
- [check-exemption-proofs.test.mjs](check-exemption-proofs.test.mjs): tests that entry's root and status.
- [check-js-toolchain.mjs](check-js-toolchain.mjs): checks the JavaScript toolchain rules over the tracked tree.
- [check-js-toolchain.test.mjs](check-js-toolchain.test.mjs): tests the JavaScript toolchain checker.
- [check-markdown-line-length.mjs](check-markdown-line-length.mjs): enforces the 120-column Markdown line length.
- [check-markdown-line-length.test.mjs](check-markdown-line-length.test.mjs): tests that entry's checkout and status.
- [check-package.mjs](check-package.mjs): the Hex package check, which builds the tarball and lists its declared files.
- [check-package.test.mjs](check-package.test.mjs): regression test for the Hex package check with the real toolchain.
- [check-pip-audit.sh](check-pip-audit.sh): audits every locked Python tooling dependency for known vulnerabilities.
- [check-public-safety.mjs](check-public-safety.mjs): the public-safety gate over what a surface sends out.
- [check-public-safety.test.mjs](check-public-safety.test.mjs): tests that entry's refusals.
- [check-script-coverage.mjs](check-script-coverage.mjs): holds every production script here to 99% under its tests.
- [check-script-coverage.test.mjs](check-script-coverage.test.mjs): tests that entry's root and umask.
- [check-shellcheck.mjs](check-shellcheck.mjs): lints every tracked shell file with the pinned ShellCheck.
- [check-shellcheck.test.mjs](check-shellcheck.test.mjs): tests that entry's checkout and status.
- [check-shfmt.mjs](check-shfmt.mjs): checks every tracked shell file against the pinned shfmt.
- [check-shfmt.test.mjs](check-shfmt.test.mjs): tests that entry's checkout and status.
- [check-tracked-paths.mjs](check-tracked-paths.mjs): refuses a forbidden path anywhere in the Git index.
- [check-tracked-paths.test.mjs](check-tracked-paths.test.mjs): tests the tracked-path guard against the declared
  policy.
- [check-wrappers.test.mjs](check-wrappers.test.mjs): regression test for the pinned HIPPO and RHINO wrappers when stat
  or a digest tool fails.
- [format-staged.mjs](format-staged.mjs): formats only the paths that the gate selected.
- [format-staged.test.mjs](format-staged.test.mjs): regression test for the staged-path formatter.
- [lib/](lib/): the logic of the scripts here, with its tests.
- [outbound-preflight.mjs](outbound-preflight.mjs): the public-safety leaf, which screens the inputs it is given.
- [outbound-preflight.test.mjs](outbound-preflight.test.mjs): tests that entry's term set and paths.
- [public-safety/](public-safety/): the public-safety guide and its term set.
- [release.mjs](release.mjs): the release steps; `--check` never publishes or pushes.
- [release.test.mjs](release.test.mjs): tests release.mjs in temporary Git repositories, with Mix and push mocked.
- [retire-ci-node-npm.mjs](retire-ci-node-npm.mjs): retires the bundled npm from the selected CI Node image.
- [retire-ci-node-npm.test.mjs](retire-ci-node-npm.test.mjs): tests for retire-ci-node-npm.mjs.
- [semgrep/](semgrep/): local Semgrep rules for the JavaScript and TypeScript tooling, and their tests.
