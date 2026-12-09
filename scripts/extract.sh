#!/bin/sh
set -eu

readonly PROGRAM="${0##*/}"
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
readonly SCRIPT_DIR
readonly LOCAL_NAME="history.local.json"
readonly SITE_NAME="site/history.json"

TMP_DIR=""

_usage() {
  printf 'usage: %s <repos-root> <project-dir>\n' "$PROGRAM" >&2
}

_cleanup() {
  [ -z "$TMP_DIR" ] || rm -rf "$TMP_DIR"
}

_require_tools() {
  for _rt_tool in "$@"; do
    if ! command -v "$_rt_tool" >/dev/null 2>&1; then
      printf '%s is required but not installed\n' "$_rt_tool" >&2
      exit 1
    fi
  done
}

_authors() {
  _authors_list=$(git -C "$1" config --get-all field.author) || {
    printf '%s: set an author pattern with: git config --add field.author <regex>\n' "$PROGRAM" >&2
    return 1
  }
  printf '%s\n' "$_authors_list"
}

_salt() {
  _salt_value=$(git -C "$1" config --get field.salt) || _salt_value=""
  case "$_salt_value" in
    *[!0-9a-f]*) _salt_value="" ;;
  esac
  if [ "${#_salt_value}" -lt 16 ]; then
    # shellcheck disable=SC2016
    printf '%s: field.salt must be at least 16 hex chars; set it with: %s\n' "$PROGRAM" 'git config field.salt "$(openssl rand -hex 16)"' >&2
    return 1
  fi
  printf '%s\n' "$_salt_value"
}

_list_repos() {
  _lr_gits=$(find "$1" -maxdepth 3 -name .git) || return 1
  [ -n "$_lr_gits" ] || return 0
  _lr_sorted=$(printf '%s\n' "$_lr_gits" | sort) || return 1
  while IFS= read -r _lr_git; do
    dirname "$_lr_git"
  done <<EOF
$_lr_sorted
EOF
}

_repo_rows() {
  _rr_n="$1"
  _rr_repo="$2"
  _rr_authors="$3"
  _rr_salt="$4"
  set --
  while IFS= read -r _rr_author; do
    [ -n "$_rr_author" ] || continue
    set -- "$@" "--author=$_rr_author"
  done <<EOF
$_rr_authors
EOF
  _rr_log=$(git -C "$_rr_repo" log --all --no-merges "$@" --format='%H %ad' --date=raw --shortstat) || return 1
  [ -n "$_rr_log" ] || return 0
  printf '%s\n' "$_rr_log" | awk -v repo="$_rr_n" -v salt="$_rr_salt" -f "$SCRIPT_DIR/commits.awk"
}

_all_rows() {
  _ar_repos=$(_list_repos "$1") || return 1
  _ar_n=0
  while IFS= read -r _ar_repo; do
    [ -n "$_ar_repo" ] || continue
    _repo_rows "$_ar_n" "$_ar_repo" "$2" "$3" || return 1
    _ar_n=$((_ar_n + 1))
  done <<EOF
$_ar_repos
EOF
}

main() {
  if [ "$#" -ne 2 ]; then
    _usage
    exit 2
  fi
  _require_tools git jq awk pentimento find sort node
  if [ ! -d "$1" ]; then
    printf '%s: %s is not a directory\n' "$PROGRAM" "$1" >&2
    exit 1
  fi
  TMP_DIR=$(mktemp -d "${TMPDIR:-/tmp}/extract.XXXXXX")
  trap '_cleanup' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  _main_authors=$(_authors "$2") || exit 1
  _main_salt=$(_salt "$2") || exit 1
  _main_rows=$(_all_rows "$1" "$_main_authors" "$_main_salt") || exit 1
  _main_pentimento=$(pentimento list --format json) || exit 1
  _main_plans=$(printf '%s\n' "$_main_pentimento" | jq -c -f "$SCRIPT_DIR/plans.jq") || exit 1

  jq -c -R -s --argjson plans "$_main_plans" -f "$SCRIPT_DIR/history.jq" >"$TMP_DIR/local.json" <<EOF
$_main_rows
EOF

  _main_local="$2/$LOCAL_NAME"
  _main_site="$2/$SITE_NAME"
  mkdir -p "$2/site"
  cp "$TMP_DIR/local.json" "$_main_local.tmp.$$"
  mv -f "$_main_local.tmp.$$" "$_main_local"
  node "$SCRIPT_DIR/publish.mjs" "$_main_local" "$_main_site"
  printf '%s: wrote %s and %s\n' "$PROGRAM" "$_main_local" "$_main_site"
}

main "$@"
