defmodule ExBdd.Messages do
  @moduledoc """
  Builders and NDJSON encoding for [Cucumber Messages](https://github.com/cucumber/messages),
  the protocol every ExBdd implementation emits so formatters, report
  services, and the Cucumber Compatibility Kit can consume runs uniformly.

  A message is an *envelope*: a single-key map whose key names the message
  type (mirroring the schema's `oneof`) and whose value is the payload,
  with camelCase keys matching the JSON schema. One envelope per line,
  JSON-encoded, makes the NDJSON stream.

  Two groups of builders live here:

    * **Static messages** — derivable from source files alone: `meta/0`,
      `source/2`, `gherkin_document/3`, `pickle/1`, `step_definition/2`,
      `parameter_type/2`, and `hook/5`.
    * **Run-time messages** — describing an execution: `test_run_started/2`,
      `test_case/4`, `test_case_started/4`, `test_step_started/3`,
      `test_step_finished/4`, `test_case_finished/3`, `attachment/2`,
      `test_run_hook_started/4`, `test_run_hook_finished/3`, and
      `test_run_finished/3`.

  These builders are pure — id allocation, ordering, and NDJSON output are
  owned by `ExBdd.RunCoordinator` (the run-wide message sink) and driven
  by `ExBdd.Messages.Emitter`. Enable the stream with

      config :ex_bdd, messages: "cucumber-messages.ndjson"

  The file is written when the test suite finishes, via
  `ExUnit.after_suite/1`. Those callbacks fire on every `ExUnit.run/1`, so
  a project that invokes a nested `ExUnit.run/1` mid-suite will flush (and
  close) the stream at that point rather than at the end of the real run.

  ## Example

  Ids must be unique across the whole stream, so when emitting several
  features, thread `next_id` from one compilation into the next (as
  `ExBdd.compile_features!/1` does):

      {lines, _next_id} =
        Enum.flat_map_reduce(features, 0, fn feature, start_id ->
          compilation = Pickles.compile(feature, start_id)

          envelopes = [
            ExBdd.Messages.source(feature.file, feature.source),
            ExBdd.Messages.gherkin_document(
              feature.file,
              compilation.document,
              compilation.comments
            )
            | Enum.map(compilation.pickles, &ExBdd.Messages.pickle/1)
          ]

          {Enum.map(envelopes, &ExBdd.Messages.encode!/1), compilation.next_id}
        end)

  ## Known deltas from the reference stream

  `testCase.testSteps` entries do not carry `stepMatchArgumentsLists`
  (expression matching returns converted values, not source offsets), and
  `parameterType`/`hook` envelopes have no source line (their macros don't
  record one). The CCK approval harness (`test/ex_bdd/cck_approval_test.exs`)
  normalizes these; its samples table documents the three samples with
  further per-sample divergences.
  """

  alias ExBdd.Messages.Documents
  alias ExBdd.Messages.Meta
  alias ExBdd.Messages.RunTime

  @typedoc "A single-key envelope map, e.g. `%{pickle: %{...}}`."
  @type envelope :: %{required(atom()) => map()}

  @doc """
  Builds a `source` envelope carrying a feature file's raw text.

  The media type follows the file extension: Markdown feature files
  (`.feature.md`) get the MDG media type, everything else plain Gherkin.
  """
  @spec source(String.t(), String.t()) :: envelope()
  defdelegate source(uri, data), to: ExBdd.Messages.Documents

  @doc """
  Builds a `gherkinDocument` envelope from a compiled feature node.

  `feature_node` and `comments` are the `document` and `comments`
  produced by `Pickles.compile/2`.
  """
  @spec gherkin_document(String.t(), map(), [map()]) :: envelope()
  def gherkin_document(uri, feature_node, comments \\ []) do
    Documents.gherkin_document(uri, feature_node, comments)
  end

  @doc """
  Builds a `pickle` envelope from a `ExBdd.Gherkin.Pickle`.
  """
  @spec pickle(ExBdd.Gherkin.Pickle.t()) :: envelope()
  defdelegate pickle(pickle), to: ExBdd.Messages.Documents

  @doc """
  Encodes an envelope as one NDJSON line (no trailing newline).
  """
  @spec encode!(envelope()) :: String.t()
  def encode!(envelope) when is_map(envelope) do
    JSON.encode!(envelope)
  end

  @typedoc "A step/hook result status accepted by `test_step_result/3`."
  @type status :: :passed | :failed | :pending | :skipped | :undefined | :ambiguous | :unknown

  @typedoc "A `%{seconds: integer, nanos: integer}` map (timestamp or duration)."
  @type instant :: %{seconds: integer(), nanos: integer()}

  @doc """
  Builds the `meta` envelope describing this implementation and its host.

  The runtime version and the OS type default to the running host; a caller may pass its own.
  """
  @spec meta(String.t(), {atom(), atom()}) :: envelope()
  def meta(runtime_version \\ Meta.runtime_version(), os_type \\ :os.type()) do
    Meta.build(runtime_version, os_type)
  end

  @doc """
  Builds a `stepDefinition` envelope from a `ExBdd.StepRegistry.Definition`.

  The source reference points at the definition's file (relative to the
  working directory) and line.
  """
  @spec step_definition(String.t(), ExBdd.StepRegistry.Definition.t()) :: envelope()
  defdelegate step_definition(id, definition), to: ExBdd.Messages.Definitions

  @doc """
  Builds a `stepDefinition` envelope from a pattern key and a source reference.

  `key` is `{:expression, source}` or `{:regex, {source, opts}}`, the step
  registry key shape before `ExBdd.StepRegistry`; `source_reference` is a
  `%{uri: ..., location: %{line: ...}}` map.

  ## Examples

      ExBdd.Messages.step_definition("9", {:expression, "I have {int} cukes"}, %{})
  """
  @deprecated "Use step_definition/2 with an ExBdd.StepRegistry.Definition; removed in 2.0"
  @spec step_definition(
          String.t(),
          {:expression, String.t()} | {:regex, {String.t(), term()}},
          map()
        ) :: envelope()
  defdelegate step_definition(id, kind, source_reference), to: ExBdd.Messages.Definitions

  @doc """
  Builds a `parameterType` envelope from a custom parameter type definition.

  See `ExBdd.ParameterTypes` for how custom types are defined.
  """
  @spec parameter_type(String.t(), %{
          required(:name) => String.t(),
          required(:regexp) => Regex.t()
        }) ::
          envelope()
  defdelegate parameter_type(id, definition), to: ExBdd.Messages.Definitions

  @doc """
  Builds a `hook` envelope.

  `type` is a `ExBdd.Hooks` hook kind; `tag` and `name` may be nil.
  """
  @spec hook(
          String.t(),
          :before_all
          | :after_all
          | :before_scenario
          | :after_scenario
          | :before_step
          | :after_step,
          String.t() | nil,
          String.t() | nil,
          map()
        ) :: envelope()
  defdelegate hook(id, type, tag, name, source_reference), to: ExBdd.Messages.Definitions

  @doc """
  Builds a `testRunStarted` envelope.
  """
  @spec test_run_started(String.t(), instant()) :: envelope()
  defdelegate test_run_started(id, timestamp), to: RunTime

  @doc """
  Builds a `testRunFinished` envelope.

  `success` is false when any scenario failed.
  """
  @spec test_run_finished(boolean(), instant(), String.t() | nil) :: envelope()
  defdelegate test_run_finished(success, timestamp, test_run_started_id), to: RunTime

  @doc """
  Builds a `testRunHookStarted` envelope.

  Marks a `before_all`/`after_all` hook beginning execution.
  """
  @spec test_run_hook_started(String.t(), String.t() | nil, String.t() | nil, instant()) ::
          envelope()
  defdelegate test_run_hook_started(id, test_run_started_id, hook_id, timestamp), to: RunTime

  @doc """
  Builds a `testRunHookFinished` envelope.
  """
  @spec test_run_hook_finished(String.t(), map(), instant()) :: envelope()
  defdelegate test_run_hook_finished(test_run_hook_started_id, result, timestamp), to: RunTime

  @doc """
  Builds a `testCase` envelope binding a pickle to its executable test steps.

  Each entry in `test_steps` is either a pickle step
  (`%{id: ..., pickleStepId: ..., stepDefinitionIds: [...]}`) or a
  scenario-hook step (`%{id: ..., hookId: ...}`), in execution order.
  """
  @spec test_case(String.t(), String.t(), [map()], String.t() | nil) :: envelope()
  defdelegate test_case(id, pickle_id, test_steps, test_run_started_id), to: RunTime

  @doc """
  Builds a `testCaseStarted` envelope.

  `attempt` is 0-based; retries increment it.
  """
  @spec test_case_started(String.t(), String.t(), non_neg_integer(), instant()) :: envelope()
  defdelegate test_case_started(id, test_case_id, attempt, timestamp), to: RunTime

  @doc """
  Builds a `testStepStarted` envelope.
  """
  @spec test_step_started(String.t(), String.t(), instant()) :: envelope()
  defdelegate test_step_started(test_case_started_id, test_step_id, timestamp), to: RunTime

  @doc """
  Builds a `testStepFinished` envelope.

  Build `result` with `test_step_result/3`.
  """
  @spec test_step_finished(String.t(), String.t(), map(), instant()) :: envelope()
  defdelegate test_step_finished(test_case_started_id, test_step_id, result, timestamp),
    to: RunTime

  @doc """
  Builds a `TestStepResult` payload.

  Used by `test_step_finished/4` and `test_run_hook_finished/3`.
  """
  @spec test_step_result(status(), non_neg_integer(), String.t() | nil) :: map()
  defdelegate test_step_result(status, duration_ns, message \\ nil), to: RunTime

  @doc """
  Builds a `testCaseFinished` envelope.

  `will_be_retried` marks a failed attempt that a retry follows.
  """
  @spec test_case_finished(String.t(), instant(), boolean()) :: envelope()
  defdelegate test_case_finished(test_case_started_id, timestamp, will_be_retried), to: RunTime

  @doc """
  Builds an `attachment` envelope from a `ExBdd.Attachment`.

  `ref` carries `:test_case_started_id`/`:test_step_id` when the attachment
  was recorded during a scenario (both optional in the schema), or
  `:test_run_hook_started_id` when it was recorded by a `before_all` or
  `after_all` hook.

  ## Examples

      attachment = %ExBdd.Attachment{
        body: "provisioned",
        media_type: "text/plain",
        encoding: :identity
      }

      ExBdd.Messages.attachment(attachment, %{test_run_hook_started_id: "7"})
      # => %{
      #      attachment: %{
      #        body: "provisioned",
      #        mediaType: "text/plain",
      #        contentEncoding: "IDENTITY",
      #        testRunHookStartedId: "7"
      #      }
      #    }
  """
  @spec attachment(ExBdd.Attachment.t(), map() | nil) :: envelope()
  defdelegate attachment(attachment, ref), to: RunTime

  @doc """
  Converts a `System.system_time(:nanosecond)` value into a timestamp.
  """
  @spec timestamp(integer()) :: instant()
  defdelegate timestamp(nanoseconds), to: RunTime

  @doc """
  Converts a monotonic nanosecond difference into a duration.

  Negative differences are clamped at zero.
  """
  @spec duration(integer()) :: instant()
  defdelegate duration(nanoseconds), to: RunTime
end
