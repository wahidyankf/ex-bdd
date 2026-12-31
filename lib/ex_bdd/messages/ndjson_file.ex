defmodule ExBdd.Messages.NdjsonFile do
  @moduledoc false

  alias ExBdd.Messages.Recorder

  # Writes a run's Cucumber Messages stream to disk as NDJSON, creating the parent directory first.
  @spec write!(Path.t(), Recorder.t()) :: :ok
  def write!(path, recorder) do
    path
    |> Path.dirname()
    |> File.mkdir_p!()

    File.write!(path, Recorder.to_ndjson(recorder))
  end
end
