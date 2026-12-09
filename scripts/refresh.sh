#!/bin/sh
set -eu

readonly PROGRAM="${0##*/}"
SCRIPT_DIR=$(cd "$(dirname "$0")" && pwd)
readonly SCRIPT_DIR
readonly PROJECT_DIR="$SCRIPT_DIR/.."
readonly HISTORY="site/history.json"
readonly FETCH_TIMEOUT=60

_usage() {
  printf 'usage: %s <repos-root>\n' "$PROGRAM" >&2
}

_die() {
  printf '%s: %s\n' "$PROGRAM" "$1" >&2
  exit 1
}

_require_tools() {
  for _rt_tool in "$@"; do
    if ! command -v "$_rt_tool" >/dev/null 2>&1; then
      printf '%s is required but not installed\n' "$_rt_tool" >&2
      exit 1
    fi
  done
}

_fetch_origin() {
  if command -v timeout >/dev/null 2>&1; then
    timeout "$FETCH_TIMEOUT" git fetch -q origin main
  else
    git fetch -q origin main
  fi
}

_require_synced_main() {
  _rsm_branch=$(git branch --show-current) || _die "cannot read current branch"
  [ "$_rsm_branch" = main ] || _die "checkout is on '$_rsm_branch', not main"
  _rsm_status=$(git status --porcelain) || _die "cannot read git status"
  [ -z "$_rsm_status" ] || _die "working tree is not clean"
  _fetch_origin || _die "git fetch failed"
  _rsm_head=$(git rev-parse HEAD) || _die "cannot resolve HEAD"
  _rsm_origin=$(git rev-parse origin/main) || _die "cannot resolve origin/main"
  [ "$_rsm_head" = "$_rsm_origin" ] || _die "main is not up to date with origin/main"
}

_regenerate() {
  if ! sh "$SCRIPT_DIR/extract.sh" "$1" "$PROJECT_DIR" ||
    ! sh "$SCRIPT_DIR/check.sh" "$HISTORY"; then
    git checkout -- "$HISTORY" || true
    _die "regeneration failed; $HISTORY restored"
  fi
}

_pick_branch() {
  _pb_base="refresh/$(date +%Y-%m-%d)"
  _pb_name="$_pb_base"
  _pb_n=1
  while git show-ref --verify --quiet "refs/heads/$_pb_name" ||
    git show-ref --verify --quiet "refs/remotes/origin/$_pb_name"; do
    _pb_n=$((_pb_n + 1))
    _pb_name="$_pb_base-$_pb_n"
  done
  printf '%s\n' "$_pb_name"
}

_publish() {
  _pu_branch="$1"
  git checkout -q -b "$_pu_branch" || _die "cannot create branch $_pu_branch"
  if ! git add -- "$HISTORY" ||
    ! git commit -q -m "Refresh history" -- "$HISTORY" ||
    ! git push -q -u origin "$_pu_branch" ||
    ! gh pr create --fill ||
    ! gh pr merge --auto --squash; then
    printf '%s: publish failed; checkout left on branch %s\n' "$PROGRAM" "$_pu_branch" >&2
    exit 1
  fi
  git checkout -q main || _die "published $_pu_branch but cannot return to main"
}

main() {
  if [ "$#" -ne 1 ]; then
    _usage
    exit 2
  fi
  _require_tools git gh jq sh
  cd "$PROJECT_DIR"
  _require_synced_main
  _regenerate "$1"
  _main_diff=$(git status --porcelain "$HISTORY") || _die "cannot read git status"
  if [ -z "$_main_diff" ]; then
    printf 'no change\n'
    exit 0
  fi
  _main_branch=$(_pick_branch)
  _publish "$_main_branch"
}

main "$@"
