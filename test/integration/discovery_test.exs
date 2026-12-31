defmodule ExBdd.DiscoveryTest do
  use ExUnit.Case, async: false
  alias ExBdd.Discovery
  alias ExBdd.StepRegistry
  alias ExBdd.StepRegistry.Definition
  @moduletag :integration

  describe "discover/1 with syntax errors" do
    test "propagates syntax errors during step discovery instead of silencing them" do
      temp_dir = Path.join(System.tmp_dir(), "discover_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "step_definitions")
      File.mkdir_p!(step_dir)

      # Create a step file with syntax error
      invalid_file = Path.join(step_dir, "syntax_error.exs")

      File.write!(invalid_file, """
      defmodule SyntaxErrorSteps do
        use ExBdd.StepDefinition

        # Missing 'do' - syntax error
        step "I have syntax error", context
          context
        end
      end
      """)

      try do
        # Discovery should fail with syntax error, not return nil
        # This verifies the fix for not silencing import errors
        assert_raise SyntaxError, fn ->
          Discovery.discover(steps: [Path.join(step_dir, "*.exs")])
        end
      after
        File.rm_rf(temp_dir)
      end
    end

    test "successfully discovers valid step definitions" do
      temp_dir = Path.join(System.tmp_dir(), "discover_valid_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "step_definitions")
      File.mkdir_p!(step_dir)

      # Create a valid step file
      valid_file = Path.join(step_dir, "valid_steps.exs")

      File.write!(valid_file, """
      defmodule ValidDiscoverySteps do
        use ExBdd.StepDefinition

        step "I am a valid step", context do
          context
        end
      end
      """)

      try do
        # Discovery should succeed
        result = Discovery.discover(steps: [Path.join(step_dir, "*.exs")])

        assert %Discovery.DiscoveryResult{} = result
        assert length(result.step_modules) == 1

        assert {:ok, %Definition{module: ValidDiscoverySteps}, []} =
                 StepRegistry.match(result.step_registry, "I am a valid step")
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 feature discovery" do
    test "discovers feature files from patterns" do
      temp_dir = Path.join(System.tmp_dir(), "feature_discover_#{:rand.uniform(10_000)}")
      File.mkdir_p!(temp_dir)

      feature_file = Path.join(temp_dir, "example.feature")

      File.write!(feature_file, """
      Feature: Example feature
        Scenario: Example scenario
          Given a step
      """)

      try do
        result = Discovery.discover(features: [Path.join(temp_dir, "*.feature")], steps: [])

        assert length(result.features) == 1
        [feature] = result.features
        assert feature.name == "Example feature"
        assert feature.file == feature_file
      after
        File.rm_rf(temp_dir)
      end
    end

    test "discovers multiple feature files" do
      temp_dir = Path.join(System.tmp_dir(), "multi_feature_#{:rand.uniform(10_000)}")
      File.mkdir_p!(temp_dir)

      first_feature_path = Path.join(temp_dir, "first.feature")

      File.write!(first_feature_path, """
      Feature: First feature
        Scenario: First scenario
          Given a step
      """)

      second_feature_path = Path.join(temp_dir, "second.feature")

      File.write!(second_feature_path, """
      Feature: Second feature
        Scenario: Second scenario
          Given another step
      """)

      try do
        result = Discovery.discover(features: [Path.join(temp_dir, "*.feature")], steps: [])

        assert length(result.features) == 2

        names =
          result.features
          |> Enum.map(& &1.name)
          |> Enum.sort()

        assert names == ["First feature", "Second feature"]
      after
        File.rm_rf(temp_dir)
      end
    end

    # @scenario specs/behaviours/markdown_feature_files.feature: Markdown features are found and run like plain ones
    test "discovers Markdown feature files alongside plain ones, each with its own parser" do
      temp_dir = Path.join(System.tmp_dir(), "md_feature_#{:rand.uniform(10_000)}")
      File.mkdir_p!(temp_dir)

      plain_feature_path = Path.join(temp_dir, "plain.feature")

      File.write!(plain_feature_path, """
      Feature: Plain feature
        Scenario: Plain scenario
          Given a step
      """)

      markdown_feature_md_path = Path.join(temp_dir, "markdown.feature.md")

      File.write!(markdown_feature_md_path, """
      # Feature: Markdown feature

      Prose the Markdown parser ignores.

      ## Scenario: Markdown scenario

      * Given a step
      """)

      try do
        # The same two-pattern shape as the discovery defaults.
        result =
          Discovery.discover(
            features: [Path.join(temp_dir, "*.feature"), Path.join(temp_dir, "*.feature.md")],
            steps: []
          )

        names =
          result.features
          |> Enum.map(& &1.name)
          |> Enum.sort()

        assert names == ["Markdown feature", "Plain feature"]

        markdown = Enum.find(result.features, &(&1.name == "Markdown feature"))
        assert [%{steps: [%{text: "a step"}]}] = markdown.scenarios
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 step registry" do
    test "builds registry with module and metadata" do
      temp_dir = Path.join(System.tmp_dir(), "registry_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "steps")
      File.mkdir_p!(step_dir)

      my_steps_exs_path = Path.join(step_dir, "my_steps.exs")

      File.write!(my_steps_exs_path, """
      defmodule RegistryTestSteps#{:rand.uniform(10_000)} do
        use ExBdd.StepDefinition

        step "I have {int} items", context do
          context
        end
      end
      """)

      try do
        result = Discovery.discover(steps: [Path.join(step_dir, "*.exs")])

        assert {:ok, definition, [3]} = StepRegistry.match(result.step_registry, "I have 3 items")
        assert [definition.module] == result.step_modules
        assert Path.basename(definition.file) == "my_steps.exs"
        assert definition.line == 4
      after
        File.rm_rf(temp_dir)
      end
    end

    # @scenario specs/behaviours/shared_steps_integration.feature: Shared steps with different parameters
    # @scenario specs/behaviours/shared_steps_integration.feature: Using shared authentication steps
    test "combines steps from multiple modules" do
      temp_dir = Path.join(System.tmp_dir(), "multi_module_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)

      first_steps_exs_path = Path.join(step_dir, "first_steps.exs")

      File.write!(first_steps_exs_path, """
      defmodule FirstModuleSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "step from first module", context do
          context
        end
      end
      """)

      second_steps_exs_path = Path.join(step_dir, "second_steps.exs")

      File.write!(second_steps_exs_path, """
      defmodule SecondModuleSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "step from second module", context do
          context
        end
      end
      """)

      try do
        result = Discovery.discover(steps: [Path.join(step_dir, "*.exs")])

        assert length(result.step_modules) == 2

        assert {:ok, _definition, []} =
                 StepRegistry.match(result.step_registry, "step from first module")

        assert {:ok, _definition, []} =
                 StepRegistry.match(result.step_registry, "step from second module")
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 duplicate step detection" do
    test "raises on duplicate step definitions" do
      temp_dir = Path.join(System.tmp_dir(), "duplicate_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)

      a_steps_exs_path = Path.join(step_dir, "a_steps.exs")

      File.write!(a_steps_exs_path, """
      defmodule DuplicateASteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "I am duplicated", context do
          context
        end
      end
      """)

      b_steps_exs_path = Path.join(step_dir, "b_steps.exs")

      File.write!(b_steps_exs_path, """
      defmodule DuplicateBSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "I am duplicated", context do
          context
        end
      end
      """)

      try do
        assert_raise RuntimeError, ~r/Duplicate step definition/, fn ->
          Discovery.discover(steps: [Path.join(step_dir, "*.exs")])
        end
      after
        File.rm_rf(temp_dir)
      end
    end

    test "raises on duplicate regex step definitions" do
      temp_dir = Path.join(System.tmp_dir(), "duplicate_regex_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)

      a_steps_exs_path = Path.join(step_dir, "a_steps.exs")

      File.write!(a_steps_exs_path, """
      defmodule DuplicateRegexASteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step ~r/^I am duplicated$/, context do
          context
        end
      end
      """)

      b_steps_exs_path = Path.join(step_dir, "b_steps.exs")

      File.write!(b_steps_exs_path, """
      defmodule DuplicateRegexBSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step ~r/^I am duplicated$/, context do
          context
        end
      end
      """)

      try do
        assert_raise RuntimeError, ~r/Duplicate step definition.*I am duplicated/s, fn ->
          Discovery.discover(steps: [Path.join(step_dir, "*.exs")])
        end
      after
        File.rm_rf(temp_dir)
      end
    end

    test "duplicate error includes file and line information" do
      temp_dir = Path.join(System.tmp_dir(), "dup_info_test_#{:rand.uniform(10_000)}")
      step_dir = Path.join(temp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)

      first_exs_path = Path.join(step_dir, "first.exs")

      File.write!(first_exs_path, """
      defmodule DupInfoFirst#{rand_suffix} do
        use ExBdd.StepDefinition

        step "duplicate pattern", context do
          context
        end
      end
      """)

      second_exs_path = Path.join(step_dir, "second.exs")

      File.write!(second_exs_path, """
      defmodule DupInfoSecond#{rand_suffix} do
        use ExBdd.StepDefinition

        step "duplicate pattern", context do
          context
        end
      end
      """)

      try do
        error =
          assert_raise RuntimeError, fn ->
            Discovery.discover(steps: [Path.join(step_dir, "*.exs")])
          end

        assert error.message =~ "First defined in:"
        assert error.message =~ "Also defined in:"
        assert error.message =~ "duplicate pattern"
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 with hook errors" do
    test "propagates syntax errors during hook discovery" do
      temp_dir = Path.join(System.tmp_dir(), "hook_error_test_#{:rand.uniform(10_000)}")
      support_dir = Path.join(temp_dir, "support")
      File.mkdir_p!(support_dir)

      invalid_file = Path.join(support_dir, "bad_hooks.exs")

      File.write!(invalid_file, """
      defmodule BadHooks do
        use ExBdd.Hooks

        before_scenario context
          {:ok, context}
        end
      end
      """)

      try do
        assert_raise SyntaxError, fn ->
          Discovery.discover(
            support: [Path.join(support_dir, "*.exs")],
            steps: [],
            features: []
          )
        end
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 with feature parse errors" do
    test "propagates parse errors from invalid feature files" do
      temp_dir = Path.join(System.tmp_dir(), "feature_error_test_#{:rand.uniform(10_000)}")
      File.mkdir_p!(temp_dir)

      invalid_file = Path.join(temp_dir, "invalid.feature")
      File.write!(invalid_file, "This is not valid Gherkin at all")

      try do
        assert_raise ExBdd.Gherkin.ParseError, fn ->
          Discovery.discover(
            features: [Path.join(temp_dir, "*.feature")],
            steps: [],
            support: []
          )
        end
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "discover/1 repeated discovery" do
    @tag :tmp_dir
    test "returns the same results when files were already loaded", %{tmp_dir: tmp_dir} do
      step_dir = Path.join(tmp_dir, "steps")
      support_dir = Path.join(tmp_dir, "support")
      File.mkdir_p!(step_dir)
      File.mkdir_p!(support_dir)

      rand_suffix = :rand.uniform(10_000)

      steps_exs_path = Path.join(step_dir, "steps.exs")

      File.write!(steps_exs_path, """
      defmodule RediscoverSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "a rediscovered step", context do
          context
        end
      end
      """)

      hooks_exs_path = Path.join(support_dir, "hooks.exs")

      File.write!(hooks_exs_path, """
      defmodule RediscoverHooks#{rand_suffix} do
        use ExBdd.Hooks

        before_scenario context do
          {:ok, context}
        end
      end
      """)

      opts = [
        steps: [Path.join(step_dir, "*.exs")],
        support: [Path.join(support_dir, "*.exs")],
        features: []
      ]

      first = Discovery.discover(opts)
      # Code.require_file/1 returns nil for already-loaded files, so a
      # second pass must serve modules from the cache instead of crashing
      # or dropping them
      second = Discovery.discover(opts)

      assert second.step_modules == first.step_modules
      assert second.hook_modules == first.hook_modules

      assert {:ok, %Definition{module: module}, []} =
               StepRegistry.match(second.step_registry, "a rediscovered step")

      assert [module] == first.step_modules
    end

    @tag :tmp_dir
    test "serves the cache when a later pass spells the path differently", %{tmp_dir: tmp_dir} do
      step_dir = Path.join(tmp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)

      steps_exs_path = Path.join(step_dir, "steps.exs")

      File.write!(steps_exs_path, """
      defmodule RespellSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "a respelled step", context do
          context
        end
      end
      """)

      base_opts = [support: [], features: []]

      first = Discovery.discover([{:steps, [Path.join(step_dir, "*.exs")]} | base_opts])

      # Code.require_file/1 dedupes on the expanded path, so a different
      # spelling of the same file must hit the same cache entry. Relative
      # vs. absolute survives Path.wildcard (which normalizes "/./" away);
      # ExUnit's tmp_dir lives under the project root, so a relative
      # spelling exists
      relative_dir = Path.relative_to_cwd(step_dir)
      respelled_pattern = Path.join(relative_dir, "*.exs")
      refute Path.type(respelled_pattern) == :absolute
      second = Discovery.discover([{:steps, [respelled_pattern]} | base_opts])

      assert second.step_modules == first.step_modules
      assert {:ok, _definition, []} = StepRegistry.match(second.step_registry, "a respelled step")
    end

    @tag :tmp_dir
    test "fails loudly when a file was loaded by someone other than discovery", %{
      tmp_dir: tmp_dir
    } do
      step_dir = Path.join(tmp_dir, "steps")
      File.mkdir_p!(step_dir)

      rand_suffix = :rand.uniform(10_000)
      step_file = Path.join(step_dir, "steps.exs")

      File.write!(step_file, """
      defmodule PreloadedSteps#{rand_suffix} do
        use ExBdd.StepDefinition

        step "a preloaded step", context do
          context
        end
      end
      """)

      Code.require_file(step_file)

      # Discovery can't know which modules the earlier load defined, so it
      # must not silently produce an empty registry
      assert_raise RuntimeError, ~r/already loaded before ExBdd discovery/, fn ->
        Discovery.discover(
          steps: [Path.join(step_dir, "*.exs")],
          support: [],
          features: []
        )
      end
    end
  end

  describe "discover/1 with empty patterns" do
    test "returns empty results for non-matching patterns" do
      result =
        Discovery.discover(
          features: ["nonexistent/**/*.feature"],
          steps: ["nonexistent/**/*.exs"],
          support: ["nonexistent/**/*.exs"]
        )

      assert result.features == []
      assert result.step_modules == []
      assert StepRegistry.definitions(result.step_registry) == []
      assert result.hook_modules == []
      assert result.parameter_types == %{}
    end
  end

  describe "discover/1 parameter types" do
    test "exposes the registry parameter types on the result" do
      temp_dir =
        Path.join(System.tmp_dir(), "discover_types_test_#{System.unique_integer([:positive])}")

      support_dir = Path.join(temp_dir, "support")
      File.mkdir_p!(support_dir)
      support_file = Path.join(support_dir, "parameter_types.exs")
      suffix = System.unique_integer([:positive])

      File.write!(support_file, """
      defmodule DiscoveryTypes#{suffix} do
        use ExBdd.ParameterTypes

        parameter_type(:shade, regexp: ~r/red|blue/)
      end
      """)

      try do
        result =
          Discovery.discover(
            features: [],
            steps: [],
            support: [support_file]
          )

        assert %{name: "shade", transform: nil} = Map.fetch!(result.parameter_types, "shade")
        assert Regex.source(Map.fetch!(result.parameter_types, "shade").regexp) == "red|blue"
        assert result.parameter_types == StepRegistry.parameter_types(result.step_registry)
      after
        File.rm_rf(temp_dir)
      end
    end
  end

  describe "config keys set the discovery paths" do
    # @scenario specs/behaviours/configuration.feature: config features, steps, and support set the discovery paths
    test "config features, steps, and support set the discovery paths" do
      temp_dir = Path.join(System.tmp_dir(), "config_discover_#{:rand.uniform(10_000)}")
      File.mkdir_p!(temp_dir)
      feature = Path.join(temp_dir, "configured.feature")
      steps = Path.join(temp_dir, "configured_steps.exs")
      support = Path.join(temp_dir, "configured_support.exs")

      File.write!(
        feature,
        "Feature: Configured on disk\n  Scenario: a configured scenario\n    Given a configured step\n"
      )

      File.write!(
        steps,
        "defmodule ExBdd.Integration.ConfiguredSteps do\n  use ExBdd.StepDefinition\n\n  step \"a configured step\", _context do\n    :ok\n  end\nend\n"
      )

      File.write!(
        support,
        "defmodule ExBdd.Integration.ConfiguredHooks do\n  use ExBdd.Hooks\n\n  before_scenario _context do\n    :ok\n  end\nend\n"
      )

      keys = [:features, :steps, :support]
      previous = Map.new(keys, &{&1, Application.get_env(:ex_bdd, &1)})
      Application.put_env(:ex_bdd, :features, [feature])
      Application.put_env(:ex_bdd, :steps, [steps])
      Application.put_env(:ex_bdd, :support, [support])

      try do
        result = Discovery.discover()

        assert [configured] = result.features
        assert configured.name == "Configured on disk"

        assert Module.safe_concat(["ExBdd", "Integration", "ConfiguredSteps"]) in result.step_modules

        assert Module.safe_concat(["ExBdd", "Integration", "ConfiguredHooks"]) in result.hook_modules
      after
        Enum.each(previous, &restore_env/1)
        File.rm_rf(temp_dir)
      end
    end

    defp restore_env({key, nil}), do: Application.delete_env(:ex_bdd, key)
    defp restore_env({key, value}), do: Application.put_env(:ex_bdd, key, value)
  end
end
