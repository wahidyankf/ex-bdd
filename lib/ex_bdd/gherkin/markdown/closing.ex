defmodule ExBdd.Gherkin.Markdown.Closing do
  @moduledoc false

  # Turns the Markdown parser's open section, example, and rule accumulators
  # into the finished Gherkin structs. Called from ExBdd.Gherkin.Markdown.

  alias ExBdd.Gherkin.Background
  alias ExBdd.Gherkin.Examples
  alias ExBdd.Gherkin.Rule
  alias ExBdd.Gherkin.Scenario
  alias ExBdd.Gherkin.ScenarioOutline
  alias ExBdd.Gherkin.Step

  @spec close_section(map()) :: map()
  def close_section(%{section: nil} = state), do: state

  def close_section(%{section: {:background, acc}} = state) do
    background = %Background{name: acc.name, line: acc.line, steps: finalize_steps(acc.steps)}

    case state.rule do
      nil -> %{state | background: background, section: nil}
      rule -> %{state | rule: %{rule | background: background}, section: nil}
    end
  end

  def close_section(%{section: {:scenario, acc}} = state) do
    scenario = %Scenario{
      keyword: acc.keyword,
      name: acc.name,
      line: acc.line,
      tags: acc.tags,
      tag_lines: acc.tag_lines,
      steps: finalize_steps(acc.steps)
    }

    add_scenario(%{state | section: nil}, scenario)
  end

  def close_section(%{section: {:outline, acc}} = state) do
    acc = push_examples(acc)

    outline = %ScenarioOutline{
      keyword: acc.keyword,
      name: acc.name,
      line: acc.line,
      tags: acc.tags,
      tag_lines: acc.tag_lines,
      steps: finalize_steps(acc.steps),
      examples: Enum.reverse(acc.examples)
    }

    add_scenario(%{state | section: nil}, outline)
  end

  # Steps (and their table rows) accumulate prepended; restore source order.
  defp finalize_steps(steps) do
    steps
    |> Enum.reverse()
    |> Enum.map(&finalize_step/1)
  end

  defp finalize_step(%Step{datatable: nil} = step), do: step

  defp finalize_step(step) do
    %{
      step
      | datatable: Enum.reverse(step.datatable),
        datatable_lines: Enum.reverse(step.datatable_lines)
    }
  end

  defp add_scenario(%{rule: nil} = state, scenario) do
    %{state | scenarios: [scenario | state.scenarios]}
  end

  defp add_scenario(%{rule: rule} = state, scenario) do
    %{state | rule: %{rule | scenarios: [scenario | rule.scenarios]}}
  end

  @spec push_examples(map()) :: map()
  def push_examples(%{current_examples: nil} = outline), do: outline

  def push_examples(%{current_examples: acc} = outline) do
    examples = %Examples{
      keyword: acc.keyword,
      name: acc.name,
      line: acc.line,
      tags: acc.tags,
      tag_lines: acc.tag_lines,
      table_header: acc.header || [],
      table_header_line: acc.header_line,
      table_body: Enum.reverse(acc.body),
      table_body_lines: Enum.reverse(acc.body_lines)
    }

    %{outline | examples: [examples | outline.examples], current_examples: nil}
  end

  @spec close_rule(map()) :: map()
  def close_rule(%{rule: nil} = state), do: state

  def close_rule(%{rule: acc} = state) do
    rule = %Rule{
      name: acc.name,
      line: acc.line,
      tags: acc.tags,
      tag_lines: acc.tag_lines,
      background: acc.background,
      scenarios: Enum.reverse(acc.scenarios)
    }

    %{state | rules: [rule | state.rules], rule: nil}
  end
end
