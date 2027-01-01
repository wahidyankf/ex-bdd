Feature: Cucumber Messages output

  # Behaviour: BH-17
  # Exemption(e2e): the Messages stream is built only by ExBdd.Messages builders; alternative-proof: test/integration/behavior/messages_emission_test.exs::the builders and a run both produce Cucumber Messages envelopes
  @e2e-exempt
  Scenario: ExBdd.Messages builders produce Cucumber Messages envelopes
    When the Messages builders make a test run started envelope for "run-1"
    Then the built envelope is a testRunStarted envelope for "run-1"
    When the sub-run "a run with messages" runs
    Then the sub-run messages include an envelope "testRunStarted"
    And the sub-run messages include an envelope "testRunFinished"

  # Behaviour: BH-70
  # Exemption(e2e): the Messages stream is built only by ExBdd.Messages builders; alternative-proof: test/integration/behavior/messages_emission_test.exs::config :ex_bdd, :messages enables the sink through compile_features!
  @e2e-exempt
  @integration
  Scenario: config messages writes the Cucumber Messages stream
    When the features compile and run with the messages config
    Then the messages config file holds a testRunStarted envelope
