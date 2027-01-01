defmodule ExBdd.RunCoordinator do
  @moduledoc """
  Run-wide coordination process for ex_bdd test runs.

  Started (or reset) by `ExBdd.compile_features!/1` — which runs from
  `test_helper.exs` before any test executes, so startup is race-free. State
  is keyed by a run id that changes on every `compile_features!` call, so
  repeated runs in one VM (`mix test.watch`, test harnesses) never see stale
  state.

  Current run-scoped concerns:

    * **BeforeAll once-guard** — `before_all_context/1` runs the run's
      `before_all` hooks exactly once and caches the merged context (or the
      first error) for every subsequent scenario. The hooks execute in the
      first caller's process — never inside the coordinator, so a hook may
      call back into it (e.g. `ExBdd.attach/4`). The coordinator only
      grants that caller the run; concurrent callers (`@async` feature
      modules) wait for its result.
    * **AfterAll hand-off** — `register_after_all/1` stores the run's
      `after_all` hooks; the `ExUnit.after_suite/1` callback registered by
      the compiler claims them exactly once via `run_after_all/1`.
    * **Attachments** — `record_attachment/2` collects
      `ExBdd.Attachment` structs (see `ExBdd.attach/4`) in run order;
      `attachments/0` returns them.
    * **Cucumber Messages** — when `config :ex_bdd, messages: path` is
      set, `ExBdd.Messages.Emitter` hands the coordinator the run's
      static envelopes (`configure_messages/1`), and the runner reports
      each run-time event as it happens (`record_message/1`). The
      coordinator holds the stream in a message recorder
      (`lib/cucumber/messages/recorder.ex`) and feeds it one event at a time, which is what keeps the stream ordered
      under `@async` features. The `after_suite` callback writes the NDJSON
      file (`flush_messages/1`). Note that `ExUnit.after_suite/1`
      callbacks fire on *every* `ExUnit.run/1` — the stream is written
      (and messages turn off) when the first run in the VM completes, so a
      project that invokes a nested `ExUnit.run/1` mid-suite with messages
      enabled gets the stream truncated at that point
      (`ExBdd.BehaviorCase` relies on exactly this per-run firing to
      capture streams in tests).
  """

  use GenServer

  alias ExBdd.Messages.NdjsonFile
  alias ExBdd.Messages.Recorder
  alias ExBdd.RunCoordinator.HookRuns

  @server_key {__MODULE__, :server}

  @doc false
  # The coordinator the calling process talks to: the run's shared, named one, unless the process chose a private one
  # with put_server/1 or with_server/2 (the test harness does, so its nested runs leave the shared one alone).
  @spec server() :: GenServer.name()
  def server, do: Process.get(@server_key, __MODULE__)

  @doc false
  @spec put_server(GenServer.name()) :: :ok
  def put_server(server) do
    _previous = Process.put(@server_key, server)
    :ok
  end

  @doc false
  # Runs `fun` against `server`, then restores the calling process's previous choice.
  @spec with_server(GenServer.name(), (-> result)) :: result when result: term()
  def with_server(server, fun) do
    previous = server()
    :ok = put_server(server)

    try do
      fun.()
    after
      put_server(previous)
    end
  end

  @doc """
  Starts the coordinator for a new run, or resets it if already running.

  Returns the new run id.
  """
  @spec ensure_started() :: integer()
  def ensure_started do
    run_id = :erlang.unique_integer([:positive])

    # Deliberately unlinked: the caller (typically test_helper.exs) finishes
    # long before the run does.
    case GenServer.start(__MODULE__, run_id, name: server()) do
      {:ok, _pid} -> run_id
      {:error, {:already_started, _pid}} -> GenServer.call(server(), {:reset, run_id})
    end
  end

  @doc "Returns the current run id."
  @spec run_id() :: integer()
  def run_id do
    GenServer.call(server(), :run_id)
  end

  @doc false
  # Runs the run's before_all hooks exactly once and returns the resulting
  # context map (or the first error). `hooks` is the full hook list; only
  # :before_all entries matter, and only the first caller's are executed —
  # every module of a run carries the same discovery-wide list.
  #
  # CCK semantics: when a before_all hook fails, the *remaining* before_all
  # hooks still run (to set up as much as possible for cleanup), but the run
  # is failed — every scenario receives the first error.
  @spec before_all_context([HookRuns.hook()]) :: {:ok, map()} | {:error, term()}
  def before_all_context(hooks) do
    case for {:before_all, _tag, name, ref} <- hooks, do: {name, ref} do
      [] ->
        {:ok, %{}}

      before_all_hooks ->
        ensure_process()

        case GenServer.call(server(), :claim_before_all, :infinity) do
          :run ->
            result = HookRuns.execute_before_all(before_all_hooks)
            GenServer.call(server(), {:finish_before_all, result}, :infinity)
            result

          {:done, result} ->
            result
        end
    end
  end

  @doc false
  # Stores the run's after_all hooks for the after_suite callback to claim.
  @spec register_after_all([HookRuns.hook()]) :: :ok
  def register_after_all(hooks) do
    after_all_hooks = for {:after_all, _tag, name, ref} <- hooks, do: {name, ref}

    if after_all_hooks != [] do
      ensure_process()
      GenServer.call(server(), {:register_after_all, after_all_hooks})
    end

    :ok
  end

  @doc false
  # Records an attachment against the current run. Synchronous so that an
  # attachment recorded right before a step failure is reliably visible to
  # the failure-output formatting that follows. `message_ref` carries the
  # current `:test_case_started_id`/`:test_step_id` (or nil) so the message
  # stream gets an `attachment` envelope in order.
  @spec record_attachment(ExBdd.Attachment.t(), map() | nil) :: :ok
  def record_attachment(%ExBdd.Attachment{} = attachment, message_ref \\ nil) do
    ensure_process()
    GenServer.call(server(), {:record_attachment, attachment, message_ref})
  end

  @doc false
  # Turns messages on for this run: `config` carries the output `:path`,
  # the static `:envelopes` (already in emission order), the `:next_id` to
  # continue id allocation from, and the `:step_definition_ids` /
  # `:hook_ids` maps run-time envelopes reference.
  @spec configure_messages(map()) :: :ok
  def configure_messages(config) do
    ensure_process()
    GenServer.call(server(), {:configure_messages, config})
  end

  @doc false
  # Records one run-time message event (see ExBdd.Messages.Recorder)
  # and returns the recorder's reply — nil when messages are off or the
  # coordinator isn't running.
  @spec record_message(Recorder.event()) :: term()
  def record_message(event) do
    if GenServer.whereis(server()) do
      GenServer.call(server(), {:record_message, event})
    end
  end

  @doc false
  # Ends the message stream and writes it to the configured NDJSON path,
  # then turns messages off. No-op when messages are off.
  @spec flush_messages(map()) :: :ok
  def flush_messages(suite_result) do
    if GenServer.whereis(server()) do
      GenServer.call(server(), {:flush_messages, suite_result}, :infinity)
    end

    :ok
  end

  @doc false
  # Returns the run's attachments in the order they were recorded.
  @spec attachments() :: [ExBdd.Attachment.t()]
  def attachments do
    if GenServer.whereis(server()) do
      GenServer.call(server(), :attachments)
    else
      []
    end
  end

  @doc false
  # The ExUnit.after_suite callback (registered once per VM by the compiler).
  #
  # Claims the current run's after_all hooks — exactly once per run — and
  # executes them in reverse definition order in the calling process. Every
  # hook runs even if an earlier one fails (cleanup effort, CCK semantics);
  # the first error is then reraised so the suite run fails.
  @spec run_after_all(map()) :: :ok
  def run_after_all(suite_result) do
    case take_after_all() do
      {[], _context} ->
        :ok

      {after_all_hooks, before_all_context} ->
        context = Map.put(before_all_context, :suite_result, suite_result)

        after_all_hooks
        |> HookRuns.run_after_all_hooks(context)
        |> HookRuns.replay_first_error()
    end
  end

  defp take_after_all do
    if GenServer.whereis(server()) do
      GenServer.call(server(), :take_after_all)
    else
      {[], %{}}
    end
  end

  # Starts the coordinator without resetting an existing run.
  defp ensure_process do
    case GenServer.start(__MODULE__, :erlang.unique_integer([:positive]), name: server()) do
      {:ok, _pid} -> :ok
      {:error, {:already_started, _pid}} -> :ok
    end
  end

  @impl GenServer
  def init(run_id) do
    {:ok, initial_state(run_id)}
  end

  @impl GenServer
  def handle_call({:reset, run_id}, _from, _state) do
    {:reply, run_id, initial_state(run_id)}
  end

  def handle_call(:run_id, _from, state) do
    {:reply, state.run_id, state}
  end

  # The first claimant runs the before_all hooks in its own process; later
  # claimants wait (no reply) until it finishes. The runner is monitored so
  # waiters are released with an error if it dies mid-hook.
  def handle_call(:claim_before_all, {pid, _tag}, %{before_all: :not_run} = state) do
    running = %{pid: pid, monitor: Process.monitor(pid), waiters: []}
    {:reply, :run, %{state | before_all: {:running, running}}}
  end

  def handle_call(:claim_before_all, from, %{before_all: {:running, running}} = state) do
    running = %{running | waiters: [from | running.waiters]}
    {:noreply, %{state | before_all: {:running, running}}}
  end

  def handle_call(:claim_before_all, _from, state) do
    {:reply, {:done, state.before_all}, state}
  end

  def handle_call(
        {:finish_before_all, result},
        {pid, _tag},
        %{before_all: {:running, %{pid: pid} = running}} = state
      ) do
    Process.demonitor(running.monitor, [:flush])
    {:reply, :ok, complete_before_all(state, running, result)}
  end

  # A stale finish (the run was reset while the hooks ran) is ignored.
  def handle_call({:finish_before_all, _result}, _from, state) do
    {:reply, :ok, state}
  end

  def handle_call({:register_after_all, hooks}, _from, state) do
    {:reply, :ok, %{state | after_all: hooks}}
  end

  def handle_call({:record_attachment, attachment, message_ref}, _from, state) do
    {_reply, state} = record(state, {:attachment, attachment, message_ref})
    {:reply, :ok, %{state | attachments: [attachment | state.attachments]}}
  end

  def handle_call({:configure_messages, config}, _from, state) do
    recorder =
      Recorder.new(config.envelopes, config.next_id, config.step_definition_ids, config.hook_ids)

    {:reply, :ok, %{state | recorder: recorder, messages_path: config.path}}
  end

  def handle_call({:record_message, event}, _from, state) do
    {reply, state} = record(state, event)
    {:reply, reply, state}
  end

  def handle_call({:flush_messages, suite_result}, _from, state) do
    if Recorder.enabled?(state.recorder) do
      {:ok, state} = record(state, {:finish_run, Map.get(suite_result, :failures, 0) == 0})
      NdjsonFile.write!(state.messages_path, state.recorder)
    end

    {:reply, :ok, %{state | recorder: Recorder.disabled(), messages_path: nil}}
  end

  def handle_call(:attachments, _from, state) do
    {:reply, Enum.reverse(state.attachments), state}
  end

  def handle_call(:take_after_all, _from, state) do
    before_all_context =
      case state.before_all do
        {:ok, context} -> context
        _not_run_or_error -> %{}
      end

    {:reply, {state.after_all, before_all_context}, %{state | after_all: []}}
  end

  @impl GenServer
  def handle_info(
        {:DOWN, monitor, :process, _pid, reason},
        %{before_all: {:running, %{monitor: monitor} = running}} = state
      ) do
    error = HookRuns.before_all_error(nil, "process exited: #{Exception.format_exit(reason)}")
    {:noreply, complete_before_all(state, running, {:error, error})}
  end

  def handle_info(_message, state), do: {:noreply, state}

  defp complete_before_all(state, running, result) do
    Enum.each(running.waiters, &GenServer.reply(&1, {:done, result}))
    %{state | before_all: result}
  end

  defp record(state, event) do
    {reply, recorder} = Recorder.record(state.recorder, event, System.system_time(:nanosecond))
    {reply, %{state | recorder: recorder}}
  end

  defp initial_state(run_id) do
    %{
      run_id: run_id,
      before_all: :not_run,
      after_all: [],
      attachments: [],
      recorder: Recorder.disabled(),
      messages_path: nil
    }
  end
end
