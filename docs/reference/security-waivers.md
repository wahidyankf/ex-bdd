# Security waivers

This page records every audit waiver and every dependency override that changes a resolved version, with its reason. A
waiver needs the owner's approval and a dated entry here.

## Audit waivers

None are active. No gate skips an audit: `hex-audit`, `deps-audit`, `js-audit`, and `pip-audit` report every finding.

## pnpm overrides

These overrides are in `pnpm-workspace.yaml`. Each holds a transitive dependency at a release that clears an advisory,
as the file's own comment states, so that `pnpm audit --audit-level=low` passes.

- `cosmiconfig>js-yaml` 4.3.3: scoped to the commitlint path, so the direct `js-yaml` 5.4.1 pin is never downgraded.
- `fast-uri` 3.1.9, `katex` 0.19.1, `markdown-it` 15.0.3, `semver` 7.8.6, and `smol-toml` 1.9.0: transitive dependencies
  pinned to their first patched release.

## uv overrides

These overrides are in `[tool.uv]` in `pyproject.toml`. They hold Semgrep's transitive dependencies at releases that
pip-audit reports clean. Each release is at least seven days old, the floor that `exclude-newer` enforces.

- `mcp` 1.30.0: semgrep 1.182.0 requires `mcp` 1.29.0, which has the advisories CVE-2026-115563, CVE-2026-59951,
  CVE-2026-116684, CVE-2026-116685, and CVE-2026-116686.
- `wcmatch` 13.0.0: semgrep 1.182.0 requires `wcmatch` 8.x, which has the advisories CVE-2026-132276 and
  CVE-2026-141598.
- `opentelemetry-api`, `opentelemetry-sdk`, `opentelemetry-exporter-otlp-proto-http`,
  `opentelemetry-exporter-otlp-proto-common`, and `opentelemetry-proto` 1.45.2: semgrep 1.182.0 requires
  `opentelemetry-api` 1.37.0, which has the advisories CVE-2026-114603 and CVE-2026-126360. The other packages move with
  the API package: `opentelemetry-semantic-conventions`, `opentelemetry-instrumentation`,
  `opentelemetry-instrumentation-requests`, `opentelemetry-instrumentation-threading`, and `opentelemetry-util-http`
  0.66b2.

An override is removed when the upstream release that Semgrep needs is clean without it. Removing one is a change of its
own, with its own audit run.

## Mix dependencies

No Mix dependency is overridden. Development and test versions are pinned exactly in `mix.exs`. The runtime ranges are a
recorded exception; see the [stack](stack.md#elixir) page.
