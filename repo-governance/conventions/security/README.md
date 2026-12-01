---
description: >-
  Indexes the security conventions governing what may enter version history, who may read real secrets, and what may
  leave a repository under what proof.
when_to_use: >-
  Use before committing or publishing anything sensitive, or when adding a safety control.
---

# Security Conventions

Everything here guards one of four concerns: what enters version history, which no later commit takes back; who may read
real values; what an agent may do to production data; and what leaves the repository, which no later deletion recalls.

- **[No Secrets in Tracked Files](no-secrets-in-tracked-files.md)**: where credentials live, whatever the visibility,
  and what remediates a leak
- **[Agent Secret Access](agent-secret-access.md)**: what agents must not open, run, or record around private keys and
  secrets
- **[Production Data Access](production-data-access.md)**: agents never connect to production data; they hand a human
  the query to run
- **[No Machine-Specific Values](no-machine-specific-values.md)**: keeping one machine's paths, names, and addresses out
  of commits
- **[Public Outbound Safety](public-outbound-safety.md)**: what must be screened before anything is published

## Directory Map

- [No Secrets in Tracked Files](no-secrets-in-tracked-files.md)
- [Agent Secret Access](agent-secret-access.md)
- [Production Data Access](production-data-access.md)
- [No Machine-Specific Values](no-machine-specific-values.md)
- [Public Outbound Safety](public-outbound-safety.md)
