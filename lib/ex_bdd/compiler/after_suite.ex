defmodule ExBdd.Compiler.AfterSuite do
  @moduledoc false

  # Run-level teardown: the after_suite callback that claims the after_all
  # hooks and flushes the message stream.

  alias ExBdd.RunCoordinator

  @doc false
  # Registered once per VM because ExUnit.after_suite callbacks accumulate in
  # config and fire on every ExUnit.run.
  @spec register() :: :ok
  def register do
    if :persistent_term.get({ExBdd, :after_suite_registered}, false) do
      :ok
    else
      # One callback for both run-level concerns so their order is fixed:
      # after_all hooks run first (their testRunHook messages must land in
      # the stream), then the message flush — which must happen even when an
      # after_all hook raises (the raise still fails the run).
      ExUnit.after_suite(fn suite_result ->
        try do
          RunCoordinator.run_after_all(suite_result)
        after
          RunCoordinator.flush_messages(suite_result)
        end
      end)

      :persistent_term.put({ExBdd, :after_suite_registered}, true)
    end
  end
end
