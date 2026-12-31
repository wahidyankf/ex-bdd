defmodule ExBdd.Messages.EmitterTest do
  # async: false — the coordinator is a named singleton holding the sink
  use ExUnit.Case, async: false

  alias ExBdd.Messages.Emitter
  alias ExBdd.RunCoordinator
  @moduletag :integration

  defmodule Steps do
    use ExBdd.StepDefinition

    step "a first step", context do
      context
    end

    step ~r/^a (\w+) step$/, context do
      context
    end
  end

  setup do
    RunCoordinator.ensure_started()
    on_exit(fn -> RunCoordinator.ensure_started() end)
  end

  describe "configure/6 (deprecated)" do
    @tag :tmp_dir
    test "still enables the message sink, ignoring the parameter types argument", %{
      tmp_dir: tmp_dir
    } do
      registry = ExBdd.StepRegistry.new([Steps])
      path = Path.join(tmp_dir, "messages.ndjson")

      # Called through Function.capture/3 so the deprecation doesn't warn at compile time
      assert Function.capture(Emitter, :configure, 6).(
               path,
               [],
               registry,
               [],
               %{"ignored" => %{}},
               5
             ) == :ok

      RunCoordinator.flush_messages(%{failures: 0})

      step_definition_ids =
        for line <-
              path
              |> File.read!()
              |> String.split("\n", trim: true),
            %{"stepDefinition" => %{"id" => id}} <- [JSON.decode!(line)],
            do: id

      assert step_definition_ids == ["5", "6"]
    end
  end
end
