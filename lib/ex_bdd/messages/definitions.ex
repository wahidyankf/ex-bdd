defmodule ExBdd.Messages.Definitions do
  @moduledoc false

  alias ExBdd.Messages.Fields

  @type definition :: ExBdd.StepRegistry.Definition.t()
  @type hook_kind :: ExBdd.Hooks.hook_type()
  @type parameter_type_input :: %{required(:name) => String.t(), required(:regexp) => Regex.t()}

  # Static envelopes built from step definitions, parameter types, and hooks. The public builders in
  # ExBdd.Messages delegate here.

  @spec step_definition(String.t(), definition()) :: ExBdd.Messages.envelope()
  def step_definition(id, %ExBdd.StepRegistry.Definition{} = definition) do
    type =
      case definition.kind do
        :expression -> "CUCUMBER_EXPRESSION"
        :regex -> "REGULAR_EXPRESSION"
      end

    source_reference = %{
      uri: Path.relative_to_cwd(definition.file),
      location: %{line: definition.line}
    }

    step_definition_envelope(id, definition.source, type, source_reference)
  end

  @spec step_definition(
          String.t(),
          {:expression, String.t()} | {:regex, {String.t(), term()}},
          map()
        ) :: ExBdd.Messages.envelope()
  def step_definition(id, {:expression, source}, source_reference) do
    step_definition_envelope(id, source, "CUCUMBER_EXPRESSION", source_reference)
  end

  def step_definition(id, {:regex, {source, _opts}}, source_reference) do
    step_definition_envelope(id, source, "REGULAR_EXPRESSION", source_reference)
  end

  defp step_definition_envelope(id, source, type, source_reference) do
    %{
      stepDefinition: %{
        id: id,
        pattern: %{source: source, type: type},
        sourceReference: source_reference
      }
    }
  end

  @spec parameter_type(String.t(), %{
          required(:name) => String.t(),
          required(:regexp) => Regex.t()
        }) ::
          ExBdd.Messages.envelope()
  def parameter_type(id, %{name: name, regexp: regexp}) do
    %{
      parameterType: %{
        id: id,
        name: name,
        regularExpressions: [Regex.source(regexp)],
        preferForRegularExpressionMatch: false,
        useForSnippets: true
      }
    }
  end

  @spec hook(String.t(), hook_kind(), String.t() | nil, String.t() | nil, map()) ::
          ExBdd.Messages.envelope()
  def hook(id, type, tag, name, source_reference) do
    payload =
      %{id: id, type: hook_type(type), sourceReference: source_reference}
      |> Fields.put_present(:name, name)
      |> Fields.put_present(:tagExpression, tag)

    %{hook: payload}
  end

  defp hook_type(:before_all), do: "BEFORE_TEST_RUN"
  defp hook_type(:after_all), do: "AFTER_TEST_RUN"
  defp hook_type(:before_scenario), do: "BEFORE_TEST_CASE"
  defp hook_type(:after_scenario), do: "AFTER_TEST_CASE"
  defp hook_type(:before_step), do: "BEFORE_TEST_STEP"
  defp hook_type(:after_step), do: "AFTER_TEST_STEP"
end
