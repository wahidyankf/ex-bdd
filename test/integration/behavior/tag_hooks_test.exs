defmodule ExBdd.Integration.TagHooksTest do
  # Integration proof of which scenarios a tag-gated hook reaches, and when it runs.
  use ExBdd.BehaviorCase, async: false

  @moduletag :integration

  defmodule Steps do
    use ExBdd.StepDefinition

    step "the step of {word} looks at the context", %{args: [name]} = context do
      seen = Enum.filter([:database, :special, :smoke, :regression], &Map.has_key?(context, &1))
      Collector.record({name, seen})
      :ok
    end

    step "a background step", context do
      Collector.record({:background, Map.has_key?(context, :database)})
      :ok
    end

    step "a plain step", _context do
      Collector.record(:step)
      :ok
    end
  end

  defmodule Hooks do
    use ExBdd.Hooks

    before_scenario "@database", _context do
      Collector.record(:database_hook)
      %{database: true}
    end

    before_scenario "@special", _context do
      %{special: true}
    end

    before_scenario "@smoke", _context do
      %{smoke: true}
    end

    before_scenario "@regression", _context do
      %{regression: true}
    end

    before_step "@counted-steps", _context do
      Collector.record(:before_step)
      :ok
    end
  end

  defp run(source), do: run_feature(source, steps: [Steps], hooks: [Hooks], seed: 0)

  # @scenario specs/behaviours/database_example.feature: Without database tag
  # @scenario specs/behaviours/database_example.feature: With database tag
  test "a tag-gated hook runs only for the scenario that carries the tag" do
    run =
      run("""
      Feature: selective setup
        Scenario: without the tag
          Given the step of untagged looks at the context

        @database
        Scenario: with the tag
          Given the step of tagged looks at the context
      """)

    assert %{total: 2, failures: 0} = run
    assert run.events == [{"untagged", []}, :database_hook, {"tagged", [:database]}]
  end

  # @scenario specs/behaviours/feature_level_tags.feature: First scenario uses database
  # @scenario specs/behaviours/feature_level_tags.feature: Second scenario with additional tag
  test "a feature tag hook runs before the background, and a scenario tag adds its own" do
    run =
      run("""
      @database
      Feature: feature-level tag
        Background:
          Given a background step

        Scenario: first
          When the step of first looks at the context

        @special
        Scenario: second
          When the step of second looks at the context
      """)

    assert %{total: 2, failures: 0} = run

    assert run.events == [
             :database_hook,
             {:background, true},
             {"first", [:database]},
             :database_hook,
             {:background, true},
             {"second", [:database, :special]}
           ]
  end

  # @scenario specs/behaviours/tagged.feature: a before hook for the smoke tag runs for a smoke scenario
  # @scenario specs/behaviours/tagged.feature: a before hook for the regression tag runs for a regression scenario
  # @scenario specs/behaviours/tagged.feature: both tag hooks run for a scenario with both tags
  # @scenario specs/behaviours/tagged.feature: tag hooks do not run for an untagged scenario
  test "each tag hook runs for exactly the scenarios that carry its tag" do
    run =
      run("""
      Feature: tag selection of hooks
        @smoke
        Scenario: smoke only
          Given the step of smoke looks at the context

        @regression
        Scenario: regression only
          Given the step of regression looks at the context

        @smoke @regression
        Scenario: both tags
          Given the step of both looks at the context

        Scenario: no tag
          Given the step of neither looks at the context
      """)

    assert %{total: 4, failures: 0} = run

    assert run.events == [
             {"smoke", [:smoke]},
             {"regression", [:regression]},
             {"both", [:smoke, :regression]},
             {"neither", []}
           ]
  end

  # @scenario specs/behaviours/global_hooks.feature: a before-step hook runs before each step of a tagged scenario
  test "a tagged before_step hook runs before each step of a tagged scenario only" do
    run =
      run("""
      Feature: counted steps
        @counted-steps
        Scenario: counted
          Given a plain step
          Then a plain step

        Scenario: not counted
          Given a plain step
      """)

    assert %{total: 2, failures: 0} = run
    assert run.events == [:before_step, :step, :before_step, :step, :step]
  end

  # @scenario specs/behaviours/hook_execution_order.feature: Verify execution order
  test "a before_scenario hook runs before the background and the scenario's steps" do
    run =
      run("""
      @database
      Feature: execution order
        Background:
          Given a background step

        Scenario: ordered
          When a plain step
      """)

    assert %{total: 1, failures: 0} = run
    assert run.events == [:database_hook, {:background, true}, :step]
  end
end
