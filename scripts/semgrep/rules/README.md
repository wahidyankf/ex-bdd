# Semgrep rules

Each rule is a YAML file in this directory. Its fixture is not a file in the repository: the node test
[rules.test.mjs](../rules.test.mjs) holds each fixture as string data, writes it with a copy of the rule to a temporary
directory, and runs `semgrep --test` there. A line marked `ruleid:` must be flagged, and a line marked `ok:` must not
be.

- [no-eval.yaml](no-eval.yaml): `eval` runs a string as code.
- [no-function-constructor.yaml](no-function-constructor.yaml): the `Function` constructor compiles a string as code.
- [no-shell-child-process.yaml](no-shell-child-process.yaml): a command that a shell runs.
- [no-unsafe-deserialization.yaml](no-unsafe-deserialization.yaml): `unserialize` runs code from its input.
- [no-hard-coded-secret.yaml](no-hard-coded-secret.yaml): a credential written into source.
