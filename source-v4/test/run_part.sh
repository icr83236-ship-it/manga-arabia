#!/bin/bash
# تشغيل مجموعات محددة وإلحاق نتيجتها بالملخّص: bash test/run_part.sh e2e7 e2e8 ...
cd /home/claude/mw/v4
L=test/logs; S=$L/summary.txt
for name in "$@"; do
  script=${name%_ttl}; script=${script%_confirm}
  timeout 300 node test/$script.cjs > $L/$name.log 2>&1; rc=$?
  echo "$name rc=$rc | $(grep -E '[0-9]+ (passed|نجح)|passed|failed|FAIL' $L/$name.log | tail -1)" >> $S
  echo "$(tail -1 $S)"
done
