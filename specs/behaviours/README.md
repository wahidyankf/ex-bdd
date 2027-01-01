# Behaviour Corpus

Plain `.feature` files that state what a user of ExBdd, or a caller of its public API, can observe. Step definitions and
support modules stay under `test/features/`, and Markdown feature fixtures live under `test/fixtures/`.

Each scenario has a unit binding in `test/ex_bdd/` and an integration binding in `test/integration/`. ExBdd is a
library, so it has no end-to-end suite, and every scenario carries an `@e2e-exempt` tag. The line directly above the tag
gives the reason and names the test that proves the scenario instead:

```text
# Exemption(e2e): <reason>; alternative-proof: <test file>::<test name>
```

Every reason is also a line of [e2e-exemption-reasons.tsv](../e2e-exemption-reasons.tsv). The `exemption-proofs` gate
checks the tags, the named tests, and the reasons.
