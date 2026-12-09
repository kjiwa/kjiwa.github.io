# Input: raw rows "n time log2 byte" (n is discovery number of the repo). Arg $plans: output of plans.jq.
# Repo index is ordered by each repo's first own commit.

split("\n")
| map(select(. != "") | split(" ") | map(tonumber))
| (group_by(.[0]) | map({n: .[0][0], first: (map(.[1]) | min)}) | sort_by([.first, .n]) | map(.n)) as $order
| {
    unit: 1,
    commits: (map([.[1], (.[0] as $n | $order | index($n)), .[2], .[3]]) | sort),
    plans: $plans
  }
