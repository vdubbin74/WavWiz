#!/bin/bash
# Runs every Premium UI test against a local test server. Usage: run-all.sh [base] [cookiejar] [outdir]
B=$1; [ -z "$B" ] && B=http://localhost:47900
J=$2; [ -z "$J" ] && J=/workspace/programmer/wavwiz-premium-testdata/cj.txt
O=$3; [ -z "$O" ] && O=/tmp/pm-ui-run
PY=/workspace/pwvenv/bin/python3; cd "$(dirname "$0")"; mkdir -p "$O"
# firstsound5.py needs its own fresh empty server on :47990 - run it by hand
for t in *-ui.py search-typing.py maxvol-desktop.py maxvol-phone.py maxvol-admin-zone5.py speaker-menus.py hwmp54-ui.py art-lag.py phone-speaker.py phone-rotate.py np-art.py sheet-dismiss.py layout-sweep.py phone-unlock.py search-hang.py phone-queue.py search-big.py phone-layout.py home-header.py zone-order.py queue-persist.py login-input.py queue-reorder.py unlock-chip.py review2.py; do
  # search-big.py needs the big-library test server on :47920 (see seed-big-library.py); skipped when it is not running
  if [ "$t" = search-big.py ] && ! curl -s -o /dev/null --max-time 3 http://localhost:47920/; then echo "$t SKIPPED (no big-library server on :47920)"; continue; fi
  if [ "$t" = search-big.py ]; then B2=http://localhost:47920; else B2=$B; fi
  timeout 900 $PY "$t" "$B2" "$J" "$O/shots-$(basename $t .py)" > "$O/$(basename $t .py).log" 2>&1; rc=$?
  echo "$t rc=$rc | $(grep -E 'RESULT|passed|failed|PASS|FAIL' "$O/$(basename $t .py).log" | tail -1 | cut -c1-150)"
done
