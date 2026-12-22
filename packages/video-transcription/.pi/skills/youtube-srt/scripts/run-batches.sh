#!/bin/bash
# Run model-extraction batches as headless pi workers (see youtube-srt skill, Stage 2).
# Usage: [MODEL=provider/id] run-batches.sh CHANNEL_DIR PARALLEL BATCH_ID...
# Skips a batch whose <id>.jsonl already exists. Logs: extract/logs/<id>.log
set -u
DIR="$1"; PAR="$2"; shift 2
MODEL="${MODEL:-opencode-go/deepseek-v4.1-flash}"
mkdir -p "$DIR/extract/logs"

run_one() {
  id="$1"; dir="$2"; model="$3"
  [ -s "$dir/extract/$id.jsonl" ] && { echo "skip $id"; return; }
  cd "$dir" || return
  log="extract/logs/$id.log"
  PI_DASHBOARD_HIDDEN=1 timeout 1500 pi --model "$model" -p \
    "Working dir: $dir. Read extract/PROMPT.md and follow it exactly. Batch file extract/batch-$id; write extract/$id.jsonl." \
    > "$log" 2>&1 < /dev/null &
  pid=$!
  # pi print mode may not exit after the final reply: poll for it, then kill.
  while kill -0 "$pid" 2>/dev/null; do
    if grep -q "records from" "$log" 2>/dev/null; then sleep 3; kill -TERM "$pid" 2>/dev/null; sleep 2; kill -KILL "$pid" 2>/dev/null; break; fi
    sleep 10
  done
  wait "$pid" 2>/dev/null
  if [ -s "extract/$id.jsonl" ]; then echo "done $id $(wc -l < extract/$id.jsonl) records"; else echo "FAIL $id"; fi
}
export -f run_one

printf '%s\n' "$@" | xargs -P "$PAR" -I{} bash -c 'run_one "$1" "$2" "$3"' _ {} "$DIR" "$MODEL"
echo "ALL DONE"
