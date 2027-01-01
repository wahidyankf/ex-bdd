defmodule ExBdd.Messages.Static do
  @moduledoc false

  # Static envelopes: source and gherkinDocument from feature files, and stepDefinition, parameterType, and hook
  # from the run's definitions. Pickles live in ExBdd.Messages.PickleEnvelope. The public builders in ExBdd.Messages
  # delegate here.

  alias ExBdd.Gherkin.Markdown
  alias ExBdd.Messages.Fields

  @gherkin_media_type "text/x.cucumber.gherkin+plain"
  @markdown_media_type "text/x.cucumber.gherkin+markdown"

  @spec source(String.t(), String.t()) :: ExBdd.Messages.envelope()
  def source(uri, data) do
    %{source: %{uri: uri, data: data, mediaType: media_type(uri)}}
  end

  defp media_type(uri) do
    if Markdown.markdown_path?(uri) do
      @markdown_media_type
    else
      @gherkin_media_type
    end
  end

  @spec gherkin_document(String.t(), map(), [map()]) :: ExBdd.Messages.envelope()
  def gherkin_document(uri, feature_node, comments) do
    %{gherkinDocument: %{uri: uri, feature: feature_node, comments: comments}}
  end

  defdelegate pickle(pickle), to: ExBdd.Messages.PickleEnvelope

  @spec step_definition(String.t(), ExBdd.StepRegistry.Definition.t()) ::
          ExBdd.Messages.envelope()
  def step_definition(id, %ExBdd.StepRegistry.Definition{} = definition) do
    type =
      case definition.kind do
        :expression -> "CUCUMBER_EXPRESSION"
        :regex -> "REGULAR_EXPRESSION"
      end

    source_reference = %{
      uri: Fields.relative_uri(definition.file),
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

  @spec hook(String.t(), ExBdd.Hooks.hook_type(), String.t() | nil, String.t() | nil, map()) ::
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
