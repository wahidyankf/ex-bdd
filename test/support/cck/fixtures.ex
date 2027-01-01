defmodule ExBdd.CckFixtures do
  @moduledoc "Offline provenance checks and the online CCK revision comparison."
  import ExUnit.Assertions

  @root "test/fixtures/cck"
  @external_resource Path.join(@root, "upstream.json")
  @manifest @root
            |> Path.join("upstream.json")
            |> File.read!()
            |> JSON.decode!()

  @spec manifest() :: term()
  def manifest, do: @manifest

  @spec assert_local() :: term()
  def assert_local do
    files = local_files()

    assert files ==
             @manifest["files"]
             |> Map.keys()
             |> Enum.sort(),
           "fixture inventory changed"

    for {path, expected} <- @manifest["files"] do
      assert_digest(path, expected)
    end
  end

  defp local_files do
    @root
    |> Path.join("**/*")
    |> Path.wildcard()
    |> Enum.filter(&File.regular?/1)
    |> Enum.map(&Path.relative_to(&1, @root))
    |> Enum.reject(&(&1 in ["README.md", "upstream.json"]))
    |> Enum.sort()
  end

  defp assert_digest(path, expected) do
    full_path = Path.join(@root, path)
    bytes = File.read!(full_path)
    digest = :crypto.hash(:sha, ["blob #{byte_size(bytes)}\0", bytes])
    actual = Base.encode16(digest, case: :lower)

    assert actual == expected, "fixture differs from pinned upstream: #{path}"
  end

  @spec assert_upstream(term()) :: term()
  def assert_upstream(tree) do
    refute tree["truncated"], "GitHub returned a truncated tree"

    files =
      for %{"path" => "devkit/samples/" <> path, "type" => "blob", "sha" => sha} <- tree["tree"],
          into: %{},
          do: {path, sha}

    samples =
      files
      |> Map.keys()
      |> Enum.map(fn path ->
        path
        |> String.split("/")
        |> hd()
      end)
      |> Enum.uniq()
      |> Enum.sort()

    assert samples == @manifest["samples"],
           "upstream sample inventory changed; review new/excluded samples"

    for {path, sha} <- @manifest["files"] do
      assert files[path] == sha, "upstream fixture changed: #{path}"
    end

    :ok
  end
end
