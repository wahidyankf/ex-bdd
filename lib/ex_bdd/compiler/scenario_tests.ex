defmodule ExBdd.Compiler.ScenarioTests do
  @moduledoc false

  # The quoted ExUnit test for one pickle.

  alias ExBdd.Compiler.Naming
  alias ExBdd.Gherkin.Pickle

  @doc false
  # The whole scenario lifecycle (before hooks, background, steps, after
  # hooks) runs inside the test body via the runtime — see
  # ExBdd.Runtime.run_scenario/3.
  @spec generate(Pickle.t(), map(), boolean()) :: Macro.t()
  def generate(%Pickle{} = pickle, feature, async) do
    # Generate tags for the scenario (its own tags plus inherited rule /
    # outline / examples tags — feature tags are module tags)
    tags = Enum.map(pickle.own_tags, fn tag -> quote(do: @tag(unquote(String.to_atom(tag)))) end)
    name = Naming.test_name(pickle)
    scenario_tag = Naming.scenario_tag(name)
    scenario_spec = scenario_spec(pickle, feature, async, name)

    quote do
      unquote_splicing(tags)
      @tag unquote(String.to_atom(scenario_tag))
      @tag scenario_line: unquote((pickle.scenario_line || 0) + 1)

      test unquote(name), exunit_context do
        ExBdd.Runtime.run_scenario(
          exunit_context,
          unquote(Macro.escape(scenario_spec)),
          __ex_bdd_runtime__()
        )
      end
    end
  end

  defp scenario_spec(pickle, feature, async, name) do
    %{
      feature_file: feature.file,
      feature_tags: feature.tags,
      # Scenario-level tags, distinguishable from feature tags (which become
      # @moduletag and are indistinguishable in the ExUnit context) — retry
      # tag precedence needs the two levels apart
      scenario_tags: pickle.own_tags,
      async: async,
      scenario_name: name,
      scenario_line: (pickle.scenario_line || 0) + 1,
      # ExBdd.Gherkin.PickleStep structs (step, pickle step id, from_background):
      # ExBdd.TestCase turns them into the test case's pickle steps
      pickle_steps: pickle.steps,
      pickle_id: pickle.id
    }
  end
end
