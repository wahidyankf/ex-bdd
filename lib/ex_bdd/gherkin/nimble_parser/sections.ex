defmodule ExBdd.Gherkin.NimbleParser.Sections do
  @moduledoc false

  # Builders for the section-level parts of a feature: background, examples,
  # scenarios, rules, and the feature itself. Called from ExBdd.Gherkin.NimbleParser.

  alias ExBdd.Gherkin.Background
  alias ExBdd.Gherkin.Examples
  alias ExBdd.Gherkin.Feature
  alias ExBdd.Gherkin.Rule
  alias ExBdd.Gherkin.Scenario
  alias ExBdd.Gherkin.ScenarioOutline

  # Splits extract_tagged's {name, line} tag tuples into the parallel
  # `tags` / `tag_lines` struct fields.
  defp split_tags(args) do
    args
    |> extract_tagged(:tags)
    |> Enum.unzip()
  end

  @doc false
  @spec build_background(list()) :: ExBdd.Gherkin.Background.t()
  def build_background(args) do
    steps = extract_tagged(args, :steps)
    {name, line_num} = extract_background_name(args)

    %Background{
      name: name,
      steps: steps,
      description: extract_tagged_single(args, :description) || "",
      line: if(line_num, do: line_num - 1, else: nil)
    }
  end

  defp extract_background_name(args),
    do: extract_name_from_args(args, [:steps, :description])

  @doc false
  @spec build_examples(list()) :: ExBdd.Gherkin.Examples.t()
  def build_examples(args) do
    {tags, tag_lines} = split_tags(args)
    table = extract_tagged(args, :table)
    {name, line_num} = extract_examples_name(args)

    [{header, header_line} | body_rows] = table
    {body, body_lines} = Enum.unzip(body_rows)

    %Examples{
      name: name,
      description: extract_tagged_single(args, :description) || "",
      tags: tags,
      tag_lines: tag_lines,
      table_header: header,
      table_header_line: header_line,
      table_body: body,
      table_body_lines: body_lines,
      line: if(line_num, do: line_num - 1, else: nil),
      keyword: extract_line_keyword(args, "Examples")
    }
  end

  defp extract_examples_name(args),
    do: extract_name_from_args(args, [:tags, :table, :description])

  defp extract_scenario_name(args),
    do: extract_name_from_args(args, [:tags, :steps, :examples, :description])

  defp extract_rule_name(args),
    do: extract_name_from_args(args, [:tags, :description, :background, :scenarios])

  defp join_name(name_parts) do
    name_parts
    |> Enum.join()
    |> String.trim()
  end

  defp extract_name_from_args([{tag, _value} | rest], skip_tags) when is_atom(tag) do
    if tag in skip_tags,
      do: extract_name_from_args(rest, skip_tags),
      else: {"", nil}
  end

  # Section header whose keyword was captured (tagged :keyword inside the
  # line-wrapped contents): the name is whatever follows the keyword
  defp extract_name_from_args(
         [{[{:keyword, _keyword} | name_parts], {line, _offset}} | _rest],
         _skip_tags
       ),
       do: {join_name(name_parts), line}

  defp extract_name_from_args([{[name], {line, _offset}} | _rest], _skip_tags)
       when is_binary(name),
       do: {String.trim(name), line}

  defp extract_name_from_args([{name, {line, _offset}} | _rest], _skip_tags) when is_binary(name),
    do: {String.trim(name), line}

  defp extract_name_from_args([[name] | _rest], _skip_tags) when is_binary(name),
    do: {String.trim(name), nil}

  defp extract_name_from_args([name | _rest], _skip_tags) when is_binary(name),
    do: {String.trim(name), nil}

  defp extract_name_from_args(_args, _skip_tags), do: {"", nil}

  # The section keyword as used in the source (e.g. "Example" for a scenario,
  # "Scenarios" for an examples block), without the trailing colon.
  defp extract_line_keyword(args, default) do
    Enum.find_value(args, default, fn
      {[{:keyword, keyword} | _rest], {_line, _offset}} -> String.trim_trailing(keyword, ":")
      _other -> nil
    end)
  end

  @doc false
  @spec build_scenario(list()) :: ExBdd.Gherkin.Scenario.t()
  def build_scenario(args) do
    {tags, tag_lines} = split_tags(args)
    steps = extract_tagged(args, :steps)
    {name, line_num} = extract_scenario_name(args)

    %Scenario{
      name: name,
      description: extract_tagged_single(args, :description) || "",
      steps: steps,
      tags: tags,
      tag_lines: tag_lines,
      line: if(line_num, do: line_num - 1, else: nil),
      keyword: extract_line_keyword(args, "Scenario")
    }
  end

  @doc false
  @spec build_scenario_outline(list()) :: ExBdd.Gherkin.ScenarioOutline.t()
  def build_scenario_outline(args) do
    {tags, tag_lines} = split_tags(args)
    steps = extract_tagged(args, :steps)
    examples = extract_tagged(args, :examples)
    {name, line_num} = extract_scenario_name(args)

    %ScenarioOutline{
      name: name,
      description: extract_tagged_single(args, :description) || "",
      steps: steps,
      tags: tags,
      tag_lines: tag_lines,
      examples: examples,
      line: if(line_num, do: line_num - 1, else: nil),
      keyword: extract_line_keyword(args, "Scenario Outline")
    }
  end

  @doc false
  @spec build_rule(list()) :: ExBdd.Gherkin.Rule.t()
  def build_rule(args) do
    {tags, tag_lines} = split_tags(args)
    scenarios = extract_tagged(args, :scenarios)
    background = extract_tagged_single(args, :background)
    {name, line_num} = extract_rule_name(args)

    %Rule{
      name: name,
      description: extract_tagged_single(args, :description) || "",
      tags: tags,
      tag_lines: tag_lines,
      background: background,
      scenarios: scenarios,
      line: if(line_num, do: line_num - 1, else: nil)
    }
  end

  @doc false
  @spec build_feature(list()) :: ExBdd.Gherkin.Feature.t()
  def build_feature(args) do
    {tags, tag_lines} = split_tags(args)
    background = extract_tagged_single(args, :background)
    scenarios = extract_tagged(args, :scenarios)
    rules = extract_tagged(args, :rules)

    {name, line_num} =
      case extract_tagged_single(args, :name) do
        {[name], {line, _offset}} when is_binary(name) -> {name, line}
        _other -> {"", nil}
      end

    %Feature{
      name: name,
      description: extract_tagged_single(args, :description) || "",
      tags: tags,
      tag_lines: tag_lines,
      background: background,
      scenarios: scenarios,
      rules: rules,
      line: if(line_num, do: line_num - 1, else: nil)
    }
  end

  # Extract tagged values from args list (returns list)
  # For :table, we need to preserve row structure
  defp extract_tagged(args, tag) do
    case Enum.find(args, fn
           {^tag, _value} -> true
           _other -> false
         end) do
      {^tag, values} when tag == :table ->
        # Table rows: unwrap one level but preserve row structure
        case values do
          [rows] when is_list(rows) and is_list(hd(rows)) -> rows
          rows -> rows
        end

      {^tag, values} ->
        List.flatten([values])

      nil ->
        []
    end
  end

  # Extract single tagged value (returns value or nil)
  defp extract_tagged_single(args, tag) do
    case Enum.find(args, fn
           {^tag, _value} -> true
           _other -> false
         end) do
      {^tag, value} when is_list(value) -> List.first(value)
      {^tag, value} -> value
      nil -> nil
    end
  end
end
