defmodule ExBdd.Messages.Fields do
  @moduledoc false

  # Adds `key` to an envelope payload only when it has a value; nil fields stay out of the stream.
  @spec put_present(map(), atom(), term()) :: map()
  def put_present(map, _key, nil), do: map
  def put_present(map, key, value), do: Map.put(map, key, value)

  # The path of a source file as envelopes report it: relative to the working directory.
  @spec relative_uri(Path.t()) :: String.t()
  def relative_uri(path), do: Path.relative_to_cwd(path)
end
