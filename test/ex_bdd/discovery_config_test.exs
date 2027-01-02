defmodule ExBdd.DiscoveryConfigTest do
  use ExUnit.Case, async: false

  # @scenario specs/behaviours/configuration.feature: config features, steps, and support set the discovery paths
  test "config features, steps, and support set the discovery paths" do
    # The settings of `config :ex_bdd`, injected so the application environment stays untouched.
    config = [
      features: ["test/fixtures/verification/valid.feature"],
      steps: ["test/fixtures/verification/steps.exs"],
      support: ["test/fixtures/configuration/support.exs"]
    ]

    result = ExBdd.Discovery.discover([], config)

    assert [feature] = result.features
    assert feature.name == "Strict verification"
    assert Module.safe_concat(["ExBdd", "VerificationFixtureSteps"]) in result.step_modules
    assert Module.safe_concat(["ExBdd", "ConfigurationFixture", "Hooks"]) in result.hook_modules
  end
end
