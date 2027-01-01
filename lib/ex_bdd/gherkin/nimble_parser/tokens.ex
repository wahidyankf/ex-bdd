defmodule ExBdd.Gherkin.NimbleParser.Tokens do
  @moduledoc false

  # Builders for the token-level parts of a feature: tags, table rows,
  # docstrings, descriptions, and steps. Called from ExBdd.Gherkin.NimbleParser.

  alias ExBdd.Gherkin.Step
  alias ExBdd.Gherkin.Tables

  @doc false
  # A tag as {name, line} from the line-wrapped tag name.
  @spec build_tag(list()) :: {String.t(), integer()}
  def build_tag([{[name], {line, _offset}}]) do
    {name, line - 1}
  end

  @doc false
  # Builds the {content, media_type, line, delimiter} tuple for a docstring
  # from the parser output: the line-wrapped opening (carrying the tagged
  # media type) followed by the raw content lines. The delimiter arrives as
  # a reduce argument from the per-delimiter combinator.
  @spec build_docstring(list(), String.t()) ::
          {String.t(), String.t() | nil, integer(), String.t()}
  def build_docstring([{[{:media_type, media_type}], {line, _offset}} | lines], delimiter) do
    media_type = if media_type == "", do: nil, else: media_type
    {join_docstring(lines), media_type, line - 1, delimiter}
  end

  @doc false
  # A table row as {cells, line}.
  @spec build_table_row(list()) :: {[String.t()], integer()}
  def build_table_row([{parts, {line, _offset}}]) do
    cells =
      parts
      |> Enum.join()
      |> Tables.cells()

    {cells, line - 1}
  end

  @doc false
  @spec join_docstring([String.t()]) :: String.t()
  def join_docstring(lines) do
    # Find minimum indentation of non-empty lines
    min_indent =
      lines
      |> Enum.reject(&(&1 == ""))
      |> Enum.map(&count_leading_spaces/1)
      |> Enum.min(fn -> 0 end)

    # Strip baseline indentation from each line
    lines
    |> Enum.map_join("\n", &strip_indent(&1, min_indent))
    |> String.trim_trailing()
  end

  @doc false
  # Joins captured description lines: dedents to the minimum indentation of
  # non-blank lines, preserves interior blank lines, and drops leading and
  # trailing blank lines.
  @spec build_description([String.t()]) :: String.t()
  def build_description(lines) do
    lines
    |> Enum.map(&String.trim_trailing/1)
    |> join_docstring()
    |> String.trim_leading("\n")
  end

  defp count_leading_spaces(line) do
    line
    |> String.graphemes()
    |> Enum.take_while(&(&1 == " " or &1 == "\t"))
    |> length()
  end

  defp strip_indent(line, amount) when amount > 0 do
    String.slice(line, amount, String.length(line))
  end

  defp strip_indent(line, _amount), do: line

  @doc false
  @spec filter_steps(list()) :: [ExBdd.Gherkin.Step.t()]
  def filter_steps(items) do
    Enum.filter(items, &is_struct(&1, Step))
  end

  @doc false
  @spec flatten_tags(list()) :: [{String.t(), integer()}]
  def flatten_tags(tag_lines) do
    # tag_lines is a list of lists (each tag_line is wrapped).
    # Flatten to a single list of {name, line} tuples.
    tag_lines
    |> List.flatten()
    |> Enum.filter(&is_tuple/1)
  end

  @doc false
  @spec build_step(list()) :: ExBdd.Gherkin.Step.t()
  def build_step(args) do
    # args structure: [{[keyword, text], {line, _offset}}, optional_attachment]
    {step_data, attachment} = extract_step_parts(args)
    {[keyword, text], {line_num, _offset}} = step_data

    add_step_attachment(
      %Step{keyword: keyword, text: text, line: line_num - 1},
      attachment
    )
  end

  defp add_step_attachment(step, nil), do: step

  defp add_step_attachment(step, {:docstring, {content, media_type, line, delimiter}}) do
    %{
      step
      | docstring: content,
        docstring_media_type: media_type,
        docstring_line: line,
        docstring_delimiter: delimiter
    }
  end

  defp add_step_attachment(step, {:datatable, rows}) do
    {cells, lines} = Enum.unzip(rows)
    %{step | datatable: cells, datatable_lines: lines}
  end

  defp extract_step_parts([{_data, {_line, _offset}} = step_data]) do
    {step_data, nil}
  end

  defp extract_step_parts([{_data, {_line, _offset}} = step_data, attachment]) do
    {step_data, attachment}
  end
end
