Feature: Installing ExBdd with mix ex_bdd.install

  # Behaviour: BH-74
  # Exemption(e2e): a library ships no running program for an end-to-end run to drive; alternative-proof: test/integration/consumer_project_test.exs::mix ex_bdd.install wires test_helper.exs and mix.exs
  @e2e-exempt
  Scenario: mix ex_bdd.install wires test_helper.exs and mix.exs
    When the ex_bdd.install task runs on a new project
    Then test_helper.exs calls ExBdd.compile_features!
    And mix.exs points its test paths at the step definitions and support
