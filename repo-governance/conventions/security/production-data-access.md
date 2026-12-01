---
description: >-
  Forbids agents from connecting to any production data store, and limits their production output to query or command
  text a human reviews and runs manually.
when_to_use: >-
  Use before any agent step that would read, query, or change a production database or other production data store, or
  when writing a script, pipeline step, or tool call that could reach one.
---

# Production Data Access

These rules bind coding agents anywhere they act, inside or outside every repository.

P1: An agent never connects to, queries, or changes a production database or other production data store. This holds for
a direct connection and for one made through a client command-line tool, an ORM, a migration tool, a script, a pipeline
step, or an MCP or database tool. It holds for a read-only query too.

P2: For production, the only output an agent may give is the query or command text, plus one line saying what it does
and what result to paste back. A human reviews the text and runs it manually. The agent continues from the pasted result
only.

P3: A local, test, or agent-created ephemeral database is not production. P1 and P2 do not apply to it.

Reason: a query run by an agent skips the human review that production data needs, and a read-only query can still
expose private data or load a live system. A connection cannot be taken back; text a human has not yet run can be.

This library has no production data store; these rules still bind agent behavior if one ever appears.

## Observations

- **Violated:** an agent-run command or tool call opens a connection to a production store, by any route in P1.
- **Followed:** the transcript shows query or command text handed to the human with its one-line purpose, and no
  connection to the production store.

Committed files stay under [No Secrets in Tracked Files](no-secrets-in-tracked-files.md); credentials for a production
store also stay under [Agent Secret Access](agent-secret-access.md).

## Disposition

Unenforced by decision; review checks the observations. No automated gate can tell a production connection from a local
one without knowing every store.
