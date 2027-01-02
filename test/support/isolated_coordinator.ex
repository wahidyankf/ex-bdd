defmodule ExBdd.BehaviorCase.IsolatedCoordinator do
  @moduledoc """
  Gives a test its own `ExBdd.RunCoordinator`, so it never touches the shared one that the surrounding run uses.

  `use` it in a test module that starts or changes the coordinator, directly or by compiling features.
  `ExBdd.BehaviorCase` already does. The repository's hermeticity Credo check requires one of the two.

  A process started with `spawn` or `Task` does not inherit the choice: wrap its work in
  `ExBdd.RunCoordinator.with_server/2`.
  """

  alias ExBdd.RunCoordinator

  defmacro __using__(_opts) do
    quote do
      setup do
        unquote(__MODULE__).isolate()
      end
    end
  end

  @doc """
  Switches the calling test process to a private coordinator, stopped when the test ends.
  """
  @spec isolate() :: :ok
  def isolate do
    server = private_server()
    ExUnit.Callbacks.on_exit(fn -> stop(server) end)
    RunCoordinator.put_server(server)
  end

  @doc """
  Runs `fun` against a private coordinator, unless the calling process already has one.
  """
  @spec ensure_isolated((-> result)) :: result when result: term()
  def ensure_isolated(fun) do
    case RunCoordinator.server() do
      RunCoordinator -> isolated(fun)
      _private -> fun.()
    end
  end

  defp isolated(fun) do
    server = private_server()

    try do
      RunCoordinator.with_server(server, fun)
    after
      stop(server)
    end
  end

  defp private_server, do: {:global, {__MODULE__, make_ref()}}

  defp stop(server) do
    if GenServer.whereis(server), do: GenServer.stop(server), else: :ok
  end
end
