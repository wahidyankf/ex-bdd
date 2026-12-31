defmodule Tools.Credo.HermeticUnitTest do
  @moduledoc """
  Repository-owned Credo check for C12 and C21 of the test and gate contract: a unit test touches nothing.

  It flags a direct call to a clock, file system, network, environment, sleep, or randomness API. The check is scoped
  in `.credo.exs` to unit-test paths. Integration tests live under `test/integration/`, outside that scope, so the
  check never needs to read a tag.

  The check sees only calls written in the file it checks. A call made inside library code that a unit test reaches
  is not visible to it.
  """

  use Credo.Check,
    id: "EX9100",
    base_priority: :high,
    category: :warning,
    explanations: [
      check: """
      A unit test touches nothing: no clock, file system, network, environment, process, or randomness.

      Pass the dependency in as an argument (a reader, a clock, a file list) and keep the assertion, or move the test
      to test/integration/ with its scenario bindings.
      """
    ]

  alias Tools.Credo.HermeticUnitTest.Banned

  @impl Credo.Check
  def run(%SourceFile{} = source_file, params) do
    ctx = Context.build(source_file, params, __MODULE__)

    source_file
    |> SourceFile.ast()
    |> violations()
    |> Enum.map(fn {line_no, trigger} -> issue_for(ctx, line_no, trigger) end)
  end

  @doc false
  # The pure core: the line and the called API (module and function, never its arguments) of each impure call in an AST.
  @spec violations(Macro.t()) :: [{pos_integer() | nil, String.t()}]
  def violations(ast) do
    ast
    |> Credo.Code.prewalk(&collect/2, [])
    |> Enum.reverse()
  end

  @doc false
  @spec message(String.t()) :: String.t()
  def message(trigger) do
    "Unit tests must not call #{trigger}. Inject the dependency, or move the test to test/integration/."
  end

  defp collect({{:., meta, [module_ast, function]}, _call_meta, args} = ast, acc)
       when is_atom(function) and is_list(args) do
    case banned_name(module_ast, function) do
      nil -> {ast, acc}
      name -> {ast, [{meta[:line], name} | acc]}
    end
  end

  defp collect(ast, acc), do: {ast, acc}

  defp banned_name(module_ast, function) do
    with module when is_atom(module) <- Banned.resolve(module_ast),
         true <- Banned.banned?(module, function) do
      "#{inspect(module)}.#{function}"
    else
      _not_banned -> nil
    end
  end

  defp issue_for(ctx, line_no, trigger) do
    format_issue(ctx, message: message(trigger), trigger: trigger, line_no: line_no)
  end
end

defmodule Tools.Credo.HermeticUnitTest.Banned do
  @moduledoc false

  alias Tools.Credo.HermeticUnitTest.BannedClock
  alias Tools.Credo.HermeticUnitTest.BannedMachine

  @doc false
  @spec resolve(Macro.t()) :: module() | nil
  def resolve({:__aliases__, _meta, parts}) when is_list(parts) do
    if Enum.all?(parts, &is_atom/1), do: safe_module(parts)
  end

  def resolve(module) when is_atom(module), do: module
  def resolve(_unresolved), do: nil

  # A module whose atom does not exist yet cannot be one of the banned modules, so it resolves to nil.
  defp safe_module(parts) do
    Module.safe_concat(parts)
  rescue
    ArgumentError -> nil
  end

  @spec banned?(module(), atom()) :: boolean()
  def banned?(module, function) do
    BannedClock.banned?(module, function) or BannedMachine.banned?(module, function)
  end
end

defmodule Tools.Credo.HermeticUnitTest.BannedClock do
  @moduledoc false

  # Clock, sleep, and timer calls: a unit test must not read the time or wait for it.
  @banned_functions [
    {DateTime, :utc_now},
    {DateTime, :now},
    {NaiveDateTime, :utc_now},
    {NaiveDateTime, :local_now},
    {Date, :utc_today},
    {Time, :utc_now},
    {Process, :sleep},
    {:timer, :sleep},
    {:timer, :send_after},
    {:timer, :apply_after},
    {:timer, :send_interval},
    {:timer, :apply_interval},
    {:erlang, :monotonic_time},
    {:erlang, :system_time}
  ]

  @spec banned?(module(), atom()) :: boolean()
  def banned?(module, function), do: {module, function} in @banned_functions
end

defmodule Tools.Credo.HermeticUnitTest.BannedMachine do
  @moduledoc false

  # Modules whose every function touches the machine.
  @banned_modules [File, System, Port]

  # Erlang modules whose every function touches the machine.
  @banned_erlang_modules [
    :os,
    :rand,
    :random,
    :file,
    :filelib,
    :httpc,
    :gen_tcp,
    :gen_udp,
    :ssl,
    :inet
  ]

  # Individual functions that reach the file system or environment, or load code.
  @banned_functions [
    {Path, :wildcard},
    {Application, :get_env},
    {Application, :fetch_env},
    {Application, :fetch_env!},
    {Application, :get_all_env},
    {Code, :require_file},
    {Code, :eval_file},
    {Code, :compile_file}
  ]

  @spec banned?(module(), atom()) :: boolean()
  def banned?(module, function) do
    module in @banned_modules or module in @banned_erlang_modules or
      {module, function} in @banned_functions
  end
end
