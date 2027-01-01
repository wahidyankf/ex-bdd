defmodule ExBdd.Discovery do
  @moduledoc false

  alias ExBdd.Config
  alias ExBdd.Discovery.Loader
  alias ExBdd.Discovery.Patterns

  # Discovers and loads feature files, step definitions, and hook modules.
  #
  # The discovery algorithm proceeds in this order:
  #
  # 1. **Support files** are loaded first (default: `test/features/support/**/*.exs`),
  #    following the same convention as Ruby Cucumber. These typically define hooks.
  # 2. **Step definitions** are loaded next (default: `test/features/step_definitions/**/*.exs`).
  #    Each module using `ExBdd.StepDefinition` is registered.
  # 3. A `ExBdd.StepRegistry` is built from the loaded step modules and
  #    parameter type modules.
  # 4. **Feature files** are parsed (default: `test/features/**/*.feature`
  #    plus `test/features/**/*.feature.md`) using `ExBdd.Gherkin.Parser` and
  #    annotated with their source file path. `.feature.md` files parse as
  #    Markdown with Gherkin (see `ExBdd.Gherkin.Markdown`).
  #
  # All default paths can be overridden via application config or opts passed to `discover/2`.

  defmodule DiscoveryResult do
    @moduledoc "Result struct returned by feature discovery."
    defstruct features: [],
              step_modules: [],
              step_registry: nil,
              hook_modules: [],
              parameter_types: %{}

    @typedoc """
    Registry keys identify the pattern kind and pattern — `{:expression, source}`
    for expressions, `{:regex, {source, opts}}` for regular expressions.
    Regexes are keyed by source and options rather than the `%Regex{}`
    struct because identical regexes do not compile to structurally-equal
    `re_pattern` binaries.
    """
    @type registry_key :: {:expression, String.t()} | {:regex, {String.t(), term()}}

    @type t :: %__MODULE__{
            features: [ExBdd.Gherkin.Feature.t()],
            step_modules: [module()],
            step_registry: ExBdd.StepRegistry.t(),
            hook_modules: [module()],
            parameter_types: ExBdd.Expression.custom_types()
          }
  end

  @doc """
  Discovers all features and steps based on configuration.
  Returns a struct containing parsed features and a registry of steps.
  """
  @spec discover(keyword(), Config.source()) :: DiscoveryResult.t()
  def discover(opts \\ [], config \\ :application) do
    features_patterns = Patterns.get(:features, opts, config)
    steps_patterns = Patterns.get(:steps, opts, config)
    support_patterns = Patterns.get(:support, opts, config)

    # Load support files first (like Ruby Cucumber2); they define hooks and
    # custom parameter types
    {hook_modules, parameter_type_modules} = Loader.load_support_files(support_patterns)

    # Discover and load step definitions
    step_modules = Loader.load_step_definitions(steps_patterns)

    step_registry = ExBdd.StepRegistry.new(step_modules, parameter_type_modules)

    # Discover and parse feature files
    features = Loader.load_features(features_patterns)

    %DiscoveryResult{
      features: features,
      step_modules: step_modules,
      step_registry: step_registry,
      hook_modules: hook_modules,
      parameter_types: ExBdd.StepRegistry.parameter_types(step_registry)
    }
  end
end
