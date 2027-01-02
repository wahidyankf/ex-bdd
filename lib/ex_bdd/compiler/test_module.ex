defmodule ExBdd.Compiler.TestModule do
  @moduledoc false

  # Builds the ExUnit test module for one feature and compiles it.

  alias ExBdd.Compiler.AfterSuite
  alias ExBdd.Compiler.Naming
  alias ExBdd.Compiler.ScenarioTests
  alias ExBdd.Hooks
  alias ExBdd.RunCoordinator

  @doc false
  @spec compile(
          map(),
          ExBdd.StepRegistry.t(),
          [module()],
          map(),
          module(),
          :application | keyword()
        ) :: module()
  def compile(feature, step_registry, hook_modules, compilation, case_template, config) do
    unless is_atom(case_template) do
      raise ArgumentError, ":case_template must be a module, got: #{inspect(case_template)}"
    end

    # Generate module name from feature file path
    module_name = Naming.module_name(feature.file)

    # Check if feature has @async tag
    async = "async" in feature.tags

    # Collect all hooks
    all_hooks = Hooks.collect_hooks(hook_modules)

    # Run-level teardown: hand the after_all hooks to the coordinator and
    # make sure the after_suite callback that claims them is registered.
    RunCoordinator.register_after_all(all_hooks)
    AfterSuite.register()

    # The registry and hook list live in :persistent_term rather than being
    # Macro.escape'd into every generated module (which bloats each module's
    # AST with a full copy). Keys are unique per compilation, so repeated
    # compiles (mix test.watch, test harnesses) can't see stale data.
    runtime_key = {__MODULE__, :runtime_data, :erlang.unique_integer([:positive])}

    :persistent_term.put(runtime_key, %{
      step_registry: step_registry,
      hooks: all_hooks,
      coordinator: RunCoordinator.server(),
      config: config
    })

    ast = module_ast(feature, module_name, compilation, async, case_template, runtime_key)

    [{module, _binary}] = Code.compile_quoted(ast, feature.file)
    module
  end

  defp module_ast(feature, module_name, compilation, async, case_template, runtime_key) do
    feature_tag = Naming.feature_tag(feature.name)

    quote do
      defmodule unquote(String.to_atom(module_name)) do
        use unquote(case_template), async: unquote(async)

        # Tag with ex_bdd and feature name
        @moduletag :ex_bdd
        @moduletag unquote(String.to_atom(feature_tag))

        # Add feature tags as module tags (except reserved ones)
        unquote_splicing(feature_module_tags(feature.tags))

        # Runtime data accessors (registry and hooks live in :persistent_term)
        def __step_registry__ do
          :persistent_term.get(unquote(Macro.escape(runtime_key))).step_registry
        end

        @doc false
        def __ex_bdd_feature_hooks__ do
          :persistent_term.get(unquote(Macro.escape(runtime_key))).hooks
        end

        @doc false
        def __ex_bdd_runtime__ do
          :persistent_term.get(unquote(Macro.escape(runtime_key)))
        end

        # One test per pickle (outlines and rules expanded by ExBdd.Gherkin.Pickles)
        unquote_splicing(
          for pickle <- compilation.pickles do
            ScenarioTests.generate(pickle, feature, async)
          end
        )
      end
    end
  end

  defp feature_module_tags(tags) do
    for tag <- tags, tag != "async" do
      quote do: @moduletag(unquote(String.to_atom(tag)))
    end
  end
end
