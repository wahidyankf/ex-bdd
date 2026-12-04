---
description: >-
  States what the Pi extension that binds Pi to the repository policy endpoint allows and refuses, and what Pi does not
  do for a repository.
when_to_use: >-
  Use when adding or changing a Pi extension, when adding the Pi profile, or when a Pi tool call is refused.
---

# Pi Policy Extension

A repository that supports Pi tracks one extension under `.pi/extensions/` that sends every model tool call to the same
repository policy endpoint its other harness hooks use. It adds no second policy: protected paths and the resource
boundary stay in the endpoint. These observations were made against Pi 1.4.0; verify them again before relying on a
newer release. Here the extension is [`agent-policy.js`](../../../../.pi/extensions/agent-policy.js). This repository
pins HIPPO, so the endpoint requires one boundary for compute, as under its other harness hooks.

## What It Refuses

- Every call the endpoint refuses, such as a read of a secret or environment file, or compute without a resource
  boundary.
- Every call the endpoint cannot answer: missing, failing, or unreadable output refuses.
- A built-in tool call that carries an argument the tool does not declare, so the policy judges the call Pi runs.
- A `grep` with an including glob. `grep` runs only without one: no glob, an empty one, or one that starts with `!`.

Before asking the endpoint, the extension rewrites a path as Pi's tools do before they open it, such as a leading `@`,
`~`, or a file URL.

## Precondition: Git Ignores Every Protected Path

The extension judges what a call names, not what a search returns. Before relying on it, the repository ignores every
path its policy protects, in every letter case the policy matches, except the templates the policy allows. No nested
ignore file re-includes one. The test reads the repository's own policy and `.gitignore`, so a new protected pattern
without an ignore entry fails. Protection by ignore rules applies only inside a Git checkout.

## What Pi Does Not Do

- It loads project extensions only from `.pi/extensions/` under the directory it was started in, and only in a project
  the user trusts. A session started in a subdirectory, or without trust, has no guard: say so wherever Pi is
  documented.
- It has no built-in subagents. An extension the user installs reads `.pi/agents/`, so a generated adapter proves
  nothing about discovery.
- It has no built-in web tool, so its profile declares the network grant unsupported.

## Observations

Followed: a protected read, an unguarded build command, and an include glob are refused with a reason, and an ordinary
read runs. Violated: a refused call runs, or a call runs while the endpoint is missing.

## Enforcement

The `pi-agent-policy-tests` gate loads the extension against a disposable checkout holding the repository's own policy
files. That a given Pi session loaded it is unenforced by decision, because only a live session shows it.
