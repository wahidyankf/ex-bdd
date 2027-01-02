defmodule ConfigurationSteps do
  use ExBdd.StepDefinition
  import ExUnit.Assertions

  # The settings of `config :ex_bdd`, injected so the application environment stays untouched.
  @config [
    features: ["test/fixtures/verification/valid.feature"],
    steps: ["test/fixtures/verification/steps.exs"],
    support: ["test/fixtures/configuration/support.exs"]
  ]

  step "discovery runs with the config features, steps, and support set to fixtures", context do
    Map.put(context, :discovered, ExBdd.Discovery.discover([], @config))
  end

  step "discovery found {int} feature(s) named {string}", %{args: [count, name]} = context do
    features = context.discovered.features
    assert length(features) == count
    assert Enum.all?(features, &(&1.name == name))
    context
  end

  step "discovery loaded the step module {string}", %{args: [module]} = context do
    assert Module.safe_concat([module]) in context.discovered.step_modules
    context
  end

  step "discovery loaded the support module {string}", %{args: [module]} = context do
    assert Module.safe_concat([module]) in context.discovered.hook_modules
    context
  end
end
