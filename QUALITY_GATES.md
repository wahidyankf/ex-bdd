# Quality Gates

The gates follow the [Test and Gate Contract][contract], whose modules define the rules C1 to C24 below.
`repo-config.yml` declares every gate. Hooks and workflows call `./rhino gate run --surface <surface>` inside one
`./hippo run` boundary.

## Surfaces

C6 stays open because `main` repeats pull-request checks.

- `pre-commit`: staged-file formatting and the staged-path guard.
- `commit-msg`: the commit-message format lint.
- `pre-push`: the leak scan over the pushed range only.
- `pull-request`: every other check, as parallel jobs under one `quality-gate` aggregate.
- `main`: after a push to `main`; it repeats most pull-request checks.
- `scheduled`: no gates, no workflow.

Every entry, its command, and its test location are in the [gate inventory](docs/reference/gate-inventory.md). Audit
waivers and dependency overrides are in [security waivers](docs/reference/security-waivers.md).

## Targets

This repository defines three of the standard targets: `test:quick`, `test:integration`, and `test:behaviour:coverage`.
It is a library, so it has no end-to-end target and no alias for one. `test:quick` runs `typecheck` (compile with
warnings as errors, then Dialyzer), `lint`, `test:unit`, and `test:behaviour:coverage` in that order. `test:integration`
runs on the pull request and `main` through `mix-test-integration`; a corpus scenario tagged `@integration` runs only
there. `consumer_project_test.exs`, which builds a fresh consumer project, is one of its tests.

Every scenario is `@e2e-exempt`. Its comment gives the reason and names the test that proves it instead. The
`exemption-proofs` gate fails when a named test is gone, and `specs/e2e-exemption-reasons.tsv` lists every reason.

## The Test and Gate Contract

Module status, as Conformance Record requires:

- **001 Registry and Dispatch: adapted, open.** C1 holds. C2 to C5 are open.
- **002 Surface Placement: adapted, open.** C6, C8, and C10 are open. C9 is not applicable: delivery runs through remote
  pull requests. C11 holds.
- **003 Pull-Request Scope: adopted.** One Elixir project; every check runs at global scope (C7).
- **004 Test Levels and Targets: adapted, open.** C12, C14, and C18 are open. C21 holds.
- **005 Behaviour Corpus: adopted.** C13 holds.
- **006 Coverage Floor: adopted.** C15 holds: `mix test --cover` enforces the 99% floor in `mix.exs`, and
  `script-coverage` holds each production script under `scripts/` to the same floor.
- **007 Conformance Record: adopted.** C16, C19, C20, C22, C23, and C24 hold.

| Rule | Status         | Reason                                                                                       |
| ---- | -------------- | -------------------------------------------------------------------------------------------- |
| C1   | adopted        | `repo-config.yml` is the one registry, dispatched by `gate run`                              |
| C2   | open           | `gates.wiring` is declared; `gate wiring validate` passes                                    |
| C3   | open           | `pnpm install` installs the hooks; no check fails when they are missing                      |
| C4   | open           | RHINO and HIPPO are pinned; hosted actions pin full commit SHAs                              |
| C5   | open           | no network-denied run is recorded as evidence                                                |
| C6   | open           | `main` holds pull-request checks; the hooks hold only their own                              |
| C7   | adopted        | one project, so every check runs at global scope                                             |
| C8   | open           | parallel pull-request jobs under one `quality-gate` aggregate                                |
| C9   | not applicable | delivery is remote-backed pull requests (C20)                                                |
| C10  | open           | `commit-msg` and `pull-request` run the commit-message lint                                  |
| C11  | adopted        | `public-safety-range` runs at `pre-push` and in the pull request                             |
| C12  | open           | EX9100 sees direct calls only; unit tests still read fixtures through library code           |
| C13  | adopted        | the corpus is `specs/behaviours`; `behaviour-coverage` binds it                              |
| C14  | adopted        | test:quick runs the Dialyzer typecheck, lint, unit tests, and behaviour coverage             |
| C15  | adopted        | `mix test --cover` enforces the 99% unit floor                                               |
| C16  | adopted        | `mix credo --strict` and warnings-as-errors compile run                                      |
| C17  | adopted        | unit tests run on the pull request through `mix-test`                                        |
| C18  | open           | no unconditional skip or focus ban is declared                                               |
| C19  | adopted        | the `README.md` Gates table lists every registry entry                                       |
| C20  | adopted        | worktree, pull request, squash merge, and cleanup (`AGENTS.md`)                              |
| C21  | adopted        | EX9100 bans clock, file, network, env, process, sleep, `:rand` calls written in unit files   |
| C22  | adopted        | `quality-gate` required, strict; no force push or deletion; linear history; no `main` bypass |
| C23  | adopted        | the `mermaid` validator runs on the pull request and `main`                                  |
| C24  | adopted        | one product project; no practice code is declared                                            |

The `EX9100` check (`tools/credo/hermetic_unit_test.ex`) also refuses, in a unit test, any change to the application
environment and any call that starts or changes the shared `ExBdd.RunCoordinator`. A module that has its own
coordinator, through `ExBdd.BehaviorCase` or `ExBdd.BehaviorCase.IsolatedCoordinator`, may make those calls.

## Stack Decisions

The Elixir stack pack is adopted for the `ex_bdd` library, the only project in this repository. The decisions the pack
leaves open are recorded here.

- **Boundary validation.** Input is parsed once, at its entry point, into structs. Feature files, CCK fixtures, and
  Messages payloads enter through the Gherkin parser and the Messages recorder, and nothing downstream re-parses raw
  text.
- **Expected failures.** Step definitions return tagged tuples: `{:error, reason}`, `:pending`, or `:skipped`, as
  [Step Definitions](docs/step-definitions.md) documents. Runtime failures are raised as `ExBdd.StepError`,
  `ExBdd.PendingStepError`, or `ExBdd.AmbiguousStepError`.
- **Success typing.** Dialyzer runs in the dev environment. The `dialyzer` gate runs `mix dialyzer` on the pull request
  and `main`, and the `typecheck` alias runs it inside `test:quick`. Its PLT lives under `_build/`.
- **Coverage floor.** `mix test --cover` enforces a 99% unit floor, with the threshold in `mix.exs`. The only exclusion
  is test support: the modules that `test_coverage.ignore_modules` lists in `mix.exs`, all under `test/support/`. No
  `lib/` module is excluded. The `mix-test` gate checks the floor on the pull request and `main`.
- **Load gate.** `mix-test` runs plain `mix test`, without `--warnings-as-errors`. The suite intentionally emits a
  zero-scenario warning, which `test/ex_bdd/compiler_test.exs` asserts, so the stricter form cannot pass by design.
- **Behaviour layer.** `test/ex_bdd/behavior/` and the pinned Cucumber Compatibility Kit corpus sit above the unit suite
  and run under `mix test`.
- **Toolchain pins.** `.mise.toml` pins Erlang 29.2, Elixir 1.20.5-otp-29, Node 24.24.0, pnpm 12.29.0, Python 3.14.11,
  uv 0.13.15, ShellCheck 0.11.0, and shfmt 3.14.1. `mix.exs` declares the `~> 1.18` Elixir floor. The pull-request
  matrix tests exact patch pairs: Elixir 1.18.0 on OTP 26.2.5.21, 1.19.7 on OTP 28.5.0.11, 1.20.5 on OTP 28.5.0.11, and
  1.20.5 on OTP 29.2. The 1.20.5 and 29.2 pair matches `.mise.toml`.

- **Console notices.** `ExBdd.Notice` writes the skipped-scenario and retry notices with `IO.write/1`. Credo's
  `Refactor.IoPuts` reports every `IO.puts/1` call, and these notices are the library's intended user-facing output, not
  debug prints, so they go through this one module.
- **Step `{atom}` parameter.** `ExBdd.Expression` creates an atom from the step text at run time, which is the
  parameter's documented result. Step text comes from the developer's own feature files, and `String.to_existing_atom/1`
  would reject an atom that no code has defined yet. Credo's `Warning.UnsafeToAtom` does not detect the
  `{String, :to_atom, []}` parser-combinator form that the parameter uses, so the check does not see it.

## Ruleset

The `main` ruleset (GitHub id 26107648) was read back on 2026-11-27. It is active, targets the default branch
(`refs/heads/main`), and has no bypass actors. Its rules: deletion and force pushes blocked; linear history; a
pull-request rule (0 approvals, stale reviews dismissed, review threads resolved, merge, squash, rebase); and a required
`quality-gate` check (strict policy). It was applied after the owner confirmed it. C22 holds.

A second ruleset, `code-owner-review`, was read back on 2026-12-25. It is active on the default branch, requires one
approval from a code owner, dismisses stale approvals on new pushes, and blocks force pushes. It exempts only the code
owner's account, so the owner's own pull requests need no approval. The exemption follows the merging account, not the
pull-request author: agents act through the owner's account, so GitHub cannot stop an agent from merging someone else's
pull request, and an approval posted under the owner's account satisfies the gate. It was applied at the owner's
request.

[contract]:
  https://github.com/wahidyankf/ose-rules/blob/71d5bbd7952bebe67b7194c7dd63ec92140485d7/repo-governance/development/quality/checks/test-and-gate-contract.md
