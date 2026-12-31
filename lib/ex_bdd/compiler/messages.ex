defmodule ExBdd.Compiler.Messages do
  @moduledoc false

  # The Cucumber Messages configuration the compiler hands to the emitter.

  alias ExBdd.Hooks
  alias ExBdd.Messages.Emitter

  @doc false
  @spec configured_path() :: String.t() | nil
  def configured_path, do: Application.get_env(:ex_bdd, :messages)

  @doc false
  @spec configure(
          String.t(),
          [{map(), term()}],
          ExBdd.StepRegistry.t(),
          [module()],
          non_neg_integer()
        ) ::
          term()
  def configure(messages_path, compiled, step_registry, hook_modules, next_id) do
    features_with_compilations =
      Enum.map(compiled, fn {_module, feature, compilation} -> {feature, compilation} end)

    Emitter.configure(
      messages_path,
      features_with_compilations,
      step_registry,
      Hooks.collect_hooks(hook_modules),
      next_id
    )
  end
end
