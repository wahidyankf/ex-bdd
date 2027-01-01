defmodule ExBdd.Messages.Emitter do
  @moduledoc """
  Drives Cucumber Messages emission through the `ExBdd.RunCoordinator`
  sink.

  Two roles:

    * **Configuration** — `configure/6` (deprecated) builds the run's static envelopes
      (meta, sources, gherkin documents, pickles, step definitions, hooks,
      parameter types) plus the id maps run-time messages reference, and
      hands them to the coordinator. Called by
      `ExBdd.compile_features!/1` when
      `config :ex_bdd, messages: path` is set.
    * **Run-time sessions** — the scenario runner opens a session per
      scenario, starts one attempt at a time, brackets steps and scenario
      hooks with started/finished events, and closes each attempt. Each
      becomes an event recorded through the coordinator, which decides
      what the stream says.

  Every session function is nil-safe: when messages are off the session
  is nil and all of this is a no-op, so the runner carries no conditionals.

  > #### Deprecated {: .warning}
  >
  > This module is driven by the compiler and will become internal in 2.0.
  > Enable Cucumber Messages with `config :ex_bdd, messages: path`
  > instead of calling it directly.
  """

  alias ExBdd.Messages
  alias ExBdd.Messages.HookBracket
  alias ExBdd.Messages.StaticEnvelopes
  alias ExBdd.RunCoordinator
  alias ExBdd.StepRegistry
  alias ExBdd.TestCase

  @doc """
  Builds the run's static envelopes and id maps and configures the
  coordinator's message sink.

  `features_with_compilations` pairs each discovered feature with its
  `ExBdd.Gherkin.Pickles.Compilation`; `next_id` continues the compilation id
  sequence so every id in the stream is run-unique.

  `step_registry` is the `ExBdd.StepRegistry` discovery builds; it
  carries the run's parameter types, so `parameter_types` is ignored.
  """
  @deprecated "Configure messages with `config :ex_bdd, messages: path`; removed in 2.0"
  @spec configure(
          String.t(),
          [{map(), ExBdd.Gherkin.Pickles.Compilation.t()}],
          StepRegistry.t(),
          [tuple()],
          map(),
          non_neg_integer()
        ) :: :ok
  def configure(path, features_with_compilations, step_registry, hooks, _parameter_types, next_id) do
    StaticEnvelopes.configure(path, features_with_compilations, step_registry, hooks, next_id)
  end

  @doc false
  # Called by ExBdd.Compiler. The registry carries the parameter types.
  @spec configure(
          String.t(),
          [{map(), ExBdd.Gherkin.Pickles.Compilation.t()}],
          StepRegistry.t(),
          [tuple()],
          non_neg_integer()
        ) ::
          :ok
  defdelegate configure(path, features_with_compilations, step_registry, hooks, next_id),
    to: ExBdd.Messages.StaticEnvelopes

  @doc false
  # Opens a message session for one test case: the recorder allocates ids
  # for the test case and every test step and emits the testCase envelope.
  # Returns nil when messages are off, so a run without them makes no
  # further coordinator calls.
  @spec open_test_case(TestCase.t()) :: map() | nil
  def open_test_case(%TestCase{} = test_case) do
    case RunCoordinator.record_message({:open_test_case, test_case}) do
      nil ->
        nil

      %{test_case_id: test_case_id, step_ids: step_ids} ->
        %{test_case_id: test_case_id, case_started_id: nil, step_ids: step_ids}
    end
  end

  @doc false
  # Starts one attempt (1-based) and stores its testCaseStarted id in the
  # session.
  @spec start_attempt(map() | nil, pos_integer()) :: map() | nil
  def start_attempt(nil, _attempt), do: nil

  def start_attempt(session, attempt) do
    id = RunCoordinator.record_message({:start_attempt, session.test_case_id, attempt})
    %{session | case_started_id: id}
  end

  @doc false
  # Closes the current attempt (with willBeRetried when a retry follows);
  # steps that never ran are reported first.
  @spec close_test_case(map() | nil, boolean()) :: :ok
  def close_test_case(nil, _will_be_retried), do: :ok

  def close_test_case(session, will_be_retried) do
    RunCoordinator.record_message({:close_attempt, session.case_started_id, will_be_retried})
    :ok
  end

  @doc false
  # Reports this attempt's before-hook and pickle steps that never ran.
  # The runner calls this right before the after-scenario hooks, so they
  # precede the after-hook events in the stream. `outcome` is how the
  # scenario stopped: `:skipped` or `:failedish`.
  @spec skip_unexecuted_steps(map() | nil, :skipped | :failedish) :: :ok
  def skip_unexecuted_steps(nil, _outcome), do: :ok

  def skip_unexecuted_steps(session, outcome) do
    RunCoordinator.record_message({:skip_unexecuted, session.case_started_id, outcome})
    :ok
  end

  @doc false
  # Builds the per-step message reference the runner threads into a test
  # step's execution: ids plus the monotonic start time for duration.
  @spec step_message(map() | nil, TestCase.test_step()) :: map() | nil
  def step_message(nil, _test_step), do: nil

  def step_message(session, test_step) do
    %{
      test_case_started_id: session.case_started_id,
      test_step_id: Map.fetch!(session.step_ids, test_step.position),
      started_at: :erlang.monotonic_time(:nanosecond)
    }
  end

  @doc false
  @spec step_started(map() | nil) :: :ok
  def step_started(nil), do: :ok

  def step_started(message) do
    RunCoordinator.record_message(
      {:step_started, message.test_case_started_id, message.test_step_id}
    )

    :ok
  end

  @doc false
  @spec step_finished(map() | nil, Messages.status(), String.t() | nil) :: :ok
  def step_finished(message, status, error_message \\ nil)

  def step_finished(nil, _status, _error_message), do: :ok

  def step_finished(message, status, error_message) do
    duration = :erlang.monotonic_time(:nanosecond) - message.started_at

    RunCoordinator.record_message(
      {:step_finished, message.test_case_started_id, message.test_step_id, status, duration,
       error_message}
    )

    :ok
  end

  @doc false
  # Builds the around-callback `ExBdd.Hooks` uses to bracket each scenario hook
  # with testStepStarted/testStepFinished events. The bracket lives in
  # `ExBdd.Messages.HookBracket`; this function keeps the session-level entry point.
  @spec hook_around(map() | nil) :: ExBdd.Hooks.around() | nil
  def hook_around(session), do: HookBracket.around(session)
end
