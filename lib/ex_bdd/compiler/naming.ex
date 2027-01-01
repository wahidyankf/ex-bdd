defmodule ExBdd.Compiler.Naming do
  @moduledoc false

  # Names the compiler derives from feature files, features, and scenarios:
  # test module names, ExUnit tags, and test names.

  alias ExBdd.Gherkin.Pickle

  @doc false
  # Convert a path like "test/features/authentication.feature" (or
  # "authentication.feature.md") to "Test.Features.AuthenticationTest". The
  # defining quote turns the string into the module name atom.
  # Path.rootname/1 only strips the final extension, so reduce the
  # Markdown double extension to a single one first. Absolute paths and
  # segments with punctuation (spaces, dashes) are sanitized so
  # out-of-tree corpora still generate valid modules.
  @spec module_name(String.t()) :: String.t()
  def module_name(file_path) do
    file_path
    |> String.replace_suffix(".feature.md", ".feature")
    |> Path.rootname()
    |> Path.split()
    |> Enum.reject(&(&1 in ["/", "\\", ".", ""]))
    |> Enum.map_join(".", &module_segment/1)
    |> Kernel.<>("Test")
  end

  @doc false
  # Two feature files can generate the same test module — `checkout.feature`
  # and `checkout.feature.md` in one directory both map to
  # Test.Features.CheckoutTest. Compiling both would silently redefine the
  # module, dropping the first file's scenarios from the run, so fail loudly
  # instead (like discovery does for duplicate step definitions).
  @spec check_collisions!([map()]) :: :ok
  def check_collisions!(features) do
    features
    |> Enum.group_by(&module_name(&1.file))
    |> Enum.each(fn
      {_module, [_feature]} ->
        :ok

      {module, collided} ->
        files =
          collided
          |> Enum.map(& &1.file)
          |> Enum.sort()
          |> Enum.join(" and ")

        raise ArgumentError,
              "feature files #{files} would generate the same test module " <>
                "#{module}. Rename one of them."
    end)
  end

  @spec module_segment(String.t()) :: String.t()
  defp module_segment(segment) do
    sanitized =
      segment
      |> String.replace(~r/[^a-zA-Z0-9]+/u, "_")
      |> String.trim("_")

    prefixed = if sanitized =~ ~r/^\d/u, do: "part_#{sanitized}", else: sanitized
    Macro.camelize(prefixed)
  end

  @doc false
  # Convert "User Authentication" to "feature_user_authentication"
  @spec feature_tag(String.t()) :: String.t()
  def feature_tag(name) do
    tag_name =
      name
      |> String.downcase()
      |> String.replace(~r/[^a-z0-9]+/, "_")
      |> String.trim("_")

    "feature_#{tag_name}"
  end

  @doc false
  # Convert "User logs in successfully" to "scenario_user_logs_in_successfully"
  @spec scenario_tag(String.t()) :: String.t()
  def scenario_tag(name) do
    tag_name =
      name
      |> String.downcase()
      |> String.replace(~r/[^a-z0-9]+/, "_")
      |> String.trim("_")

    "scenario_#{tag_name}"
  end

  # ExUnit raises on duplicate test names, so pickles from outline rows get
  # a row suffix and pickles inside rules a rule-name prefix (identically
  # named scenarios can appear in different rules). The pickle's own `name`
  # (placeholder-substituted, per the messages spec) is not unique.
  @doc false
  @spec test_name(Pickle.t()) :: String.t()
  def test_name(pickle) do
    base =
      case pickle.row_index do
        nil -> pickle.scenario_name
        row_index -> row_test_name(pickle.scenario_name, pickle.examples_name, row_index)
      end

    prefix_with_rule(pickle.rule_name, base)
  end

  defp row_test_name(outline_name, "", row_index), do: "#{outline_name} (row #{row_index})"

  defp row_test_name(outline_name, examples_name, row_index),
    do: "#{outline_name} (#{examples_name}: row #{row_index})"

  defp prefix_with_rule(nil, scenario_name), do: scenario_name
  defp prefix_with_rule("", scenario_name), do: scenario_name
  defp prefix_with_rule(rule_name, scenario_name), do: "#{rule_name}: #{scenario_name}"
end
