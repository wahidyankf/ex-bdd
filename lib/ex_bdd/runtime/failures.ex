defmodule ExBdd.Runtime.Failures do
  @moduledoc false

  # Failure descriptions, attachments, and stacktraces for the runtime.

  alias ExBdd.Runtime.Assertions

  @spec describe_failure(atom(), term(), list()) :: String.t()
  def describe_failure(:error, reason, stacktrace) do
    exception = Exception.normalize(:error, reason, stacktrace)
    Assertions.format_exception_for_display(exception)
  end

  # Exits and throws: the banner names the original kind and reason
  # (e.g. `** (exit) :timeout`)
  def describe_failure(kind, reason, _stacktrace) do
    Exception.format_banner(kind, reason)
  end

  # Builds the stacktrace reported for a step failure: the first frame points
  # at the failing step's line in the feature file, followed by the original
  # trace (which leads with the step definition's own frame) minus the
  # runtime's internal frames.
  @spec scenario_stacktrace(map(), term(), list()) :: list()
  def scenario_stacktrace(context, step, stacktrace) do
    test_module = Map.get(context, :module, ExBdd.Scenario)

    feature_file = Map.get(context, :feature_file, "unknown")

    feature_frame =
      {test_module, :scenario, 1, [file: String.to_charlist(feature_file), line: step.line + 1]}

    [feature_frame | Enum.reject(stacktrace, &runtime_frame?/1)]
  end

  defp runtime_frame?({module, _fun, _arity, _location}) do
    module
    |> Atom.to_string()
    |> String.starts_with?("Elixir.ExBdd.Runtime")
  end

  defp runtime_frame?(_frame), do: false

  @spec current_stacktrace() :: list()
  def current_stacktrace do
    {:current_stacktrace, trace} = Process.info(self(), :current_stacktrace)
    # Drop Process.info/2 and this function's own frames
    Enum.reject(trace, &match?({Process, _, _, _}, &1))
  end

  @spec format_step_history_with_status(list(), term(), map()) :: [{atom(), term(), map()}]
  def format_step_history_with_status(step_history, current_step, context) do
    # Convert step history to include status and context
    step_history
    |> Enum.reverse()
    # Show last 10 steps to avoid clutter
    |> Enum.take(10)
    # Put them back in chronological order
    |> Enum.reverse()
    |> Enum.map(fn step ->
      status = if step == current_step, do: :failed, else: :passed
      {status, step, context}
    end)
  end
end
