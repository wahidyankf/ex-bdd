#!/usr/bin/env bash
# check-pip-audit.sh — the `pip-audit` check: audit every locked Python tooling dependency against the advisory database.
#
# The lock file is exported with its hashes, so pip-audit checks exactly what uv locked and resolves nothing itself.
# `--disable-pip` keeps the audit away from the interpreter's own site-packages. Run it through uv:
#   uv run --locked bash scripts/check-pip-audit.sh
# Exit: 0 when no locked dependency has a known vulnerability; non-zero otherwise.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${root}"

tmp="$(mktemp -d)"
trap 'rm -rf "${tmp}"' EXIT

uv export --locked --all-groups --no-emit-project --output-file "${tmp}/requirements.txt"
pip-audit --requirement "${tmp}/requirements.txt" --require-hashes --disable-pip
