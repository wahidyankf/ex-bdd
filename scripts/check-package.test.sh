#!/usr/bin/env bash
# check-package.test.sh — regression for check-package.sh: Hex dependencies come from the lock only, so a lock that
# drifts from the declared dependencies fails the check. The cases run in a copy of the tree, never in the checkout.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT

(cd "${root}" && git ls-files -z | tar --null -T - -cf -) | tar -xf - -C "${work}"
cp -a "${root}/deps" "${root}/_build" "${work}/"
check="${work}/scripts/check-package.sh"

fail() {
	echo "check-package.test: $*" >&2
	exit 1
}

bash "${check}" >/dev/null || fail "a consistent lock did not pass the check"

cp "${work}/mix.lock" "${work}/mix.lock.orig"
grep -v '^  "credo": ' "${work}/mix.lock.orig" >"${work}/mix.lock"
if bash "${check}" >/dev/null 2>&1; then
	fail "a lock that drifts from mix.exs passed the check"
fi
echo "check-package.test: a consistent lock passes and a drifted lock fails"
