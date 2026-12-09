#!/bin/sh
set -eu

TESTS_DIR=$(cd "$(dirname "$0")" && pwd)
readonly TESTS_DIR
readonly ROOT_DIR="$TESTS_DIR/.."
readonly OLD='{"cells":[[17,0]]}'
readonly NEW='{"cells":[[17,0],[18,1]]}'

FAILURES=0
WORK=""

_cleanup() {
  [ -z "$WORK" ] || rm -rf "$WORK"
}

_fail() {
  printf 'FAIL %s: %s\n' "$1" "$2" >&2
  FAILURES=$((FAILURES + 1))
}

_make_stubs() {
  mkdir -p "$WORK/bin"
  cat >"$WORK/bin/gh" <<'STUB'
#!/bin/sh
printf '%s\n' "$*" >>"$STUB_LOG"
if [ "${GH_FAIL:-}" = "$1 $2" ]; then
  printf 'gh stub failure\n' >&2
  exit 1
fi
STUB
  chmod +x "$WORK/bin/gh"
}

_make_fixture() {
  _mf_dir="$WORK/repo"
  rm -rf "$_mf_dir" "$WORK/origin.git"
  git init -q --bare -b main "$WORK/origin.git"
  git init -q -b main "$_mf_dir"
  mkdir -p "$_mf_dir/scripts" "$_mf_dir/site"
  cp "$ROOT_DIR/scripts/refresh.sh" "$ROOT_DIR/scripts/check.sh" "$ROOT_DIR/scripts/check.jq" "$_mf_dir/scripts/" 2>/dev/null || true
  cat >"$_mf_dir/scripts/extract.sh" <<'STUB'
#!/bin/sh
printf '%s\n' "$*" >>"$STUB_LOG"
if [ -n "${EXTRACT_OUT:-}" ]; then
  printf '%s\n' "$EXTRACT_OUT" >"$(dirname "$0")/../site/history.json"
fi
STUB
  printf '%s\n' "$OLD" >"$_mf_dir/site/history.json"
  printf 'history.local.json\n' >"$_mf_dir/.gitignore"
  git -C "$_mf_dir" config user.name Tester
  git -C "$_mf_dir" config user.email tester@example.com
  git -C "$_mf_dir" add .
  git -C "$_mf_dir" commit -q -m init
  git -C "$_mf_dir" remote add origin "$WORK/origin.git"
  git -C "$_mf_dir" push -q origin main
  git -C "$_mf_dir" fetch -q origin
  : >"$WORK/log"
}

_run() {
  _run_got=0
  (cd "$WORK/repo" && PATH="$WORK/bin:$PATH" STUB_LOG="$WORK/log" sh scripts/refresh.sh "$WORK/repos") \
    >"$WORK/out" 2>"$WORK/err" || _run_got=$?
  return "$_run_got"
}

_expect_status() {
  _es_name="$1"
  _es_want="$2"
  _es_got=0
  _run || _es_got=$?
  if [ "$_es_want" = nonzero ]; then
    [ "$_es_got" -ne 0 ] || _fail "$_es_name" "want non-zero exit, got 0"
  elif [ "$_es_got" -ne "$_es_want" ]; then
    _fail "$_es_name" "want exit $_es_want, got $_es_got"
  fi
}

_expect_log() {
  _el_name="$1"
  _el_pattern="$2"
  grep -q -- "$_el_pattern" "$WORK/log" || _fail "$_el_name" "log lacks: $_el_pattern"
}

_expect_no_log() {
  _enl_name="$1"
  _enl_pattern="$2"
  if grep -q -- "$_enl_pattern" "$WORK/log"; then
    _fail "$_enl_name" "log has: $_enl_pattern"
  fi
}

_expect_commits() {
  _ec_name="$1"
  _ec_want="$2"
  _ec_got=$(git -C "$WORK/repo" rev-list --count --all)
  [ "$_ec_got" -eq "$_ec_want" ] || _fail "$_ec_name" "want $_ec_want commits, got $_ec_got"
}

_case_not_on_main() {
  _make_fixture
  git -C "$WORK/repo" checkout -q -b other
  _expect_status "not on main" nonzero
  _expect_no_log "not on main" extract
  _expect_commits "not on main" 1
}

_case_dirty() {
  _make_fixture
  printf 'x\n' >"$WORK/repo/stray.txt"
  _expect_status "dirty tree" nonzero
  _expect_no_log "dirty tree" extract
}

_case_behind_origin() {
  _make_fixture
  git -C "$WORK/repo" commit -q --allow-empty -m ahead
  _expect_status "ahead of origin" nonzero
  _expect_no_log "ahead of origin" extract
}

_case_no_change() {
  _make_fixture
  EXTRACT_OUT="$OLD" _expect_status "no change" 0
  grep -q 'no change' "$WORK/out" || _fail "no change" "stdout lacks 'no change'"
  _expect_no_log "no change" 'pr create'
  _expect_commits "no change" 1
  [ "$(git -C "$WORK/repo" branch --show-current)" = main ] || _fail "no change" "left main"
}

_case_happy() {
  _make_fixture
  printf '{"local":1}\n' >"$WORK/repo/history.local.json"
  EXTRACT_OUT="$NEW" _expect_status "happy path" 0
  _expect_log "happy path" 'pr create --fill'
  _expect_log "happy path" 'pr merge --auto --squash'
  _hp_create=$(grep -n 'pr create' "$WORK/log" | cut -d: -f1)
  _hp_merge=$(grep -n 'pr merge' "$WORK/log" | cut -d: -f1)
  [ "$_hp_create" -lt "$_hp_merge" ] || _fail "happy path" "merge before create"
  _hp_branch="refresh/$(date +%Y-%m-%d)"
  git -C "$WORK/origin.git" rev-parse --verify -q "$_hp_branch" >/dev/null || _fail "happy path" "branch not pushed"
  _hp_files=$(git -C "$WORK/repo" show --name-only --format= "$_hp_branch")
  [ "$_hp_files" = "site/history.json" ] || _fail "happy path" "commit files: $_hp_files"
  _hp_author=$(git -C "$WORK/repo" log -1 --format=%ae "$_hp_branch")
  [ "$_hp_author" = tester@example.com ] || _fail "happy path" "author $_hp_author"
  [ "$(git -C "$WORK/repo" branch --show-current)" = main ] || _fail "happy path" "checkout not returned to main"
}

_case_branch_exists() {
  _make_fixture
  git -C "$WORK/repo" branch "refresh/$(date +%Y-%m-%d)"
  EXTRACT_OUT="$NEW" _expect_status "branch exists" 0
  git -C "$WORK/repo" rev-parse --verify -q "refresh/$(date +%Y-%m-%d)-2" >/dev/null || _fail "branch exists" "no -2 branch"
}

_case_gh_create_fails() {
  _make_fixture
  GH_FAIL="pr create" EXTRACT_OUT="$NEW" _expect_status "gh create fails" nonzero
  _expect_no_log "gh create fails" 'pr merge'
  grep -q 'refresh/' "$WORK/err" || _fail "gh create fails" "stderr lacks branch name"
}

_case_check_fails() {
  _make_fixture
  EXTRACT_OUT='{"cells":"bad"}' _expect_status "check fails" nonzero
  _expect_commits "check fails" 1
  _expect_no_log "check fails" 'pr create'
  git -C "$WORK/origin.git" rev-parse --verify -q "refresh/$(date +%Y-%m-%d)" >/dev/null 2>&1 && _fail "check fails" "branch pushed"
  [ -z "$(git -C "$WORK/repo" status --porcelain)" ] || _fail "check fails" "tree left dirty"
}

main() {
  WORK=$(mktemp -d "${TMPDIR:-/tmp}/refresh-test.XXXXXX")
  trap '_cleanup' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  mkdir -p "$WORK/repos" "$WORK/home"
  HOME="$WORK/home"
  export HOME
  GIT_CONFIG_NOSYSTEM=1
  export GIT_CONFIG_NOSYSTEM
  _make_stubs

  _case_not_on_main
  _case_dirty
  _case_behind_origin
  _case_no_change
  _case_happy
  _case_branch_exists
  _case_gh_create_fails
  _case_check_fails

  if [ "$FAILURES" -ne 0 ]; then
    printf '%s failure(s)\n' "$FAILURES" >&2
    exit 1
  fi
  printf 'ok   refresh\n'
}

main "$@"
