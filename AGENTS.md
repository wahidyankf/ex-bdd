# ex-bdd

ex-bdd is an Elixir behaviour-driven development testing framework that runs Gherkin and Markdown feature files as
ExUnit tests and emits the Cucumber Messages stream. See [README.md](README.md). It is one of eight `ose-projects`
repositories, a navigation label only; see [related repositories](docs/README.md#project-context).

For English writing, including replies, use clear, simple, and natural English that is easy for non-native speakers to
understand. Follow [Writing Style](repo-governance/conventions/writing-style.md).

## Library

The code layout is in [Architecture](docs/architecture.md#source-layout).

## Production Data

An agent never directly connects to, queries, inspects, or changes a production data store; it hands the human the query
to run, per [Production Data Access](repo-governance/conventions/security/production-data-access.md).

## Gates

```text
./rhino gate list                                                  # the declared surfaces and entries
./rhino gate run --surface pull-request --base <sha> --head <sha>  # the landing gate before a pull request
```

`repo-config.yml` is the one gate registry. The husky hooks, the hosted `pr-quality-gate.yml` workflow, and the
aggregate command dispatch it through `./rhino gate run --surface <surface>`, so a gate added there reaches every
surface it declares. Under the
[Test and Gate Contract](repo-governance/development/quality/checks/test-and-gate-contract.md), `pre-commit` formats
staged files and refuses protected or machine-local paths, `pre-push` runs only the leak scan, and `pull-request` holds
every other check. The registry follows that placement, except that the main surface, run after each push to `main`,
repeats most pull-request checks and also runs the consumer-project test (`test:e2e`). C6 stays open in
[Quality Gates](repo-governance/development/quality-gates.md), which records the status of each rule.

`./rhino` installs the RHINO release `rhino.lock` pins and verifies it before running; exit `125` is the wrapper
refusing. This repository pins RHINO and HIPPO: no FERRET. `./hippo` guards local runs under the shared reservation.

## Testing

Work test-first under [Test-Driven Development](repo-governance/development/quality/testing/test-driven-development.md).
The suite runs unit, behaviour (`test/ex_bdd/behavior/`), and pinned Compatibility Kit corpus layers through `mix test`.
Integration tests in `test/integration/` run through `mix test:integration`. `mix test:e2e` runs the consumer-project
test in `test/e2e/`. Dialyzer stays deferred, per the
[repository adapter](repo-governance/development/quality/stacks/repository-adapter.md). `mix test --cover` enforces the
99% unit coverage floor set in `mix.exs`.

## Tooling

mise pins Elixir and OTP (`.mise.toml`); `mix deps.get` installs the Hex dependencies. `mix precommit` runs format,
credo, and tests before committing. Node carries repository tooling only — oxlint, oxfmt, TypeScript, markdownlint-cli2,
commitlint, and husky, as `devDependencies` of a private `package.json` — and is never part of the library or its Hex
dependencies. mise pins Node.js and pnpm in `.mise.toml`; `pnpm install --frozen-lockfile` installs it and the hooks.

## Delivery

Every change starts in a task worktree at `worktrees/<task>`, never a sibling directory, and lands through a pull
request merged by squash under [Pull Request Merge](repo-governance/development/workflow/pull-request-merge.md), once
the `quality-gate` check passes on its head. The [PR Leak Review](repo-governance/workflows/quality/pr-leak-review.md)
harness refuses any push or merge without a fresh `leak-reviewer` pass on that head. Everything pushed is public, so
commits, branch names, and pull-request text pass the `scripts/public-safety/` screen first. After the merge,
[Dev Artifact Clean-Up](repo-governance/workflows/maintenance/dev-artifact-clean-up.md) removes the worktree and task
branch and fast-forwards `main`. Never use a co-author trailer in a commit message.

## Documents

- Every Markdown line is at most 120 columns, and every conceptual diagram is a Mermaid block carrying an accessible
  title and description, per [Markdown Line Length](repo-governance/conventions/markdown-line-length.md) and
  [Markdown Visualizations](repo-governance/conventions/markdown-visualizations.md): no image or inline HTML.
- `AGENTS.md`, `CLAUDE.md`, and each `repo-governance/**/*.md` and `.agents/**/*.md` file hold 1000 words at most.
- Governed documents declare `description` and `when_to_use` front matter, per
  [Artifact Metadata](repo-governance/conventions/structure/artifact-metadata.md).
- Before any rule edit, follow [Rules Propagation](repo-governance/workflows/quality/rules-propagation.md). A later
  catalog change is taken only through [Adopt Artifact](repo-governance/workflows/adoption/adopt-artifact.md).

## Machine-Local Files

- When a task needs another repository, a notes folder, or another machine, run `./rhino context list` first and never
  open or commit `agent-context.local.yml`, per
  [Local Agent Context](repo-governance/conventions/structure/local-agent-context.md).
- A person's models and efforts go in the ignored `repo-config.local.yml`, per
  [Local Configuration](repo-governance/conventions/structure/local-configuration.md).
- Remote compute goes only to machines that listing names, per
  [Remote Dispatch](repo-governance/development/workflow/resource-aware-development/004-remote-dispatch.md).
- Hooks generate agent adapters after a merge, a branch change, an install, and a session start; a rebase with local
  commits skips the merge hook, per
  [Adapter Generation Hooks](repo-governance/development/agents/harness-adapters/004-adapter-generation-hooks.md).
- Start Pi at the repository root and trust the project, or its [policy guard](.pi/README.md) does not load.

## Governance and Agents

| Path               | Holds                                                                          |
| ------------------ | ------------------------------------------------------------------------------ |
| `repo-governance/` | principles, conventions, development standards, and workflows from `ose-rules` |
| `agents/`          | canonical agent definitions                                                    |
| `.agents/skills/`  | canonical skills, one directory each with a `SKILL.md`                         |

`./rhino harness adapters generate` renders the declared harness adapters from `agents/`, `.agents/skills/`, and
`repo-config.yml`; never hand-edit them. Agent adapters are generated on each machine and ignored by Git, so run it
after cloning and after the first pull past this rule; skill adapters and `CLAUDE.md` stay tracked. Dispatch every
create, modify, update, or delete of code or declarative configuration to the fitting `swe-*` agent, except a harness
without subagents or a tool repin, per [SWE Delegation](repo-governance/development/agents/swe-delegation.md).
`pr-review-*` agents run the PR Review gate; plan and docs agents run their workflows.

In any status update, final message, request, or list to the user, hand over only a step that needs the user's own
access, presence, or a new decision. The agent carries out every other step itself, including one the user already
decided or approved.

Reason: a listed step the agent could do, or one the user already decided, wastes the user's time and misstates what
blocks the work.
