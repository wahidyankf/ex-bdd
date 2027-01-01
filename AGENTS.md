# ex-bdd Contributor and Agent Guide

ex-bdd is an Elixir behaviour-driven development testing framework. It runs Gherkin and Markdown feature files as ExUnit
tests and emits the Cucumber Messages stream. See the [README](README.md) and, for the code layout,
[Architecture](docs/architecture.md#source-layout). It is one of seven `ose-projects` repositories, a navigation label
only; see [related repositories](docs/README.md#project-context).

Write clear, simple English that non-native speakers can follow, replies included. Keep comments, commit messages, and
documents brief; explain choices that are not obvious.

This repository is public. Write no private names, host names, addresses, or home paths in any file, and never commit
credentials. Use placeholders such as `<api-token>`.

## Product Rules

- Public names, options, step return values, the Messages output, and exit behaviour are a contract. A change to them
  follows [Semantic Versioning](https://semver.org/) and updates the documentation and `CHANGELOG.md` in the same
  change.
- Choose the surface that most helps the user be correct: errors name the cause and the fix, one concept keeps one name
  everywhere, and nothing fails silently.
- Keep `README.md`, `GLOSSARY.md`, `docs/`, and `CHANGELOG.md` true to the code.

## Build, Test, and Gates

mise pins Elixir, OTP, Node, and pnpm in `.mise.toml`. Node carries repository tooling only and is never part of the
library or its Hex dependencies.

```text
pnpm install --frozen-lockfile    # locked tooling and Git hooks
mix deps.get                      # Hex dependencies
mix precommit                     # format, strict Credo, unused dependencies, tests
mix validate                      # the CI and release checks
mix test:integration              # test/integration/
mix test:e2e                      # test/e2e/, a consumer project; runs on main
./rhino gate list                 # the declared surfaces and entries
./rhino gate run --surface pull-request --base <sha> --head <sha>
```

`repo-config.yml` is the one gate registry. The hooks and `pr-quality-gate.yml` dispatch it through `./rhino gate run`.
When a gate changes, keep the workflow's `--entry` selections and the README Gates table true.
[Quality Gates](QUALITY_GATES.md) records the gate and stack decisions, and the
[gate inventory](docs/reference/gate-inventory.md) lists each entry.

- `specs/behaviours/` is the canonical behaviour corpus. Read the affected files before a change.
- Work test-first: see the test fail for the stated reason, then implement.
- `mix test --cover` enforces the 99% unit coverage floor set in `mix.exs`. Never lower a floor, skip a check, or
  suppress a lint finding. Fix every failure at its cause, one that was there before included.
- Never skip a hook with `--no-verify`.

## Compute Under HIPPO

- Run builds, tests, and gates through `./hippo`, for example
  `./hippo run --class ephemeral --resource-tier standard --disk-path . -- <command>`. Pick the smallest tier that fits.
  Never bypass the guard.
- Exit `124`: a limit stopped the work; read the reason on stderr and retry later. Exit `125`: hippo itself failed; fix
  the cause it names. Exit `2`: fix the call, or report a HIPPO fault.
- Report a HIPPO or RHINO defect to its own repository. Do not work around it here.

## Safety Rules

- Never open `.env*` files (except `.env.example`), files under `secrets/` or `credentials/`, private keys anywhere, or
  `agent-context.local.yml`.
- Never connect to a production data store, even to read. Give a person the query to run instead.
- When a task needs another repository, a notes folder, or another machine, run `./rhino context list` first. Never
  commit a `*.local.yml` file. Send remote compute only to a machine that listing names.
- Never force push, reset, discard uncommitted work, or delete a branch or stash you did not create without the owner's
  approval for that one command.
- In a status update or final message, hand the user only a step that needs their own access, presence, or a new
  decision. Do every other step yourself.

## Version Control and Delivery

- Commit or push only when the owner asked for it or an approved plan step says so.
- Every change starts in a task worktree at `worktrees/<task>`, never in a sibling directory, from a fetched
  `origin/main`. Run `pnpm install --frozen-lockfile` there first, so its hooks are active.
- Commit thematically with Conventional Commits. Never use a co-author trailer.
- Open a pull request as a draft, with a body that says what changed, why, and how it was proved. Screen its text first
  with `scripts/public-safety/outbound-preflight.sh`; only exit `0` publishes.
- Before every push and merge, an independent leak review of the exact head must pass. Run it from a maintainer command
  center, never from the checkout under review. A review of an older head does not count.
- After the merge, remove the worktree and the task branch, and fast-forward `main`.

### Merge

Every merge needs all of these:

- The `quality-gate` check is green on the current head, after the pull request left draft.
- The branch is up to date with `main`, and every review conversation is resolved.
- The leak review of that head passed, and the merge is authorized.
- An agent merges only a pull request that has been ready for review for at least 30 minutes. Only the owner waives
  this, for one named pull request.
- An agent never merges another person's pull request without the owner's direct permission.
- Never merge over a failing or pending required check, or with an administrative override.

Squash, with `gh pr merge <number> --squash --match-head-commit <head>`. Before cleanup, check that the landed tree
equals the reviewed head tree.

**Pipeline outage:** a run that is missing, cancelled, or failing because the CI service itself is down is not a pass.
`quality-gate` is a required check, so check the service status, record what you saw, wait, and rerun; never bypass it.
A failure that persists across unrelated changes is a defect to fix, not an outage.

## Releases

A release needs the owner's authorization and follows the [release process](RELEASE_PROCESS.md). A released version
never moves: fix a bad release with a new one.

## Documents

Keep Markdown within 120 columns and this file within 1000 words. Keep every internal link resolving. Draw diagrams as
top-to-bottom Mermaid (`flowchart TD`) with `accTitle` and `accDescr`; use no image or inline HTML.
