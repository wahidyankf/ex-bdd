# shellcheck shell=bash
# A tracked or staged listing that cannot be read must block the scan. The
# listing used to reach the loop through process substitution, which discards
# the listing command's status, so a failed `git ls-files` read as an empty
# tree and the gate printed clean.
# shellcheck source=../case-contract.sh
source "${BASH_SOURCE[0]%/*}/../case-contract.sh"
run() {
	local repo bin real_git surface out rc
	repo="${CASE_TMP}/repo"
	bin="${CASE_TMP}/bin"
	mkdir -p "${repo}/scripts/public-safety" "${bin}" || return 1
	cp "${PUBLIC_SAFETY_ROOT}/scripts/public-safety/check.sh" \
		"${PUBLIC_SAFETY_ROOT}/scripts/public-safety/outbound-preflight.sh" \
		"${PUBLIC_SAFETY_ROOT}/scripts/public-safety/shape-terms.txt" \
		"${repo}/scripts/public-safety/" || return 1
	chmod +x "${repo}/scripts/public-safety/check.sh" "${repo}/scripts/public-safety/outbound-preflight.sh"
	printf 'ordinary text\n' >"${repo}/notes.md"
	(
		cd "${repo}" &&
			git init -q &&
			git add -A
	) || {
		echo "    cannot stage the synthetic tree" >&2
		return 1
	}

	# A git that delegates every command except the two listings, which fail
	# the way an unreadable index does.
	real_git=$(command -v git) || return 1
	export REAL_GIT="${real_git}"
	cat >"${bin}/git" <<'SH'
#!/usr/bin/env bash
case "$1" in
ls-files | diff) echo "fixture: listing unavailable" >&2; exit 128 ;;
*) exec "$REAL_GIT" "$@" ;;
esac
SH
	chmod +x "${bin}/git" || return 1

	for surface in main pre-commit; do
		out=$(cd "${repo}" && PATH="${bin}:${PATH}" RHINO_GATE_SURFACE="${surface}" bash scripts/public-safety/check.sh 2>&1)
		rc=$?
		assert_exit 2 "${rc}" "exit code when the ${surface} listing fails" || return 1
		assert_contains "blocked scan-error" "${out}" "diagnostic" || return 1
		assert_absent ": clean" "${out}" "summary" || return 1
	done
}
