defmodule ExBdd.Discovery.PatternsTest do
  use ExUnit.Case, async: true

  alias ExBdd.Discovery.Patterns

  test "the default patterns apply when no option is given" do
    assert Patterns.get(:features, []) == [
             "test/features/**/*.feature",
             "test/features/**/*.feature.md"
           ]

    assert Patterns.get(:steps, []) == ["test/features/step_definitions/**/*.exs"]
    assert Patterns.get(:support, []) == ["test/features/support/**/*.exs"]
  end

  test "an option replaces the default, wrapped in a list" do
    assert Patterns.get(:features, features: "specs/**/*.feature") == ["specs/**/*.feature"]

    assert Patterns.get(:steps, steps: ["a/**/*.exs", "b/**/*.exs"]) == [
             "a/**/*.exs",
             "b/**/*.exs"
           ]
  end
end
