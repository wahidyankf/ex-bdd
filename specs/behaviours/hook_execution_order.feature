@track_execution
Feature: Hook Execution Order
  To verify hooks run in the correct order

  Background:
    Given I record "background_step"

  # Behaviour: BH-21
  # Behaviour: BH-60
  # Exemption(e2e): hook order is observed only through the hook API calls; alternative-proof: test/integration/behavior/tag_hooks_test.exs::a before_scenario hook runs before the background and the scenario's steps
  @e2e-exempt
  Scenario: Verify execution order
    When I record "scenario_step"
    Then the execution order should be "feature_hook,background_step,scenario_step"

  # Behaviour: BH-57
  # Exemption(e2e): hook order is observed only through the hook API calls; alternative-proof: test/integration/behavior/hook_scope_test.exs::a global before-scenario hook runs for every scenario
  @e2e-exempt
  Scenario: A global before-scenario hook runs for every scenario
    Given the global before hook has run

  # Behaviour: BH-59
  @named-hooks
  # Exemption(e2e): hook order is observed only through the hook API calls; alternative-proof: test/integration/behavior/hook_expansion_test.exs::names allow several hooks of the same kind in one module
  @e2e-exempt
  Scenario: Named hooks of the same kind all run
    Given the named hooks have run
