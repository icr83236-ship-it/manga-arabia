#!/bin/bash
# يشغّل بيئة الاختبار كاملة: postgres + (اختياري إعادة بناء القاعدة) + خادم shim + بناء الواجهة
# الاستعمال: bash test/up.sh [reset] ; متغيرات: JWT_TTL  AUTOCONFIRM
cd /home/claude/mw/v4
rm -f /tmp/fakegem.json /tmp/fakegem.calls /tmp/nofn
bash test/pgstart.sh
if [ "$1" = "reset" ]; then bash test/reset.sh > /tmp/reset.log 2>&1 || { tail -5 /tmp/reset.log; exit 1; }; fi
pkill -f shimserver.cjs; sleep 0.5
DIST=/home/claude/mw/v4/dist setsid nohup node test/shimserver.cjs > /tmp/shim.log 2>&1 < /dev/null &
for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; [ -s test/.anon ] && curl -s -m 2 -o /dev/null http://127.0.0.1:8099/ 2>/dev/null && break; done
KEYFILE=test/.anon; [ -n "$PUBLISHABLE" ] && KEYFILE=test/.pub
node build.cjs --url http://127.0.0.1:54321 --key "$(cat $KEYFILE)" --out dist/index.html
