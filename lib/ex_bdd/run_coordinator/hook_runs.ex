defmodule ExBdd.RunCoordinator.HookRuns do
  @moduledoc false

  # Runs the run-level hooks (before_all and after_all) for ExBdd.RunCoordinator.
  # Hooks run in the caller's process, never inside the coordinator; each one is
  # bracketed with testRunHookStarted/Finished envelopes.

  alias ExBdd.RunCoordinator

  @type hook :: ExBdd.Hooks.hook()

  @spec run_after_all_hooks([hook()], map()) :: [run_hook_result()]
  def run_after_all_hooks(after_all_hooks, context) do
    for hook <- Enum.reverse(after_all_hooks),
        do: bracket_run_hook(hook, context, &run_after_all_hook/2)
  end

  @spec replay_first_error([run_hook_result()]) :: :ok
  def replay_first_error(results) do
    case Enum.find(results, &match?({:error, _}, &1)) do
      nil ->
        :ok

      {:error, %{kind: kind, reason: reason, stacktrace: stacktrace}} ->
        :erlang.raise(kind, reason, stacktrace)
    end
  end

  # An after_all hook's context is not handed on, so it passes with the
  # context it was given. Its error is the raise to replay once every
  # after_all hook has run.
  defp run_after_all_hook({name, {module, func_name}}, context) do
    case apply(module, func_name, [context]) do
      {:error, reason} ->
        {:error, %{kind: :error, reason: after_all_error(name, reason), stacktrace: []}}

      _other ->
        {:ok, context}
    end
  catch
    kind, reason ->
      {:error, %{kind: kind, reason: reason, stacktrace: __STACKTRACE__}}
  end

  # The result of running one run-level hook: it passed with the context it
  # hands on, or failed with an error whose shape the hook kind defines.
  @type run_hook_result :: {:ok, map()} | {:error, term()}

  # Runs one run-level hook via `run_hook.(hook, context)`, bracketed with
  # testRunHookStarted/Finished envelopes through the coordinator.
  #
  # The hook's own context carries its testRunHookStarted id as the message
  # ref, so attachments it records (ExBdd.attach/4) land on the hook in
  # the message stream. The ref is stripped from the context the hook hands
  # on, so it never leaks into the next hook or a scenario.
  @spec bracket_run_hook(
          {term(), {module(), atom()}},
          map(),
          ({term(), {module(), atom()}}, map() -> run_hook_result())
        ) :: run_hook_result()
  defp bracket_run_hook({_name, ref} = hook, context, run_hook) do
    started_id = run_hook_started_call(ref)
    started_at = System.monotonic_time(:nanosecond)
    hook_context = if started_id, do: put_run_hook_ref(context, started_id), else: context

    {status, result} =
      case run_hook.(hook, hook_context) do
        {:ok, context} -> {:passed, {:ok, Map.delete(context, :ex_bdd_message_ref)}}
        {:error, _error} = error -> {:failed, error}
      end

    run_hook_finished_call(started_id, status, System.monotonic_time(:nanosecond) - started_at)
    result
  end

  defp put_run_hook_ref(context, started_id),
    do: Map.put(context, :ex_bdd_message_ref, %{test_run_hook_started_id: started_id})

  # Run-level hooks run in a caller's process (never inside the coordinator),
  # so their testRunHook events go through GenServer calls.
  defp run_hook_started_call(ref), do: RunCoordinator.record_message({:run_hook_started, ref})

  defp run_hook_finished_call(nil, _status, _duration), do: :ok

  defp run_hook_finished_call(started_id, status, duration) do
    RunCoordinator.record_message({:run_hook_finished, started_id, status, duration})
    :ok
  end

  defp after_all_error(name, reason) do
    label = if name, do: ~s( "#{name}"), else: ""
    %RuntimeError{message: "AfterAll hook#{label} failed: #{inspect(reason)}"}
  end

  # Runs every before_all hook in definition order — even after one fails —
  # accumulating the merged context. The first error wins. Runs in the
  # claiming caller's process; each hook is bracketed with
  # testRunHookStarted/Finished envelopes through the coordinator.
  @spec execute_before_all([hook()]) :: {:ok, map()} | {:error, String.t()}
  def execute_before_all(hooks) do
    {context, first_error} =
      Enum.reduce(hooks, {%{}, nil}, fn hook, {context, first_error} ->
        case bracket_run_hook(hook, context, &run_before_all_hook/2) do
          {:ok, context} -> {context, first_error}
          {:error, error} -> {context, first_error || error}
        end
      end)

    if first_error, do: {:error, first_error}, else: {:ok, context}
  end

  defp run_before_all_hook({name, {module, func_name}}, context) do
    case apply(module, func_name, [context]) do
      :ok -> {:ok, context}
      {:ok, %{} = new_context} -> {:ok, new_context}
      %{} = new_context -> {:ok, Map.merge(context, new_context)}
      keyword when is_list(keyword) -> {:ok, Map.merge(context, Map.new(keyword))}
      {:error, reason} -> {:error, before_all_error(name, "failed: #{inspect(reason)}")}
      other -> {:error, before_all_error(name, "returned invalid value: #{inspect(other)}")}
    end
  catch
    kind, reason ->
      {:error, before_all_error(name, Exception.format_banner(kind, reason))}
  end

  @spec before_all_error(String.t() | nil, String.t()) :: String.t()
  def before_all_error(name, detail) do
    label = if name, do: ~s( "#{name}"), else: ""
    "BeforeAll hook#{label} #{detail}"
  end
end
