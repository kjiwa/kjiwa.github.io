#!/bin/sh
set -eu

TESTS_DIR=$(cd "$(dirname "$0")" && pwd)
readonly TESTS_DIR
readonly CHECK="$TESTS_DIR/../scripts/check.sh"
readonly VALID='{"cells":[[17,0],[200,1],[0,0],[255,1]]}'

FAILURES=0
WORK=""

_cleanup() {
  [ -z "$WORK" ] || rm -rf "$WORK"
}

_expect() {
  _expect_name="$1"
  _expect_want="$2"
  _expect_json="$3"
  printf '%s\n' "$_expect_json" >"$WORK/in.json"
  _expect_got=0
  sh "$CHECK" "$WORK/in.json" >/dev/null 2>&1 || _expect_got=$?
  if [ "$_expect_got" -ne "$_expect_want" ]; then
    printf 'FAIL %s: want exit %s, got %s\n' "$_expect_name" "$_expect_want" "$_expect_got" >&2
    FAILURES=$((FAILURES + 1))
  else
    printf 'ok   %s\n' "$_expect_name"
  fi
}

main() {
  WORK=$(mktemp -d "${TMPDIR:-/tmp}/check-test.XXXXXX")
  trap '_cleanup' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  _expect "valid cells" 0 "$VALID"
  _expect "empty cells valid" 0 '{"cells":[]}'
  _expect "string leaf" 1 '{"cells":[[17,"a"]]}'
  _expect "extra top-level key" 1 '{"cells":[],"title":3}'
  _expect "old schema" 1 '{"unit":86400,"commits":[[19000,0,5,17]],"plans":[]}'
  _expect "row length 3" 1 '{"cells":[[1,0,0]]}'
  _expect "row length 1" 1 '{"cells":[[1]]}'
  _expect "byte 256" 1 '{"cells":[[256,0]]}'
  _expect "open 2" 1 '{"cells":[[1,2]]}'
  _expect "negative" 1 '{"cells":[[-1,0]]}'
  _expect "float" 1 '{"cells":[[1.5,0]]}'
  _expect "cells not array" 1 '{"cells":3}'
  _expect "not json" 1 'nope'

  if [ ! -d "$WORK" ] || [ "$FAILURES" -ne 0 ]; then
    exit 1
  fi
  if sh "$CHECK" >/dev/null 2>&1; then
    printf 'FAIL no-argument usage should exit non-zero\n' >&2
    exit 1
  fi
}

main "$@"
