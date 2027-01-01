defmodule ExBdd.Integration.SharedStepsTest do
  # Integration proof that steps from several modules run in one scenario and share its context.
  use ExBdd.BehaviorCase, async: false

  @moduletag :integration

  defmodule AuthenticationSteps do
    use ExBdd.StepDefinition

    step "I am logged in as {string}", %{args: [user]} do
      %{current_user: user}
    end
  end

  defmodule ShoppingSteps do
    use ExBdd.StepDefinition

    step "I have {int} items in my cart", %{args: [count]} do
      %{cart_items: count}
    end
  end

  defmodule AccountSteps do
    use ExBdd.StepDefinition

    step "I view my account", context do
      Collector.record({:account, context.current_user, Map.get(context, :cart_items)})
      :ok
    end
  end

  # @scenario specs/behaviours/shared_steps_integration.feature: Using shared authentication steps
  # @scenario specs/behaviours/shared_steps_integration.feature: Shared steps with different parameters
  test "steps shared from several modules pass their context along a scenario" do
    run =
      run_feature(
        """
        Feature: shared steps
          Scenario: authentication steps
            Given I am logged in as "test@example.com"
            When I view my account

          Scenario: different parameters
            Given I am logged in as "admin@example.com"
            And I have 5 items in my cart
            When I view my account
        """,
        steps: [AuthenticationSteps, ShoppingSteps, AccountSteps],
        seed: 0
      )

    assert %{total: 2, failures: 0} = run

    assert run.events == [
             {:account, "test@example.com", nil},
             {:account, "admin@example.com", 5}
           ]
  end
end
