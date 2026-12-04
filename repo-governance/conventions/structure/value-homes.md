---
description: >-
  Gives every configurable value exactly one home (committed configuration, an ignored machine-local file, or the
  environment), chosen by who decides the value and who may read it.
when_to_use: >-
  Use when adding a setting, a path, a host, a model choice, or a credential, or when a value that differs between
  machines or people appears in a tracked file.
---

# Value Homes

Every configurable value has exactly one home. Choose it by who decides the value and who may read it, never by which
file is closest to hand. A value in the wrong home either imposes one person's choice on everyone, publishes a machine's
details, or hides a repository rule where review cannot see it.

## The Homes

| Value                                                          | Home                               | In history |
| -------------------------------------------------------------- | ---------------------------------- | ---------- |
| a rule, a gate, a permission, or a default everyone shares     | committed repository configuration | yes        |
| one person's choice of how a shared tool runs, such as a model | the local override                 | never      |
| a machine fact an agent needs, such as where projects sit      | the local agent context            | never      |
| the capacity one machine can spare to a tool                   | that tool's own ignored local file | never      |
| a value a program reads at run time, and every secret          | the environment, or a secret store | never      |

[Local Configuration](local-configuration.md) owns the override, and [Local Agent Context](local-agent-context.md) the
context. [No Machine-Specific Values](../security/no-machine-specific-values.md) owns run-time keys, and
[No Secrets in Tracked Files](../security/no-secrets-in-tracked-files.md) owns credentials.

## Choosing a Home

Take the first answer that fits:

1. **Does it grant access to anything?** It is a secret. It goes to the environment or a secret store, never into a
   local file of this convention, even though that file is ignored.
2. **Would another contributor be wrong not to share it?** It is policy, and it is committed.
3. **Does a program the repository ships read it at run time?** It is an environment key, declared in the committed
   template.
4. **Is it how this person wants a shared tool to behave?** It goes in the local override.
5. **Is it about this machine, or what this machine can reach?** It goes in the local agent context, or in the local
   file of the tool that consumes it.

Correct: the repository commits that an agent has the `plan` tier, and one person binds that tier to another model in
the local override. Incorrect: that person edits the committed tier, or a host name is committed into a procedure.

## Rules Every Local File Meets

- Git ignores it, a staged copy is refused, and no force makes it publishable.
- Only an example with made-up values is tracked, and it stays valid.
- It never loosens policy: no local value grants a capability, removes a restriction, or skips a gate.
- It holds no secret.
- Its values are never copied into a commit, pull request, issue, log, or other durable text.

## Scope

This covers values that configure work in a repository. It excludes product data, test fixtures that are synthetic by
construction, and a person's global tool configuration outside any checkout.

## Principles

This convention implements [One Source Per Fact](../../principles/one-source-per-fact.md), because each value has one
home, and [Explicit Over Implicit](../../principles/explicit-over-implicit.md), because where a value lives says who
decides it.

## Enforcement

A staged-path guard and the adapter validator refuse a staged or tracked local file where the repository declares them.
Choosing the home is unenforced by decision: it depends on what a value means, which review judges.
