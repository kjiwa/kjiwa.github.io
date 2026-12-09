# Input: pentimento list --format json. Output: [created, modified, status, parentIndex] sorted by created.
# Times are epoch seconds in the operator's zone at that instant. Plans have a date or an ISO timestamp.

def status_index: . as $s | ["not-started", "partial", "complete", "superseded", "unknown"] | index($s) // 4;
def local_seconds:
  (if test("T") then . else . + "T00:00:00Z" end) | fromdateiso8601 | localtime | mktime;

map({
  id,
  parent,
  status: (.status | status_index),
  created: ((.started // .created) | local_seconds),
  modified: (.modified | local_seconds)
})
| sort_by([.created, .id])
| . as $plans
| ($plans | map(.id)) as $ids
| $plans
| map([
    .created,
    ([.modified, .created] | max),
    .status,
    (.parent as $p | if $p == null then -1 else ($ids | index($p)) // -1 end)
  ])
