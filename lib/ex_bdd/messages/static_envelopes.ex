defmodule ExBdd.Messages.StaticEnvelopes do
  @moduledoc false

  # Builds the run's static envelopes (meta, sources, gherkin documents, pickles, step definitions, hooks,
  # parameter types) and the id maps that run-time messages reference. ExBdd.Messages.Emitter delegates here.

  alias ExBdd.Messages
  alias ExBdd.RunCoordinator
  alias ExBdd.StepRegistry

  @type feature_compilations :: [{map(), ExBdd.Gherkin.Pickles.Compilation.t()}]

  # Called by ExBdd.Compiler. The registry carries the parameter types.
  @spec configure(
          String.t(),
          feature_compilations(),
          StepRegistry.t(),
          [tuple()],
          non_neg_integer()
        ) :: :ok
  def configure(path, features_with_compilations, step_registry, hooks, next_id) do
    feature_envelopes = feature_envelopes(features_with_compilations)

    {step_definition_envelopes, step_definition_ids, after_steps} =
      step_definition_envelopes(step_registry, next_id)

    {hook_envelopes, hook_ids, after_hooks} = hook_envelopes(hooks, after_steps)

    {parameter_type_envelopes, after_types} =
      step_registry
      |> StepRegistry.parameter_types()
      |> parameter_type_envelopes(after_hooks)

    envelopes =
      [Messages.meta() | feature_envelopes] ++
        step_definition_envelopes ++ hook_envelopes ++ parameter_type_envelopes

    RunCoordinator.configure_messages(%{
      path: path,
      envelopes: envelopes,
      next_id: after_types,
      step_definition_ids: step_definition_ids,
      hook_ids: hook_ids
    })
  end

  defp feature_envelopes(features_with_compilations) do
    Enum.flat_map(features_with_compilations, fn {feature, compilation} ->
      [
        Messages.source(feature.file, feature.source),
        Messages.gherkin_document(feature.file, compilation.document, compilation.comments)
        | Enum.map(compilation.pickles, &Messages.pickle/1)
      ]
    end)
  end

  # Definitions arrive in a stable (file, line) order, so their ids are
  # deterministic across runs. Ids are keyed by the definition's position.
  defp step_definition_envelopes(step_registry, next_id) do
    definitions = StepRegistry.definitions(step_registry)
    count = length(definitions)
    ids = Enum.map(next_id..(next_id + count - 1)//1, &Integer.to_string/1)

    envelopes = Enum.zip_with(ids, definitions, &Messages.step_definition/2)

    ids_by_position =
      definitions
      |> Enum.map(& &1.position)
      |> Enum.zip(ids)
      |> Map.new()

    {envelopes, ids_by_position, next_id + count}
  end

  defp hook_envelopes(hooks, next_id) do
    {envelopes, ids, after_hooks} = Enum.reduce(hooks, {[], %{}, next_id}, &add_hook_envelope/2)
    {Enum.reverse(envelopes), ids, after_hooks}
  end

  defp add_hook_envelope({type, tag, name, ref}, {envelopes, ids, id}) do
    id_text = Integer.to_string(id)
    envelope = Messages.hook(id_text, type, tag, name, hook_source(ref))
    {[envelope | envelopes], Map.put(ids, ref, id_text), id + 1}
  end

  # Hook macros don't record their definition line; the module's compile
  # source at least names the file.
  defp relative_uri(source) do
    source
    |> to_string()
    |> Path.relative_to_cwd()
  end

  defp hook_source({module, _func_name}) do
    case module.module_info(:compile)[:source] do
      nil -> %{}
      source -> %{uri: relative_uri(source)}
    end
  end

  defp parameter_type_envelopes(parameter_types, next_id) do
    parameter_types
    |> Enum.sort_by(fn {name, _definition} -> name end)
    |> Enum.map_reduce(next_id, fn {_name, definition}, id ->
      id_text = Integer.to_string(id)
      {Messages.parameter_type(id_text, definition), id + 1}
    end)
  end
end
