# MIX_ENV=test mix run scripts/check_cck.exs [upstream-revision]
# No argument verifies provenance at the pinned revision. Pass main to detect drift.
manifest = ExBdd.CckFixtures.manifest()
revision = List.first(System.argv()) || manifest["revision"]
ExBdd.CckFixtures.assert_local()
endpoint = "repos/#{manifest["repository"]}/git/trees/#{revision}?recursive=1"

# The lookup reads a public tree, so no token reaches the gh child process.
gh_env = %{"GH_TOKEN" => nil, "GITHUB_TOKEN" => nil}

case System.cmd("gh", ["api", endpoint], stderr_to_stdout: true, env: gh_env) do
  {json, 0} ->
    json
    |> JSON.decode!()
    |> ExBdd.CckFixtures.assert_upstream()

    Mix.shell().info("CCK fixtures and sample inventory match #{revision}")

  {error, status} ->
    raise "GitHub tree lookup failed (#{status}): #{error}"
end
