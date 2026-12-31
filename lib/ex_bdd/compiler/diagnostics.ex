defmodule ExBdd.Compiler.Diagnostics do
  @moduledoc false

  @doc false
  # Emits a compile-time warning when a feature parses with zero scenarios —
  # usually a sign the parser silently dropped them. The synthetic stacktrace
  # makes editors highlight the warning on the feature file itself rather
  # than inside the ex_bdd library.
  @spec warn_on_empty_feature(map()) :: :ok
  def warn_on_empty_feature(%{scenarios: []} = feature) do
    if Map.get(feature, :rules, []) == [] do
      stacktrace = [
        {ExBdd.Compiler, :compile_feature, 3, [file: String.to_charlist(feature.file), line: 1]}
      ]

      IO.warn(
        "ExBdd: feature file #{feature.file} parsed with zero scenarios — " <>
          "scenarios may have been silently dropped by the parser.",
        stacktrace
      )
    else
      :ok
    end
  end

  def warn_on_empty_feature(_feature), do: :ok
end
