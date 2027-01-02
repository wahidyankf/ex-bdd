defmodule Tools.Credo.HermeticUnitTest do
  @moduledoc """
  Repository-owned Credo check for C12 and C21 of the test and gate contract: a unit test touches nothing.

  It flags a direct call to a clock, file system, network, environment, sleep, or randomness API, and a change to
  state that every test shares: the application environment and the run coordinator. The check is scoped in
  `.credo.exs` to unit-test paths. Integration tests live under `test/integration/`, outside that scope, so the
  check never needs to read a tag.

  A call that starts or changes the run coordinator is allowed in a module that has its own: one that uses
  `ExBdd.BehaviorCase` or `ExBdd.BehaviorCase.IsolatedCoordinator`. Changing the application environment is allowed
  nowhere.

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
      It changes no state that other tests share, such as the application environment or the run coordinator.

      Pass the dependency in as an argument (a reader, a clock, a file list) and keep the assertion, or move the test
      to test/integration/ with its scenario bindings.
      """
    ]

  alias Tools.Credo.HermeticUnitTest.Aliases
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
    # `aliases` holds the names in scope at the node being walked, and `outer` those of each scope around it.
    initial = %{aliases: %{}, outer: [], isolated: [false], found: []}
    {_ast, walk} = Macro.traverse(ast, initial, &enter/2, &leave/2)
    Enum.reverse(walk.found)
  end

  @doc false
  @spec message(String.t()) :: String.t()
  def message(trigger) do
    "Unit tests must not call #{trigger}. Inject the dependency, or move the test to test/integration/."
  end

  # An alias is lexical: it ends with the block or the clause that declares it. A `do` block is a module body, a
  # function body, or the body of a construct such as `if`; `->` starts a clause.
  @blocks [:do, :else, :after, :rescue, :catch]

  defguardp is_scope(node)
            when (is_tuple(node) and tuple_size(node) == 2 and elem(node, 0) in @blocks) or
                   (is_tuple(node) and tuple_size(node) == 3 and elem(node, 0) == :->)

  # Each module is either isolated (it has its own run coordinator) or inherits that from the module around it.
  defp enter({:defmodule, _meta, _args} = ast, %{isolated: [outer | _rest]} = walk) do
    isolated? = outer or Aliases.isolated?(ast, walk.aliases)
    {ast, %{walk | isolated: [isolated? | walk.isolated]}}
  end

  defp enter({{:., meta, [module_ast, function]}, _call_meta, args} = ast, walk)
       when is_atom(function) and is_list(args) do
    case banned_name(module_ast, function, args, walk) do
      nil -> {ast, walk}
      name -> {ast, %{walk | found: [{meta[:line], name} | walk.found]}}
    end
  end

  defp enter(scope, walk) when is_scope(scope),
    do: {scope, %{walk | outer: [walk.aliases | walk.outer]}}

  defp enter(ast, walk), do: {ast, walk}

  defp leave({:defmodule, _meta, _args} = ast, %{isolated: [_inner | outer]} = walk),
    do: {ast, %{walk | isolated: outer}}

  defp leave(scope, %{outer: [aliases | outer]} = walk) when is_scope(scope),
    do: {scope, %{walk | aliases: aliases, outer: outer}}

  # Any other node is an alias declaration, which applies from here on, or declares nothing.
  defp leave(ast, walk), do: {ast, %{walk | aliases: Aliases.declare(walk.aliases, ast)}}

  # A module is matched both as written and with the file's aliases expanded.
  defp banned_name(module_ast, function, args, %{isolated: [isolated? | _rest]} = walk) do
    target = resolve_expanded(List.first(args), walk.aliases)
    readings = [Banned.resolve(module_ast), resolve_expanded(module_ast, walk.aliases)]

    readings
    |> Enum.reject(&is_nil/1)
    |> Enum.find_value(fn module ->
      if Banned.banned?(module, function) or
           (not isolated? and Banned.shared?(module, function, target)),
         do: "#{inspect(module)}.#{function}"
    end)
  end

  defp resolve_expanded(module_ast, aliases) do
    module_ast
    |> Aliases.expand(aliases)
    |> Banned.resolve()
  end

  defp issue_for(ctx, line_no, trigger) do
    format_issue(ctx, message: message(trigger), trigger: trigger, line_no: line_no)
  end
end

defmodule Tools.Credo.HermeticUnitTest.Aliases do
  @moduledoc false

  # The modules that give a test module its own run coordinator.
  @isolating [[:ExBdd, :BehaviorCase], [:ExBdd, :BehaviorCase, :IsolatedCoordinator]]

  @typedoc "Each alias name in scope with the parts of the module it stands for."
  @type t :: %{atom() => [atom()]}

  # The aliases in scope after a node: those before it, and any it declares.
  @spec declare(t(), Macro.t()) :: t()
  def declare(aliases, ast), do: Map.merge(aliases, declared(ast, aliases))

  @spec expand(Macro.t(), t()) :: Macro.t()
  def expand({:__aliases__, meta, [head | rest]}, aliases) when is_atom(head),
    do: {:__aliases__, meta, Map.get(aliases, head, [head]) ++ rest}

  def expand(ast, _aliases), do: ast

  # Whether the module's own body uses one of the isolating modules, under the aliases in scope at that `use`.
  @spec isolated?(Macro.t(), t()) :: boolean()
  def isolated?({:defmodule, _meta, [_name, [do: body]]}, aliases) do
    body
    |> statements()
    |> any_isolating_use?(aliases)
  end

  def isolated?(_ast, _aliases), do: false

  defp statements({:__block__, _meta, statements}), do: statements
  defp statements(statement), do: [statement]

  defp any_isolating_use?([], _aliases), do: false

  defp any_isolating_use?([statement | rest], aliases),
    do:
      isolating_use?(statement, aliases) or any_isolating_use?(rest, declare(aliases, statement))

  defp isolating_use?({:use, _meta, [{:__aliases__, _used_meta, _parts} = used | _opts]}, aliases) do
    {:__aliases__, _expanded_meta, parts} = expand(used, aliases)
    parts in @isolating
  end

  defp isolating_use?(_statement, _aliases), do: false

  # `alias A.B`, `alias A.B, as: C`, and `alias A.{B, C}`. A target may itself start with an alias already in scope.
  defp declared({:alias, _meta, [{:__aliases__, _name_meta, _parts} = target]}, aliases) do
    parts = expanded_parts(target, aliases)
    %{List.last(parts) => parts}
  end

  defp declared(
         {:alias, _meta,
          [{:__aliases__, _name_meta, _parts} = target, [as: {:__aliases__, _as_meta, [name]}]]},
         aliases
       ),
       do: %{name => expanded_parts(target, aliases)}

  defp declared(
         {:alias, _meta,
          [{{:., _dot_meta, [{:__aliases__, _base_meta, _base} = target, :{}]}, _group, children}]},
         aliases
       ) do
    base = expanded_parts(target, aliases)

    Map.new(children, fn {:__aliases__, _child_meta, parts} ->
      {List.last(parts), base ++ parts}
    end)
  end

  defp declared(_ast, _aliases), do: %{}

  defp expanded_parts(target, aliases) do
    {:__aliases__, _meta, parts} = expand(target, aliases)
    parts
  end
end

defmodule Tools.Credo.HermeticUnitTest.Banned do
  @moduledoc false

  alias Tools.Credo.HermeticUnitTest.BannedClock
  alias Tools.Credo.HermeticUnitTest.BannedMachine
  alias Tools.Credo.HermeticUnitTest.SharedCoordinator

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

  # Banned only for a test that has not isolated itself from the shared run coordinator.
  @spec shared?(module(), atom(), module() | nil) :: boolean()
  defdelegate shared?(module, function, target), to: SharedCoordinator
end

defmodule Tools.Credo.HermeticUnitTest.SharedCoordinator do
  @moduledoc false

  # Calls that start or change the run coordinator, directly or by compiling features.
  @banned_functions [
    {ExBdd.RunCoordinator, :ensure_started},
    {ExBdd.RunCoordinator, :register_after_all},
    {ExBdd.RunCoordinator, :before_all_context},
    {ExBdd.RunCoordinator, :record_attachment},
    {ExBdd.RunCoordinator, :configure_messages},
    {ExBdd.RunCoordinator, :record_message},
    {ExBdd.RunCoordinator, :flush_messages},
    {ExBdd.RunCoordinator, :run_after_all},
    {ExBdd, :compile_features!},
    {ExBdd.Compiler, :compile_features!},
    {ExBdd.Compiler, :compile_discovery!},
    {ExBdd.Compiler, :compile_all!},
    {ExBdd.Compiler, :compile_feature!},
    {ExBdd.Compiler.Run, :compile_discovery!},
    {ExBdd.Compiler.Run, :compile_all!}
  ]

  # Calls that stop or change a process, banned when the shared coordinator is the process named.
  @process_functions [
    {GenServer, :call},
    {GenServer, :cast},
    {GenServer, :stop},
    {:sys, :replace_state}
  ]

  @spec shared?(module(), atom(), module() | nil) :: boolean()
  def shared?(module, function, target) do
    {module, function} in @banned_functions or
      ({module, function} in @process_functions and target == ExBdd.RunCoordinator)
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

  # Individual functions that reach the file system or environment, change the environment, or load code.
  @banned_functions [
    {Application, :put_env},
    {Application, :delete_env},
    {Application, :put_all_env},
    {:application, :set_env},
    {:application, :unset_env},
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
