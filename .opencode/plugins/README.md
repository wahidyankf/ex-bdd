---
description: Indexes the repository-owned OpenCode plugins
when_to_use: Use when locating OpenCode adapter generation hooks for this checkout
---

# OpenCode Plugins

[`generate-adapters.ts`](generate-adapters.ts) runs [the generation script](../../scripts/generate-local-adapters.sh)
when OpenCode loads this project and when it creates a session. A fixture proves what it runs; no live session has
proven that OpenCode loads it.

This repository tracks no OpenCode policy plugin; its protected-path and resource rules still bind work done there.
