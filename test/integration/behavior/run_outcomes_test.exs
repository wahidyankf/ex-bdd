defmodule ExBdd.Integration.RunOutcomesTest do
  # Integration proof of how hooks and steps that skip, pend, error, or have no binding end a run.
  use ExBdd.BehaviorCase, async: false

  @moduletag :integration

  defmodule Steps do
    use ExBdd.StepDefinition

    step "a passing step", _context do
      Collector.record(:passing_step)
      :ok
    end

    step "a step that raises", _context do
      raise "step raised on purpose"
    end

    step "a step that returns an error", _context do
      {:error, "boom from the error step"}
    end

    step "a step that returns pending", _context do
      Collector.record(:pending_attempt)
      :pending
    end

    step "a step that returns skipped", _context do
      :skipped
    end

    step "an ambiguous step here", _context do
      :ok
    end

    step ~r/^an ambiguous (.*)$/, _context do
      :ok
    end
  end

  defmodule BeforeHooks do
    use ExBdd.Hooks

    before_scenario "@skip-hook", _context do
      :skipped
    end

    before_scenario "@pending-hook", _context do
      :pending
    end

    before_scenario "@error-hook", _context do
      {:error, "hook refused the scenario"}
    end
  end

  defmodule BeforeAllErrorHooks do
    use ExBdd.Hooks

    before_all _context, name: "warm-up" do
      {:error, "warm-up failed"}
    end
  end

  defmodule AfterAllRaisingHooks do
    use ExBdd.Hooks

    after_all _context, name: "first cleanup" do
      Collector.record(:after_all_first)
      :ok
    end

    after_all _context, name: "exploding cleanup" do
      Collector.record(:after_all_exploding)
      raise "cleanup failed on purpose"
    end
  end

  defmodule StepObserverHooks do
    use ExBdd.Hooks

    after_step context do
      Collector.record({:after_step, context.step_status})
      :ok
    end
  end

  defmodule FirstAfterHooks do
    use ExBdd.Hooks

    after_scenario _context do
      Collector.record(:after_first)
      :ok
    end
  end

  defmodule SecondAfterHooks do
    use ExBdd.Hooks

    after_scenario _context do
      Collector.record(:after_second)
      :ok
    end
  end

  # @scenario specs/behaviours/hook_outcomes.feature: A before hook that returns skipped leaves the steps unrun
  test "a before_scenario hook that returns skipped leaves the steps unrun" do
    run =
      run_feature(
        """
        Feature: skipped by a before hook
          @skip-hook
          Scenario: skipped
            Given a passing step
        """,
        steps: [Steps],
        hooks: [BeforeHooks]
      )

    assert %{total: 1, failures: 0} = run
    assert run.events == []
  end

  # @scenario specs/behaviours/hook_outcomes.feature: A before hook that is pending or errors fails its scenario
  test "a before_scenario hook that returns pending or an error fails its scenario" do
    run =
      run_feature(
        """
        Feature: refused by a before hook
          @pending-hook
          Scenario: pending
            Given a passing step

          @error-hook
          Scenario: error
            Given a passing step
        """,
        steps: [Steps],
        hooks: [BeforeHooks]
      )

    assert %{total: 2, failures: 2, passed: 0} = run
    assert run.events == []
  end

  # @scenario specs/behaviours/hook_outcomes.feature: A before_all that errors fails every scenario in the run
  test "a before_all that returns an error fails every scenario of every feature" do
    run =
      run_features(
        [
          "Feature: first\n  Scenario: one\n    Given a passing step\n",
          "Feature: second\n  Scenario: two\n    Given a passing step\n"
        ],
        steps: [Steps],
        hooks: [BeforeAllErrorHooks]
      )

    assert %{total: 2, failures: 2, passed: 0} = run
    assert run.output =~ "warm-up failed"
    assert run.events == []
  end

  # @scenario specs/behaviours/hook_outcomes.feature: An after_all that raises fails the run after all hooks ran
  test "an after_all that raises fails the run after every after_all hook ran" do
    assert_raise RuntimeError, "cleanup failed on purpose", fn ->
      run_feature(
        "Feature: cleanup\n  Scenario: passes\n    Given a passing step\n",
        steps: [Steps],
        hooks: [AfterAllRaisingHooks]
      )
    end

    assert Collector.events() == [:passing_step, :after_all_exploding, :after_all_first]
  end

  # @scenario specs/behaviours/hook_outcomes.feature: The after_step hook sees failed, pending, and skipped steps
  test "the after_step hook sees failed, pending, and skipped steps" do
    run =
      run_feature(
        """
        Feature: step outcomes
          Scenario: fails
            Given a step that raises

          Scenario: pends
            Given a step that returns pending

          Scenario: skips
            Given a step that returns skipped
        """,
        steps: [Steps],
        hooks: [StepObserverHooks],
        seed: 0
      )

    assert %{total: 3, failures: 2} = run

    assert Enum.reject(run.events, &(&1 == :pending_attempt)) == [
             {:after_step, :failed},
             {:after_step, :pending},
             {:after_step, :skipped}
           ]
  end

  # @scenario specs/behaviours/hook_outcomes.feature: After hooks run after the steps, in reverse order
  test "after_scenario hooks run after the steps, in reverse order" do
    run =
      run_feature(
        "Feature: after order\n  Scenario: steps first\n    Given a passing step\n",
        steps: [Steps],
        hooks: [FirstAfterHooks, SecondAfterHooks]
      )

    assert %{total: 1, failures: 0} = run
    assert run.events == [:passing_step, :after_second, :after_first]
  end

  # @scenario specs/behaviours/runner_outcomes.feature: A step that returns an error fails its scenario
  test "a step that returns an error fails its scenario with that error" do
    run =
      run_feature(
        "Feature: error return\n  Scenario: errors\n    Given a step that returns an error\n",
        steps: [Steps]
      )

    assert %{total: 1, failures: 1, passed: 0} = run
    assert run.output =~ "boom from the error step"
  end

  # @scenario specs/behaviours/runner_outcomes.feature: A missing or an ambiguous step fails the run with its location
  test "a missing step and an ambiguous step fail the run with their locations" do
    run =
      run_feature(
        """
        Feature: unbound steps
          Scenario: a missing step
            Given a step nobody defines
          Scenario: an ambiguous step
            Given an ambiguous step here
        """,
        steps: [Steps],
        file: "test/fixtures/generated/run_outcomes_unbound.feature"
      )

    assert %{total: 2, failures: 2} = run
    assert run.output =~ "No matching step definition"
    assert run.output =~ "Ambiguous step"
    assert run.output =~ "run_outcomes_unbound.feature:3"
    assert run.output =~ "run_outcomes_unbound.feature:5"
  end

  # @scenario specs/behaviours/retry.feature: Undefined, ambiguous, and pending scenarios are not retried
  test "undefined, ambiguous, and pending scenarios are not retried" do
    Application.put_env(:ex_bdd, :retry, 2)
    on_exit(fn -> Application.delete_env(:ex_bdd, :retry) end)

    run =
      run_feature(
        """
        Feature: statuses that never retry
          Scenario: undefined
            Given a step nobody defines

          Scenario: ambiguous
            Given an ambiguous step here

          Scenario: pending
            Given a step that returns pending
        """,
        steps: [Steps]
      )

    assert %{total: 3, failures: 3} = run
    assert run.events == [:pending_attempt]
    refute run.output =~ "ExBdd: retrying scenario"
  end
end
