defmodule ExBdd.Runtime.Attempt do
  @moduledoc false

  # One attempt at a scenario, with a fresh context: the before-all merge, the
  # before hooks, the background steps, the scenario steps, and the after
  # hooks. Retrying and the attempt's message session belong to the caller.

  alias ExBdd.BeforeAllError
  alias ExBdd.Hooks
  alias ExBdd.Messages.Emitter
  alias ExBdd.Messages.HookBracket
  alias ExBdd.Runtime.Halt
  alias ExBdd.Runtime.StepInvocation
  alias ExBdd.Runtime.Steps

  # The before_all result (computed once per run, before the message session
  # opened) reaches every scenario; a failure fails every scenario before any
  # scenario hook or step runs.
  @spec run_single_attempt(map(), map(), map(), pos_integer()) :: map()
  def run_single_attempt(exunit_context, scenario, exec, attempt) do
    exunit_context
    |> attempt_context(scenario, exec, attempt)
    |> merge_before_all(exec.before_all)
    |> run_before_hooks(scenario, exec)
  end

  # :ex_bdd_phase tracks where in the lifecycle the context currently
  # is — attachments use it for attribution (see ExBdd.attach/4);
  # :ex_bdd_message_ref carries the current attempt's testCaseStarted id
  # so attachments recorded from hooks land in the message stream
  defp attempt_context(exunit_context, scenario, exec, attempt) do
    Map.merge(exunit_context, %{
      step_history: [],
      feature_file: scenario.feature_file,
      feature_tags: scenario.feature_tags,
      scenario_tags: exec.scenario_tags,
      async: scenario.async,
      scenario_name: scenario.scenario_name,
      scenario_line: scenario.scenario_line,
      ex_bdd_phase: :before_scenario,
      ex_bdd_message_ref: Steps.message_ref(exec.msg),
      retry_attempt: attempt
    })
  end

  defp merge_before_all(context, {:ok, before_all_context}),
    do: Map.merge(context, before_all_context)

  defp merge_before_all(_context, {:error, message}), do: raise(BeforeAllError, message)

  defp run_before_hooks(context, scenario, exec) do
    test_case = exec.test_case

    case Hooks.run_before_hooks(test_case.before_hooks, context, HookBracket.around(exec.msg)) do
      {:error, reason, hook_name} ->
        raise "Before hook#{StepInvocation.hook_label(hook_name)} failed: #{inspect(reason)}"

      # Pending/skipped from a before hook: every step (background and
      # scenario) is skipped, but after hooks still run — CCK
      # hooks-skipped semantics.
      {:halted, status, reason} ->
        halt_with_after_hooks(
          exec,
          context,
          test_case.pickle_test_steps,
          {status, reason, :before_hook},
          scenario
        )

      {:ok, hooked_context} ->
        run_background(scenario, hooked_context, exec)
    end
  end

  defp run_background(scenario, context, exec) do
    {background, scenario_steps} =
      Enum.split_with(exec.test_case.pickle_test_steps, & &1.background?)

    case execute_steps(background, context, exec) do
      # Pending/skipped is a deliberate signal, not a crash, so —
      # unlike a *failing* background step — after hooks run.
      {:halted, status, reason, step, remaining, halted_context} ->
        halt_with_after_hooks(
          exec,
          halted_context,
          remaining ++ scenario_steps,
          {status, reason, {:step, step}},
          scenario
        )

      {:ok, background_context} ->
        run_scenario_steps(scenario, scenario_steps, background_context, exec)
    end
  end

  # Marks the unexecuted steps as skipped and halts the scenario, with the
  # after hooks running around the halt.
  defp halt_with_after_hooks(exec, context, unexecuted, {status, reason, source}, scenario) do
    with_after_hooks(exec, context, fn ->
      context
      |> Halt.put_skipped_steps(unexecuted)
      |> Halt.halt_scenario(status, reason, source, scenario)
    end)
  end

  defp run_scenario_steps(scenario, scenario_steps, context, exec) do
    with_after_hooks(exec, context, fn ->
      case execute_steps(scenario_steps, context, exec) do
        {:ok, final_context} ->
          final_context

        {:halted, status, reason, step, remaining, halted_context} ->
          halted_context
          |> Halt.put_skipped_steps(remaining)
          |> Halt.halt_scenario(status, reason, {:step, step}, scenario)
      end
    end)
  end

  defp with_after_hooks(exec, context, fun) do
    result =
      try do
        {:ok, fun.()}
      catch
        kind, reason -> {:raised, kind, reason, __STACKTRACE__}
      end

    # Unexecuted pickle steps get their skip events now, so they precede
    # the after-hook events in the message stream (reference ordering).
    # How the scenario stopped decides their status (CCK failedish
    # semantics): after a deliberate skip — the only non-raising early
    # stop — everything is SKIPPED; after a failed-ish stop (failure,
    # pending, undefined, ambiguous), unmatched steps keep their
    # UNDEFINED/AMBIGUOUS status.
    outcome =
      case result do
        {:ok, _context} -> :skipped
        {:raised, _kind, _reason, _stacktrace} -> :failedish
      end

    Emitter.skip_unexecuted_steps(exec.msg, outcome)

    Hooks.run_after_hooks(
      exec.test_case.after_hooks,
      Map.put(context, :ex_bdd_phase, :after_scenario),
      HookBracket.around(exec.msg)
    )

    case result do
      {:ok, final_context} -> final_context
      {:raised, kind, reason, stacktrace} -> :erlang.raise(kind, reason, stacktrace)
    end
  end

  # Runs pickle test steps in order until one halts; a halt returns the halting
  # Gherkin step and the pickle test steps that never ran.
  defp execute_steps(pickle_test_steps, context, exec) do
    pickle_test_steps
    |> Enum.with_index()
    |> Enum.reduce_while({:ok, context}, fn {pickle_test_step, index}, {:ok, ctx} ->
      case Steps.do_execute_step(ctx, pickle_test_step, exec) do
        {:halted, status, reason, halted_ctx} ->
          remaining = Enum.drop(pickle_test_steps, index + 1)
          {:halt, {:halted, status, reason, pickle_test_step.step, remaining, halted_ctx}}

        next_ctx when is_map(next_ctx) ->
          {:cont, {:ok, next_ctx}}
      end
    end)
  end
end
