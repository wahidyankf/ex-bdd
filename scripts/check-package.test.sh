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

# A packaged docs page must not link to a file outside the package: HexDocs and the tarball's own copy would show a dead link.
probe="${work}/docs/zz-probe-outside-link.md"
printf '# Probe\n\nSee [the repository configuration](../../repo-config.yml).\n' >"${probe}"
if probe_out="$(bash "${check}" 2>&1)"; then
	fail "a packaged docs page that links outside the package passed the check"
fi
grep -q 'zz-probe-outside-link.md' <<<"${probe_out}" || fail "the outside-link failure does not name the page"
rm -f "${probe}"
echo "check-package.test: a packaged docs page that links outside the package fails"

cp "${work}/mix.lock" "${work}/mix.lock.orig"
grep -v '^  "credo": ' "${work}/mix.lock.orig" >"${work}/mix.lock"
if bash "${check}" >/dev/null 2>&1; then
	fail "a lock that drifts from mix.exs passed the check"
fi
echo "check-package.test: a consistent lock passes and a drifted lock fails"
