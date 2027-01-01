Feature: Step return value handling

Background:
  Given initial context is empty

# Behaviour: BH-45
# Exemption(e2e): step return values reach the runner only through its API; alternative-proof: test/integration/behavior/return_values_test.exs::a step that returns a map merges it into the context
@e2e-exempt
Scenario: Return a map directly
  When I return a map directly with value "direct"
  Then I should see value "direct" in the context

# Behaviour: BH-45
# Exemption(e2e): step return values reach the runner only through its API; alternative-proof: test/integration/behavior/return_values_test.exs::an :ok return leaves the context as it was
@e2e-exempt
Scenario: Return an :ok atom
  When I return an :ok atom
  Then the initial context should be preserved

# Behaviour: BH-45
# Exemption(e2e): step return values reach the runner only through its API; alternative-proof: test/integration/behavior/return_values_test.exs::an {:ok, map} return merges the map into the context
@e2e-exempt
Scenario: Return {:ok, map} tuple
  When I return a tuple with value "tuple"
  Then I should see value "tuple" in the context

# Behaviour: BH-45
# Exemption(e2e): step return values reach the runner only through its API; alternative-proof: test/integration/behavior/return_values_test.exs::a keyword list return merges into the context
@e2e-exempt
Scenario: Return keyword list
  When I return a keyword list with value "keyword"
  Then I should see value "keyword" in the context
