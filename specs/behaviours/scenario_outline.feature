Feature: Scenario Outline Support

  # Behaviour: BH-26
  # Exemption(e2e): outline expansion reaches a run only through the parser; alternative-proof: test/integration/behavior/rules_and_outlines_test.exs::every row of every Examples block runs with its own values
  @e2e-exempt
  Scenario Outline: Adding numbers
    Given I have number <a>
    And I have number <b>
    When I add the numbers
    Then the result should be <sum>

    Examples:
      | a | b | sum |
      | 1 | 2 | 3   |
      | 5 | 3 | 8   |

    Examples: larger numbers
      | a  | b  | sum |
      | 10 | 20 | 30  |

  # Behaviour: BH-27
  @tagged-outline
  # Exemption(e2e): outline expansion reaches a run only through the parser; alternative-proof: test/integration/behavior/rules_and_outlines_test.exs::the rows of tagged Examples blocks run with their block's tag
  @e2e-exempt
  Scenario Outline: Tagged example
    Given I have value <value>
    Then I see result <result>

    @smoke
    Examples: smoke tests
      | value | result |
      | foo   | FOO    |

    @regression
    Examples: regression tests
      | value | result |
      | bar   | BAR    |
