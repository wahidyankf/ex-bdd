defmodule ExBdd.Discovery.Loader do
  @moduledoc false

  alias ExBdd.Discovery.Patterns
  alias ExBdd.Gherkin.Parser

  @spec load_support_files([String.t()]) :: {[module()], [module()]}
  def load_support_files(patterns) do
    modules =
      patterns
      |> Patterns.expand()
      |> Enum.flat_map(&loaded_modules/1)

    hook_modules = Enum.filter(modules, &function_exported?(&1, :__ex_bdd_hooks__, 0))

    parameter_type_modules =
      Enum.filter(modules, &function_exported?(&1, :__ex_bdd_parameter_types__, 0))

    {hook_modules, parameter_type_modules}
  end

  # Code.require_file/1 returns nil when the file was already loaded in this
  # VM, so cache each file's modules on first load; otherwise a second
  # discovery pass would crash on step files and silently drop hooks and
  # parameter types. Keyed on the expanded path because require_file
  # dedupes on the expanded path, so two spellings of one file must share
  # a cache entry.
  defp loaded_modules(path) do
    cache_key = {__MODULE__, :modules, Path.expand(path)}

    case Code.require_file(path) do
      nil ->
        # nil with no cache entry means someone other than discovery loaded
        # the file, so its modules are unknowable here. (A concurrent
        # discovery pass racing this one would land here too — loudly,
        # rather than silently building an empty registry.)
        case :persistent_term.get(cache_key, :missing) do
          :missing ->
            raise "#{path} was already loaded before ExBdd discovery ran, " <>
                    "so its modules cannot be discovered (Code.require_file/1 " <>
                    "returns nil for already-loaded files). Remove the earlier " <>
                    "Code.require_file call and let ExBdd load step and " <>
                    "support files itself."

          modules ->
            modules
        end

      modules ->
        module_names = Enum.map(modules, fn {module, _bytecode} -> module end)
        :persistent_term.put(cache_key, module_names)
        module_names
    end
  end

  @spec load_step_definitions([String.t()]) :: [module()]
  def load_step_definitions(patterns) do
    patterns
    |> Patterns.expand()
    |> Enum.map(&load_step_module/1)
    |> Enum.filter(& &1)
  end

  defp load_step_module(path) do
    path
    |> loaded_modules()
    |> Enum.find(&function_exported?(&1, :__ex_bdd_steps__, 0))
  end

  @spec load_features([String.t()]) :: [ExBdd.Gherkin.Feature.t()]
  def load_features(patterns) do
    patterns
    |> Patterns.expand()
    |> Enum.map(&parse_feature/1)
    |> Enum.filter(& &1)
  end

  defp parse_feature(path) do
    content = File.read!(path)
    feature = Parser.parse(content, path)

    # The raw text is kept for the `source` message (#28) — the parsed AST
    # cannot reproduce it.
    feature
    |> Map.put(:file, path)
    |> Map.put(:source, content)
  end
end
