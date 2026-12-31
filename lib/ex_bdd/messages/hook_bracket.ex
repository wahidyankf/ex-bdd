defmodule ExBdd.Messages.HookBracket do
  @moduledoc false

  alias ExBdd.Messages.Emitter

  @doc false
  # Builds the around-callback `ExBdd.Hooks` uses to bracket each
  # scenario hook with testStepStarted/testStepFinished events, injecting
  # the hook's own message reference so attachments recorded inside it land
  # on the hook's test step. Returns nil (hooks then run unbracketed) when
  # the session is nil.
  @spec around(map() | nil) :: ExBdd.Hooks.around() | nil
  def around(nil), do: nil

  def around(session) do
    fn hook_step, hook_fun ->
      message = Emitter.step_message(session, hook_step)
      Emitter.step_started(message)
      run_bracketed_hook(message, hook_fun)
    end
  end

  defp run_bracketed_hook(message, hook_fun) do
    overrides = %{
      ex_bdd_message_ref: %{
        test_case_started_id: message.test_case_started_id,
        test_step_id: message.test_step_id
      }
    }

    result = hook_fun.(overrides)
    {status, status_message} = hook_result(result)
    Emitter.step_finished(message, status, status_message)
    result
  catch
    kind, reason ->
      Emitter.step_finished(message, :failed, Exception.format_banner(kind, reason))
      :erlang.raise(kind, reason, __STACKTRACE__)
  end

  # Before-hook results arrive as control tuples ({:halted, ...} from the
  # hooks module, {:error, ...} verbatim); after-hook results are raw return
  # values — including bare :skipped/:pending signals, which per CCK
  # semantics mark only the hook itself. Anything else counts as passed.
  defp hook_result({:halted, status, reason}), do: {status, reason}
  defp hook_result({:error, reason}), do: {:failed, inspect(reason)}
  defp hook_result(:pending), do: {:pending, nil}
  defp hook_result(:skipped), do: {:skipped, nil}
  defp hook_result({:pending, message}) when is_binary(message), do: {:pending, message}
  defp hook_result({:skipped, reason}) when is_binary(reason), do: {:skipped, reason}
  defp hook_result(_result), do: {:passed, nil}
end
