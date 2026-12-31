defmodule ExBdd.Runtime.Assertions do
  @moduledoc false

  # Readable text for the failures a step raises, including assertion errors
  # from PhoenixTest, whose HTML element listings are regrouped for display.

  @spec format_exception_for_display(term()) :: String.t()
  def format_exception_for_display(exception) do
    # Format the exception with enhanced readability
    case exception do
      %ExUnit.AssertionError{} = e ->
        format_assertion_error(e)

      %{__struct__: module} = e ->
        if assertion_error_module?(module),
          do: format_assertion_error(e),
          else: Exception.message(e)
    end
  end

  @spec assertion_error_module?(module()) :: boolean()
  def assertion_error_module?(module) do
    module_str = Atom.to_string(module)
    String.ends_with?(module_str, "AssertionError") and Code.ensure_loaded?(module)
  end

  @spec format_assertion_error(term()) :: String.t()
  def format_assertion_error(error) do
    # Extract the most useful parts of assertion errors
    base_message = Exception.message(error)

    # For PhoenixTest errors, enhance the formatting
    if String.contains?(base_message, "Found these elements") do
      lines = String.split(base_message, "\n")

      # Find where HTML elements start
      {before_html, html_and_after} =
        Enum.split_while(lines, fn line ->
          trimmed = String.trim(line)
          not String.starts_with?(trimmed, "<")
        end)

      # Format the message parts
      formatted_before = Enum.join(before_html, "\n")

      # Group and format HTML elements
      formatted_html =
        html_and_after
        |> format_html_elements()
        |> Enum.join("\n")

      formatted_before <> "\n" <> formatted_html
    else
      base_message
    end
  end

  @spec format_html_elements(list()) :: [[String.t()]]
  def format_html_elements(lines) do
    lines
    |> group_html_elements()
    |> Enum.map(&format_single_html_element/1)
    |> Enum.reject(&(&1 == []))
  end

  @spec group_html_elements(list()) :: [list()]
  def group_html_elements(lines) do
    lines
    |> Enum.reduce({[], []}, &group_line/2)
    |> finalize_groups()
  end

  # Groups are accumulated newest-first and put in source order at the end.
  @spec group_line(String.t(), {list(), list()}) :: {list(), list()}
  def group_line(line, {groups, current}) do
    if html_line?(line) do
      {groups, [line | current]}
    else
      finalize_current_group(groups, current)
    end
  end

  @spec finalize_current_group(list(), list()) :: {list(), list()}
  def finalize_current_group(groups, []), do: {groups, []}

  def finalize_current_group(groups, current), do: {[Enum.reverse(current) | groups], []}

  @spec finalize_groups({list(), list()}) :: list()
  def finalize_groups({groups, []}), do: Enum.reverse(groups)

  def finalize_groups({groups, current}), do: Enum.reverse([Enum.reverse(current) | groups])

  @spec html_line?(String.t()) :: boolean()
  def html_line?(line) do
    trimmed = String.trim(line)
    String.starts_with?(trimmed, "<") or String.ends_with?(trimmed, ">")
  end

  @spec format_single_html_element(list()) :: [String.t()]
  def format_single_html_element(lines) do
    # Format a single HTML element with proper indentation
    lines
    |> Enum.map_join("\n", fn line ->
      "  " <> line
    end)
    # Add blank line after each element
    |> then(&[&1, ""])
  end
end
