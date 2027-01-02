#!/bin/bash
# كل الاختبارات بالترتيب (لا تُشغَّل دفعتان معاً). السجلات في test/logs ، والملخّص في test/logs/summary.txt
cd /home/claude/mw/v4
L=test/logs; rm -rf $L; mkdir -p $L; S=$L/summary.txt
run() { local name=$1; shift; timeout 600 "$@" > $L/$name.log 2>&1; local rc=$?; echo "$name rc=$rc | $(grep -E '[0-9]+ (passed|نجح)|passed|failed|FAIL' $L/$name.log | tail -1)" >> $S; }
bash test/pgstart.sh >/dev/null 2>&1
bash test/reset.sh > $L/reset.log 2>&1 && run sql node test/test_sql.cjs
run unit44 node test/unit_v44.cjs
run edge node test/test_edge.cjs
run edge_signup node test/test_edge_signup.cjs
bash test/up.sh reset >/dev/null 2>&1
run static node test/static.cjs
for i in 1 2 3 4 5 6 7 8 10 11 12 13 15 16 17 18 19; do run e2e$i node test/e2e$i.cjs; done
JWT_TTL=30 bash test/up.sh reset >/dev/null 2>&1
run e2e1_ttl node test/e2e1.cjs
run e2e9 node test/e2e9.cjs
AUTOCONFIRM=0 bash test/up.sh reset >/dev/null 2>&1
run e2e1_confirm node test/e2e1.cjs
run e2e14 node test/e2e14.cjs
bash test/up.sh reset >/dev/null 2>&1
timeout 300 node test/seed.cjs > $L/seed.log 2>&1
for i in 20 22; do run e2e$i node $(ls test/e2e${i}_*.cjs); done
run e2e21 node test/e2e21_rights.cjs
run e2e25 node test/e2e25_pdf.cjs
run e2e23 node test/e2e23.cjs
bash test/up.sh reset >/dev/null 2>&1
run e2e24 node test/e2e24_lock.cjs
bash test/up.sh reset >/dev/null 2>&1
run e2e26 node test/e2e26_face.cjs
bash test/up.sh reset >/dev/null 2>&1
mkdir -p dist/source-v4/sql && cp sql/*.sql dist/source-v4/sql/ && node tools/make_setup.cjs > $L/make_setup.log 2>&1; node test/make_setup_test.cjs >> $L/make_setup.log 2>&1
run e2e_setup node test/e2e_setup.cjs
echo DONE >> $S
