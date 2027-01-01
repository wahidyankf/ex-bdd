#!/usr/bin/env bash
# Regression: a staged path that .oxfmtrc.json ignores exits 0, while a real formatter error still fails.
set -euo pipefail

repo_root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cp "${repo_root}/.oxfmtrc.json" "${work}/"
printf '# Changelog\n' >"${work}/CHANGELOG.md"
printf '{ "broken": \n' >"${work}/broken.json"

run_format() {
	(cd "${work}" && PATH="${repo_root}/node_modules/.bin:${PATH}" bash "${repo_root}/scripts/format-staged.sh" "$@")
}

set +e
run_format CHANGELOG.md
ignored_status=$?
run_format broken.json
broken_status=$?
set -e

if [[ "${ignored_status}" -ne 0 ]]; then
	echo "format-staged: an ignored staged path exited ${ignored_status}; it must exit 0" >&2
	exit 1
fi
if [[ "${broken_status}" -eq 0 ]]; then
	echo "format-staged: a file with a syntax error exited 0; it must fail" >&2
	exit 1
fi
echo "format-staged: ignored path exits 0, syntax error fails"
