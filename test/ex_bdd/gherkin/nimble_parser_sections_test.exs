defmodule ExBdd.Gherkin.NimbleParserSectionsTest do
  use ExUnit.Case, async: true

  alias ExBdd.Gherkin.NimbleParser
  alias ExBdd.Gherkin.NimbleParser.Sections
  alias ExBdd.Gherkin.NimbleParser.Tokens

  describe "section names from raw argument shapes" do
    test "a line-positioned bare string is the name, trimmed" do
      scenario = Sections.build_scenario([{"  Checkout  ", {3, 0}}])

      assert scenario.name == "Checkout"
      assert scenario.line == 2
    end

    test "a one-element list holding the name is the name" do
      assert Sections.build_scenario([["Checkout"]]).name == "Checkout"
    end

    test "a bare string is the name, with no line" do
      scenario = Sections.build_scenario(["Checkout"])

      assert scenario.name == "Checkout"
      assert scenario.line == nil
    end

    test "arguments with no name leave the name empty" do
      assert Sections.build_scenario([]).name == ""
    end
  end

  describe "feature headers" do
    test "a feature without a name tag is unnamed and has no line" do
      feature = Sections.build_feature([])

      assert feature.name == ""
      assert feature.line == nil
      assert feature.scenarios == []
      assert feature.rules == []
    end

    test "a name tag holding a list takes the first positioned name" do
      feature = Sections.build_feature([{:name, [{["Checkout"], {1, 0}}]}])

      assert feature.name == "Checkout"
      assert feature.line == 0
    end
  end

  test "join_docstring/1 is delegated to the token builders" do
    lines = ["first", "second"]

    assert NimbleParser.join_docstring(lines) == Tokens.join_docstring(lines)
  end
end
