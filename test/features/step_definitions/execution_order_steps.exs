defmodule ExecutionOrderSteps do
  use ExBdd.StepDefinition
  import ExUnit.Assertions

  step "I record {string}", %{args: [event]} = context do
    events = Map.get(context, :events, [])
    {:ok, Map.put(context, :events, [event | events])}
  end

  step "the execution order should be {string}", %{args: [expected]} = context do
    actual =
      context.events
      |> Enum.reverse()
      |> Enum.join(",")

    assert actual == expected, "Expected #{expected} but got #{actual}"
    {:ok, context}
  end

  step "the named hooks have run", context do
    assert context[:first_named] == true
    assert context[:second_named] == true
    context
  end
end
