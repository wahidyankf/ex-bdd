---
description: >-
  States when machine-local agent adapters are generated without being asked, how long that may take, and why a failure
  never blocks.
when_to_use: >-
  Use when changing a Git hook, an install step, or a session-start hook that generates adapters, or when adapters are
  missing or stale on a machine.
---

# Adapter Generation Hooks

One tracked script runs `harness adapters generate --local`, which writes only the machine-local families, and every
hook calls that script rather than the generator.

## The Script's Contract

- It exits `0` always. A failed, refused, or slow run prints one warning to stderr with the command to run by hand.
- It does nothing when `CI` is set, because no harness runs there.
- It holds exactly one resource boundary: none of its own inside one, and an ephemeral light
  [HIPPO tier](../../workflow/resource-aware-development/003-resource-tiers.md) outside it.
- It waits at most 60 seconds for admission and generation together, then sends `TERM` and waits at most 15 more. It
  kills nothing outright, which would strand a lease or a process.

[`scripts/generate-local-adapters.sh`](../../../../scripts/generate-local-adapters.sh) is that script here. After a
warning, run it again or run the command the warning prints.

A generation hook never fails or stalls the Git operation, install, or session that runs it: stale adapters are a
nuisance, a blocked checkout is lost work.

## Where It Runs

| Moment                | Binding                                                                           |
| --------------------- | --------------------------------------------------------------------------------- |
| after a merge         | the `post-merge` Git hook                                                         |
| after a branch change | the `post-checkout` Git hook, when Git passes `1` as its third argument           |
| dependency install    | the install lifecycle, such as npm's `prepare`                                    |
| session start         | each harness whose hook the repository already tracks or its vendor documents     |
| a new worktree        | its first install, per [Checkout Bootstrap](../../workflow/checkout-bootstrap.md) |

Bind only a hook mechanism the harness documents or the repository already tracks, and record what is not proven: a
harness may require trust before it runs a project hook, and may read its agent list before the hook ends, so a new
adapter first appears in the next session.

A Git hook does nothing when the checked-out revision has no script. `core.hooksPath` is relative, yet
`git worktree add` from a checkout with active hooks runs that checkout's `post-checkout` inside the new worktree,
against the new worktree's revision.

This repository binds session start in the Claude Code, Codex, Command Code, and Muse hook settings, and through a Pi
extension and an OpenCode plugin. A fixture proves what each binding runs; no live session has proven that a harness
runs its binding.

## Rebasing Pulls

A `git pull --rebase` with no local commit fast-forwards and runs `post-merge`. With diverged commits it checks out the
upstream commit, which runs `post-checkout`, before it replays the local ones, and runs no `post-merge`. Run the script
afterwards when a replayed commit changes an agent or its profile.

## Observations

Followed: a hook with the generator deferred, failing, or stuck still lets its caller succeed with one warning.
Violated: a checkout or session fails, prints more than that warning, or waits past the bound.

## Enforcement

The `local-adapters-tests` gate drives the script with stub programs through each failure and every declared binding, in
the pull-request gate. Whether an installed harness runs its hook is unenforced by decision: only a live session shows
it.
