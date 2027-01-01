defmodule ExBdd.Runtime do
  @moduledoc false

  # Runtime execution of ex_bdd steps.
  #
  # This module handles the step execution lifecycle within a running test:
  #
  # 1. Each step's text is matched against the step registry to find a definition
  # 2. ExBdd Expressions are used to extract typed parameters from step text
  # 3. The step function is invoked with context containing extracted `args`,
  #    optional `datatable`, and optional `docstring`
  # 4. Step return values are processed to update the shared context:
  #    - `:ok` keeps context unchanged
  #    - A map is merged into context
  #    - A keyword list is converted to a map and merged
  #    - `{:ok, data}` unwraps and merges
  #    - `{:error, reason}` fails the step
  #    - `:pending` / `{:pending, message}` marks the step pending: remaining
  #      steps are skipped, after hooks run, and the scenario fails with
  #      `ExBdd.PendingStepError`
  #    - `:skipped` / `{:skipped, reason}` skips the rest of the scenario:
  #      remaining steps don't run, after hooks run, and the scenario does
  #      **not** fail (a one-line notice is printed instead)
  # 5. On failure, enhanced error messages are generated with step history,
  #    file locations, and formatted assertion details

  alias ExBdd.Messages.Emitter
  alias ExBdd.Notice
  alias ExBdd.Runtime.Attempt
  alias ExBdd.Runtime.Matching
  alias ExBdd.Runtime.Retry
  alias ExBdd.Runtime.Steps
  alias ExBdd.TestCase

  @exunit_context_keys [
    :async,
    :line,
    :module,
    :registered,
    :file,
    :test,
    :describe,
    :describe_line,
    :test_type,
    :test_pid,
    :test_group
  ]

  @doc """
  Runs a complete scenario inside the test process: before hooks, background
  steps, scenario steps, and after hooks.

  Generated feature tests call this as their entire body. The runtime owning
  the whole lifecycle (rather than splitting it across ExUnit `setup` and
  `on_exit`) keeps after-hooks in the test process and gives the runner
  control over cross-step flow — the foundation for skip/pending semantics,
  retry, and event emission.

  Semantics:

    * a `{:error, reason}` from a before hook fails the scenario without
      running any steps (after hooks do not run)
    * a failing background step fails the scenario; after hooks do not run
      (they are only armed once the background succeeded)
    * after hooks run whether the scenario's steps pass or fail, receiving
      the post-background context
    * a `:pending` or `:skipped` signal (from a before hook, a background
      step, or a scenario step) skips the remaining steps — the unexecuted
      steps land in the context under `:skipped_steps` — and after hooks
      still run. Skipped scenarios pass with a printed notice; pending
      scenarios fail with `ExBdd.PendingStepError`
    * a failing scenario is retried when a retry limit is configured
      (`config :ex_bdd, retry: n` or a `@retry-n` tag; a tag beats the
      config, and a scenario-level tag beats a feature-level one): each
      attempt re-runs before hooks, background, steps, and after hooks
      with a fresh context (carrying `:retry_attempt`, 1-based), and the
      scenario passes if any attempt passes. Undefined, ambiguous, and
      pending scenarios are never retried — they cannot succeed by
      repetition — and neither is a cached `before_all` failure

  Returns the final context.
  """
  @spec run_scenario(map(), map(), map()) :: map()
  def run_scenario(exunit_context, scenario, runtime_data) do
    %{step_registry: step_registry, hooks: hooks} = runtime_data

    :ok = use_run_coordinator(runtime_data)

    scenario_tags =
      exunit_context
      |> Map.keys()
      |> Enum.filter(&(is_atom(&1) and &1 not in @exunit_context_keys))
      |> Enum.map(&to_string/1)

    # Combine feature tags + scenario tags for hook matching
    all_tags = Enum.uniq(scenario.feature_tags ++ scenario_tags)

    # Hook selection and step matching happen once, here; every attempt
    # and the message session share the result. Step arguments are
    # converted when each step runs (parameter type transforms are user
    # code), so nothing in the test case runs user code.
    test_case = TestCase.new(scenario, step_registry, hooks, all_tags)

    # Run-level setup happens lazily before the first scenario of the run —
    # and before this scenario's message session opens, so testRunHook
    # events precede any testCase envelope in the stream. A cached error is
    # raised per attempt in Attempt.run_single_attempt/4.
    before_all = ExBdd.RunCoordinator.before_all_context(hooks)

    # Cucumber Messages session (nil unless messages are on):
    # emits the testCase envelope now, per-attempt/per-step events later
    msg = Emitter.open_test_case(test_case)

    exec = %{
      test_case: test_case,
      hooks: hooks,
      tags: all_tags,
      scenario_tags: scenario_tags,
      before_all: before_all,
      msg: msg
    }

    attempt_scenario(exunit_context, scenario, exec, 1, max_attempts(scenario, runtime_data))
  end

  # A run compiled against a private coordinator keeps using it from each scenario's own process.
  defp use_run_coordinator(%{coordinator: coordinator}),
    do: ExBdd.RunCoordinator.put_server(coordinator)

  defp use_run_coordinator(_runtime_data), do: :ok

  defp max_attempts(scenario, runtime_data),
    do: Retry.max_attempts(scenario, Map.get(runtime_data, :config, :application))

  # Each attempt gets its own testCaseStarted message; the session must be
  # bound before do_attempt/5 so its catch clause can close the test case
  # (an implicit try only sees function arguments, not body bindings).
  defp attempt_scenario(exunit_context, scenario, exec, attempt, max_attempts) do
    exec = %{exec | msg: Emitter.start_attempt(exec.msg, attempt)}
    do_attempt(exunit_context, scenario, exec, attempt, max_attempts)
  end

  # A retryable failure within the attempt limit prints a flake warning and
  # re-runs; everything else propagates as usual. `catch` rather than
  # `rescue`: exits (e.g. a GenServer.call timeout) and throws are common
  # flake shapes and must retry too — ExUnit fails a test on all three
  # classes alike.
  defp do_attempt(exunit_context, scenario, exec, attempt, max_attempts) do
    context = Attempt.run_single_attempt(exunit_context, scenario, exec, attempt)
    Emitter.close_test_case(exec.msg, false)
    context
  catch
    kind, reason ->
      retrying = attempt < max_attempts and Retry.retryable?(kind, reason, __STACKTRACE__)
      Emitter.close_test_case(exec.msg, retrying)

      if retrying do
        Notice.print(
          "ExBdd: retrying scenario \"#{scenario.scenario_name}\" " <>
            "(#{scenario.feature_file}:#{scenario.scenario_line}) — " <>
            "attempt #{attempt} of #{max_attempts} failed"
        )

        attempt_scenario(exunit_context, scenario, exec, attempt + 1, max_attempts)
      else
        :erlang.raise(kind, reason, __STACKTRACE__)
      end
  end

  defdelegate execute_step(context, step, step_registry), to: Steps

  defdelegate matching_definition_keys(step_text, step_registry), to: Matching

  defdelegate definition_key(definition), to: Matching
end
