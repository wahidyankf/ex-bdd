Feature: Regular expression step definitions
  Steps can be implemented with regexes as well as cucumber expressions.

  # Behaviour: BH-43
  # Exemption(e2e): regex captures reach a step only through the step matcher; alternative-proof: test/integration/behavior/regex_steps_test.exs::regex captures arrive as strings
  @e2e-exempt
  Scenario: regex captures arrive as strings
    Given a basket holding 3 apples and 2 pears
    Then the regex basket total is "5"

  # Behaviour: BH-43
  # Exemption(e2e): regex captures reach a step only through the step matcher; alternative-proof: test/integration/behavior/regex_steps_test.exs::optional regex groups are nil when absent
  @e2e-exempt
  Scenario: optional regex groups are nil when absent
    Given a basket holding 4 apples
    Then the regex basket total is "4"
