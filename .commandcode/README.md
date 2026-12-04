# Native Repository Binding

The profile in [`repo-config.yml`](../repo-config.yml) selects native leaf agents. Their adapters import the
authoritative definitions in [`agents/`](../agents/README.md). They are generated on each machine and ignored by Git:
run `./rhino harness adapters generate` after cloning and after a source or profile changes. Validate with
`./rhino harness adapters validate`.

The committed profile pins no model. A person's ignored `repo-config.local.yml` is the one place a model or effort may
be bound; see [the example](../repo-config.local.example.yml).

## Contents

- [Settings](settings.json) — One repository policy endpoint, session-start adapter
  [generation](../scripts/generate-local-adapters.sh), and any other repository event hooks.
- [Hooks](hooks/README.md) — Native policy transport and synthetic selector regression.

Repository policy remains local; personal approval defaults and FERRET capture belong to global configuration. Source
settings alone do not prove installed CLI discovery or live execution.
