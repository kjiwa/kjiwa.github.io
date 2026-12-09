#!/bin/sh
set -eu

readonly PROGRAM="${0##*/}"
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
readonly SCRIPT_DIR

_usage() {
  printf 'usage: %s <history.json>\n' "$PROGRAM" >&2
}

_require_tools() {
  for _rt_tool in "$@"; do
    if ! command -v "$_rt_tool" >/dev/null 2>&1; then
      printf '%s is required but not installed\n' "$_rt_tool" >&2
      exit 1
    fi
  done
}

main() {
  if [ "$#" -ne 1 ]; then
    _usage
    exit 2
  fi
  _require_tools jq
  if ! jq -e -f "$SCRIPT_DIR/check.jq" "$1" >/dev/null 2>&1; then
    printf '%s: %s is not a cells-only history\n' "$PROGRAM" "$1" >&2
    exit 1
  fi
}

main "$@"
