defmodule ExBdd.Compiler.Run do
  @moduledoc false

  # Compiles a discovered (or explicitly given) set of features into test
  # modules for one run, threading run-unique pickle ids across them.

  alias ExBdd.Compiler
  alias ExBdd.Compiler.Messages
  alias ExBdd.Compiler.Naming
  alias ExBdd.Discovery
  alias ExBdd.Gherkin.Pickles
  alias ExBdd.RunCoordinator

  @doc false
  @spec compile_discovery!(Discovery.DiscoveryResult.t(), keyword()) :: [module()]
  def compile_discovery!(%Discovery.DiscoveryResult{} = discovery, opts \\ []) do
    %Discovery.DiscoveryResult{
      features: features,
      step_registry: step_registry,
      hook_modules: hook_modules
    } = discovery

    # Start (or reset) the run-wide coordinator before any test executes
    RunCoordinator.ensure_started()

    compile_all!(
      features,
      step_registry,
      hook_modules,
      Messages.configured_path(),
      Keyword.take(opts, [:case_template])
    )
  end

  @doc false
  # Compiles a list of parsed features (each carrying :file and :source, as
  # set by discovery) into test modules, threading the pickle id sequence so
  # ids are unique across the whole run — the messages stream references
  # them run-wide. When `messages_path` is set, builds the run's static
  # envelopes and turns on the coordinator's message recorder; the runner and the
  # after_suite flush do the rest. Shared by compile_features!/1 and
  # ExBdd.BehaviorCase.
  @spec compile_all!([map()], ExBdd.StepRegistry.t(), [module()], String.t() | nil, keyword()) ::
          [module()]
  def compile_all!(features, step_registry, hook_modules, messages_path, opts \\ []) do
    Naming.check_collisions!(features)

    {compiled, next_id} =
      Enum.map_reduce(features, 0, fn feature, start_id ->
        compilation = Pickles.compile(feature, start_id)

        module =
          Compiler.compile_feature!(
            feature,
            step_registry,
            hook_modules,
            [compilation: compilation] ++ Keyword.take(opts, [:case_template, :config])
          )

        {{module, feature, compilation}, compilation.next_id}
      end)

    if messages_path do
      Messages.configure(messages_path, compiled, step_registry, hook_modules, next_id)
    end

    Enum.map(compiled, fn {module, _feature, _compilation} -> module end)
  end
end
