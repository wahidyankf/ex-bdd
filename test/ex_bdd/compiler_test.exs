defmodule ExBdd.CompilerTest do
  # Synchronous: the case-template tests below compile real test modules,
  # and a nested ExUnit run executes every module compiled since the
  # previous nested run anywhere in the suite — so compiling here must
  # stay out of the concurrent async phase and each compiled module must
  # be drained with run_isolated/1 in the same test.
  use ExUnit.Case, async: false
  use ExBdd.BehaviorCase.IsolatedCoordinator

  import ExUnit.CaptureIO

  alias ExBdd.Gherkin.Feature
  alias ExBdd.Gherkin.Scenario

  describe "warn_on_empty_feature/1" do
    test "warns when the feature has zero scenarios" do
      feature = %Feature{name: "empty", scenarios: [], tags: []}
      feature_2 = Map.put(feature, :file, "test/features/empty.feature")

      stderr = capture_io(:stderr, fn -> ExBdd.Compiler.warn_on_empty_feature(feature_2) end)

      assert stderr =~ "test/features/empty.feature"
      assert stderr =~ "zero scenarios"
    end

    test "is silent when the feature has at least one scenario" do
      feature = %Feature{
        name: "non-empty",
        scenarios: [%Scenario{name: "a", steps: [], tags: [], line: 1}],
        tags: []
      }

      feature_2 = Map.put(feature, :file, "test/features/non_empty.feature")

      stderr = capture_io(:stderr, fn -> ExBdd.Compiler.warn_on_empty_feature(feature_2) end)

      assert stderr == ""
    end
  end

  defmodule MarkerCase do
    use ExUnit.CaseTemplate

    using do
      quote do
        def __ex_bdd_case_template__, do: :marker_case
      end
    end
  end

  describe "compile_feature!/4 with a case template" do
    test "uses the configured ExUnit case template" do
      feature = %Feature{
        name: "case template",
        scenarios: [%Scenario{name: "a scenario", steps: [], tags: [], line: 1}],
        tags: []
      }

      feature_2 =
        Map.put(
          feature,
          :file,
          "test/features/case_template.feature"
        )

      registry = ExBdd.StepRegistry.new([], [])

      module = ExBdd.Compiler.compile_feature!(feature_2, registry, [], case_template: MarkerCase)

      assert function_exported?(module, :__ex_bdd_case_template__, 0)
      assert module.__ex_bdd_case_template__() == :marker_case
      assert function_exported?(module, :__step_registry__, 0)

      {result, _output} = ExBdd.BehaviorCase.run_isolated([module])
      assert result.total == 1
      assert result.failures == 0
    end

    test "generates a valid module for absolute paths with punctuation" do
      feature = %Feature{
        name: "absolute path",
        scenarios: [%Scenario{name: "a scenario", steps: [], tags: [], line: 1}],
        tags: []
      }

      feature_2 =
        Map.put(
          feature,
          :file,
          "/ex-bdd/nested specs/home-page.feature"
        )

      registry = ExBdd.StepRegistry.new([], [])

      module = ExBdd.Compiler.compile_feature!(feature_2, registry, [])

      assert is_atom(module)
      assert function_exported?(module, :__step_registry__, 0)

      {result, _output} = ExBdd.BehaviorCase.run_isolated([module])
      assert result.total == 1
      assert result.failures == 0
    end

    test "rejects a non-module case template" do
      feature = %Feature{name: "invalid case", scenarios: [], tags: []}
      feature_2 = Map.put(feature, :file, "invalid_case.feature")

      registry = ExBdd.StepRegistry.new([], [])

      assert_raise ArgumentError, ~r/:case_template must be a module/, fn ->
        ExBdd.Compiler.compile_feature!(feature_2, registry, [], case_template: "ExUnit.Case")
      end
    end
  end

  describe "compile_discovery!/2" do
    test "compiles a discovery result with a custom case template" do
      feature = %Feature{
        name: "discovery template",
        scenarios: [%Scenario{name: "a scenario", steps: [], tags: [], line: 1}],
        tags: []
      }

      feature_2 =
        Map.put(
          feature,
          :file,
          "test/features/discovery_template.feature"
        )

      discovery = %ExBdd.Discovery.DiscoveryResult{
        features: [feature_2],
        step_registry: ExBdd.StepRegistry.new([], []),
        hook_modules: []
      }

      [module] = ExBdd.Compiler.compile_discovery!(discovery, case_template: MarkerCase)

      assert function_exported?(module, :__ex_bdd_case_template__, 0)
      assert module.__ex_bdd_case_template__() == :marker_case

      {result, _output} = ExBdd.BehaviorCase.run_isolated([module])
      assert result.total == 1
      assert result.failures == 0
    end
  end

  describe "compile_all!/5 with feature files that would share a test module" do
    test "rejects both files and names them and the module they would generate" do
      features = [
        Map.put(
          %Feature{name: "checkout", scenarios: [], tags: []},
          :file,
          "features/checkout.feature"
        ),
        Map.put(
          %Feature{name: "checkout", scenarios: [], tags: []},
          :file,
          "features/checkout.feature.md"
        )
      ]

      registry = ExBdd.StepRegistry.new([], [])

      error =
        assert_raise ArgumentError, ~r/would generate the same test module/, fn ->
          ExBdd.Compiler.compile_all!(features, registry, [], nil, [])
        end

      assert error.message =~ "features/checkout.feature and features/checkout.feature.md"
    end
  end

  describe "compile_discovery!/1" do
    test "compiles nothing and returns no modules for a discovery with no features" do
      discovery = %ExBdd.Discovery.DiscoveryResult{
        features: [],
        step_registry: ExBdd.StepRegistry.new([]),
        hook_modules: []
      }

      assert ExBdd.Compiler.compile_discovery!(discovery) == []
    end
  end
end
