defmodule ExBdd.Runtime.StepInvocation do
  @moduledoc false

  # Runs one matched step: its before/after step hooks, its body, and the
  # context update from what the body returns.

  alias ExBdd.Hooks
  alias ExBdd.Messages.Emitter
  alias ExBdd.Runtime.Failures
  alias ExBdd.Runtime.StepErrors

  # Brackets the matched step definition with before_step/after_step hooks.
  # A {:error, reason} from a before_step hook fails the scenario without
  # running the step body; a :pending/:skipped signal halts the scenario
  # like the step itself returning it.
  @spec run_matched_step(map(), term(), term(), map(), map() | nil) :: term()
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

  @spec invoke_step(map(), term(), term(), map(), map() | nil) :: term()
  def invoke_step(context, step, definition, exec, msg) do
    outcome =
      try do
        result = apply(definition.module, definition.function, [context])
        process_step_result(result, context)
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

  @spec outcome_status(term()) :: {atom(), map()}
  defp outcome_status({:halted, status, _reason, ctx}), do: {status, ctx}
  defp outcome_status(ctx), do: {:passed, ctx}

  # A step hook raising fails the scenario; the step itself must still be
  # reported FAILED in the message stream before the raise escapes —
  # otherwise it would surface as UNKNOWN (the killed-process status) at
  # reconciliation. When `fun` returns normally the step's own finished
  # event follows from the regular emission points.
  @spec reporting_step_failure(map() | nil, (-> term())) :: term()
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

  @spec prepare_context(map(), term(), term()) :: map()
  def prepare_context(context, args, step) do
    context
    |> Map.put(:args, args)
    |> add_datatable(step.datatable)
    |> add_docstring(step.docstring, step.docstring_media_type)
  end

  @spec add_datatable(map(), term()) :: map()
  def add_datatable(context, nil), do: context

  def add_datatable(context, [headers | [_first_row | _rest] = rows] = datatable) do
    table_maps =
      Enum.map(rows, fn row ->
        headers
        |> Enum.zip(row)
        |> Map.new()
      end)

    table_data = %{headers: headers, rows: rows, maps: table_maps, raw: datatable}
    Map.put(context, :datatable, table_data)
  end

  def add_datatable(context, datatable) do
    table_data = %{headers: [], rows: datatable, maps: [], raw: datatable}
    Map.put(context, :datatable, table_data)
  end

  @spec add_docstring(map(), term(), term()) :: map()
  def add_docstring(context, nil, _media_type), do: context

  def add_docstring(context, docstring, nil) do
    Map.put(context, :docstring, docstring)
  end

  def add_docstring(context, docstring, media_type) do
    context
    |> Map.put(:docstring, docstring)
    |> Map.put(:docstring_media_type, media_type)
  end

  @spec process_step_result(term(), map()) :: term()
  def process_step_result(result, context) do
    case halt_signal(result) do
      {status, reason} -> {:halted, status, reason, context}
      nil -> merge_step_result(result, context)
    end
  end

  # A pending/skipped return is a control signal for the runner loop, not a
  # context update.
  @spec halt_signal(term()) :: {atom(), String.t() | nil} | nil
  def halt_signal(:pending), do: {:pending, nil}

  def halt_signal(:skipped), do: {:skipped, nil}

  def halt_signal({:pending, message}) when is_binary(message), do: {:pending, message}

  def halt_signal({:skipped, reason}) when is_binary(reason), do: {:skipped, reason}

  def halt_signal(_result), do: nil

  @spec merge_step_result(term(), map()) :: term()
  def merge_step_result(result, context) do
    case result do
      :ok ->
        context

      %{} = new_context ->
        Map.merge(context, new_context)

      keyword when is_list(keyword) ->
        Map.merge(context, Map.new(keyword))

      {:ok, data} when is_map(data) or is_list(data) ->
        process_step_result(data, context)

      {:error, reason} ->
        raise "Step failed: #{inspect(reason)}"

      other ->
        raise "Invalid step return value: #{inspect(other)}. " <>
                "Expected :ok, a map, a keyword list, {:ok, data}, " <>
                ":pending, {:pending, message}, :skipped, or {:skipped, reason}"
    end
  end
end
