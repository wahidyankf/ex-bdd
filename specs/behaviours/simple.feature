Feature: Simple feature

# Behaviour: BH-01
# Exemption(e2e): a plain step runs only through the runner API; alternative-proof: test/integration/behavior/messages_emission_test.exs::a passing run emits the full stream in order
@e2e-exempt
Scenario: Runs a simple step
  Given a simple step

# Behaviour: BH-34
# Exemption(e2e): a plain step runs only through the runner API; alternative-proof: test/integration/behavior/keyword_steps_test.exs::a But step runs like an And step on disk
@e2e-exempt
Scenario: But steps run like And steps
  Given a simple step
  But a simple step
