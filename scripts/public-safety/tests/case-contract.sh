# shellcheck shell=bash
# The variables run.sh gives every case. Each case sources this file before its
# run function, so a missing harness value stops the case with a clear message
# instead of a path built from an empty name. The assignments only re-export
# the values run.sh already set.
export CASE_TMP="${CASE_TMP:?the harness must export CASE_TMP}"
export SYNTHETIC_TERM="${SYNTHETIC_TERM:?the harness must export SYNTHETIC_TERM}"
export PREFLIGHT="${PREFLIGHT:?the harness must export PREFLIGHT}"
export PUBLIC_SAFETY_ROOT="${PUBLIC_SAFETY_ROOT:?the harness must export PUBLIC_SAFETY_ROOT}"
