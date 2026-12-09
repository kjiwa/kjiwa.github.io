# Input: git log --format='%H %ad' --date=raw --shortstat
# Output per commit: repo, local-time epoch seconds, floor(log2(lines changed)), first byte of the keyed hash of the SHA.
# Variables: repo (index), salt (hex).
# Local time is the commit's own UTC offset applied to its epoch.

BEGIN {
  if (salt !~ /^[0-9a-f]+$/) {
    print "commits.awk: salt must be hex" > "/dev/stderr"
    exit 1
  }
}

function hexval(c) {
  return index("0123456789abcdef", c) - 1
}

function keyed_byte(sha,    cmd, out) {
  cmd = "printf '%s:%s' '" salt "' '" sha "' | git hash-object --stdin"
  if ((cmd | getline out) <= 0 || length(out) != 40 || out !~ /^[0-9a-f]+$/) {
    print "commits.awk: git hash-object failed" > "/dev/stderr"
    exit 1
  }
  close(cmd)
  return hexval(substr(out, 1, 1)) * 16 + hexval(substr(out, 2, 1))
}

function floorlog2(n,    b) {
  b = 0
  while (n >= 2) {
    n = int(n / 2)
    b++
  }
  return b
}

function offset_seconds(z,    sign, s) {
  sign = substr(z, 1, 1) == "-" ? -1 : 1
  s = substr(z, 2, 2) * 3600 + substr(z, 4, 2) * 60
  return sign * s
}

function flush() {
  if (hash != "") {
    print repo, time, floorlog2(lines), byte
  }
  hash = ""
}

length($1) == 40 && NF == 3 && $1 ~ /^[0-9a-f]+$/ {
  flush()
  if ($1 in seen) {
    next
  }
  seen[$1] = 1
  hash = $1
  time = $2 + offset_seconds($3)
  byte = keyed_byte($1)
  lines = 0
  next
}

/ changed/ && hash != "" {
  for (i = 1; i <= NF; i++) {
    if ($i ~ /^insertion/ || $i ~ /^deletion/) {
      lines += $(i - 1)
    }
  }
}

END {
  flush()
}
