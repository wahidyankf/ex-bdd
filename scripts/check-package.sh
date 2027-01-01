#!/usr/bin/env bash
# check-package.sh — the `hex-package` gate: build the Hex tarball and prove it carries the files `mix.exs` declares.
#
# A consumer of ex-bdd needs the built tarball to hold the library, its metadata, and its guides, and each of those
# is easy to lose without noticing: a `files:` entry renamed without updating `mix.exs`, or a guide moved without
# updating the extras, ships a package that installs but does not document.
#
# Usage: bash scripts/check-package.sh      (from any directory; it checks the repository this script lives in)
# Exit:  0 when the tarball names the app and lists the declared files; non-zero otherwise, naming what is wrong.
set -euo pipefail

# Hex dependencies come from the lock alone: `--check-locked` fails when the lock drifts from mix.exs, whether or not
# the Hex registry is warm. The check runs online, because a restored deps directory does not carry the registry entries
# that offline mode would need; the gate entry already declares that it needs network.

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# The tarball is built into a throwaway directory, removed on every exit path, so the check leaves no artifact behind.
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# run_step <description> <command...>: runs one step with its output captured. A passing step prints nothing. A failing
# step names itself and prints what it wrote, on stdout or stderr, before the check exits non-zero.
run_step() {
	local description="$1" output
	shift
	if ! output="$("$@" 2>&1)"; then
		printf 'check-package: %s failed. Its output:\n%s\n' "${description}" "${output}" >&2
		exit 1
	fi
}

# in_root <command...>: runs a command from the repository root.
in_root() {
	(cd "${root}" && "$@")
}

run_step "mix deps.get --check-locked" in_root mix deps.get --check-locked
run_step "mix hex.build" in_root mix hex.build --output "${tmp}/package.tar"

tars=("${tmp}"/*.tar)
if [[ "${#tars[@]}" -ne 1 ]] || [[ ! -f "${tars[0]}" ]]; then
	echo "check-package: expected exactly one tarball in the build output, found ${#tars[@]}" >&2
	exit 1
fi
tarball="${tars[0]}"

# A Hex tarball wraps `contents.tar.gz`, which holds the files, beside its metadata. Each listing is captured before
# it is searched. A `grep -q` that stops at its first match would otherwise close the pipe under `tar`, whose SIGPIPE
# status `pipefail` turns into a false answer, a false pass for a later check.
outer="$(tar -tf "${tarball}")"
for member in metadata.config contents.tar.gz; do
	if ! grep -Eq "(^|/)${member//\./\\.}$" <<<"${outer}"; then
		echo "check-package: ${tarball##*/} is not a Hex package tarball (missing ${member})" >&2
		exit 1
	fi
done
tar -xf "${tarball}" -C "${tmp}" contents.tar.gz
mkdir -p "${tmp}/contents"
tar -xzf "${tmp}/contents.tar.gz" -C "${tmp}/contents"
listing="$(tar -tzf "${tmp}/contents.tar.gz")"
for member in mix.exs README.md LICENSE CHANGELOG.md .formatter.exs lib/ex_bdd.ex docs/getting-started.md; do
	if ! grep -Eq "(^|/)${member//\./\\.}$" <<<"${listing}"; then
		echo "check-package: ${tarball##*/} does not list ${member}" >&2
		exit 1
	fi
done

# link_targets <file>: prints the target of each inline and reference link in a Markdown file.
link_targets() {
	{
		grep -oE '\]\([^)[:space:]]+' "$1" | sed -e 's/^](//' || true
		grep -oE '^[[:space:]]*\[[^]]+\]:[[:space:]]*[^[:space:]]+' "$1" | sed -E 's/^[[:space:]]*\[[^]]+\]:[[:space:]]*//' || true
	}
}

# resolve_link <page-dir> <target>: prints the package path a relative target names, or nothing when the target climbs
# above the package root. The path is normalized without touching the file system, so it works on any platform.
resolve_link() {
	local segment out='' escaped='' joined
	joined="$1/$2"
	while IFS= read -r segment; do
		case "${segment}" in
		'' | .) ;;
		..)
			case "${out}" in
			*/*) out=${out%/*} ;;
			'') escaped=yes ;;
			*) out= ;;
			esac
			;;
		*) out=${out:+${out}/}${segment} ;;
		esac
	done <<<"${joined//\//$'\n'}"
	if [[ -z "${escaped}" ]]; then
		printf '%s\n' "${out}"
	fi
	return 0
}

# A packaged docs page may link only to files the package carries. HexDocs renders each page from the tarball alone, so a
# link that names a file outside it is a dead link there and in the tarball's own copy.
docs_pages="$(grep -E '^docs/.*\.md$' <<<"${listing}" || true)"
docs_failures=0
while IFS= read -r page; do
	[[ -n "${page}" ]] || continue
	page_dir=${page%/*}
	targets="$(link_targets "${tmp}/contents/${page}")"
	while IFS= read -r target; do
		[[ -n "${target}" ]] || continue
		if [[ "${target}" =~ ^[A-Za-z][A-Za-z0-9+.-]*: ]] || [[ "${target}" == /* ]]; then
			continue
		fi
		target=${target%%#*}
		target=${target%%\?*}
		[[ -n "${target}" ]] || continue
		resolved="$(resolve_link "${page_dir}" "${target}")"
		if [[ -z "${resolved}" ]] || [[ ! -e "${tmp}/contents/${resolved}" ]]; then
			echo "check-package: ${page} links to ${target}, which ${tarball##*/} does not contain" >&2
			docs_failures=$((docs_failures + 1))
		fi
	done <<<"${targets}"
done <<<"${docs_pages}"
if [[ "${docs_failures}" -ne 0 ]]; then
	exit 1
fi

echo "check-package: ${tarball##*/} lists the declared files"
