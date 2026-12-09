#!/bin/sh
set -eu

TESTS_DIR=$(cd "$(dirname "$0")" && pwd)
readonly TESTS_DIR
readonly EXTRACT="$TESTS_DIR/../scripts/extract.sh"
readonly CHECK="$TESTS_DIR/../scripts/check.sh"
readonly OWN='owner@example.com'
readonly OTHER='someone@example.com'
readonly ROOT_TIME=1704110400
readonly SALT='00112233445566778899aabbccddeeff'
readonly OTHER_SALT='ffeeddccbbaa99887766554433221100'

FAILURES=0
WORK=""

_cleanup() {
  [ -z "$WORK" ] || rm -rf "$WORK"
}

_assert() {
  _assert_name="$1"
  shift
  if "$@" >/dev/null 2>&1; then
    printf 'ok   %s\n' "$_assert_name"
  else
    printf 'FAIL %s\n' "$_assert_name" >&2
    FAILURES=$((FAILURES + 1))
  fi
}

_jq_true() {
  _jq_true_file="$1"
  _jq_true_filter="$2"
  jq -e "$_jq_true_filter" "$_jq_true_file"
}

# _commit <repo> <email> <epoch> <offset> <lines> <message>
_commit() {
  _commit_n=0
  : >"$1/f-$6.new"
  while [ "$_commit_n" -lt "$5" ]; do
    printf 'line %s %s\n' "$_commit_n" "$3" >>"$1/f-$6.new"
    _commit_n=$((_commit_n + 1))
  done
  cat "$1/f-$6.new" >>"$1/f-$6.txt"
  rm -f "$1/f-$6.new"
  git -C "$1" add "f-$6.txt"
  GIT_AUTHOR_DATE="$3 $4" GIT_COMMITTER_DATE="$3 $4" \
    git -C "$1" -c user.name=t -c user.email="$2" commit -q -m "$6"
}

_make_repo() {
  mkdir -p "$1"
  git -C "$1" init -q -b main
}

_build_fixture() {
  _bf_root="$WORK/repos"
  _make_repo "$_bf_root/own/b"
  _commit "$_bf_root/own/b" "$OWN" $((ROOT_TIME - 86400)) +0000 2 b1
  _commit "$_bf_root/own/b" "$OWN" $((ROOT_TIME + 86400 * 5)) +0000 1 b2

  _make_repo "$_bf_root/own/a"
  _commit "$_bf_root/own/a" "$OWN" "$ROOT_TIME" +0000 8 a1
  _commit "$_bf_root/own/a" "$OTHER" $((ROOT_TIME + 10)) +0000 3 other
  git -C "$_bf_root/own/a" checkout -q -b side
  _commit "$_bf_root/own/a" "$OWN" $((ROOT_TIME + 86400)) +0000 4 side1
  git -C "$_bf_root/own/a" checkout -q main
  _commit "$_bf_root/own/a" "$OWN" $((ROOT_TIME + 86400 * 2)) -0800 1 a2
  GIT_AUTHOR_DATE="$((ROOT_TIME + 86400 * 3)) +0000" GIT_COMMITTER_DATE="$((ROOT_TIME + 86400 * 3)) +0000" \
    git -C "$_bf_root/own/a" -c user.name=t -c user.email="$OWN" merge -q --no-ff side -m merge

  _make_repo "$_bf_root/own/empty"

  mkdir -p "$WORK/out/site"
  git -C "$WORK/out" init -q -b main
  git -C "$WORK/out" config --add field.author "$OWN"
  git -C "$WORK/out" config field.salt "$SALT"
}

# _keyed_byte <salt> <sha>: first byte of the salted hash, decimal
_keyed_byte() {
  _kb_hex=$(printf '%s:%s' "$1" "$2" | git hash-object --stdin)
  printf '%s\n' "$((0x$(printf '%s' "$_kb_hex" | cut -c1-2)))"
}

_no_output_files() {
  [ ! -e "$WORK/out/history.local.json" ] && [ ! -e "$WORK/out/site/history.json" ]
}

_stderr_has() {
  PATH="$WORK/bin:$PATH" sh "$EXTRACT" "$WORK/repos" "$WORK/out" 2>"$WORK/err.txt" >/dev/null || true
  grep -F -q "$1" "$WORK/err.txt"
}

_fails() {
  ! "$@" >/dev/null 2>&1
}

_stub_pentimento() {
  mkdir -p "$WORK/bin"
  cat >"$WORK/bin/pentimento" <<'STUB'
#!/bin/sh
cat <<'JSON'
[
 {"id":"p1","status":"complete","parent":null,"created":"2024-01-01","started":"2024-01-01T10:00:00Z","modified":"2024-01-03T10:00:00Z"},
 {"id":"p2","status":"partial","parent":"p1","created":"2024-01-02","started":"2024-01-02T10:00:00Z","modified":"2024-01-02T11:00:00Z"},
 {"id":"p3","status":"unknown","parent":"gone","created":"2024-01-01","started":"2024-01-01T09:00:00Z","modified":"2024-01-01T09:30:00Z"}
]
JSON
STUB
  chmod +x "$WORK/bin/pentimento"
}

_awk_run() (
  cd "$WORK"
  _ar_path="${2:+$2:}$PATH"
  printf '%s 1704110400 +0000\n\n 1 file changed, 3 insertions(+)\n' 0123456789012345678901234567890123456789 |
    env PATH="$_ar_path" awk -v repo=0 -v salt="$1" -f "$TESTS_DIR/../scripts/commits.awk"
)

_awk_byte_valid() {
  _abv_out=$(_awk_run "$SALT") || return 1
  # shellcheck disable=SC2086
  set -- $_abv_out
  [ "$#" -eq 4 ] && [ "$4" -ge 0 ] && [ "$4" -le 255 ]
}

main() {
  WORK=$(mktemp -d "${TMPDIR:-/tmp}/extract-test.XXXXXX")
  trap '_cleanup' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  _build_fixture
  _stub_pentimento
  PATH="$WORK/bin:$PATH" TZ=UTC sh "$EXTRACT" "$WORK/repos" "$WORK/out"

  _local="$WORK/out/history.local.json"
  _site="$WORK/out/site/history.json"
  _assert "local unit is seconds" _jq_true "$_local" '.unit == 1'
  _assert "five own non-merge commits" _jq_true "$_local" '.commits | length == 5'
  _assert "repo b is index 0 (earlier first commit)" _jq_true "$_local" \
    '[.commits[] | select(.[0] < 1704110400)] | all(.[1] == 0)'
  _assert "repo a is index 1" _jq_true "$_local" '[.commits[] | .[1]] | unique == [0, 1]'
  _assert "commit offset applied" _jq_true "$_local" \
    '.commits | any(.[0] == 1704110400 + 172800 - 28800)'
  _assert "log2 of 8 lines is 3" _jq_true "$_local" '.commits | any(.[0] == 1704110400 and .[2] == 3)'
  _assert "log2 of 1 line is 0" _jq_true "$_local" '.commits | any(.[2] == 0)'
  _assert "hash byte in range" _jq_true "$_local" '.commits | all(.[3] >= 0 and .[3] <= 255)'
  _assert "commits sorted by time" _jq_true "$_local" '[.commits[][0]] == ([.commits[][0]] | sort)'
  _assert "three plans" _jq_true "$_local" '.plans | length == 3'
  _assert "plans ordered by created, status mapped" _jq_true "$_local" \
    '[.plans[][2]] == [4, 2, 1]'
  _assert "parent index, unknown parent is -1" _jq_true "$_local" '[.plans[][3]] == [-1, -1, 1]'
  _a1_sha=$(git -C "$WORK/repos/own/a" log --format=%H --grep='^a1$')
  _assert "byte is the first byte of the salted hash" _jq_true "$_local" \
    ".commits | any(.[0] == $ROOT_TIME and .[3] == $(_keyed_byte "$SALT" "$_a1_sha"))"
  _assert "site has only the cells key" _jq_true "$_site" 'keys == ["cells"]'
  _assert "site has one cell per commit" _jq_true "$_site" '.cells | length == 5'
  _assert "site cells are byte,open pairs" _jq_true "$_site" \
    '.cells | all(length == 2 and .[0] >= 0 and .[0] <= 255 and (.[1] == 0 or .[1] == 1))'
  _assert "site bytes follow local commit order" _jq_true "$_site" \
    "[.cells[][0]] == $(jq -c '[.commits[][3]]' "$_local")"
  _assert "site passes check.sh" sh "$CHECK" "$_site"
  _assert "local fails check.sh" test "$(sh "$CHECK" "$_local" >/dev/null 2>&1 && echo ok || echo bad)" = bad
  _assert "missing root fails" test "$(sh "$EXTRACT" "$WORK/nope" "$WORK/out" >/dev/null 2>&1 && echo ok || echo bad)" = bad

  cp "$_local" "$WORK/first.local.json"
  git -C "$WORK/out" config field.salt "$OTHER_SALT"
  PATH="$WORK/bin:$PATH" TZ=UTC sh "$EXTRACT" "$WORK/repos" "$WORK/out" >/dev/null
  _assert "different salt gives different bytes" _jq_true "$_local" \
    "[.commits[][3]] != $(jq -c '[.commits[][3]]' "$WORK/first.local.json")"
  git -C "$WORK/out" config field.salt "$SALT"
  PATH="$WORK/bin:$PATH" TZ=UTC sh "$EXTRACT" "$WORK/repos" "$WORK/out" >/dev/null
  _assert "same salt gives same bytes" cmp "$_local" "$WORK/first.local.json"

  mkdir "$WORK/failbin"
  printf '#!/bin/sh\nexit 1\n' >"$WORK/failbin/git"
  chmod +x "$WORK/failbin/git"
  _assert "keyed byte works outside any repository" _awk_byte_valid
  _assert "keyed byte fails when git hash-object fails" _fails _awk_run "$SALT" "$WORK/failbin"
  _assert "keyed byte rejects a non-hex salt" _fails _awk_run "x'; echo bad; '"

  rm -f "$_local" "$_site"
  git -C "$WORK/out" config --unset field.salt
  _assert "missing salt fails" _fails env PATH="$WORK/bin:$PATH" sh "$EXTRACT" "$WORK/repos" "$WORK/out"
  _assert "missing salt writes no file" _no_output_files
  # shellcheck disable=SC2016
  _assert "missing salt names the fix" _stderr_has 'git config field.salt "$(openssl rand -hex 16)"'
  git -C "$WORK/out" config field.salt abc123
  _assert "short salt fails" _fails env PATH="$WORK/bin:$PATH" sh "$EXTRACT" "$WORK/repos" "$WORK/out"
  _assert "short salt writes no file" _no_output_files
  git -C "$WORK/out" config field.salt "zz${SALT}"
  _assert "non-hex salt fails" _fails env PATH="$WORK/bin:$PATH" sh "$EXTRACT" "$WORK/repos" "$WORK/out"
  git -C "$WORK/out" config field.salt "$SALT"

  git -C "$WORK/out" config --unset-all field.author
  _assert "no author config fails" test "$(sh "$EXTRACT" "$WORK/repos" "$WORK/out" >/dev/null 2>&1 && echo ok || echo bad)" = bad

  [ "$FAILURES" -eq 0 ] || exit 1
}

main "$@"
