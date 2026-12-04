---
description: Indexes the repository-owned Pi extensions and states what Pi does not do for this repository
when_to_use: Use when running Pi in this checkout, or when a Pi tool call is refused
---

# Pi Binding

- [`extensions/agent-policy.js`](extensions/agent-policy.js) sends every model tool call to the
  [repository policy endpoint](../scripts/agent-policy-hook.sh) and refuses the call when the endpoint refuses or cannot
  answer. It also refuses an argument that a Pi built-in tool does not declare, and `grep` with an including glob.
- [`extensions/generate-adapters.js`](extensions/generate-adapters.js) runs
  [the generation script](../scripts/generate-local-adapters.sh) when a session starts.

The `pi` profile's agent adapters under `.pi/agents/` are generated on each machine and ignored by Git.

## Limits

Pi loads project extensions only from `.pi/` under the directory it starts in, and only in a project you trust. Start it
at the repository root: a session started elsewhere, or without trust, has no guard. Pi has no built-in subagents and no
built-in web tool, so a generated adapter proves nothing about discovery, and agents that need the network are not
rendered. These observations were made against Pi 1.4.0. No live session has proven that Pi loads these extensions.
