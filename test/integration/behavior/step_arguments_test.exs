defmodule ExBdd.Integration.StepArgumentsTest do
  # Integration proof of what a step receives beside its text: the docstring, its media type, and
  # the data table, through the same discovery and compilation path a project takes.
  use ExUnit.Case, async: false

  alias ExBdd.BehaviorCase
  alias ExBdd.OnDiskRun

  @moduletag :integration

  # @scenario specs/behaviours/advanced_features.feature: Use docstring in a step
  test "a step reads the docstring under it" do
    {result, events} =
      OnDiskRun.run(
        ~S'''
        Feature: Docstring on disk
          Scenario: Use docstring in a step
            Given a document with text
              """
              This is a multi-line
              docstring that preserves
                formatting and indentation.
              """
        ''',
        """
        defmodule ExBdd.Integration.DocstringSteps do
          use ExBdd.StepDefinition

          step "a document with text", context do
            ExBdd.BehaviorCase.Collector.record({:document, context.docstring})
            :ok
          end
        end
        """
      )

    assert result.failures == 0

    assert events == [
             {:document,
              "This is a multi-line\ndocstring that preserves\n  formatting and indentation."}
           ]
  end

  # @scenario specs/behaviours/advanced_features.feature: Use data table in a step
  test "a step reads the data table under it as rows keyed by header" do
    {result, events} =
      OnDiskRun.run(
        """
        Feature: Data table on disk
          Scenario: Use data table in a step
            Given a table of users
              | username | email           |
              | alice    | alice@email.com |
              | bob      | bob@email.com   |
            When I search for "bob"
        """,
        """
        defmodule ExBdd.Integration.UserTableSteps do
          use ExBdd.StepDefinition

          step "a table of users", context do
            %{users: context.datatable.maps}
          end

          step "I search for {string}", %{args: [name]} = context do
            found = Enum.find(context.users, &(&1["username"] == name))
            ExBdd.BehaviorCase.Collector.record({:found, found["email"]})
            :ok
          end
        end
        """
      )

    assert result.failures == 0
    assert events == [{:found, "bob@email.com"}]
  end

  # @scenario specs/behaviours/advanced_features.feature: Placeholders fill a docstring and a data table
  test "outline placeholders fill a docstring and a data table" do
    {result, events} =
      OnDiskRun.run(
        ~S'''
        Feature: Placeholders on disk
          Scenario Outline: Placeholders fill a docstring and a data table
            Given I write the greeting:
              """
              Hello <name>, welcome to <place>.
              """
            And the guests are:
              | guest  | city    |
              | <name> | <place> |

            Examples:
              | name  | place |
              | Alice | Paris |
        ''',
        """
        defmodule ExBdd.Integration.PlaceholderSteps do
          use ExBdd.StepDefinition

          step "I write the greeting:", context do
            ExBdd.BehaviorCase.Collector.record({:greeting, context.docstring})
            :ok
          end

          step "the guests are:", context do
            ExBdd.BehaviorCase.Collector.record({:guests, context.datatable.maps})
            :ok
          end
        end
        """
      )

    assert result.failures == 0

    assert events == [
             {:greeting, "Hello Alice, welcome to Paris."},
             {:guests, [%{"guest" => "Alice", "city" => "Paris"}]}
           ]
  end

  # @scenario specs/behaviours/advanced_features.feature: A blank table cell arrives as an empty string
  test "a blank table cell reaches the step as an empty string" do
    {result, events} =
      OnDiskRun.run(
        """
        Feature: Blank cell on disk
          Scenario: A blank table cell arrives as an empty string
            Given a guest list with a blank nickname:
              | name  | nickname |
              | alice |          |
        """,
        """
        defmodule ExBdd.Integration.BlankCellSteps do
          use ExBdd.StepDefinition

          step "a guest list with a blank nickname:", context do
            ExBdd.BehaviorCase.Collector.record({:guests, context.datatable.maps})
            :ok
          end
        end
        """
      )

    assert result.failures == 0
    assert events == [{:guests, [%{"name" => "alice", "nickname" => ""}]}]
  end

  # @scenario specs/behaviours/descriptions.feature: standard docstring under a described scenario
  # @scenario specs/behaviours/descriptions.feature: backtick docstring with a media type
  test "a described scenario's docstrings reach their steps with their media types" do
    {result, events} =
      OnDiskRun.run(
        ~S'''
        Feature: Described docstrings on disk
          Scenario: standard docstring under a described scenario
            Descriptions under scenarios are plain prose.
            When I note this docstring:
              """
              hello from triple quotes
              """

          Scenario: backtick docstring with a media type
            Backticks can also be used, like Markdown.
            When I note this docstring:
              ```json
              {"vegetable": "carrot"}
              ```
        ''',
        """
        defmodule ExBdd.Integration.NotedDocstringSteps do
          use ExBdd.StepDefinition

          step "I note this docstring:", context do
            media_type = Map.get(context, :docstring_media_type)
            ExBdd.BehaviorCase.Collector.record({:noted, context.docstring, media_type})
            :ok
          end
        end
        """
      )

    assert result.failures == 0
    assert BehaviorCase.count(events, {:noted, "hello from triple quotes", nil}) == 1
    assert BehaviorCase.count(events, {:noted, ~s({"vegetable": "carrot"}), "json"}) == 1
    assert length(events) == 2
  end

  # @scenario specs/behaviours/descriptions.feature: outlines can be described as well
  test "a described outline runs every row of its described Examples" do
    {result, events} =
      OnDiskRun.run(
        """
        Feature: Described outline on disk
          Scenario Outline: outlines can be described as well
            The outline description.
            When I note the word <word>

            Examples: some words
              Examples tables can be described as well.
              | word   |
              | apple  |
              | banana |
        """,
        """
        defmodule ExBdd.Integration.NotedWordSteps do
          use ExBdd.StepDefinition

          step "I note the word {word}", %{args: [word]} do
            ExBdd.BehaviorCase.Collector.record({:word, word})
            :ok
          end
        end
        """
      )

    assert result.failures == 0
    assert result.total == 2
    assert BehaviorCase.count(events, {:word, "apple"}) == 1
    assert BehaviorCase.count(events, {:word, "banana"}) == 1
  end
end
