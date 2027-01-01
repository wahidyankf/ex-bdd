#!/usr/bin/env bash
# check-wrappers.test.sh: regression for the pinned HIPPO and RHINO wrappers when stat or a digest tool fails.
# Each case stages a wrapper with its own lock and fixture archive, runs it against a temporary cache, and puts fake
# stat, sha256sum, shasum, and curl first on PATH. No case reaches the network.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "${work}"' EXIT
mkdir -p "${work}/tmp" "${work}/home"

fail() {
	echo "check-wrappers.test: $*" >&2
	exit 1
}

failed=0
report() {
	echo "check-wrappers.test: $*" >&2
	failed=$((failed + 1))
}

real_stat="$(command -v stat)" || fail "stat is required"
real_hash="$(command -v sha256sum)" || fail "sha256sum is required to build the fixtures"
commit=0123456789abcdef0123456789abcdef01234567

# make_bin <name> [hidden-tools]: a PATH directory holding every tool on the caller's PATH except the hidden ones, with
# this suite's fakes in front of them.
make_bin() {
	local dir="${work}/bin-$1" hidden="${2:-}" entry tool name paths
	mkdir -p "${dir}"
	paths="$(tr ':' '\n' <<<"${PATH}")"
	while IFS= read -r entry; do
		[[ -d "${entry}" ]] || continue
		for tool in "${entry}"/*; do
			[[ -f "${tool}" && -x "${tool}" ]] || continue
			name="${tool##*/}"
			case " ${hidden} " in
			*" ${name} "*) continue ;;
			*) ;;
			esac
			[[ -e "${dir}/${name}" ]] || ln -s "${tool}" "${dir}/${name}"
		done
	done <<<"${paths}"

	rm -f "${dir}/stat" "${dir}/curl" "${dir}/sha256sum" "${dir}/shasum"
	cat >"${dir}/stat" <<'FAKE'
#!/bin/sh
case "$*" in
*%i*) [ "${FAKE_STAT_FAIL:-}" != identity ] || exit 1 ;;
*%Y* | *%m*) [ "${FAKE_STAT_FAIL:-}" != mtime ] || exit 1 ;;
*) ;;
esac
exec "${REAL_STAT}" "$@"
FAKE
	cat >"${dir}/curl" <<'FAKE'
#!/bin/sh
out=
while [ "$#" -gt 0 ]; do
	case "$1" in
	-o | --output)
		out=$2
		shift
		;;
	*) ;;
	esac
	shift
done
[ -n "${out}" ] && [ -n "${FAKE_ARCHIVE:-}" ] || exit 6
cp "${FAKE_ARCHIVE}" "${out}"
FAKE
	case " ${hidden} " in
	*" sha256sum "*) ;;
	*)
		cat >"${dir}/sha256sum" <<'FAKE'
#!/bin/sh
case "${FAKE_DIGEST_FAIL:-}" in
archive) case "$*" in *.tar.gz) exit 1 ;; *) ;; esac ;;
published) case "$*" in */.rhino.*) exit 1 ;; *) ;; esac ;;
installed) case "$*" in */hippo) exit 1 ;; *) ;; esac ;;
*) ;;
esac
exec "${REAL_HASH}" "$@"
FAKE
		;;
	esac
	cat >"${dir}/shasum" <<'FAKE'
#!/bin/sh
case "${FAKE_DIGEST_FAIL:-}" in
archive) case "$*" in *.tar.gz) exit 1 ;; *) ;; esac ;;
*) ;;
esac
shift 2
exec "${REAL_HASH}" "$@"
FAKE
	chmod 0755 "${dir}"/stat "${dir}"/curl "${dir}"/shasum
	if [[ -f "${dir}/sha256sum" ]]; then
		chmod 0755 "${dir}/sha256sum"
	fi
	printf '%s\n' "${dir}"
}

# make_fixture <dir> <binary> <version>: a release archive holding one executable that reports the pinned identity.
make_fixture() {
	local dir=$1 binary=$2 version=$3
	mkdir -p "${dir}/payload"
	cat >"${dir}/payload/${binary}" <<EOF
#!/bin/sh
if [ "\${1:-}" = version ] && [ "\${2:-}" = --json ]; then
	printf '%s\n' '{"schemaVersion":1,"version":"${version}","commit":"${commit}"}'
	exit 0
fi
exit 0
EOF
	chmod 0755 "${dir}/payload/${binary}"
	tar -czf "${dir}/release.tar.gz" -C "${dir}/payload" "${binary}"
	"${real_hash}" "${dir}/release.tar.gz" | cut -d' ' -f1
}

hippo_fixture="${work}/fixture-hippo"
hippo_digest="$(make_fixture "${hippo_fixture}" hippo v9.9.9)"
hippo_tool="${work}/hippo-tool"
mkdir -p "${hippo_tool}"
cp -p "${root}/hippo" "${hippo_tool}/hippo"
printf 'version=v9.9.9\ncommit=%s\ndarwin-amd64=%s\ndarwin-arm64=%s\nlinux-amd64=%s\nlinux-arm64=%s\n' \
	"${commit}" "${hippo_digest}" "${hippo_digest}" "${hippo_digest}" "${hippo_digest}" >"${hippo_tool}/hippo.lock"

rhino_fixture="${work}/fixture-rhino"
rhino_digest="$(make_fixture "${rhino_fixture}" rhino v1.2.3)"
rhino_tool="${work}/rhino-tool"
mkdir -p "${rhino_tool}"
cp -p "${root}/rhino" "${rhino_tool}/rhino"
printf 'version=v1.2.3\ncommit=%s\naarch64-apple-darwin=%s\naarch64-unknown-linux-gnu=%s\nx86_64-apple-darwin=%s\nx86_64-unknown-linux-gnu=%s\n' \
	"${commit}" "${rhino_digest}" "${rhino_digest}" "${rhino_digest}" "${rhino_digest}" >"${rhino_tool}/rhino.lock"

# run_wrapper <name> <bin> <cache> <fixture> <stat-mode> <digest-mode> <wrapper> [args...]: sets status, stdout, stderr.
run_wrapper() {
	local name=$1 bin=$2 cache=$3 fixture=$4 stat_mode=$5 digest_mode=$6 wrapper=$7
	shift 7
	status=0
	stdout="$(env -i PATH="${bin}" HOME="${work}/home" TMPDIR="${work}/tmp" \
		HIPPO_INSTALL_CACHE="${cache}" RHINO_INSTALL_CACHE="${cache}" \
		FAKE_ARCHIVE="${fixture}/release.tar.gz" FAKE_STAT_FAIL="${stat_mode}" FAKE_DIGEST_FAIL="${digest_mode}" \
		REAL_STAT="${real_stat}" REAL_HASH="${real_hash}" \
		"${wrapper}" "$@" 2>"${work}/${name}.stderr")" || status=$?
	stderr="$(cat "${work}/${name}.stderr")"
}

# seed_cache <cache>: an old, unclaimed release that retention may consider reclaiming.
seed_cache() {
	mkdir -p "${1}/v0.0.1"
	touch -t 200101010000 "${1}/v0.0.1"
}

control_identity='{"schemaVersion":1,"version":"v9.9.9","commit":"'"${commit}"'"}'
rhino_identity='{"schemaVersion":1,"version":"v1.2.3","commit":"'"${commit}"'"}'

# A failed read of a file's identity or age must stop HIPPO the way it did before the stat helpers swallowed errors.
hippo_case() { # hippo_case <name> <stat-mode> <digest-mode> <hidden-tools>
	local bin cache="${work}/cache-$1"
	bin="$(make_bin "$1" "$4")"
	seed_cache "${cache}"
	run_wrapper "$1" "${bin}" "${cache}" "${hippo_fixture}" "$2" "$3" "${hippo_tool}/hippo" version --json
}

hippo_case hippo-control none none ""
if [[ "${status}" != 0 || "${stdout}" != "${control_identity}" ]]; then
	report "hippo control: exited ${status} with output ${stdout}; expected status 0 and the pinned identity"
fi

hippo_case hippo-identity-stat identity none ""
if [[ "${status}" != 1 || -n "${stdout}" ]]; then
	report "hippo identity stat failure: exited ${status}, expected 1 (the base errexit) with no binary output"
fi

hippo_case hippo-mtime-stat mtime none ""
if [[ "${status}" != 1 || -n "${stdout}" ]]; then
	report "hippo mtime stat failure during cache pruning: exited ${status}, expected 1 with no binary output"
fi

hippo_case hippo-archive-digest none archive ""
if [[ "${status}" != 125 || "${stderr}" != *"could not be computed"* || "${stderr}" == *"checksum mismatch"* ]]; then
	report "hippo archive digest failure: exited ${status} with stderr '${stderr}'; expected 125 saying the digest could not be computed"
fi

hippo_case hippo-installed-digest none installed ""
if [[ "${status}" != 125 || "${stderr}" != *"could not be computed"* || -n "${stdout}" ]]; then
	report "hippo installed-binary digest failure: exited ${status} with stderr '${stderr}'; expected 125 with no binary output"
fi

# rhino_case <name> <digest-mode> <hidden-tools> [args...]
rhino_case() {
	local name=$1 digest_mode=$2 hidden=$3 bin cache
	shift 3
	cache="${work}/cache-${name}"
	bin="$(make_bin "${name}" "${hidden}")"
	run_wrapper "${name}" "${bin}" "${cache}" "${rhino_fixture}" none "${digest_mode}" "${rhino_tool}/rhino" "$@"
}

rhino_case rhino-control none "" version --json
if [[ "${status}" != 0 || "${stdout}" != "${rhino_identity}" ]]; then
	report "rhino control: exited ${status} with output ${stdout}; expected status 0 and the pinned identity"
fi

rhino_case rhino-archive-digest archive "" version --json
if [[ "${status}" != 125 || "${stderr}" != *"could not be computed"* || "${stderr}" == *"does not match"* ]]; then
	report "rhino sha256sum failure: exited ${status} with stderr '${stderr}'; expected 125 saying the digest could not be computed"
fi

rhino_case rhino-shasum-digest archive sha256sum version --json
if [[ "${status}" != 125 || "${stderr}" != *"could not be computed"* || "${stderr}" == *"does not match"* ]]; then
	report "rhino shasum failure: exited ${status} with stderr '${stderr}'; expected 125 saying the digest could not be computed"
fi

rhino_case rhino-published-digest published "" version --json
if [[ "${status}" != 125 || "${stderr}" != *"could not be computed"* || -n "${stdout}" ]]; then
	report "rhino installed-binary digest failure: exited ${status} with stderr '${stderr}'; expected 125 with no binary output"
fi

if [[ "${failed}" -ne 0 ]]; then
	exit 1
fi
echo "check-wrappers.test: HIPPO and RHINO refuse or fail as their base did when stat or a digest tool fails"
