defmodule ExBdd.Notice do
  @moduledoc false

  # The one-line notices a run prints to the console: a skipped scenario and a
  # retried attempt. Each notice is a single line on :stdio, the same bytes
  # IO.puts/1 wrote before this module existed.

  @spec print(String.t()) :: :ok
  def print(line) when is_binary(line) do
    IO.write(line <> "\n")
  end
end
