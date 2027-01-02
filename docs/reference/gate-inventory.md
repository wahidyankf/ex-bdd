# Gate inventory

`repo-config.yml` is the one gate registry. Each entry runs on the surfaces its `run-on` names. Run one entry alone with
the pull-request range:

```text
./rhino gate run --surface pull-request --entry <id> --base <sha> --head <sha>
```

Surfaces: `pre-commit`, `commit-msg`, and `pre-push` run in the local hooks; `pull-request` and `main` run in CI. The
`main` surface runs after a push to `main`. Sobelow is not applicable: this repository ships no web application.

## Entries

- **`format-staged`** (pre-commit, pull-request; CI job elixir-entries). Scope: staged files locally (applied to the
  index); the pull-request range in CI (verified clean). Test location: scripts/format-staged.test.mjs and
  scripts/lib/format-staged.test.mjs.
- **`tracked-paths`** (pre-commit, pull-request; CI job documents). Scope: every tracked path in the Git index. Test
  location: scripts/check-tracked-paths.test.mjs and scripts/lib/tracked-paths.test.mjs.
- **`commit-message`** (commit-msg, pull-request; CI job public-safety). Scope: the commit message from the hook file,
  or each commit in the pull-request range. Test location: none in the repository; the commitlint rules are in
  package.json.
- **`public-safety`** (pull-request, main; CI job public-safety; main job main-surface). Scope: the tracked tree. Test
  location: scripts/lib/public-safety-check.test.mjs and scripts/check-public-safety.test.mjs.
- **`public-safety-message`** (pull-request; CI job public-safety). Scope: the commit message. Test location:
  scripts/lib/public-safety-check.test.mjs and scripts/check-public-safety.test.mjs.
- **`public-safety-range`** (pre-push, pull-request; CI job public-safety). Scope: the commits pushed, or the
  pull-request range. Test location: scripts/lib/public-safety-history.test.mjs and
  scripts/lib/public-safety-check.test.mjs.
- **`format-check`** (pull-request, main; CI job documents; main job main-surface). Scope: every file oxfmt reads in the
  tree. Test location: none in the repository; the rules are in .oxfmtrc.json.
- **`js-lint`** (pull-request, main; CI job documents; main job main-surface). Scope: the whole tree, with type-aware
  oxlint rules. Test location: none in the repository; the rules are in .oxlintrc.json.
- **`js-typecheck`** (pull-request, main; CI job documents; main job main-surface). Scope: the TypeScript project in
  tsconfig.json. Test location: none in the repository; the project is tsconfig.json.
- **`js-toolchain-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the toolchain checker's
  own tests. Test location: scripts/check-js-toolchain.test.mjs.
- **`ci-node-npm-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the npm retirement
  script's own tests. Test location: scripts/retire-ci-node-npm.test.mjs.
- **`format-staged-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the staged formatter's
  regression cases. Test location: scripts/format-staged.test.mjs.
- **`js-audit`** (pull-request, main; CI job documents; main job main-surface). Scope: locked Node dependencies, against
  npm advisories. Test location: none in the repository; pnpm audit reads the npm advisories. Live check: see below.
- **`js-toolchain`** (pull-request, main; CI job documents; main job main-surface). Scope: tracked workflow, hook, and
  toolchain files. Test location: scripts/check-js-toolchain.test.mjs.
- **`markdown-line-length`** (pull-request, main; CI job documents; main job main-surface). Scope: every Markdown line
  in the tree, at most 120 columns. Test location: scripts/lib/markdown-line-length.test.mjs and
  scripts/check-markdown-line-length.test.mjs; the rule is set in .markdownlint-cli2.jsonc.
- **`mix-format`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: Elixir sources the
  formatter reads. Test location: none in the repository; the inputs are in .formatter.exs.
- **`mix-credo`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: Elixir sources, strict
  Credo. Test location: none in the repository; the rules are in .credo.exs.
- **`mix-compile`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: the Elixir project,
  warnings fatal. Test location: none in the repository; the compiler checks the sources.
- **`mix-docs`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: the public docs in the dev
  environment, warnings fatal. Test location: none in the repository; ExDoc reads the public modules and docs/ guides.
- **`mix-test`** (pull-request, main; CI job mix-test; main job main-surface). Scope: unit tests: every test not tagged
  integration, at the 99% floor. Test location: test/ex_bdd/ and test/features/.
- **`mix-test-integration`** (pull-request, main; CI job mix-test-integration; main job main-surface). Scope: tests
  tagged integration. Test location: test/integration/.
- **`behaviour-coverage`** (pull-request, main; CI job documents; main job main-surface). Scope: the specs/behaviours
  corpus and its bindings. Test location: specs/behaviours/ with test/ex_bdd/behavior/.
- **`exemption-proofs`** (pull-request, main; CI job documents; main job main-surface). Scope: every tracked feature
  file under specs/, the test each exemption names, and specs/e2e-exemption-reasons.tsv. Test location:
  scripts/lib/exemption-proofs.test.mjs and scripts/check-exemption-proofs.test.mjs.
- **`exemption-proofs-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the exemption-proof
  check's own tests. Test location: scripts/lib/exemption-proofs.test.mjs.
- **`repo-config`** (pull-request, main; CI job documents; main job main-surface). Scope: repo-config.yml against its
  schema. Test location: repo-config.yml, checked by the rhino schema.
- **`gate-registry`** (pull-request, main; CI job documents; main job main-surface). Scope: the registry's surface
  membership. Test location: repo-config.yml, checked by the rhino schema.
- **`gate-wiring`** (pull-request; CI job documents). Scope: hook and workflow files against the registry. Test
  location: the .husky/ hooks and the .github/workflows/ jobs.
- **`word-budget`** (pull-request, main; CI job documents; main job main-surface). Scope: governed root instruction
  files. Test location: the rhino governance checks; the budget is in repo-config.yml.
- **`internal-links`** (pull-request, main; CI job documents; main job main-surface). Scope: local Markdown links. Test
  location: the rhino Markdown checks; the policy is in repo-config.yml.
- **`mermaid`** (pull-request, main; CI job documents; main job main-surface). Scope: Mermaid diagram blocks. Test
  location: the rhino Markdown checks; the policy is in repo-config.yml.
- **`md-naming`** (pull-request, main; CI job documents; main job main-surface). Scope: Markdown file names. Test
  location: the rhino Markdown checks; the policy is in repo-config.yml.
- **`directory-map`** (pull-request, main; CI job documents; main job main-surface). Scope: the docs/ tree and its
  README indexes. Test location: the rhino governance checks; the policy is in repo-config.yml.
- **`hex-package`** (pull-request, main; CI job hex-package; main job main-surface). Scope: the built Hex tarball, its
  declared files, and the relative links of its docs/ pages. Test location: scripts/lib/hex-package.test.mjs checks each
  finding with a stub Mix, and scripts/check-package.test.mjs checks the lock and an outside link with the real one; the
  package list is in mix.exs.
- **`public-safety-tests`** (pull-request, main; CI job public-safety; main job main-surface). Scope: the public-safety
  scanner's regression cases. Test location: scripts/lib/public-safety-*.test.mjs, scripts/outbound-preflight.test.mjs,
  and scripts/check-public-safety.test.mjs.
- **`tracked-paths-tests`** (pull-request; CI job documents). Scope: the tracked-path guard's regression cases. Test
  location: scripts/check-tracked-paths.test.mjs.
- **`dialyzer`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: the shipped Elixir code,
  through Dialyzer in the dev environment. Test location: none in the repository; the options are in mix.exs.
- **`hex-audit`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: locked Hex dependencies,
  against Hex advisories. Test location: none in the repository; the Mix task reads the Hex advisories. Live check: see
  below.
- **`deps-audit`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: locked Hex dependencies,
  against the Elixir advisory database. Test location: none in the repository; the mix_audit task reads its advisory
  database. Live check: see below.
- **`deps-unused`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: mix.lock entries that no
  dependency uses. Test location: none in the repository; the Mix task reads mix.lock.
- **`check-package-tests`** (pull-request, main; CI job elixir-entries; main job main-surface). Scope: the Hex package
  check's lock-drift and outside-link regressions. Test location: scripts/check-package.test.mjs.
- **`release-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the release script, in
  temporary Git repositories. Test location: scripts/release.test.mjs and scripts/lib/release.test.mjs.
- **`shellcheck`** (pull-request, main; CI job documents; main job main-surface). Scope: every tracked shell file, with
  every ShellCheck check enabled. Test location: scripts/lib/shell-lint.test.mjs and scripts/check-shellcheck.test.mjs.
- **`shfmt`** (pull-request, main; CI job documents; main job main-surface). Scope: every tracked shell file, against
  shfmt's formatting. Test location: scripts/lib/shell-lint.test.mjs and scripts/check-shfmt.test.mjs.
- **`shell-lint-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the shell lint's own
  tests. Test location: scripts/lib/shell-lint.test.mjs.
- **`wrapper-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the pinned HIPPO and RHINO
  wrappers when stat or a digest tool fails, against a temporary cache and fake tools. Test location:
  scripts/check-wrappers.test.mjs.
- **`script-coverage`** (pull-request, main; CI job documents; main job main-surface). Scope: every tracked production
  script under scripts/, at 99% of its lines, branches, and functions, a script no test loads included. It runs every
  script test except the Hex package regression and the Semgrep rule tests, which have their own gates. Test location:
  scripts/lib/script-coverage.test.mjs and scripts/check-script-coverage.test.mjs.
- **`semgrep`** (pull-request, main; CI job documents; main job main-surface). Scope: the whole tree, against the local
  Semgrep rules. Test location: scripts/semgrep/rules.test.mjs runs the rules against their fixtures.
- **`semgrep-tests`** (pull-request, main; CI job documents; main job main-surface). Scope: the local Semgrep rules,
  against their fixtures. Test location: scripts/semgrep/rules.test.mjs.
- **`pip-audit`** (pull-request, main; CI job documents; main job main-surface). Scope: the locked Python tooling,
  against advisories. Test location: none in the repository; pip-audit reads the advisory database. Live check: see
  below.
- **`md-frontmatter`** (pull-request, main; CI job documents; main job main-surface). Scope: every Markdown file that
  has front matter. A file without front matter passes. The policy requires no fields and forbids `updated` and
  `created`. Test location: the rhino Markdown checks; the policy is in repo-config.yml.
- **`md-heading-hierarchy`** (pull-request, main; CI job documents; main job main-surface). Scope: heading structure of
  every Markdown file. Test location: the rhino Markdown checks; the policy is in repo-config.yml.
- **`readme-index`** (pull-request, main; CI job documents; main job main-surface). Scope: direct children of docs/,
  scripts/, and specs/. Test location: the rhino Markdown checks; the policy is in repo-config.yml.

## Commands

Each command runs from the repository root. The `./rhino` entries call the pinned RHINO wrapper.

```text
format-staged: node scripts/format-staged.mjs <staged paths>
tracked-paths: node scripts/check-tracked-paths.mjs
commit-message: bash scripts/check-commit-message.sh
public-safety: node scripts/check-public-safety.mjs
public-safety-message: node scripts/check-public-safety.mjs
public-safety-range: node scripts/check-public-safety.mjs
format-check: pnpm exec oxfmt --check .
js-lint: pnpm exec oxlint -c .oxlintrc.json --deny-warnings --type-aware .
js-typecheck: pnpm exec tsc -p tsconfig.json
js-toolchain-tests: node --test scripts/check-js-toolchain.test.mjs
ci-node-npm-tests: sh -c 'umask 022; node --test scripts/retire-ci-node-npm.test.mjs'
format-staged-tests: node --test scripts/format-staged.test.mjs
js-audit: pnpm audit --audit-level=low
js-toolchain: node scripts/check-js-toolchain.mjs
markdown-line-length: node scripts/check-markdown-line-length.mjs
mix-format: mix format --check-formatted
mix-credo: mix credo --strict
mix-compile: mix compile --warnings-as-errors
mix-docs: env MIX_ENV=dev mix docs --warnings-as-errors
mix-test: mix test --cover --exclude integration
mix-test-integration: mix test:integration
behaviour-coverage: ./rhino behaviour coverage validate
exemption-proofs: node scripts/check-exemption-proofs.mjs
exemption-proofs-tests: node --test scripts/lib/exemption-proofs.test.mjs
repo-config: ./rhino repo-config validate
gate-registry: ./rhino gate validate
gate-wiring: ./rhino gate wiring validate
word-budget: ./rhino governance word-budget validate
internal-links: ./rhino md internal-link validate
mermaid: ./rhino md mermaid validate
md-naming: ./rhino md naming validate
directory-map: ./rhino governance directory-map validate
hex-package: node scripts/check-package.mjs
public-safety-tests: node --test scripts/lib/public-safety-*.test.mjs scripts/outbound-preflight.test.mjs \
  scripts/check-public-safety.test.mjs
tracked-paths-tests: node --test scripts/check-tracked-paths.test.mjs
dialyzer: mix dialyzer
hex-audit: mix hex.audit
deps-audit: mix deps.audit
deps-unused: mix deps.unlock --check-unused
check-package-tests: node --test scripts/check-package.test.mjs
release-tests: node --test scripts/release.test.mjs
shellcheck: node scripts/check-shellcheck.mjs
shfmt: node scripts/check-shfmt.mjs
shell-lint-tests: node --test scripts/lib/shell-lint.test.mjs
wrapper-tests: node --test scripts/check-wrappers.test.mjs
script-coverage: node scripts/check-script-coverage.mjs
semgrep: uv run --locked semgrep scan --config scripts/semgrep/rules --error --metrics=off --disable-version-check \
  --disable-nosem .
semgrep-tests: node --test scripts/semgrep/rules.test.mjs
pip-audit: uv run --locked bash scripts/check-pip-audit.sh
md-frontmatter: ./rhino md frontmatter validate
md-heading-hierarchy: ./rhino md heading-hierarchy validate
readme-index: ./rhino md readme-index validate
```

## Live and network checks

Each check below reads data from outside the repository. Each row names its owner, scope, and failure handling. The
owner is the repository maintainer in every case. A network outage is not a pass: rerun the check when the service
returns, as `AGENTS.md` requires.

- **`check_cck.exs`** (elixir-entries job, outside the registry). Owner: the repository maintainer. Scope: the pinned
  Compatibility Kit fixture revision, looked up on GitHub. Failure: the job fails and names the revision; a drift check
  against `main` is a separate maintenance run.
- **`hex-audit`** (`mix hex.audit`). Owner: the repository maintainer. Scope: locked Hex dependencies, against Hex
  advisories. Failure: the entry fails on a retired or vulnerable package; fix it by upgrading or pinning, or add a
  dated record to [security waivers](security-waivers.md) with the owner's approval.
- **`deps-audit`** (`mix deps.audit`). Owner: the repository maintainer. Scope: locked Hex dependencies, against the
  Elixir advisory database that mix_audit fetches. Failure: as for `hex-audit`.
- **`js-audit`** (`pnpm audit --audit-level=low`). Owner: the repository maintainer. Scope: locked Node dependencies,
  against npm advisories. Failure: as for `hex-audit`; the `overrides` in pnpm-workspace.yaml pin the transitive
  packages that carry an advisory.
- **`pip-audit`** (`uv run --locked bash scripts/check-pip-audit.sh`). Owner: the repository maintainer. Scope: the
  locked Python tooling, exported with its hashes, against advisories. Failure: as for `hex-audit`; the uv overrides are
  listed in [security waivers](security-waivers.md).
- **`hex-package`** (`node scripts/check-package.mjs`). Owner: the repository maintainer. Scope: the locked Hex
  dependencies, resolved from the Hex registry before the package is built. Failure: the entry fails, also when the
  registry cannot be reached; rerun it when the registry returns, or fix the lock or the package list it names.

## Not applicable

- **Sobelow.** It audits Phoenix and Plug web applications. This repository is a library with no web application, so no
  Sobelow gate is declared.
