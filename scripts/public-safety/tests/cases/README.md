# Public-safety test cases

Each case is one shell script that defines a `run` function. `../run.sh` runs the files in glob order, which is the
order of their numbers, and a name fragment selects one case.

- [010][010]: missing term set.
- [020][020]: empty term set.
- [030][030]: malformed term set.
- [040][040]: matching content.
- [050][050]: clean content.
- [060][060]: non disclosing output.
- [070][070]: surface coverage.
- [080][080]: tracked shape set.
- [090][090]: surface dispatch.
- [100][100]: credential finding names its input.
- [110][110]: file list inputs.
- [120][120]: large tree dispatch.
- [130][130]: hook environment isolation.
- [140][140]: cidr network prefix.
- [150][150]: hostname trailing underscore.
- [160][160]: range history.
- [170][170]: canary fails closed.
- [180][180]: a scanner cache never exposes a scanner without its stamp.

[010]: 010-missing-term-set.sh
[020]: 020-empty-term-set.sh
[030]: 030-malformed-term-set.sh
[040]: 040-matching-content.sh
[050]: 050-clean-content.sh
[060]: 060-non-disclosing-output.sh
[070]: 070-surface-coverage.sh
[080]: 080-tracked-shape-set.sh
[090]: 090-surface-dispatch.sh
[100]: 100-credential-finding-names-its-input.sh
[110]: 110-file-list-inputs.sh
[120]: 120-large-tree-dispatch.sh
[130]: 130-hook-environment-isolation.sh
[140]: 140-cidr-network-prefix.sh
[150]: 150-hostname-trailing-underscore.sh
[160]: 160-range-history.sh
[170]: 170-canary-fails-closed.sh
[180]: 180-a-scanner-cache-never-exposes-a-scanner-without-its-stamp.sh
