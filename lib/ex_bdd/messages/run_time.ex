defmodule ExBdd.Messages.RunTime do
  @moduledoc false

  alias ExBdd.Messages.Fields

  # Validated against the pinned upstream schema in test/fixtures/messages/.
  @protocol_version "34.2.1"

  @spec meta(String.t(), {atom(), atom()}) :: ExBdd.Messages.envelope()
  def meta(runtime_version, os_type) do
    {_family, os_name} = os_type

    %{
      meta: %{
        protocolVersion: @protocol_version,
        implementation: %{name: "ex-bdd", version: implementation_version()},
        runtime: %{name: "Elixir", version: runtime_version},
        os: %{name: to_string(os_name)},
        cpu: %{name: cpu_name()}
      }
    }
  end

  defp implementation_version do
    case Application.spec(:ex_bdd, :vsn) do
      nil -> "unknown"
      vsn -> to_string(vsn)
    end
  end

  defp cpu_name do
    :system_architecture
    |> :erlang.system_info()
    |> to_string()
    |> String.split("-")
    |> hd()
  end

  @spec test_run_started(String.t(), ExBdd.Messages.instant()) :: ExBdd.Messages.envelope()
  def test_run_started(id, timestamp) do
    %{testRunStarted: %{id: id, timestamp: timestamp}}
  end

  @spec test_run_finished(boolean(), ExBdd.Messages.instant(), String.t() | nil) ::
          ExBdd.Messages.envelope()
  def test_run_finished(success, timestamp, test_run_started_id) do
    payload =
      Fields.put_present(
        %{success: success, timestamp: timestamp},
        :testRunStartedId,
        test_run_started_id
      )

    %{testRunFinished: payload}
  end

  @spec test_run_hook_started(
          String.t(),
          String.t() | nil,
          String.t() | nil,
          ExBdd.Messages.instant()
        ) ::
          ExBdd.Messages.envelope()
  def test_run_hook_started(id, test_run_started_id, hook_id, timestamp) do
    payload =
      %{id: id, timestamp: timestamp}
      |> Fields.put_present(:testRunStartedId, test_run_started_id)
      |> Fields.put_present(:hookId, hook_id)

    %{testRunHookStarted: payload}
  end

  @spec test_run_hook_finished(String.t(), map(), ExBdd.Messages.instant()) ::
          ExBdd.Messages.envelope()
  def test_run_hook_finished(test_run_hook_started_id, result, timestamp) do
    %{
      testRunHookFinished: %{
        testRunHookStartedId: test_run_hook_started_id,
        result: result,
        timestamp: timestamp
      }
    }
  end

  @spec test_case(String.t(), String.t(), [map()], String.t() | nil) :: ExBdd.Messages.envelope()
  def test_case(id, pickle_id, test_steps, test_run_started_id) do
    payload =
      Fields.put_present(
        %{id: id, pickleId: pickle_id, testSteps: test_steps},
        :testRunStartedId,
        test_run_started_id
      )

    %{testCase: payload}
  end

  @spec test_case_started(String.t(), String.t(), non_neg_integer(), ExBdd.Messages.instant()) ::
          ExBdd.Messages.envelope()
  def test_case_started(id, test_case_id, attempt, timestamp) do
    %{
      testCaseStarted: %{id: id, testCaseId: test_case_id, attempt: attempt, timestamp: timestamp}
    }
  end

  @spec test_step_started(String.t(), String.t(), ExBdd.Messages.instant()) ::
          ExBdd.Messages.envelope()
  def test_step_started(test_case_started_id, test_step_id, timestamp) do
    %{
      testStepStarted: %{
        testCaseStartedId: test_case_started_id,
        testStepId: test_step_id,
        timestamp: timestamp
      }
    }
  end

  @spec test_step_finished(String.t(), String.t(), map(), ExBdd.Messages.instant()) ::
          ExBdd.Messages.envelope()
  def test_step_finished(test_case_started_id, test_step_id, result, timestamp) do
    %{
      testStepFinished: %{
        testCaseStartedId: test_case_started_id,
        testStepId: test_step_id,
        testStepResult: result,
        timestamp: timestamp
      }
    }
  end

  @spec test_step_result(ExBdd.Messages.status(), non_neg_integer(), String.t() | nil) :: map()
  def test_step_result(status, duration_ns, message \\ nil) do
    Fields.put_present(
      %{status: status_string(status), duration: duration(duration_ns)},
      :message,
      message
    )
  end

  @spec test_case_finished(String.t(), ExBdd.Messages.instant(), boolean()) ::
          ExBdd.Messages.envelope()
  def test_case_finished(test_case_started_id, timestamp, will_be_retried) do
    %{
      testCaseFinished: %{
        testCaseStartedId: test_case_started_id,
        timestamp: timestamp,
        willBeRetried: will_be_retried
      }
    }
  end

  @spec attachment(ExBdd.Attachment.t(), map() | nil) :: ExBdd.Messages.envelope()
  def attachment(%ExBdd.Attachment{} = attachment, ref) do
    ref = ref || %{}

    payload =
      %{
        body: attachment.body,
        mediaType: attachment.media_type,
        contentEncoding: content_encoding(attachment.encoding)
      }
      |> Fields.put_present(:fileName, attachment.filename)
      |> Fields.put_present(:testCaseStartedId, ref[:test_case_started_id])
      |> Fields.put_present(:testStepId, ref[:test_step_id])
      |> Fields.put_present(:testRunHookStartedId, ref[:test_run_hook_started_id])

    %{attachment: payload}
  end

  defp content_encoding(:base64), do: "BASE64"
  defp content_encoding(:identity), do: "IDENTITY"

  @spec timestamp(integer()) :: ExBdd.Messages.instant()
  def timestamp(nanoseconds) do
    %{seconds: div(nanoseconds, 1_000_000_000), nanos: rem(nanoseconds, 1_000_000_000)}
  end

  @spec duration(integer()) :: ExBdd.Messages.instant()
  def duration(nanoseconds), do: timestamp(max(nanoseconds, 0))

  defp status_string(:passed), do: "PASSED"
  defp status_string(:failed), do: "FAILED"
  defp status_string(:pending), do: "PENDING"
  defp status_string(:skipped), do: "SKIPPED"
  defp status_string(:undefined), do: "UNDEFINED"
  defp status_string(:ambiguous), do: "AMBIGUOUS"
  defp status_string(:unknown), do: "UNKNOWN"
end
