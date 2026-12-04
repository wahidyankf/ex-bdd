---
name: maintenance
description: >-
  Indexes the workflows that keep a repository clean, current, and releasable: artifact clean-up, dependency bumps,
  release cuts, and rules grooming, plus reading this machine's local context.
when_to_use: >-
  Use after finishing a task, plan, or investigation that created scratch files, branches, or worktrees, when planning
  dependency bumps or a release, when sweeping rules for reductions, or when a task needs another place or machine.
---

# Maintenance Workflows

Work produces debris: scratch files, reports, branches, worktrees, generated output. None of it is a mistake while the
work is happening. All of it is a mistake once the work is done.

A repository also drifts while nobody works in it: dependencies age and releases wait. The rest of these workflows keep
it current and releasable. The propagations that write rules and documents sit in [`quality/`](../quality/README.md),
beside the gates that judge them. Work that reaches outside the checkout starts from this machine's declared context.

## Directory Map

- [Dev Artifact Clean-Up](dev-artifact-clean-up.md)
- [Dependency Bump Planning](dependency-bump-planning.md)
- [Release Cut](release-cut.md)
- [Use Local Context](use-local-context.md)
- [Dev Artifact Clean-Up Modules](dev-artifact-clean-up/README.md) — external Nx cache awareness, deletion safety, and
  leaked test containers.
