defmodule ExBdd.Integration.RulesAndOutlinesTest do
  # Integration proof of what Rules and Scenario Outlines run: their backgrounds, tags, and rows.
  use ExBdd.BehaviorCase, async: false

  @moduletag :integration

  defmodule Steps do
    use ExBdd.StepDefinition

    step "a ledger entry for {string}", %{args: [entry]} = context do
      %{ledger: [entry | Map.get(context, :ledger, [])]}
    end

    step "I total the ledger of {word}", %{args: [name]} = context do
      Collector.record({name, Enum.reverse(context.ledger), Map.get(context, :rule_hook, false)})
      :ok
    end

    step "I add {int} and {int} to get {int}", %{args: [a, b, sum]} do
      Collector.record({:sum, a, b, sum, a + b})
      :ok
    end

    step "I have value {word} giving {word}", %{args: [value, result]} = context do
      Collector.record({value, result, Map.get(context, :block)})
      :ok
    end
  end

  defmodule Hooks do
    use ExBdd.Hooks

    before_scenario "@rule-tagged", _context do
      %{rule_hook: true}
    end

    before_scenario "@smoke", _context do
      %{block: :smoke}
    end

    before_scenario "@regression", _context do
      %{block: :regression}
    end
  end

  # @scenario specs/behaviours/rules.feature: both backgrounds apply
  # @scenario specs/behaviours/rules.feature: only the feature background applies
  # @scenario specs/behaviours/rules.feature: a scenario inherits the rule tag
  test "a rule's scenarios run its backgrounds and inherit its tags" do
    run =
      run_feature(
        """
        Feature: rules
          Background:
            Given a ledger entry for "feature setup"

          Rule: with its own background
            Background:
              Given a ledger entry for "rule setup"

            Example: both
              When I total the ledger of both

          Rule: without a background
            Scenario: feature only
              When I total the ledger of feature_only

          @rule-tagged
          Rule: tagged
            Scenario: inherits
              When I total the ledger of inherits
        """,
        steps: [Steps],
        hooks: [Hooks],
        seed: 0
      )

    assert %{total: 3, failures: 0} = run

    assert run.events == [
             {"both", ["feature setup", "rule setup"], false},
             {"feature_only", ["feature setup"], false},
             {"inherits", ["feature setup"], true}
           ]
  end

  # @scenario specs/behaviours/scenario_outline.feature: Adding numbers
  test "every row of every Examples block runs with its own values" do
    run =
      run_feature(
        """
        Feature: outline rows
          Scenario Outline: Adding numbers
            When I add <a> and <b> to get <sum>

            Examples:
              | a | b | sum |
              | 1 | 2 | 3   |
              | 5 | 3 | 8   |

            Examples: larger numbers
              | a  | b  | sum |
              | 10 | 20 | 30  |
        """,
        steps: [Steps],
        seed: 0
      )

    assert %{total: 3, failures: 0} = run
    assert run.events == [{:sum, 1, 2, 3, 3}, {:sum, 5, 3, 8, 8}, {:sum, 10, 20, 30, 30}]
  end

  # @scenario specs/behaviours/scenario_outline.feature: Tagged example
  test "the rows of tagged Examples blocks run with their block's tag" do
    run =
      run_feature(
        """
        Feature: tagged outline rows
          Scenario Outline: Tagged example
            Given I have value <value> giving <result>

            @smoke
            Examples: smoke tests
              | value | result |
              | foo   | FOO    |

            @regression
            Examples: regression tests
              | value | result |
              | bar   | BAR    |
        """,
        steps: [Steps],
        hooks: [Hooks],
        seed: 0
      )

    assert %{total: 2, failures: 0} = run
    assert run.events == [{"foo", "FOO", :smoke}, {"bar", "BAR", :regression}]
  end
end
