defmodule ExBdd.Runtime.Steps do
  @moduledoc false

  # Step execution: recording each step of a scenario, then matching and
  # running it.

  alias ExBdd.Gherkin.Step
  alias ExBdd.Messages.Emitter
  alias ExBdd.Runtime.StepErrors
  alias ExBdd.Runtime.StepInvocation
  alias ExBdd.StepRegistry
  alias ExBdd.TestCase

  @doc """
  Executes a step with the given context and step registry.

  Returns the updated context, or `{:halted, status, reason, context}` when
  the step signaled `:pending` or `:skipped` — the caller owns what happens
  to the rest of the scenario.

  Step hooks do not run through this entry point; they require the scenario
  runner's hook list (see `run_scenario/3`).
  """
  @spec execute_step(map(), Step.t(), StepRegistry.t()) ::
          map() | {:halted, :pending | :skipped, String.t() | nil, map()}
  def execute_step(context, step, step_registry) do
    do_execute_step(
      context,
      TestCase.pickle_test_step(step, step_registry),
      %{hooks: [], tags: [], msg: nil}
    )
  end

  @spec do_execute_step(map(), term(), map()) :: term()
  def do_execute_step(context, %TestCase.PickleTestStep{step: step} = pickle_test_step, exec) do
    # Message bookkeeping for this step (nil when messages are off)
    msg = Emitter.step_message(exec.msg, pickle_test_step)
    Emitter.step_started(msg)

    context =
      context
      |> Map.update(:step_history, [step], &append_step(&1, step))
      |> Map.put(:ex_bdd_phase, :step)
      |> put_step_message_ref(msg)

    # The step was matched against the step registry when the test case
    # was built; its arguments are converted now, so parameter type
    # transforms run only for steps that run, once per attempt
    case pickle_test_step.match do
      {:ok, definition} ->
        run_defined_step(context, step, definition, exec, msg)

      unmatched ->
        {error, stacktrace} = unmatched_error(unmatched, context, step, msg)
        :erlang.raise(:error, error, stacktrace)
    end
  end

  defp unmatched_error({:ambiguous, definitions}, context, step, msg),
    do: StepErrors.ambiguous(context, step, definitions, msg)

  defp unmatched_error(:undefined, context, step, msg),
    do: StepErrors.undefined(context, step, msg)

  # Step history is kept in execution order (oldest first).
  @spec append_step([term()], term()) :: [term()]
  defp append_step(history, step), do: Enum.reverse([step | Enum.reverse(history)])

  @spec run_defined_step(map(), term(), term(), map(), map() | nil) :: term()
  defp run_defined_step(context, step, definition, exec, msg) do
    # A raising transform fails this step
    args =
      StepInvocation.reporting_step_failure(msg, fn ->
        StepRegistry.args(definition, step.text)
      end)

    # Prepare context with step arguments; :step is visible to step
    # hooks and the step body alike
    context =
      context
      |> StepInvocation.prepare_context(args, step)
      |> Map.put(:step, step)

    outcome = StepInvocation.run_matched_step(context, step, definition, exec, msg)

    case outcome do
      {:halted, status, reason, _ctx} -> Emitter.step_finished(msg, status, reason)
      _ctx -> Emitter.step_finished(msg, :passed)
    end

    outcome
  end

  # Attachments recorded inside the step body reference this step's message
  # ids (see ExBdd.attach/4).
  @spec put_step_message_ref(map(), map() | nil) :: map()
  def put_step_message_ref(context, nil), do: context

  def put_step_message_ref(context, msg) do
    Map.put(context, :ex_bdd_message_ref, %{
      test_case_started_id: msg.test_case_started_id,
      test_step_id: msg.test_step_id
    })
  end

  # The scenario-level attachment reference: hooks attach against the test
  # case only (no step id); steps override this with put_step_message_ref/2.
  @spec message_ref(map() | nil) :: map() | nil
  def message_ref(nil), do: nil

  def message_ref(session), do: %{test_case_started_id: session.case_started_id}
end
