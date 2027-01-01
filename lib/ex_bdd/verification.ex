defmodule ExBdd.Verification do
  @moduledoc "Summary of a strictly verified feature corpus."

  @enforce_keys [:feature_count, :scenario_count, :step_count, :binding_count]
  defstruct [:feature_count, :scenario_count, :step_count, :binding_count]

  @type t :: %__MODULE__{
          feature_count: non_neg_integer(),
          scenario_count: non_neg_integer(),
          step_count: non_neg_integer(),
          binding_count: non_neg_integer()
        }
end

defmodule ExBdd.VerificationError do
  @moduledoc "Raised when a feature corpus is not completely implemented."

  defexception errors: []

  @impl Exception
  def message(%__MODULE__{errors: errors}) do
    "Behaviour verification failed:\n" <> Enum.map_join(errors, "\n", &"  * #{&1}")
  end
end

defmodule ExBdd.Verifier do
  @moduledoc false

  alias ExBdd.Discovery.DiscoveryResult
  alias ExBdd.Gherkin.Pickles
  alias ExBdd.Runtime
  alias ExBdd.StepRegistry
  alias ExBdd.Verification
  alias ExBdd.VerificationError

  @spec verify!(DiscoveryResult.t()) :: Verification.t()
  def verify!(%DiscoveryResult{} = discovery) do
    compiled = Enum.map(discovery.features, &{&1, Pickles.compile(&1).pickles})
    pickles = Enum.flat_map(compiled, &elem(&1, 1))

    {step_errors, used_bindings} = verify_steps(pickles, discovery)
    errors = all_errors(discovery, compiled, pickles, step_errors, used_bindings)

    if errors != [] do
      raise VerificationError, errors: errors
    end

    summary(discovery, pickles)
  end

  defp all_errors(discovery, compiled, pickles, step_errors, used_bindings) do
    corpus_errors(discovery, compiled, pickles) ++
      scenario_errors(discovery.features) ++
      step_errors ++ unused_binding_errors(discovery.step_registry, used_bindings)
  end

  defp summary(discovery, pickles) do
    step_count =
      pickles
      |> Enum.map(&length(&1.steps))
      |> Enum.sum()

    %Verification{
      feature_count: length(discovery.features),
      scenario_count: length(pickles),
      step_count: step_count,
      binding_count: length(StepRegistry.definitions(discovery.step_registry))
    }
  end

  defp corpus_errors(discovery, compiled, pickles) do
    definitions = StepRegistry.definitions(discovery.step_registry)

    corpus =
      []
      |> maybe_add(discovery.features == [], "No feature files were discovered")
      |> maybe_add(definitions == [], "No step bindings were discovered")
      |> maybe_add(
        discovery.features != [] and pickles == [],
        "No executable scenarios were found"
      )
      |> Enum.reverse()

    without_scenarios =
      for {feature, _feature_pickles} <- compiled,
          scenarios(feature) == [],
          do: "#{feature.file}: feature #{inspect(feature.name)} has no scenarios"

    without_executables =
      for {feature, feature_pickles} <- compiled,
          scenarios(feature) != [] and feature_pickles == [],
          do:
            "#{feature.file}: feature #{inspect(feature.name)} expands to no executable scenarios"

    corpus ++ without_scenarios ++ without_executables
  end

  defp scenario_errors(features) do
    Enum.flat_map(features, fn feature ->
      Enum.flat_map(scenarios(feature), &missing_phase_errors(feature, &1))
    end)
  end

  defp missing_phase_errors(feature, scenario) do
    keywords = Enum.map(scenario.steps, & &1.keyword)
    location = "#{feature.file}:#{scenario.line} scenario #{inspect(scenario.name)}"

    []
    |> maybe_add("When" not in keywords, "#{location} requires an explicit When step")
    |> maybe_add("Then" not in keywords, "#{location} requires an explicit Then step")
    |> Enum.reverse()
  end

  # Errors accumulate newest first; each builder reverses once at the end.
  defp verify_steps(pickles, discovery) do
    {errors, used} =
      Enum.reduce(pickles, {[], %{}}, &verify_pickle_steps(&1, &2, discovery))

    {Enum.reverse(errors), used}
  end

  defp verify_pickle_steps(pickle, accumulator, discovery) do
    Enum.reduce(pickle.steps, accumulator, fn pickle_step, {errors, used} ->
      # resolve/2 matches without converting arguments: parameter type
      # transforms are user code and run only when the step does.
      keys = Runtime.matching_definition_keys(pickle_step.text, discovery.step_registry)

      location =
        "#{pickle.uri}:#{pickle_step.step.line} scenario #{inspect(pickle.scenario_name)}, " <>
          "step #{inspect(pickle_step.text)}"

      case keys do
        [] ->
          {["#{location} has no matching binding" | errors], used}

        [key] ->
          {errors, Map.put(used, key, true)}

        multiple ->
          {["#{location} matches #{length(multiple)} bindings" | errors], used}
      end
    end)
  end

  defp unused_binding_errors(step_registry, used_bindings) do
    step_registry
    |> StepRegistry.definitions()
    |> Enum.reject(fn definition ->
      Map.has_key?(used_bindings, Runtime.definition_key(definition))
    end)
    |> Enum.map(fn definition ->
      "#{definition.file}:#{definition.line} binding #{StepRegistry.Definition.display_pattern(definition)} is not used"
    end)
  end

  defp scenarios(feature) do
    rules = Map.get(feature, :rules, [])
    feature.scenarios ++ Enum.flat_map(rules, & &1.scenarios)
  end

  defp maybe_add(errors, true, error), do: [error | errors]
  defp maybe_add(errors, false, _error), do: errors
end
