# Stack

This page lists each toolchain the repository pins and where the pin lives. The pins are in the files named here, and
this page repeats them so a reader can compare them in one place.

## Elixir

- Erlang/OTP 29.2 and Elixir 1.20.5 on OTP 29, pinned in `.mise.toml`. `mix.exs` declares `elixir: "~> 1.18"`, the
  supported floor.
- The pull-request matrix covers exact patch pairs: Elixir 1.18.0 on OTP 26.2.5.21, Elixir 1.19.7 on OTP 28.5.0.11,
  Elixir 1.20.5 on OTP 28.5.0.11, and Elixir 1.20.5 on OTP 29.2, the pair that matches `.mise.toml`. Each pin was a
  release at least seven days old when it was set.
- Development and test Hex dependencies are pinned exactly in `mix.exs`, and `mix.lock` records the same versions.
  - Development and test only: `ex_doc` 0.40.4, `credo` 1.7.19, `mix_test_watch` 1.4.0, `dialyxir` 1.4.9, `mix_audit`
    2.1.5, and `yaml_elixir` 2.13.1.
- Runtime dependencies are ranges in `mix.exs`, so a consumer can resolve a compatible version. `mix.lock` still records
  the locked versions: `nimble_parsec` 1.4.2, and `igniter` 0.8.4 as an optional dependency.
  - Recorded exception: this is the one exception to the exact-pin rule, and it covers only ex-bdd's runtime
    dependencies. The declared ranges are `nimble_parsec` `~> 1.4` and `igniter` `~> 0.8.3` (optional). The owner
    decided it on 2027-01-01. Every other dependency stays exact.
- Dialyzer runs through `mix dialyzer`, in the `dialyzer` gate and the `typecheck` alias. Its options are in `mix.exs`.
- Sobelow is not applicable: the library ships no web application.

## Node.js (repository tooling only)

- Node.js 24.24.0 and pnpm 12.29.0, pinned in `.mise.toml`. `packageManager` in `package.json` pins pnpm too.
- Exact devDependencies in `package.json`: TypeScript 7.0.2, oxlint 1.97.0, oxlint-tsgolint 7.0.2009, oxfmt 0.82.0,
  markdownlint-cli2 0.23.3, `@commitlint/cli` and `@commitlint/config-conventional` 21.2.4, husky 9.1.7, js-yaml 5.4.1,
  and `@types/node` 24.19.2.
- `pnpm-workspace.yaml` sets `minimumReleaseAge: 10080` (seven days, in minutes), `blockExoticSubdeps`,
  `trustPolicy: no-downgrade`, `strictDepBuilds`, and `verifyDepsBeforeRun: error`.

## Python (locked tooling only)

- Python 3.14.11 and uv 0.13.15, pinned in `.mise.toml`. `[tool.uv]` in `pyproject.toml` sets `required-version` to
  `==0.13.15` and `exclude-newer` to seven days. The lock is `uv.lock`.
- The dev group pins pip-audit 2.10.1 and semgrep 1.182.0 exactly. Their overrides are in
  [security waivers](security-waivers.md).

## Shell

- ShellCheck 0.11.0 and shfmt 3.14.1, pinned in `.mise.toml`. The `shellcheck` and `shfmt` gates refuse any other
  version.
- A tracked shell file only prepares an environment or passes arguments on. Logic lives in `scripts/lib/` as Node, with
  a test beside it, and `script-coverage` holds it to 99%.

Every tracked shell file has one disposition:

| Shell file                                    | Disposition                                                         |
| --------------------------------------------- | ------------------------------------------------------------------- |
| `.husky/commit-msg`                           | Thin wrapper: one HIPPO-guarded gate dispatch                       |
| `.husky/pre-commit`                           | Thin wrapper: one HIPPO-guarded gate dispatch                       |
| `.husky/pre-push`                             | Thin wrapper: one HIPPO-guarded gate dispatch                       |
| `hippo`                                       | Vendored upstream wrapper; `wrapper-tests` covers its failure paths |
| `rhino`                                       | Vendored upstream wrapper; `wrapper-tests` covers its failure paths |
| `scripts/check-commit-message.sh`             | Thin wrapper: passes the gate's message to commitlint               |
| `scripts/check-pip-audit.sh`                  | Thin wrapper: exports the uv lock and runs pip-audit                |
| `scripts/public-safety/check.sh`              | Pending port                                                        |
| `scripts/public-safety/outbound-preflight.sh` | Pending port                                                        |
| `scripts/public-safety/tests/*.sh`            | Pending port, with the `cases/` files                               |

Ported to Node, so no shell file remains for them: the Markdown line-length gate, the Hex package check and its
regression, the tracked-path guard and its test, the wrapper regression, the staged formatter and its test, and the
release script and its test. `scripts/README.md` lists the Node files.

## Governance and wrappers

- RHINO v0.20.0, pinned in `rhino.lock`. The `./rhino` wrapper verifies that release before it runs.
- HIPPO v0.15.0, pinned in `hippo.lock`. The `./hippo` wrapper supervises every local compute run.
