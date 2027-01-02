defmodule ExBdd.Config do
  @moduledoc false

  # Where a run reads its `config :ex_bdd` settings from: the application environment, or a keyword list handed in by
  # a caller that must leave that shared environment untouched (the test harness).

  @type source :: :application | keyword()

  @spec get(source(), atom(), term()) :: term()
  def get(source, key, default \\ nil)
  def get(:application, key, default), do: Application.get_env(:ex_bdd, key, default)
  def get(settings, key, default) when is_list(settings), do: Keyword.get(settings, key, default)
end
