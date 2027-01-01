# MIX_ENV=test mix run scripts/check_cck.exs [upstream-revision]
# No argument verifies provenance at the pinned revision. Pass main to detect drift.
manifest = ExBdd.CckFixtures.manifest()
revision = List.first(System.argv()) || manifest["revision"]
ExBdd.CckFixtures.assert_local()
endpoint = "repos/#{manifest["repository"]}/git/trees/#{revision}?recursive=1"

# gh refuses every call without a credential, even for a public tree. CI passes only its own read-only job token,
# as CCK_LOOKUP_TOKEN. Ambient GH_TOKEN and GITHUB_TOKEN never reach the gh child process, so the lookup cannot run
# under a wider personal credential left in the environment.
lookup_token = System.get_env("CCK_LOOKUP_TOKEN", "")
gh_token = if lookup_token == "", do: nil, else: lookup_token
gh_env = %{"GH_TOKEN" => gh_token, "GITHUB_TOKEN" => nil}

case System.cmd("gh", ["api", endpoint], stderr_to_stdout: true, env: gh_env) do
  {json, 0} ->
    json
    |> JSON.decode!()
    |> ExBdd.CckFixtures.assert_upstream()

    Mix.shell().info("CCK fixtures and sample inventory match #{revision}")

  {error, status} ->
    raise "GitHub tree lookup failed (#{status}): #{error}"
end
