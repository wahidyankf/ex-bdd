# Semgrep

Local Semgrep rules for the JavaScript and TypeScript tooling in this repository. The rules live in
[rules](rules/README.md), and their tests live in [rules.test.mjs](rules.test.mjs).

Two gates run Semgrep through the locked tooling environment, after `uv sync --locked`:

```text
uv run --locked semgrep scan --config scripts/semgrep/rules --error --metrics=off \
  --disable-version-check --disable-nosem .
node --test scripts/semgrep/rules.test.mjs
```

The scan exits `0` when the tree has no finding from the local rules. The node test exits `0` when every rule flags its
`ruleid:` lines and passes its `ok:` lines. Neither command excludes a path, and `--disable-nosem` makes a `nosem`
comment inert.
