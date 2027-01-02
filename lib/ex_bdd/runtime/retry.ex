defmodule ExBdd.Runtime.Retry do
  @moduledoc false

  # Retry limits and the rule for which failures may be retried.

  alias ExBdd.Config

  @spec retryable?(atom(), term(), list()) :: boolean()
  def retryable?(:error, reason, stacktrace) do
    retryable_error?(Exception.normalize(:error, reason, stacktrace))
  end

  # Exits and throws are runtime turbulence (timeouts, crashed processes) —
  # exactly the failure shapes retry exists for.
  def retryable?(_kind, _reason, _stacktrace), do: true

  # Retrying can only help failures that might not repeat. Undefined,
  # ambiguous, and pending scenarios are deterministic — CCK semantics say
  # they run exactly once regardless of the retry limit — and a before_all
  # failure is cached for the whole run, so repeating it can't succeed either.
  @spec retryable_error?(term()) :: boolean()
  def retryable_error?(%ExBdd.PendingStepError{}), do: false

  def retryable_error?(%ExBdd.AmbiguousStepError{}), do: false

  def retryable_error?(%ExBdd.BeforeAllError{}), do: false

  def retryable_error?(%ExBdd.StepError{failure_reason: :missing_step_definition}), do: false

  def retryable_error?(_error), do: true

  # Attempts = retries + 1. A @retry-n tag overrides the :retry application
  # config, and a scenario-level tag beats a feature-level one — so a
  # scenario's @retry-0 exempts it from a feature-wide retry tag. Tags are
  # read from the compiler's scenario spec rather than the ExUnit context:
  # feature tags become @moduletag, so in the context the two levels are
  # indistinguishable.
  @spec max_attempts(map(), Config.source()) :: pos_integer()
  def max_attempts(scenario, config) do
    retries =
      tag_retry_limit(scenario[:scenario_tags] || []) ||
        tag_retry_limit(scenario.feature_tags) ||
        config_retry_limit(config)

    max(retries, 0) + 1
  end

  @spec config_retry_limit(Config.source()) :: non_neg_integer()
  def config_retry_limit(config) do
    case Config.get(config, :retry, 0) do
      nil ->
        0

      retries when is_integer(retries) ->
        retries

      other ->
        raise ArgumentError,
              "config :ex_bdd, :retry must be an integer, got: #{inspect(other)}"
    end
  end

  @spec tag_retry_limit(term()) :: non_neg_integer() | nil
  def tag_retry_limit(tags) do
    Enum.find_value(tags, fn tag ->
      case Regex.run(~r/^retry-(\d+)$/, tag) do
        [_match, n] -> String.to_integer(n)
        nil -> nil
      end
    end)
  end
end
