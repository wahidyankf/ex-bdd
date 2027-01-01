defmodule ExBdd.MixProject do
  use Mix.Project

  @version "0.1.0"
  @description "ExBdd for Elixir: BDD testing framework with Gherkin syntax"

  @spec project() :: keyword()
  def project do
    [
      app: :ex_bdd,
      version: @version,
      elixir: "~> 1.18",
      elixirc_paths: elixirc_paths(Mix.env()),
      start_permanent: Mix.env() == :prod,
      deps: deps(),
      aliases: aliases(),
      description: @description,
      package: package(),
      docs: docs(),
      dialyzer: dialyzer(),
      name: "ExBdd",
      # Ignore ExBdd feature files (not *_test.exs pattern)
      test_ignore_filters: [
        ~r/features\/step_definitions/,
        ~r/features\/support/
      ],
      # Unit coverage floor (99%, meaningful-coverage). The only exclusion is the test-support category:
      # harness modules under test/support/ are test code, not shipped behaviour. No lib/ module is excluded.
      test_coverage: [
        summary: [threshold: 99],
        ignore_modules: [
          ~r/^ExBdd\.(BehaviorCase|CckApproval|CckFixtures|CckSchema|CckStream|CorpusFixtures|OnDiskRun|ReloadableHooks)(\.|$)/
        ]
      ]
    ]
  end

  @spec cli() :: keyword()
  def cli do
    [
      preferred_envs: [
        "test.watch": :test,
        precommit: :test,
        "test:quick": :test,
        "test:unit": :test,
        "test:integration": :test,
        "test:e2e": :test,
        validate: :test
      ]
    ]
  end

  # Run "mix help compile.app" to learn about applications.
  @spec application() :: keyword()
  def application do
    [
      extra_applications: [:logger]
    ]
  end

  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_env), do: ["lib"]

  # Run "mix help deps" to learn about dependencies. Development and test dependencies are pinned exactly; the lock file
  # records the same versions, so an update is always a deliberate edit here. The two runtime dependencies are ranges,
  # a recorded exception (see docs/reference/stack.md#elixir), so a consumer can resolve a compatible version.
  @spec deps() :: [tuple()]
  defp deps do
    [
      {:nimble_parsec, "~> 1.4"},
      {:igniter, "~> 0.8.3", optional: true},
      {:ex_doc, "== 0.40.4", only: :dev, runtime: false},
      {:credo, "== 1.7.19", only: [:dev, :test], runtime: false},
      {:mix_test_watch, "== 1.4.0", only: [:dev, :test], runtime: false},
      {:dialyxir, "== 1.4.9", only: [:dev, :test], runtime: false},
      {:mix_audit, "== 2.1.5", only: [:dev, :test], runtime: false},
      # Pinned here so the resolver cannot choose 2.14.0, which is younger than the seven-day release age floor.
      {:yaml_elixir, "== 2.13.1", only: [:dev, :test], runtime: false}
    ]
  end

  # No source_url or repository link yet: this fork is independent of
  # upstream huddlz-hq/cucumber and has no published remote. Add them when
  # the fork gains canonical coordinates; never point them back at upstream.
  @spec package() :: keyword()
  defp package do
    [
      maintainers: ["Micah Woods"],
      licenses: ["MIT"],
      links: %{},
      files: ~w(lib .formatter.exs mix.exs README.md LICENSE CHANGELOG.md docs)
    ]
  end

  @spec docs() :: keyword()
  defp docs do
    [
      main: "getting-started",
      extras: [
        "docs/getting-started.md",
        "docs/feature-files.md",
        "docs/step-definitions.md",
        "docs/hooks.md",
        "docs/attachments.md",
        "docs/error-handling.md",
        "docs/best-practices.md",
        "docs/architecture.md",
        "docs/compatibility.md"
      ],
      groups_for_extras: [
        Guides: Path.wildcard("docs/*.md")
      ]
    ]
  end

  # Dialyzer runs on the shipped code. Its PLT lives under _build/, which Git ignores, and no ignore file exists.
  @spec dialyzer() :: keyword()
  defp dialyzer do
    [
      plt_local_path: "_build/dialyzer",
      plt_core_path: "_build/dialyzer",
      plt_add_apps: [:mix, :ex_unit],
      flags: [:error_handling, :unmatched_returns, :extra_return, :missing_return]
    ]
  end

  @spec aliases() :: keyword()
  defp aliases do
    [
      precommit: [
        "compile --warnings-as-errors",
        "format",
        "credo --strict",
        "deps.unlock --unused",
        "test --cover --exclude integration"
      ],
      "test:quick": [
        "typecheck",
        "lint",
        "test:unit",
        "test:behaviour:coverage"
      ],
      typecheck: [
        "compile --warnings-as-errors",
        # Dialyzer runs in the dev environment, so test/support modules are not analysed as shipped code.
        "cmd env MIX_ENV=dev mix dialyzer"
      ],
      lint: [
        "format --check-formatted",
        "credo --strict"
      ],
      "test:unit": ["test --cover --exclude integration"],
      "test:integration": ["test --include integration test/integration"],
      "test:e2e": ["test --include e2e test/e2e"],
      "test:behaviour:coverage": ["cmd ./rhino behaviour coverage validate"],
      validate: [
        "hex.audit",
        "deps.audit",
        "compile --warnings-as-errors",
        "format --check-formatted",
        "credo --strict",
        "deps.unlock --check-unused",
        "test --cover --exclude integration",
        "cmd bash scripts/test_release.sh",
        "cmd env MIX_ENV=dev mix do hex.build + compile --warnings-as-errors + docs --warnings-as-errors"
      ]
    ]
  end
end
