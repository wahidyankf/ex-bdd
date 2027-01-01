defmodule ExBdd.Discovery.Patterns do
  @moduledoc false

  alias ExBdd.Config

  @default_features_patterns ["test/features/**/*.feature", "test/features/**/*.feature.md"]
  @default_steps_pattern "test/features/step_definitions/**/*.exs"
  @default_support_pattern "test/features/support/**/*.exs"

  # Custom patterns from opts or application config win; otherwise the defaults apply.
  @spec get(:features | :steps | :support, keyword(), Config.source()) :: [String.t()]
  def get(type, opts, config \\ :application) do
    custom_patterns = opts[type] || Config.get(config, type)
    if custom_patterns, do: List.wrap(custom_patterns), else: default(type)
  end

  defp default(:features), do: @default_features_patterns
  defp default(:steps), do: [@default_steps_pattern]
  defp default(:support), do: [@default_support_pattern]

  @spec expand([String.t()]) :: [String.t()]
  def expand(patterns) do
    patterns
    |> Enum.flat_map(&Path.wildcard/1)
    |> Enum.uniq()
    |> Enum.sort()
  end
end
