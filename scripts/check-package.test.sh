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

# A failing step names itself and prints the output it captured: a mix error is written to stdout, which the check captures.
stub="${work}/stub-bin"
mkdir -p "${stub}"
printf '#!/usr/bin/env bash\necho "stub-mix: registry entry is not cached"\nexit 1\n' >"${stub}/mix"
chmod +x "${stub}/mix"
if stub_out="$(PATH="${stub}:${PATH}" bash "${check}" 2>&1)"; then
	fail "a failing mix step passed the check"
fi
grep -q 'mix deps.get --check-locked' <<<"${stub_out}" || fail "the failure does not name the failing step"
grep -q 'stub-mix: registry entry is not cached' <<<"${stub_out}" || fail "the failure does not show the captured output"
echo "check-package.test: a failing mix step names itself and prints its output"

# A passing run stays quiet: the only line it prints is the success line.
ok_out="$(bash "${check}" 2>&1)" || fail "a consistent lock did not pass the check"
ok_count="$(grep -c '' <<<"${ok_out}")"
[[ "${ok_count}" -eq 1 ]] || fail "a passing run printed more than its success line"

# A restored deps directory with a cold Hex cache: CI restores deps from a cache keyed on mix.lock, but Hex's registry
# entries for those packages are not in that cache, so the check must pass from the lock without a warm registry.
cold_mix="${work}/cold-mix"
cold_hex="${work}/cold-hex"
mkdir -p "${cold_mix}" "${cold_hex}"
(cd "${work}" && env MIX_HOME="${cold_mix}" HEX_HOME="${cold_hex}" mix local.hex --force >/dev/null 2>&1) || fail "could not install Hex into the cold cache"
if ! cold_out="$(cd "${work}" && env MIX_HOME="${cold_mix}" HEX_HOME="${cold_hex}" bash "${check}" 2>&1)"; then
	printf '%s\n' "${cold_out}" >&2
	fail "a restored deps directory with a cold Hex cache did not pass the check"
fi
echo "check-package.test: a restored deps directory with a cold Hex cache passes"

cp "${work}/mix.lock" "${work}/mix.lock.orig"
grep -v '^  "credo": ' "${work}/mix.lock.orig" >"${work}/mix.lock"
if bash "${check}" >/dev/null 2>&1; then
	fail "a lock that drifts from mix.exs passed the check"
fi
echo "check-package.test: a consistent lock passes and a drifted lock fails"
