Feature: Markdown feature files

  # Behaviour: BH-35
  # Behaviour: BH-75
  # Exemption(e2e): a library ships no running program for an end-to-end run to drive; alternative-proof: test/integration/consumer_project_test.exs::Markdown features are found and run like plain ones
  @e2e-exempt
  Scenario: Markdown features are found and run like plain ones
    Given a Markdown feature file with a scenario and an outline with a table
    When it is discovered alongside a plain feature file
    Then the discovered features include the Markdown feature file
    And the sub-run "a Markdown feature file" runs
    And the sub-run records 5 fixture steps
