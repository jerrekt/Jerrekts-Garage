#!/usr/bin/env bash
# All checks: the bot's pytest, then the page smoke test against the local preview,
# signed out and signed in. Stops only the server it started. Non-zero on any failure.
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fail=0
SRV_PID=""
LOG="$(mktemp)"
stop() { if [ -n "$SRV_PID" ]; then kill "$SRV_PID" 2>/dev/null; wait "$SRV_PID" 2>/dev/null; SRV_PID=""; fi; }
trap 'stop; rm -f "$LOG"' EXIT

echo "== bot tests =="
(cd "$ROOT/bot" && python3 -m pytest -q tests) || fail=1

smoke() { # $1 = label, $2 = extra server flag (may be empty)
  echo "== smoke: $1 =="
  : > "$LOG"
  python3 "$ROOT/tools/preview_server.py" --port 0 --quiet $2 > "$LOG" 2>&1 &
  SRV_PID=$!
  local url="" i
  for i in $(seq 1 50); do
    url="$(grep -om1 'http://127\.0\.0\.1:[0-9]*/' "$LOG" 2>/dev/null)" && [ -n "$url" ] && break
    kill -0 "$SRV_PID" 2>/dev/null || break
    sleep 0.1
  done
  if [ -z "$url" ]; then echo "preview server did not start:"; cat "$LOG"; fail=1; stop; return; fi
  node "$ROOT/tools/smoke.js" --url "$url" || fail=1
  stop
}
smoke "signed out" ""
smoke "signed in" "--signed-in"

if [ "$fail" -ne 0 ]; then echo "CHECKS FAILED"; exit 1; fi
echo "ALL CHECKS PASSED"
