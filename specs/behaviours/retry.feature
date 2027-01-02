Feature: Retrying flaky scenarios

# Behaviour: BH-65
@retry-1
# Exemption(e2e): retry is applied only by the runner under its config API; alternative-proof: test/integration/behavior/retry_on_disk_test.exs::a flaky scenario eventually passes on disk
@e2e-exempt
Scenario: a flaky scenario eventually passes
  Given a flaky step that passes on the second attempt

# Behaviour: BH-66
@retry-1
# Exemption(e2e): retry is applied only by the runner under its config API; alternative-proof: test/integration/behavior/retry_on_disk_test.exs::a retried attempt is numbered from one on disk
@e2e-exempt
Scenario: a retried attempt is numbered from one
  Given a step that fails only on its first attempt

  # Behaviour: BH-67
  # Exemption(e2e): retry is applied only by the runner under its config API; alternative-proof: test/integration/behavior/retry_on_disk_test.exs::a config retry limit applies to a scenario with no retry tag on disk
  @e2e-exempt
  Scenario: A retry limit set in config applies to a scenario with no retry tag
    When the sub-run "a retry limit set in config" runs
    Then the sub-run has 0 failures and 1 passed
    And the sub-run events are "attempt; attempt; attempt"

  # Behaviour: BH-68
  # Exemption(e2e): retry is applied only by the runner under its config API; alternative-proof: test/integration/behavior/run_outcomes_test.exs::undefined, ambiguous, and pending scenarios are not retried
  @e2e-exempt
  Scenario: Undefined, ambiguous, and pending scenarios are not retried
    When the sub-run "undefined, ambiguous, and pending scenarios under a retry limit" runs
    Then the sub-run has 3 failures and 0 passed
    And the sub-run events are "pending_attempt"
    And the sub-run output does not contain "ExBdd: retrying scenario"
