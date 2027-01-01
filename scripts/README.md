# Scripts

Repository tooling: the checks the gates run, the release helpers, and the Node and shell tests of those helpers.

- [check_cck.exs](check_cck.exs): verifies the CCK fixture manifest; with `main`, it detects drift.
- [check-commit-message.sh](check-commit-message.sh): gives commitlint the message from a hook or a PR range.
- [check-exemption-proofs.mjs](check-exemption-proofs.mjs): checks that every exempt scenario names a test that exists.
- [check-js-toolchain.mjs](check-js-toolchain.mjs): checks the JavaScript toolchain rules over the tracked tree.
- [check-js-toolchain.test.mjs](check-js-toolchain.test.mjs): tests the JavaScript toolchain checker.
- [check-markdown-line-length.sh](check-markdown-line-length.sh): enforces the 120-column Markdown line length.
- [check-package.sh](check-package.sh): the Hex package check, which builds the tarball and lists its declared files.
- [check-package.test.sh](check-package.test.sh): regression test for the Hex package check's lock handling and outside
  links.
- [check-pip-audit.sh](check-pip-audit.sh): audits every locked Python tooling dependency for known vulnerabilities.
- [check-shellcheck.mjs](check-shellcheck.mjs): lints every tracked shell file with the pinned ShellCheck.
- [check-shfmt.mjs](check-shfmt.mjs): checks every tracked shell file against the pinned shfmt.
- [check-tracked-paths.sh](check-tracked-paths.sh): refuses a forbidden path anywhere in the Git index.
- [check-tracked-paths.test.sh](check-tracked-paths.test.sh): tests the tracked-path guard against the declared policy.
- [check-wrappers.test.sh](check-wrappers.test.sh): regression test for the pinned HIPPO and RHINO wrappers when stat or
  a digest tool fails.
- [format-staged.sh](format-staged.sh): formats only the paths that the gate selected.
- [format-staged.test.sh](format-staged.test.sh): regression test for the staged-path formatter.
- [lib/](lib/): the shared logic of the shell lint and exemption-proof gates, with its tests.
- [public-safety/](public-safety/): the public-safety gate, its term lists, and its tests.
- [release.sh](release.sh): the release steps; `--check` never publishes or pushes.
- [retire-ci-node-npm.mjs](retire-ci-node-npm.mjs): retires the bundled npm from the selected CI Node image.
- [retire-ci-node-npm.test.mjs](retire-ci-node-npm.test.mjs): tests for retire-ci-node-npm.mjs.
- [semgrep/](semgrep/): local Semgrep rules for the JavaScript and TypeScript tooling, and their tests.
- [test_release.sh](test_release.sh): tests release.sh in temporary Git repositories, with Mix and push mocked.
