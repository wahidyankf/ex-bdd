# Integration tests live under test/integration/ and run only with `--include integration`.
# End-to-end tests live under test/e2e/ and run only with `--include e2e`.
ExUnit.configure(exclude: [:integration, :e2e])

# The repository-owned hermeticity check (Tools.Credo.HermeticUnitTest) is loaded here, so
# its unit tests in test/tools/ call it without reading any file themselves.
hermetic_check = Path.expand("../tools/credo/hermetic_unit_test.ex", __DIR__)
Code.require_file(hermetic_check)

# Start ExUnit
ExUnit.start()

# Compile ExBdd features into tests
# Step and support globs are the discovery defaults, plus test/integration/steps for the steps that write files (C12).
ExBdd.compile_features!(
  features: ["specs/behaviours/**/*.feature"],
  steps: ["test/features/step_definitions/**/*.exs", "test/integration/steps/**/*.exs"],
  support: ["test/features/support/**/*.exs"]
)
