defmodule ExBdd.Runtime.StepErrors do
  @moduledoc false

  # Builds the errors a step raises, after reporting the step's failure to the
  # message stream. Each builder returns the error with the stacktrace to raise
  # it with, so the caller decides the raise.

  alias ExBdd.AmbiguousStepError
  alias ExBdd.Gherkin.Step
  alias ExBdd.Messages.Emitter
  alias ExBdd.Runtime.Attachments
  alias ExBdd.Runtime.Failures
  alias ExBdd.StepError
  alias ExBdd.StepRegistry.Definition

  @spec ambiguous(map(), Step.t(), [Definition.t()], Emitter.step_message()) ::
          {Exception.t(), Exception.stacktrace()}
  def ambiguous(context, step, definitions, msg) do
    feature_file = Map.get(context, :feature_file, "unknown")
    scenario_name = Map.get(context, :scenario_name, "unknown scenario")

    listed =
      for definition <- definitions do
        {Definition.display_pattern(definition), definition.module,
         %{function: definition.function, file: definition.file, line: definition.line}}
      end

    error = AmbiguousStepError.new(step, listed, feature_file, scenario_name)
    Emitter.step_finished(msg, :ambiguous, Exception.message(error))
    {error, Failures.scenario_stacktrace(context, step, Failures.current_stacktrace())}
  end

  @spec undefined(map(), Step.t(), Emitter.step_message()) ::
          {Exception.t(), Exception.stacktrace()}
  def undefined(context, step, msg) do
    feature_file = Map.get(context, :feature_file, "unknown")
    scenario_name = Map.get(context, :scenario_name, "unknown scenario")
    step_history = Map.get(context, :step_history, [])

    error =
      StepError.missing_step_definition(
        step,
        feature_file,
        scenario_name,
        Failures.format_step_history_with_status(step_history, step, context)
      )

    Emitter.step_finished(msg, :undefined, Exception.message(error))
    {error, Failures.scenario_stacktrace(context, step, Failures.current_stacktrace())}
  end

  @spec failed(Step.t(), Definition.t(), String.t(), map(), Exception.stacktrace()) ::
          {Exception.t(), Exception.stacktrace()}
  def failed(step, definition, failure_description, context, stacktrace) do
    feature_file = Map.get(context, :feature_file, "unknown")
    scenario_name = Map.get(context, :scenario_name, "unknown scenario")
    step_history = Map.get(context, :step_history, [])

    error =
      StepError.failed_step(
        step,
        Definition.display_pattern(definition),
        failure_description,
        feature_file,
        scenario_name,
        Failures.format_step_history_with_status(step_history, step, context)
      )

    {Attachments.append_attachments(error, context),
     Failures.scenario_stacktrace(context, step, stacktrace)}
  end
end
