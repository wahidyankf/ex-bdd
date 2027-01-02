Feature: Parameter extraction

# Behaviour: BH-37
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::{int}, {float}, and {string} arrive converted
@e2e-exempt
Scenario: Testing different parameter types
  Given a number 42
  And a decimal 3.14
  When I click "Submit" on the form
  Then I should see "Success" message on the dashboard

# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::{atom} arrives as an atom
@e2e-exempt
Scenario: Atom parameter extraction
  Given status is pending
  Then the status should be the atom pending

# Behaviour: BH-39
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::optional text in a pattern matches with and without it
@e2e-exempt
Scenario: Optional text for pluralization
  Given I have 1 cucumber
  And I have 5 cucumbers
  Then the total cucumber count should be 6

# Behaviour: BH-44
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::click/tap matches the first option
@e2e-exempt
Scenario: Alternation matching
  Given I am on the home page
  When I click the submit button
  Then I should have interacted

# Behaviour: BH-38
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::an {int?} parameter is nil when absent and an integer when present
@e2e-exempt
Scenario: Optional parameter arrives as nil when absent
  Given the carton holds  eggs
  Then the egg count is nil
  Given the carton holds 6 eggs
  Then the egg count is 6

# Behaviour: BH-40
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::escaped braces, slashes, and parentheses match literal step text
@e2e-exempt
Scenario: Escaped characters in a step pattern match literal step text
  When a literal {brace} and a path/to/file with call()
  Then the literal step has run

# Behaviour: BH-44
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::click/tap matches the second word
@e2e-exempt
Scenario: Alternation matches the second word of click/tap
  Given I am on the home page
  When I tap the submit button
  Then I should have interacted

# Behaviour: BH-42
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_types_test.exs::custom types combine with built-ins; no-transform types yield strings
@e2e-exempt
Scenario: A custom parameter type without capture groups gets the whole match
  Given seat 12C is reserved
  Then the reserved seat is "12C"

# Behaviour: BH-13
# Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_expressions_test.exs::a compiled expression returns typed arguments, or :no_match
@e2e-exempt
Scenario: The expression API returns typed arguments for matching text
  Given the expression "I have {int} items" is compiled
  When the compiled expression matches "I have 42 items"
  Then the match result is "{:match, [42]}"
  When the compiled expression matches "I have no items"
  Then the match result is ":no_match"

  # Behaviour: BH-12
  # Exemption(e2e): parameter expressions match only through ExBdd.Expression; alternative-proof: test/integration/behavior/parameter_types_test.exs::a step using an unregistered type is undefined, with a suggestion
  @e2e-exempt
  Scenario: A step with an unregistered parameter type is reported undefined
    When the sub-run "a step with an unregistered parameter type" runs
    Then the sub-run has 1 failure and 0 passed
    And the sub-run output contains "No matching step definition found"
    And the sub-run warning contains "undefined parameter type {airport}"
