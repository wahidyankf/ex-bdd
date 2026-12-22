# ExBdd for Elixir

A behavior-driven development (BDD) testing framework for Elixir that enables writing executable specifications in
natural language. ExBdd for Elixir bridges the gap between technical and non-technical stakeholders by allowing tests to
be written in plain language while being executed as code.

ExBdd for Elixir tests **43 of 49 pinned [Cucumber Compatibility Kit](https://github.com/cucumber/compatibility-kit)
samples**, with documented comparison allowances. Raw emitted streams are validated against the Messages 34.2.1 schema
and checked for reference and lifecycle integrity before normalized comparison. See the
[compatibility boundaries](docs/compatibility.md) for exclusions, deltas, and reproducible checks.

## Features

- **Auto-discovery**: Automatically finds and runs feature files and step definitions
- **Gherkin Support**: Write tests in familiar Given/When/Then format, including `Rule:` groupings with their own
  backgrounds and tags
- **Markdown Feature Files**: Write features as Markdown documents (`.feature.md`) with prose alongside the executable
  Gherkin
- **Parameter Typing**: Define step patterns with typed parameters (`{string}`, `{int}`, `{float}`, `{word}`, `{atom}`),
  optional parameters (`{int?}`), optional text (`(s)`), alternation (`a/b`), and your own custom parameter types
- **Regex Steps**: Match steps with regular expressions when a cucumber expression won't cut it
- **Data Tables**: Pass structured data to your steps
- **DocStrings**: Include multi-line text blocks in your steps, with optional media types
- **Background Steps**: Define common setup steps for all scenarios
- **Scenario Outlines**: Run the same scenario with different data using Examples tables
- **Tag Filtering**: Run subsets of scenarios using tags
- **Async Test Execution**: Run feature tests concurrently with the `@async` tag
- **Hooks**: Run-level (`before_all`/`after_all`), scenario, and step hooks with tag-based filtering and optional names
- **Pending & Skipped Steps**: Halt a scenario as pending (fails) or skipped (doesn't) from any step or before-hook
- **Retry**: Re-run flaky scenarios via `config :ex_bdd, retry: n` or `@retry-n` tags
- **Attachments**: Attach screenshots, logs, and payloads to steps with `ExBdd.attach/4`
- **Cucumber Messages**: Emit the standard NDJSON message stream for cross-tool reporting
- **Context Passing**: Share state between steps with a simple context map
- **Enhanced Error Reporting**: Detailed error messages with clickable file:line references, step execution history, and
  formatted HTML output
- **ExUnit Integration**: Seamlessly integrates with Elixir's built-in test framework

## Installation

Add `ex_bdd` to your `mix.exs` dependencies:

```elixir
def deps do
  [
    {:ex_bdd, "~> 0.1", only: [:dev, :test]}
  ]
end
```

## Quick Start

### 1. Add ExBdd to your test helper

In your `test/test_helper.exs`:

```elixir
ExUnit.start()
ExBdd.compile_features!()
```

### 2. Create a Feature File

Feature files use the Gherkin syntax and should be placed in `test/features/` with a `.feature` extension:

```gherkin
# test/features/calculator.feature
Feature: Basic Calculator

Scenario: Adding two numbers
  Given I have entered 50 into the calculator
  And I have entered 70 into the calculator
  When I press add
  Then the result should be 120 on the screen
```

Features can also be written as Markdown documents with a `.feature.md` extension
([Markdown with Gherkin](https://github.com/cucumber/gherkin/blob/main/MARKDOWN_WITH_GHERKIN.md)): headings carry the
Gherkin keywords, steps are bullet-list items, tables are indented Markdown tables, docstrings are fenced code blocks,
tags are inline code spans (`` `@wip` ``), and everything else is prose:

```markdown
# Feature: Basic Calculator

Anything that isn't Gherkin — like this paragraph — is documentation.

## Scenario: Adding two numbers

* Given I have entered 50 into the calculator
* And I have entered 70 into the calculator
* When I press add
* Then the result should be 120 on the screen
```

### 3. Create Step Definitions

Step definitions should be placed in `test/features/step_definitions/` with a `.exs` extension:

```elixir
# test/features/step_definitions/calculator_steps.exs
defmodule CalculatorSteps do
  use ExBdd.StepDefinition
  import ExUnit.Assertions

  step "I have entered {int} into the calculator", %{args: [value]} = context do
    values = Map.get(context, :values, [])
    Map.put(context, :values, values ++ [value])
  end

  step "I press add", context do
    sum = Enum.sum(context.values)
    Map.put(context, :result, sum)
  end

  step "the result should be {int} on the screen", %{args: [expected]} = context do
    assert context.result == expected
    context
  end
end
```

### 4. Run Your Tests

```bash
# Run all tests including ExBdd
mix test

# Run only ExBdd tests
mix test --only ex_bdd

# Run specific feature
mix test --only feature_basic_calculator

# Fast check while developing: compile with warnings as errors,
# verify formatting, run strict Credo, run the test suite, then
# the behaviour coverage check
mix test:quick

# Full cleanup before committing: format, strict Credo, drop unused
# lockfile entries, then the test suite
mix precommit
```

The standard target names of the test and gate contract are `test:quick`, `test:integration`, `test:e2e`, and
`test:behaviour:coverage`. This repository defines all four. `test:integration` (the `test/integration` layer, which
`mix test` excludes) runs on the pull request and `main` through `mix-test-integration`. `test:e2e` is the
consumer-project test in `test/e2e/`, run on `main` through `test-e2e`. `repo-governance/development/quality-gates.md`
records their status.

## Gates

`repo-config.yml` declares every gate. `./rhino gate list` prints where each one runs, and
`./rhino gate run --surface <surface>` runs one surface. The surface codes below are `pc` pre-commit, `cm` commit-msg,
`pp` pre-push, `pr` pull-request, and `main`. The `js-lint` command is
`pnpm exec oxlint -c .oxlintrc.json --deny-warnings --type-aware .`. The `js-toolchain-tests` command is
`node --test scripts/check-js-toolchain.test.mjs`.

| Gate id                   | Surface  | Command                                         | What it checks              |
| ------------------------- | -------- | ----------------------------------------------- | --------------------------- |
| `format-staged`           | pc, pr   | `bash scripts/format-staged.sh <staged.paths>`  | Formats changed files       |
| `tracked-paths`           | pc, pr   | `bash scripts/check-tracked-paths.sh`           | Forbidden paths in index    |
| `commit-message`          | cm, pr   | `bash scripts/check-commit-message.sh`          | Commit message format       |
| `public-safety`           | pr, main | `bash scripts/public-safety/check.sh`           | Leak screen of the tree     |
| `public-safety-message`   | pr       | `bash scripts/public-safety/check.sh`           | Leak screen of message      |
| `public-safety-range`     | pp, pr   | `bash scripts/public-safety/check.sh`           | Leak screen of commit range |
| `format-check`            | pr, main | `pnpm exec oxfmt --check .`                     | oxfmt formatting            |
| `js-lint`                 | pr, main | See command above                               | Typed lint                  |
| `js-typecheck`            | pr, main | `pnpm exec tsc -p tsconfig.json`                | Type checks                 |
| `js-toolchain-tests`      | pr, main | See command above                               | Toolchain tests             |
| `ci-node-npm-tests`       | pr       | `python3 -I -B scripts/test-ci-node-npm.py`     | npm retirement tests        |
| `format-staged-tests`     | pr, main | `bash scripts/format-staged.test.sh`            | Staged formatter tests      |
| `js-audit`                | pr, main | `pnpm audit --audit-level=low`                  | Dependency audit            |
| `js-toolchain`            | pr, main | `node scripts/check-js-toolchain.mjs`           | Toolchain policy            |
| `markdown-line-length`    | pr, main | `bash scripts/check-markdown-line-length.sh`    | Markdown lines at most 120  |
| `mix-format`              | pr, main | `mix format --check-formatted`                  | Elixir formatting           |
| `mix-credo`               | pr, main | `mix credo --strict`                            | Credo strict lint           |
| `mix-compile`             | pr, main | `mix compile --warnings-as-errors`              | Compile, warnings fatal     |
| `mix-test`                | pr, main | `mix test --cover --exclude integration`        | Unit suite, 99% floor       |
| `mix-test-integration`    | pr, main | `mix test:integration`                          | Integration suite           |
| `behaviour-coverage`      | pr, main | `./rhino behaviour coverage validate`           | Behaviour coverage check    |
| `test-e2e`                | main     | `mix test:e2e`                                  | Consumer-project test       |
| `repo-config`             | pr, main | `./rhino repo-config validate`                  | repo-config.yml schema      |
| `gate-registry`           | pr, main | `./rhino gate validate`                         | Gate registry validity      |
| `gate-wiring`             | pr       | `./rhino gate wiring validate`                  | Hook and workflow wiring    |
| `artifact-metadata`       | pr, main | `./rhino metadata validate`                     | Governance frontmatter      |
| `word-budget`             | pr, main | `./rhino governance word-budget validate`       | Word budget per file        |
| `internal-links`          | pr, main | `./rhino md internal-link validate`             | Internal Markdown links     |
| `mermaid`                 | pr, main | `./rhino md mermaid validate`                   | Mermaid diagram blocks      |
| `md-naming`               | pr, main | `./rhino md naming validate`                    | Markdown file names         |
| `directory-map`           | pr, main | `./rhino governance directory-map validate`     | Directory indexes           |
| `quality-gates`           | pr, main | `./rhino governance quality-gates validate`     | Rule statuses C1 to C24     |
| `harness-adapters`        | pr, main | `bash -c` chain, see note                       | Adapters and hook tests     |
| `hex-package`             | pr, main | `bash scripts/check-package.sh`                 | Hex package builds          |
| `public-safety-tests`     | pr, main | `bash scripts/public-safety/tests/run.sh`       | Leak scanner regression     |
| `agent-hippo-guard-test`  | pr, main | `bash scripts/agent-hippo-guard.test.sh`        | HIPPO guard tests           |
| `tracked-paths-tests`     | pr       | `bash scripts/check-tracked-paths.test.sh`      | Forbidden-path guard tests  |
| `local-adapters-tests`    | pr       | `bash scripts/generate-local-adapters.test.sh`  | Adapter generation hooks    |
| `pi-agent-policy-tests`   | pr       | `bash scripts/pi-agent-policy.test.sh`          | Pi policy extension         |
| `remote-dispatch-refusal` | pr       | `bash scripts/check-remote-dispatch-refusal.sh` | Dispatch refusal rule       |
| `remote-dispatch-tests`   | pr       | the `.test.sh` of the check above               | Dispatch check tests        |

- Scope: every entry runs at global scope, because the repository is one Elixir project.
- Test levels: `mix-test` runs every test not tagged `integration` or `e2e` and fails below the 99% unit floor.
  `test:integration` runs through `mix-test-integration` on the pull request and `main` (a corpus scenario tagged
  `@integration` runs only there). `test:e2e` runs through `test-e2e` on `main` only.
- Coverage exclusion: non-production code such as tests, fixtures, and test-support doubles. In this repository that is
  the modules under `test/support/`, listed by namespace in `mix.exs`; no `lib/` module is excluded.
- Exempt layers: none declared. Network denial is not feasible on the development host (the `unshare -rn true` probe is
  refused), so the EX9100 ban still applies. `hex-package` needs network access to resolve Hex dependencies.
- `harness-adapters` runs `./rhino harness adapters validate`, then `.commandcode/hooks/agent-policy-selector.test.sh`,
  `.muse/hooks/run-policy-hook.test.sh`, and `.commandcode/hooks/git-fixture-isolation.test.sh`.

## File Structure

By default, ExBdd expects the following structure:

```
test/
  features/
    authentication.feature
    shopping.feature
    step_definitions/
      authentication_steps.exs
      shopping_steps.exs
      common_steps.exs
```

You can customize paths in `config/test.exs`:

```elixir
config :ex_bdd,
  features: ["test/features/**/*.feature"],
  steps: ["test/features/step_definitions/**/*.exs"]
```

## Working with Data Tables

In your feature file:

```gherkin
Given I have the following items in my cart:
  | Product Name    | Quantity | Price  |
  | Smartphone      | 1        | 699.99 |
  | Protection Plan | 1        | 79.99  |
```

In your step definitions:

```elixir
step "I have the following items in my cart:", context do
  # Access the datatable
  datatable = context.datatable

  # Access headers
  headers = datatable.headers  # ["Product Name", "Quantity", "Price"]

  # Access rows as maps
  items = datatable.maps
  # [
  #   %{"Product Name" => "Smartphone", "Quantity" => "1", "Price" => "699.99"},
  #   %{"Product Name" => "Protection Plan", "Quantity" => "1", "Price" => "79.99"}
  # ]

  # Process the items
  Map.put(context, :cart_items, items)
end
```

## Async Test Execution

By default, ExBdd tests run synchronously. To enable concurrent execution for features that don't share state, add the
`@async` tag:

```gherkin
@async
Feature: Independent Feature

Scenario: Concurrent scenario
  Given some precondition
  When something happens
  Then expect a result
```

Features marked with `@async` will run concurrently with other async tests, improving test suite performance. Only use
this tag for features that:

- Don't share state with other tests
- Don't rely on test execution order
- Are truly independent

Note: Database tests can safely run async when using Ecto's SQL sandbox in shared mode.

## Hooks

ExBdd supports hooks that run before and after scenarios (plus run-level `before_all`/`after_all` and per-step hooks —
see the [Hooks guide](https://hexdocs.pm/ex_bdd/hooks.html)). Before-scenario hooks run inside the test process,
**before** background steps:

```elixir
# test/features/support/database_hooks.exs
defmodule DatabaseHooks do
  use ExBdd.Hooks

  # Global hook - runs for all scenarios
  before_scenario context do
    {:ok, Map.put(context, :started_at, DateTime.utc_now())}
  end

  # Tagged hook - runs for @database features/scenarios
  before_scenario "@database", context do
    :ok = Ecto.Adapters.SQL.Sandbox.checkout(MyApp.Repo)

    if context.async do
      Ecto.Adapters.SQL.Sandbox.mode(MyApp.Repo, {:shared, self()})
    end

    {:ok, Map.put(context, :database_ready, true)}
  end

  after_scenario "@database", _context do
    :ok
  end
end
```

Hooks match against the combined tags from both the feature and the scenario:

```gherkin
@database
Feature: User Management
  Background:
    Given a user exists  # @database hook already ran, DB is ready

  Scenario: User logs in
    When the user logs in

  @admin
  Scenario: Admin manages users
    # Both @database and @admin hooks run for this scenario
    When the admin views all users
```

Execution order:

1. All matching before hooks run (global + feature tags + scenario tags), in definition order
2. Background steps execute
3. Scenario steps execute
4. After hooks run in reverse definition order — in the test process, on pass and on fail

## Documentation

For comprehensive documentation and guides, please visit [HexDocs](https://hexdocs.pm/ex_bdd).

- [Getting Started](https://hexdocs.pm/ex_bdd/getting-started.html)
- [Feature Files](https://hexdocs.pm/ex_bdd/feature-files.html)
- [Step Definitions](https://hexdocs.pm/ex_bdd/step-definitions.html)
- [Hooks](https://hexdocs.pm/ex_bdd/hooks.html) - Run-level, scenario, and step hooks
- [Attachments](https://hexdocs.pm/ex_bdd/attachments.html)
- [Error Handling](https://hexdocs.pm/ex_bdd/error-handling.html)
- [Best Practices](https://hexdocs.pm/ex_bdd/best-practices.html)
- [Architecture](https://hexdocs.pm/ex_bdd/architecture.html)

## Related repositories

ExBdd for Elixir is one of eight **`ose-projects`** repositories, with `hippo`, `ose-public`, `rhino`, `beaver-nest`,
`ose-rules`, `py-typekit`, and [`ose-private`](https://github.com/wahidyankf/ose-private) (Private), and remains usable
on its own. The label is navigation only, not product coupling: each is versioned and released on its own. See
[project context](docs/README.md#project-context) for each one's link and relationship.

## License

ExBdd for Elixir is licensed under the MIT License. See [LICENSE](LICENSE) for the full license text.

## Contributing

External contributions are currently closed while the engineering patterns stabilize. Forks remain welcome under the MIT
license.

### Working in a checkout

Coding-agent adapters are generated on your machine and ignored by Git. The `pnpm install --frozen-lockfile` step, the
Git hooks, and several harnesses' session starts run `./rhino harness adapters generate --local`; run
`./rhino harness adapters generate` yourself after cloning without `pnpm install`, or when you see their warning. The
first pull past the change that untracked them deletes the old copies, so generate again. A `git pull --rebase` with
local commits runs no post-merge hook.

Two ignored files customize one machine. Copy `repo-config.local.example.yml` to `repo-config.local.yml` to choose your
own models, or `agent-context.local.example.yml` to `agent-context.local.yml` to say where your other projects and
machines are, and check it with `./rhino context list`. Neither is ever committed. Contribution rules, governance, and
the agent setup are in `AGENTS.md`.
