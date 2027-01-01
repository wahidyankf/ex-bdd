defmodule ExBdd.Runtime.StepContext do
  @moduledoc false

  # The step's context as data: what a step body receives before it runs (its arguments, datatable, docstring, and the
  # step itself) and what its return value leaves behind (an updated context, or a request to halt the scenario).
  # Nothing here runs hooks, records messages, or raises on its own.

  alias ExBdd.Gherkin.Step
  alias ExBdd.Messages.Emitter

  @typedoc "What a step run leaves behind: a halt request, or the context for the next step."
  @type outcome :: {:halted, :pending | :skipped, String.t() | nil, map()} | map()

  @spec prepare_context(map(), [term()], Step.t()) :: map()
  def prepare_context(context, args, step) do
    context
    |> Map.put(:args, args)
    |> add_datatable(step.datatable)
    |> add_docstring(step.docstring, step.docstring_media_type)
    |> Map.put(:step, step)
  end

  # Marks the context as running a step: its history, its phase, and the message reference its attachments use.
  @spec enter_step(map(), Step.t(), Emitter.step_message()) :: map()
  def enter_step(context, step, msg) do
    context
    |> Map.update(:step_history, [step], &append_step(&1, step))
    |> Map.put(:ex_bdd_phase, :step)
    |> put_message_ref(msg)
  end

  # Step history is kept in execution order (oldest first).
  @spec append_step([term()], term()) :: [term()]
  defp append_step(history, step), do: Enum.reverse([step | Enum.reverse(history)])

  # Attachments recorded inside the step body reference this step's message ids (see ExBdd.attach/4).
  @spec put_message_ref(map(), Emitter.step_message()) :: map()
  def put_message_ref(context, nil), do: context

  def put_message_ref(context, msg) do
    Map.put(context, :ex_bdd_message_ref, %{
      test_case_started_id: msg.test_case_started_id,
      test_step_id: msg.test_step_id
    })
  end

  @spec add_datatable(map(), [[String.t()]] | nil) :: map()
  def add_datatable(context, nil), do: context

  def add_datatable(context, [headers | [_first_row | _rest] = rows] = datatable) do
    table_maps =
      Enum.map(rows, fn row ->
        headers
        |> Enum.zip(row)
        |> Map.new()
      end)

    table_data = %{headers: headers, rows: rows, maps: table_maps, raw: datatable}
    Map.put(context, :datatable, table_data)
  end

  def add_datatable(context, datatable) do
    table_data = %{headers: [], rows: datatable, maps: [], raw: datatable}
    Map.put(context, :datatable, table_data)
  end

  @spec add_docstring(map(), String.t() | nil, String.t() | nil) :: map()
  def add_docstring(context, nil, _media_type), do: context

  def add_docstring(context, docstring, nil) do
    Map.put(context, :docstring, docstring)
  end

  def add_docstring(context, docstring, media_type) do
    context
    |> Map.put(:docstring, docstring)
    |> Map.put(:docstring_media_type, media_type)
  end

  @spec process_step_result(term(), map()) :: outcome()
  def process_step_result(result, context) do
    case halt_signal(result) do
      {status, reason} -> {:halted, status, reason, context}
      nil -> merge_step_result(result, context)
    end
  end

  # A pending/skipped return is a control signal for the runner loop, not a
  # context update.
  @spec halt_signal(term()) :: {:pending | :skipped, String.t() | nil} | nil
  def halt_signal(:pending), do: {:pending, nil}

  def halt_signal(:skipped), do: {:skipped, nil}

  def halt_signal({:pending, message}) when is_binary(message), do: {:pending, message}

  def halt_signal({:skipped, reason}) when is_binary(reason), do: {:skipped, reason}

  def halt_signal(_result), do: nil

  @spec merge_step_result(term(), map()) :: outcome()
  def merge_step_result(result, context) do
    case result do
      :ok ->
        context

      %{} = new_context ->
        Map.merge(context, new_context)

      keyword when is_list(keyword) ->
        Map.merge(context, Map.new(keyword))

      {:ok, data} when is_map(data) or is_list(data) ->
        process_step_result(data, context)

      {:error, reason} ->
        raise "Step failed: #{inspect(reason)}"

      other ->
        raise "Invalid step return value: #{inspect(other)}. " <>
                "Expected :ok, a map, a keyword list, {:ok, data}, " <>
                ":pending, {:pending, message}, :skipped, or {:skipped, reason}"
    end
  end
end
