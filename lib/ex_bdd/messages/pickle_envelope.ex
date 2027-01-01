defmodule ExBdd.Messages.PickleEnvelope do
  @moduledoc false

  # The pickle envelope: one compiled scenario with its steps and arguments. The Gherkin AST types live here, so the
  # definition builders in ExBdd.Messages.Static do not depend on them.

  alias ExBdd.Gherkin.Pickles

  @spec pickle(ExBdd.Gherkin.Pickle.t()) :: ExBdd.Messages.envelope()
  def pickle(%ExBdd.Gherkin.Pickle{} = pickle) do
    %{
      pickle: %{
        id: pickle.id,
        uri: pickle.uri,
        name: pickle.name,
        language: pickle.language,
        location: Pickles.location(pickle.line),
        astNodeIds: pickle.ast_node_ids,
        tags: Enum.map(pickle.tags, &%{name: &1.name, astNodeId: &1.ast_node_id}),
        steps: Enum.map(pickle.steps, &pickle_step/1)
      }
    }
  end

  defp pickle_step(%ExBdd.Gherkin.PickleStep{} = pickle_step) do
    base = %{
      id: pickle_step.id,
      text: pickle_step.text,
      type: pickle_step_type(pickle_step.type),
      astNodeIds: pickle_step.ast_node_ids
    }

    case pickle_step_argument(pickle_step.step) do
      nil -> base
      argument -> Map.put(base, :argument, argument)
    end
  end

  defp pickle_step_type(:context), do: "Context"
  defp pickle_step_type(:action), do: "Action"
  defp pickle_step_type(:outcome), do: "Outcome"
  defp pickle_step_type(:unknown), do: "Unknown"

  # Pickle step arguments carry content only — no ids or locations
  # (those live in the gherkinDocument nodes the astNodeIds point to).
  defp pickle_step_argument(%{docstring: docstring} = step) when is_binary(docstring) do
    doc_string =
      case step.docstring_media_type do
        nil -> %{content: docstring}
        media_type -> %{content: docstring, mediaType: media_type}
      end

    %{docString: doc_string}
  end

  defp pickle_step_argument(%{datatable: [_first_row | _rest_rows] = datatable}) do
    rows =
      Enum.map(datatable, fn row ->
        %{cells: Enum.map(row, &%{value: &1})}
      end)

    %{dataTable: %{rows: rows}}
  end

  defp pickle_step_argument(_step), do: nil
end
