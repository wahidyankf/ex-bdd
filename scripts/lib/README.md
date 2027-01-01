# Script Libraries

Shared logic that the gate scripts in [scripts](../README.md) import, with the tests of that logic.

- [exemption-proofs.mjs](exemption-proofs.mjs): reads the feature files and fails closed on a missing or stale proof.
- [exemption-proofs.test.mjs](exemption-proofs.test.mjs): tests each finding and the entry script.
- [shell-lint.mjs](shell-lint.mjs): the pinned ShellCheck and shfmt lint, with its file listing and fail-closed rules.
- [shell-lint.test.mjs](shell-lint.test.mjs): tests the shell lint with stubbed tools for each failure path.
