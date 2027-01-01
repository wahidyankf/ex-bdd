defmodule ExBdd.Compiler do
  @moduledoc false

  # Compiles discovered features and steps into ExUnit test modules.
  #
  # The compilation pipeline works as follows:
  #
  # 1. Discovery finds all feature files and step definitions via `ExBdd.Discovery`
  # 2. For each feature file, a unique ExUnit test module is generated
  # 3. Module names are derived from the feature file path
  #    (e.g., `test/features/auth.feature` becomes `Test.Features.AuthTest`)
  # 4. The feature is compiled into pickles by `ExBdd.Gherkin.Pickles` (expanding
  #    scenario outlines and rules); each pickle becomes one ExUnit `test`
  #    block carrying its pickle id
  # 5. Tags from features and scenarios are mapped to ExUnit tags for filtering
  # 6. Hooks are wired in via `ExBdd.Hooks`
  #
  # This module is the public face; ExBdd.Compiler.* holds the pieces: Run
  # (a whole run), TestModule (one module per feature), ScenarioTests (one
  # test per pickle), Naming, AfterSuite, Messages, and Diagnostics.

  alias ExBdd.Compiler.Diagnostics
  alias ExBdd.Compiler.Run
  alias ExBdd.Compiler.TestModule
  alias ExBdd.Discovery
  alias ExBdd.Gherkin.Pickles

  @doc """
  Compiles all discovered features into ExUnit test modules.

  Unlike `ExBdd.verify_features!/1`, compilation does not require a
  strictly complete corpus: scenarios without an explicit `When`/`Then`
  and step bindings no discovered scenario uses still compile (undefined
  steps fail at runtime). Strict behaviour-completeness is available
  explicitly via `ExBdd.Verifier.verify!/1`.
  """
  @spec compile_features!(keyword()) :: [module()]
  def compile_features!(opts \\ []) do
    opts
    |> Discovery.discover()
    |> compile_discovery!(opts)
  end

  @doc false
  @spec compile_discovery!(Discovery.DiscoveryResult.t(), keyword()) :: [module()]
  defdelegate compile_discovery!(discovery, opts \\ []), to: Run

  @doc false
  @spec compile_all!([map()], ExBdd.StepRegistry.t(), [module()], String.t() | nil, keyword()) ::
          [module()]
  defdelegate compile_all!(features, step_registry, hook_modules, messages_path, opts \\ []),
    to: Run

  @doc false
  # Public so test harnesses (e.g. ExBdd.BehaviorCase) can compile a single
  # parsed feature against an explicit step registry, bypassing discovery.
  # The feature must carry a `:file` key (as set by ExBdd.Discovery).
  # `:compilation` accepts a precomputed `ExBdd.Gherkin.Pickles.Compilation` (used
  # by compile_features!/1 to thread run-unique pickle ids across features).
  # `:config` is where the scenarios read their settings (see ExBdd.Config); the application environment by default.
  @spec compile_feature!(map(), ExBdd.StepRegistry.t(), [module()], keyword()) :: module()
  def compile_feature!(feature, step_registry, hook_modules, opts \\ []) do
    Diagnostics.warn_on_empty_feature(feature)

    compilation = Keyword.get_lazy(opts, :compilation, fn -> Pickles.compile(feature) end)
    case_template = Keyword.get(opts, :case_template, ExUnit.Case)
    config = Keyword.get(opts, :config, :application)

    TestModule.compile(feature, step_registry, hook_modules, compilation, case_template, config)
  end

  @doc false
  @spec warn_on_empty_feature(map()) :: :ok
  defdelegate warn_on_empty_feature(feature), to: Diagnostics
end
