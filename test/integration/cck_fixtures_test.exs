defmodule ExBdd.CckFixturesTest do
  use ExUnit.Case, async: true
  @moduletag :integration

  test "authoritative schema bundle remains unchanged" do
    digest =
      "test/fixtures/messages/messages.schema.json"
      |> File.read!()
      |> then(&:crypto.hash(:sha256, &1))
      |> Base.encode16(case: :lower)

    assert digest == "f38d9465faaa2920290f6d659fd88f8aa02e3789473a97a08625aab49d285d62"
  end

  test "vendored fixtures match the pinned upstream Git blobs" do
    ExBdd.CckFixtures.assert_local()
  end

  test "upstream comparison detects added samples and changed blobs" do
    manifest = ExBdd.CckFixtures.manifest()

    tree =
      for {path, sha} <- manifest["files"],
          do: %{"path" => "devkit/samples/" <> path, "sha" => sha, "type" => "blob"}

    file_samples =
      manifest["files"]
      |> Map.keys()
      |> Enum.map(fn path ->
        path
        |> String.split("/")
        |> hd()
      end)

    missing = manifest["samples"] -- file_samples

    tree_2 =
      tree ++
        Enum.map(
          missing,
          &%{"path" => "devkit/samples/#{&1}/README.md", "sha" => "unused", "type" => "blob"}
        )

    assert :ok = ExBdd.CckFixtures.assert_upstream(%{"tree" => tree_2, "truncated" => false})

    changed_head =
      tree_2
      |> hd()
      |> Map.put("sha", "changed")

    for bad <- [
          [
            %{"path" => "devkit/samples/new/new.feature", "type" => "blob", "sha" => "new"}
            | tree_2
          ],
          tl(tree_2),
          [changed_head | tl(tree_2)]
        ] do
      assert_raise ExUnit.AssertionError, fn ->
        ExBdd.CckFixtures.assert_upstream(%{"tree" => bad, "truncated" => false})
      end
    end
  end
end
