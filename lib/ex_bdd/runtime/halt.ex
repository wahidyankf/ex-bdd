defmodule ExBdd.Runtime.Halt do
  @moduledoc false

  # How a scenario stops early. A skipped scenario is not a failure: it prints
  # a one-line notice and the test passes (ExUnit has no runtime-skip API, so
  # the run's summary counts it as passed). Pending is unfinished work and
  # fails the scenario.

  alias ExBdd.Notice
  alias ExBdd.PendingStepError
  alias ExBdd.Runtime.Failures

  # :skipped_steps holds the unexecuted steps as ExBdd.Gherkin.Step structs
  @spec put_skipped_steps(map(), [term()]) :: map()
  def put_skipped_steps(context, pickle_test_steps) do
    Map.put(context, :skipped_steps, Enum.map(pickle_test_steps, & &1.step))
  end

  @spec halt_scenario(map(), :skipped | :pending, String.t() | nil, term(), map()) :: map()
  def halt_scenario(context, :skipped, reason, _source, scenario) do
    suffix = if reason, do: " — #{reason}", else: ""

    Notice.print(
      "ExBdd: skipped scenario \"#{scenario.scenario_name}\" " <>
        "(#{scenario.feature_file}:#{scenario.scenario_line})#{suffix}"
    )

    context
  end

  def halt_scenario(context, :pending, reason, source, scenario) do
    error =
      PendingStepError.new(source, reason, scenario.feature_file, scenario.scenario_name)

    stacktrace =
      case source do
        {:step, step} ->
          Failures.scenario_stacktrace(context, step, Failures.current_stacktrace())

        :before_hook ->
          Failures.current_stacktrace()
      end

    :erlang.raise(:error, error, stacktrace)
  end
end
