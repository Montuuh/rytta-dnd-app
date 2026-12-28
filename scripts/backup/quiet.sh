# The log of a public repository can be read by anybody. What a command says goes to a file, and of a
# failure only the first errors are shown, without the values they quote.
quiet() {
  local what=$1 log
  shift
  log=$(mktemp)
  if "$@" 2>"$log"; then
    echo "ok: $what"
    rm -f "$log"
    return 0
  fi
  echo "FAILED: $what"
  { grep -E '^(pg_dump|pg_restore|psql)[^ ]*: |ERROR:|FATAL:' "$log" || true; } |
    { grep -vE '^(DETAIL|CONTEXT|HINT|LINE)' || true; } | head -6 |
    sed -E "s/: \"[^\"]*\"\$/: (value)/; s/'[^']*'/(value)/g; s/=\([^)]*\)/=(value)/g" | cut -c1-260
  rm -f "$log"
  return 1
}
