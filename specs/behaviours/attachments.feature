Feature: Attachments

# Behaviour: BH-62
# Behaviour: BH-63
# Exemption(e2e): attachments reach a run only via ExBdd.attach and the runner; alternative-proof: test/integration/behavior/attachments_test.exs::attach, log, and link each return the context unchanged
@e2e-exempt
Scenario: attach, log, and link return the context unchanged
  Given a context holding a value
  When I attach text, a log line, and a link
  Then the context still holds its value

  # Behaviour: BH-64
  # Exemption(e2e): attachments reach a run only via ExBdd.attach and the runner; alternative-proof: test/integration/behavior/attachments_test.exs::a failing scenario shows its attachment and writes it to the messages stream
  @e2e-exempt
  Scenario: Attachments show on failure and in the NDJSON stream
    When the sub-run "a scenario fails after an attachment" runs
    Then the sub-run has 1 failure and 0 passed
    And the sub-run output contains "Attachments:"
    And the sub-run output contains "* text/plain: a note"
    And the sub-run messages include an envelope "attachment"
