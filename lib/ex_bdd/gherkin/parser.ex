defmodule ExBdd.Gherkin.NimbleParser do
  @moduledoc """
  NimbleParsec-based Gherkin parser.

  This module provides a compiled parser for Gherkin feature files using NimbleParsec.
  It produces the same output structs as the original parser for backward compatibility.

  ## Architecture

  The parser is built bottom-up in levels:
  - Level 1: Primitives (whitespace, newlines, rest_of_line)
  - Level 2: Keywords (Given, When, Then, Feature:, etc.)
  - Level 3: Elements (tags, datatables, docstrings)
  - Level 4: Steps (keyword + text + optional attachments)
  - Level 5: Scenarios (Background, Scenario, ScenarioOutline, Examples)
  - Level 6: Feature (top-level parser)
  """

  import NimbleParsec

  alias ExBdd.Gherkin.NimbleParser.Sections
  alias ExBdd.Gherkin.NimbleParser.Tokens
  alias ExBdd.Gherkin.ParseError
  alias ExBdd.Gherkin.Tables

  # ============================================================
  # LEVEL 1: PRIMITIVES
  # ============================================================

  # Horizontal whitespace (spaces and tabs only)
  horizontal_ws = ascii_string([?\s, ?\t], min: 1)

  # Optional horizontal whitespace
  optional_ws = ignore(optional(horizontal_ws))

  # Newline handling (Windows \r\n and Unix \n)
  newline = choice([string("\r\n"), string("\n")])

  # End of line (newline or end of string)
  eol = choice([ignore(newline), eos()])

  # Rest of line (everything until newline), trimmed
  rest_of_line = map(utf8_string([not: ?\n, not: ?\r], min: 0), {String, :trim, []})

  # Blank line (optional whitespace followed by newline)
  blank_line =
    optional_ws
    |> concat(newline)
    |> ignore()

  # Comment line (optional whitespace, then # and the rest of the line).
  # Gherkin treats these as content-less, so we skip them anywhere a blank line is valid.
  comment_line =
    optional_ws
    |> concat(string("#"))
    |> concat(utf8_string([not: ?\n, not: ?\r], min: 0))
    |> concat(eol)
    |> ignore()

  # Non-content line: blank or comment. Both are skipped between meaningful tokens.
  skippable_line = choice([blank_line, comment_line])

  # Zero or more blank or comment lines
  blank_lines = repeat(skippable_line)

  # ============================================================
  # LEVEL 2: KEYWORDS
  # ============================================================

  # Step keywords (case-sensitive per Gherkin spec)
  step_keyword =
    label(
      choice([
        string("Given"),
        string("When"),
        string("Then"),
        string("And"),
        string("But"),
        string("*")
      ]),
      "step keyword (Given, When, Then, And, But, or *)"
    )

  # Section keywords
  feature_keyword = label(string("Feature:"), "Feature:")

  background_keyword = label(string("Background:"), "Background:")

  # "Example:" is the spec synonym for "Scenario:". No conflict with
  # "Examples:" — the colon position differs, so neither prefix-matches
  # the other.
  scenario_keyword = label(choice([string("Scenario:"), string("Example:")]), "Scenario:")

  rule_keyword = label(string("Rule:"), "Rule:")

  scenario_outline_keyword =
    label(
      choice([string("Scenario Outline:"), string("Scenario Template:")]),
      "Scenario Outline:"
    )

  examples_keyword = label(choice([string("Examples:"), string("Scenarios:")]), "Examples:")

  # ============================================================
  # LEVEL 3: ELEMENTS
  # ============================================================

  # --- Tags ---
  # Single tag: @tag_name, line-wrapped so each tag carries its own source
  # line (for Cucumber Messages tag locations)
  tag =
    label(
      reduce(
        line(ignore(string("@")), utf8_string([?a..?z, ?A..?Z, ?0..?9, ?_, ?-], min: 1)),
        {__MODULE__, :build_tag, []}
      ),
      "tag name"
    )

  # Tag line: @tag1 @tag2 @tag3
  tag_line =
    optional_ws
    |> concat(tag)
    |> repeat(concat(ignore(horizontal_ws), tag))
    |> concat(eol)
    |> wrap()
    |> label("tag line")

  # Multiple tag lines (before features, scenarios, examples).
  # Blank and comment lines may be interspersed (e.g. between two @tag lines,
  # or between the last @tag and the following keyword). flatten_tags filters
  # to {name, line} tuples so skippable_line's empty output is harmless.
  tags = reduce(repeat(choice([tag_line, skippable_line])), {__MODULE__, :flatten_tags, []})

  # --- Data Tables ---
  # Table row: | cell1 | cell2 | cell3 |
  # The row is captured whole from its first | and split into cells by
  # ExBdd.Gherkin.Tables.cells/1, which handles escapes (\|, \\, \n) the same way
  # for .feature and .feature.md sources.
  # Each row carries its source line (for Cucumber Messages locations).
  table_row =
    optional_ws
    |> line(utf8_string(string("|"), [not: ?\n, not: ?\r], min: 0))
    |> concat(eol)
    |> reduce({__MODULE__, :build_table_row, []})
    |> label("table row")

  # Full data table
  datatable = label(tag(times(table_row, min: 1), :datatable), "data table")

  # --- DocStrings ---
  # Gherkin supports two docstring delimiters: """ and ``` (backticks).
  # The closing delimiter must match the opening one, so each delimiter gets
  # its own combinator — which also makes the other delimiter style plain
  # content for free. An optional media type (e.g. json in ```json) may
  # follow the opening delimiter.
  docstring_for = fn delimiter ->
    # Content line (anything that's not this docstring's closing delimiter)
    closing_guard = lookahead_not(concat(optional_ws, string(delimiter)))

    content_line =
      closing_guard
      |> concat(utf8_string([not: ?\n, not: ?\r], min: 0))
      |> ignore(newline)

    # The opening delimiter is line-wrapped so the docstring's source
    # line is captured (for Cucumber Messages locations). The delimiter
    # itself is threaded through as a reduce argument — it is part of the
    # gherkinDocument docString node.
    optional_ws
    |> line(concat(ignore(string(delimiter)), unwrap_and_tag(rest_of_line, :media_type)))
    |> concat(eol)
    |> repeat(content_line)
    |> concat(optional_ws)
    |> ignore(string(delimiter))
    |> concat(eol)
    |> reduce({__MODULE__, :build_docstring, [delimiter]})
  end

  docstring =
    label(
      unwrap_and_tag(choice([docstring_for.(~s(""")), docstring_for.("```")]), :docstring),
      "docstring"
    )

  # ============================================================
  # LEVEL 4: STEPS
  # ============================================================

  # Step text (everything after keyword until end of line)
  step_text = concat(ignore(horizontal_ws), rest_of_line)

  # Section markers that stop step parsing
  section_marker =
    choice(optional_ws, [
      scenario_keyword,
      scenario_outline_keyword,
      examples_keyword,
      rule_keyword,
      # Tag line indicates new section
      string("@")
    ])

  # Complete step with optional docstring/datatable attachment
  step_guard = lookahead_not(section_marker)

  step =
    step_guard
    |> concat(optional_ws)
    |> line(concat(step_keyword, step_text))
    |> concat(eol)
    |> optional(choice([docstring, datatable]))
    |> reduce({__MODULE__, :build_step, []})
    |> label("step")

  # Multiple steps (also skip blank/comment lines between steps)
  steps =
    reduce(
      repeat(choice([step, concat(lookahead_not(section_marker), skippable_line)])),
      {__MODULE__, :filter_steps, []}
    )

  # ============================================================
  # LEVEL 4.5: DESCRIPTIONS
  # ============================================================
  # Free-form description text may follow any section header (Feature:,
  # Background:, Scenario:, Scenario Outline:, Examples:) until the first
  # step, tag, table row, docstring, or next section keyword. Blank lines
  # are part of the description region (captured as empty lines); comment
  # lines are skipped. The builder dedents and trims the collected lines.

  # A description line must consume at least one byte — content or a bare
  # newline — or repeat() would loop forever on a zero-width match at the
  # end of input.
  description_line_content =
    choice([
      concat(utf8_string([not: ?\n, not: ?\r], min: 1), eol),
      replace(newline, "")
    ])

  # At feature level there are no steps yet, so lines starting with step
  # keywords (including * bullets) are still description.
  feature_section_keyword =
    lookahead_not(
      choice(optional_ws, [
        background_keyword,
        scenario_keyword,
        scenario_outline_keyword,
        examples_keyword,
        rule_keyword,
        string("@")
      ])
    )

  feature_description_line =
    feature_section_keyword
    |> lookahead_not(concat(optional_ws, string("#")))
    |> concat(description_line_content)

  feature_description =
    unwrap_and_tag(
      reduce(
        repeat(choice([comment_line, feature_description_line])),
        {__MODULE__, :build_description, []}
      ),
      :description
    )

  # Inside a section, a line starting with a step keyword belongs to the
  # steps (the keyword must be followed by whitespace, so words like
  # "Givenness" stay description). Table rows and docstring delimiters
  # terminate the description so malformed placement still errors.
  section_keyword =
    lookahead_not(
      choice(optional_ws, [
        concat(step_keyword, horizontal_ws),
        background_keyword,
        scenario_keyword,
        scenario_outline_keyword,
        examples_keyword,
        rule_keyword,
        string("@"),
        string("|"),
        string(~s(""")),
        string("```")
      ])
    )

  section_description_line =
    section_keyword
    |> lookahead_not(concat(optional_ws, string("#")))
    |> concat(description_line_content)

  section_description =
    unwrap_and_tag(
      reduce(
        repeat(choice([comment_line, section_description_line])),
        {__MODULE__, :build_description, []}
      ),
      :description
    )

  # ============================================================
  # LEVEL 5: SCENARIOS
  # ============================================================

  # --- Background ---
  # Background section name (optional text after Background:)
  background_name = concat(ignore(background_keyword), rest_of_line)

  # Background parser
  background =
    optional_ws
    |> line(background_name)
    |> concat(eol)
    |> concat(section_description)
    |> concat(tag(steps, :steps))
    |> reduce({__MODULE__, :build_background, []})
    |> unwrap_and_tag(:background)
    |> label("background section")

  # --- Examples ---
  # The keyword actually used ("Examples"/"Scenarios") is kept for the
  # gherkinDocument message (#28)
  examples_name = concat(unwrap_and_tag(examples_keyword, :keyword), rest_of_line)

  # Lookahead to verify Examples: keyword follows tags (with optional
  # interspersed blank/comment lines, matching the `tags` combinator above).
  examples_gap = repeat(choice([tag_line, skippable_line]))

  examples_lookahead =
    lookahead(
      examples_gap
      |> concat(optional_ws)
      |> concat(examples_keyword)
    )

  # Examples block (tags + name + description + table)
  examples_skip = ignore(blank_lines)

  examples_block =
    examples_skip
    |> concat(examples_lookahead)
    |> concat(tag(tags, :tags))
    |> concat(optional_ws)
    |> line(examples_name)
    |> concat(eol)
    |> concat(section_description)
    |> concat(tag(times(table_row, min: 1), :table))
    |> reduce({__MODULE__, :build_examples, []})
    |> label("examples block")

  # --- Scenario ---
  # The keyword actually used ("Scenario"/"Example") is kept for the
  # gherkinDocument message (#28)
  scenario_name = concat(unwrap_and_tag(scenario_keyword, :keyword), rest_of_line)

  # Regular scenario parser
  scenario =
    tags
    |> tag(:tags)
    |> concat(optional_ws)
    |> line(scenario_name)
    |> concat(eol)
    |> concat(section_description)
    |> concat(tag(steps, :steps))
    |> reduce({__MODULE__, :build_scenario, []})
    |> label("scenario")

  # --- Scenario Outline ---
  # The keyword actually used ("Scenario Outline"/"Scenario Template") is
  # kept for the gherkinDocument message (#28)
  outline_name = concat(unwrap_and_tag(scenario_outline_keyword, :keyword), rest_of_line)

  # Scenario outline with examples
  scenario_outline =
    tags
    |> tag(:tags)
    |> concat(optional_ws)
    |> line(outline_name)
    |> concat(eol)
    |> concat(section_description)
    |> concat(tag(steps, :steps))
    |> concat(tag(times(examples_block, min: 1), :examples))
    |> reduce({__MODULE__, :build_scenario_outline, []})
    |> label("scenario outline")

  # Scenario or scenario outline
  scenario_definition = choice(ignore(blank_lines), [scenario_outline, scenario])

  # --- Rule ---
  rule_name = concat(ignore(rule_keyword), rest_of_line)

  # A rule groups scenarios and may carry its own background. Scenarios
  # following a Rule: header belong to that rule (rules cannot be "closed",
  # so each rule's repeat consumes everything until the next Rule: or EOF).
  rule_blank = ignore(blank_lines)

  rule =
    rule_blank
    |> concat(tag(tags, :tags))
    |> concat(optional_ws)
    |> line(rule_name)
    |> concat(eol)
    |> concat(section_description)
    |> optional(background)
    |> concat(tag(repeat(scenario_definition), :scenarios))
    |> reduce({__MODULE__, :build_rule, []})
    |> label("rule section")

  # ============================================================
  # LEVEL 6: FEATURE
  # ============================================================

  # Feature name
  feature_name = concat(ignore(ignore(feature_keyword), optional(horizontal_ws)), rest_of_line)

  # Full feature file parser
  feature_blank = ignore(blank_lines)
  feature_title = unwrap_and_tag(line(feature_name), :name)

  feature =
    feature_blank
    |> concat(tag(tags, :tags))
    |> concat(optional_ws)
    |> concat(feature_title)
    |> concat(eol)
    |> concat(feature_description)
    |> optional(background)
    |> concat(tag(repeat(scenario_definition), :scenarios))
    |> concat(tag(repeat(rule), :rules))
    |> reduce({__MODULE__, :build_feature, []})
    |> label("feature")

  # ============================================================
  # PUBLIC API
  # ============================================================

  defparsec(:parse_feature, feature)

  @doc false
  defdelegate build_tag(args), to: Tokens

  @doc false
  defdelegate build_docstring(args, delimiter), to: Tokens

  @doc false
  defdelegate build_table_row(args), to: Tokens

  @doc false
  defdelegate join_docstring(lines), to: Tokens

  @doc false
  defdelegate build_description(lines), to: Tokens

  @doc false
  defdelegate filter_steps(items), to: Tokens

  @doc false
  defdelegate flatten_tags(tag_lines), to: Tokens

  @doc false
  defdelegate build_step(args), to: Tokens

  @doc false
  defdelegate build_background(args), to: Sections

  @doc false
  defdelegate build_examples(args), to: Sections

  @doc false
  defdelegate build_scenario(args), to: Sections

  @doc false
  defdelegate build_scenario_outline(args), to: Sections

  @doc false
  defdelegate build_rule(args), to: Sections

  @doc false
  defdelegate build_feature(args), to: Sections

  @doc """
  Parses a Gherkin feature file string into structured data.

  Returns a `%ExBdd.Gherkin.Feature{}` struct on success.
  Raises `ExBdd.Gherkin.ParseError` on failure.
  """
  @spec parse(String.t()) :: ExBdd.Gherkin.Feature.t()
  def parse(gherkin_string) do
    # The source is parsed as-is (leading blank lines included) so every
    # recorded line matches the text the feature's source points at.
    case parse_feature(gherkin_string) do
      {:ok, [feature], rest, _context, position, offset} ->
        finish_parse(gherkin_string, feature, rest, position, offset)

      {:error, message, rest, _context, position, offset} ->
        raise parse_failure(gherkin_string, message, rest, position, offset)
    end
  end

  defp finish_parse(gherkin_string, feature, rest, {line, line_offset}, offset) do
    # Trailing whitespace is benign; non-whitespace content means the
    # parser silently stopped mid-file (e.g. on a malformed line).
    # Raising prevents scenarios from being dropped without notice.
    if String.trim(rest) != "" do
      raise ExBdd.Gherkin.ParseError,
        message: "a step, table row, doc string, tag, comment or keyword line",
        line: line,
        column: error_column(gherkin_string, line_offset, offset, rest),
        rest: error_snippet(rest)
    end

    feature
    |> put_comments(gherkin_string)
    |> Tables.validate!(gherkin_string)
  end

  # ParseError.message/1 supplies the "Expected"
  defp parse_failure(gherkin_string, message, rest, {line, line_offset}, offset) do
    ParseError.exception(
      message: String.replace_prefix(message, "expected ", ""),
      line: line,
      column: error_column(gherkin_string, line_offset, offset, rest),
      rest: error_snippet(rest)
    )
  end

  # NimbleParsec reports the byte offset where the error line starts and
  # where parsing stopped; the column is 1-based, in characters, and skips
  # the indentation still ahead in `rest`.
  defp error_column(source, line_offset, offset, rest) do
    before = binary_part(source, line_offset, offset - line_offset)
    [indent] = Regex.run(~r/\A[ \t]*/, rest)
    String.length(before) + byte_size(indent) + 1
  end

  # The line parsing stopped on, trimmed and capped like the Markdown
  # parser's snippets.
  defp error_snippet(rest) do
    [line | _remainder] = String.split(rest, ~r/\r?\n/, parts: 2)

    line
    |> String.trim()
    |> String.slice(0, 50)
  end

  # Comment lines are content-less to the grammar (skipped like blank
  # lines), but the gherkinDocument message collects them. A scan over the
  # source finds them: any line whose first non-blank character is `#`,
  # except inside docstrings, where `#` is literal content. Lines here are
  # 0-based, matching the parser's line convention.
  defp put_comments(feature, source) do
    lines = String.split(source, ~r/\r?\n/)
    docstring_lines = docstring_line_ranges(feature, lines)

    comments =
      lines
      |> Enum.with_index()
      |> Enum.filter(fn {text, index} ->
        comment_line?(text) and
          not MapSet.member?(docstring_lines, index)
      end)
      |> Enum.map(fn {text, index} -> {index, String.trim_trailing(text)} end)

    %{feature | comments: comments}
  end

  defp comment_line?(text) do
    text
    |> String.trim_leading()
    |> String.starts_with?("#")
  end

  defp docstring_line_ranges(feature, lines) do
    feature
    |> all_steps()
    |> Enum.filter(& &1.docstring_line)
    |> Enum.flat_map(fn step ->
      opening = step.docstring_line
      closing = closing_delimiter_line(lines, opening + 1, step.docstring_delimiter)
      Enum.to_list(opening..closing)
    end)
    |> MapSet.new()
  end

  # The closing delimiter is the next line consisting of optional
  # whitespace and the delimiter alone — the same shape the docstring
  # combinator consumed, so it always exists in a parsed feature.
  defp closing_delimiter_line(lines, from, delimiter) do
    Enum.find(from..(length(lines) - 1), from, fn index ->
      text = Enum.at(lines, index, "")
      String.trim(text) == delimiter
    end)
  end

  defp all_steps(feature) do
    rule_backgrounds = Enum.map(feature.rules, & &1.background)
    backgrounds = Enum.reject([feature.background | rule_backgrounds], &is_nil/1)
    scenarios = feature.scenarios ++ Enum.flat_map(feature.rules, & &1.scenarios)

    Enum.flat_map(backgrounds ++ scenarios, & &1.steps)
  end
end

defmodule ExBdd.Gherkin.ParseError do
  @moduledoc """
  Exception raised when parsing a Gherkin file fails.

  Contains detailed information about the parse error including
  line number, column, and context. `file` is the feature file's path when
  the source was parsed with `ExBdd.Gherkin.Parser.parse/2`, and `nil` otherwise.
  """

  defexception [:message, :line, :column, :rest, :file]

  @impl Exception
  def message(%{message: msg, rest: rest} = error) do
    snippet = if rest && rest != "", do: ~s(\nNear: "#{rest}..."), else: ""

    """
    Gherkin parse error at #{location(error)}:
      Expected #{msg}#{snippet}
    """
  end

  defp location(%{file: nil, line: line, column: col}), do: "line #{line}, column #{col}"
  defp location(%{file: file, line: line, column: col}), do: "#{file}:#{line}:#{col}"
end
