defmodule ExBdd.Messages.StepEvents do
  @moduledoc false

  # The per-step message reference and the step started and finished events the runner emits around each step.
  # ExBdd.Messages.Emitter delegates here, so its public surface is unchanged.

  alias ExBdd.Messages
  alias ExBdd.RunCoordinator
  alias ExBdd.TestCase

  @typedoc "The per-step message reference: its ids and the monotonic start time. Nil when messages are off."
  @type message :: %{
          test_case_started_id: String.t(),
          test_step_id: String.t(),
          started_at: integer()
        }

  @spec step_message(map() | nil, TestCase.test_step()) :: message() | nil
  def step_message(nil, _test_step), do: nil

  def step_message(session, test_step) do
    %{
      test_case_started_id: session.case_started_id,
      test_step_id: Map.fetch!(session.step_ids, test_step.position),
      started_at: System.monotonic_time(:nanosecond)
    }
  end

  @spec step_started(message() | nil) :: :ok
  def step_started(nil), do: :ok

  def step_started(message) do
    RunCoordinator.record_message(
      {:step_started, message.test_case_started_id, message.test_step_id}
    )

    :ok
  end

  @spec step_finished(message() | nil, Messages.status(), String.t() | nil) :: :ok
  def step_finished(message, status, error_message \\ nil)

  def step_finished(nil, _status, _error_message), do: :ok

  def step_finished(message, status, error_message) do
    duration = System.monotonic_time(:nanosecond) - message.started_at

    RunCoordinator.record_message(
      {:step_finished, message.test_case_started_id, message.test_step_id, status, duration,
       error_message}
    )

    :ok
  end
end
