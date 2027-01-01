defmodule ExBdd.Runtime.StepInvocation do
  @moduledoc false

  # Runs one matched step: its before/after step hooks, its body, and the
  # context update from what the body returns.

  alias ExBdd.Gherkin.Step
  alias ExBdd.Hooks
  alias ExBdd.Messages.Emitter
  alias ExBdd.Runtime.Failures
  alias ExBdd.Runtime.StepContext
  alias ExBdd.Runtime.StepErrors
  alias ExBdd.StepRegistry.Definition

  # The exec map the runner builds for a scenario. This module reads its hooks and tags; the runner keeps other keys.
  @type exec :: %{
          required(:hooks) => [Hooks.hook()],
          required(:tags) => [String.t()],
          optional(atom()) => term()
        }

  # Brackets the matched step definition with before_step/after_step hooks.
  # A {:error, reason} from a before_step hook fails the scenario without
  # running the step body; a :pending/:skipped signal halts the scenario
  # like the step itself returning it.
  @spec run_matched_step(map(), Step.t(), Definition.t(), exec(), Emitter.step_message()) ::
          StepContext.outcome()
  def run_matched_step(context, step, definition, exec, msg) do
    hook_result =
      reporting_step_failure(msg, fn ->
        Hooks.run_before_step_hooks(exec.hooks, context, exec.tags)
      end)

    case hook_result do
      {:error, reason, hook_name} ->
        message = "Before step hook#{hook_label(hook_name)} failed: #{inspect(reason)}"
        Emitter.step_finished(msg, :failed, message)
        raise message

      {:halted, status, reason} ->
        {:halted, status, reason, context}

      {:ok, context} ->
        invoke_step(context, step, definition, exec, msg)
    end
  end

  @spec invoke_step(map(), Step.t(), Definition.t(), exec(), Emitter.step_message()) ::
          StepContext.outcome()
  def invoke_step(context, step, definition, exec, msg) do
    outcome =
      try do
        result = apply(definition.module, definition.function, [context])
        StepContext.process_step_result(result, context)
      catch
        # `catch` (not `rescue`) so exits and throws get the same step-level
        # bookkeeping as raised exceptions: after-step hooks with :failed,
        # and the enhanced error with step history and attachments
        kind, reason ->
          failure_description = Failures.describe_failure(kind, reason, __STACKTRACE__)

          # After-step hooks see failing steps too (a hook raising here
          # masks the step's own error — that's the hook author's bug).
          # They run before the step's finished event, as on the passing
          # path, so hook attachments land inside the step's event window
          :ok =
            reporting_step_failure(msg, fn ->
              Hooks.run_after_step_hooks(exec.hooks, context, exec.tags, :failed)
            end)

          Emitter.step_finished(msg, :failed, failure_description)

          {error, stacktrace} =
            StepErrors.failed(step, definition, failure_description, context, __STACKTRACE__)

          reraise error, stacktrace
      end

    {status, hook_context} = outcome_status(outcome)

    :ok =
      reporting_step_failure(msg, fn ->
        Hooks.run_after_step_hooks(exec.hooks, hook_context, exec.tags, status)
      end)

    outcome
  end

  @spec outcome_status(StepContext.outcome()) :: {atom(), map()}
  defp outcome_status({:halted, status, _reason, ctx}), do: {status, ctx}
  defp outcome_status(ctx), do: {:passed, ctx}

  # A step hook raising fails the scenario; the step itself must still be
  # reported FAILED in the message stream before the raise escapes —
  # otherwise it would surface as UNKNOWN (the killed-process status) at
  # reconciliation. When `fun` returns normally the step's own finished
  # event follows from the regular emission points.
  @spec reporting_step_failure(Emitter.step_message(), (-> term())) :: term()
  def reporting_step_failure(msg, fun) do
    fun.()
  catch
    kind, reason ->
      Emitter.step_finished(msg, :failed, Exception.format_banner(kind, reason))
      :erlang.raise(kind, reason, __STACKTRACE__)
  end

  @spec hook_label(String.t() | nil) :: String.t()
  def hook_label(nil), do: ""

  def hook_label(name), do: ~s( "#{name}")
end
