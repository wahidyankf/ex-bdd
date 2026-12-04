# Native Repository Binding

Muse reads project instructions (`AGENTS.md`) and project skills (`.agents/skills/`) natively, so this folder carries no
agent adapters; the `muse` profile's are generated under `.agents/agents/`. It registers one repository policy endpoint
for `PreToolUse`, adapting the endpoint's decision to the exit-status contract Muse honors, and a `SessionStart` command
that generates this machine's agent adapters.

## Contents

- [Hooks](hooks.json) — One repository policy endpoint with a 30-second timeout, and session-start adapter
  [generation](../scripts/generate-local-adapters.sh).
- [Hooks](hooks/) — Exit-status policy adapter and its behavior regression.

Repository policy remains local; model choice and approval defaults belong to the operator's own configuration. Source
settings alone do not prove installed CLI discovery or live execution.
