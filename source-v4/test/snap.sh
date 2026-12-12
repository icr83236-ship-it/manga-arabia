#!/bin/bash
# لقطات لحالة الاختبار (قاعدة + ملفات) كي نعيد تشغيل مرحلة واحدة دون إعادة كل ما قبلها.
# الاستعمال: bash test/snap.sh save 4   |   bash test/snap.sh restore 4
cd /home/claude/mw/v4
P="psql -h /tmp -p 5544 -U postgres -X -q -d postgres"
ACT=$1; N=$2; [ -z "$N" ] && { echo usage; exit 1; }
bash test/pgstart.sh
pkill -f shimserver.cjs; sleep 0.5
KILL="select pg_terminate_backend(pid) from pg_stat_activity where datname in ('mwtest','mwsnap$N') and pid<>pg_backend_pid()"
$P -c "$KILL" >/dev/null
if [ "$ACT" = save ]; then
  $P -c "drop database if exists mwsnap$N" -c "create database mwsnap$N template mwtest" || exit 1
  rm -rf /tmp/mwstorage.snap$N; [ -d /tmp/mwstorage ] && cp -a /tmp/mwstorage /tmp/mwstorage.snap$N
  cp test/codes.json test/codes.snap$N.json 2>/dev/null; echo saved $N
else
  $P -c "drop database if exists mwtest" -c "create database mwtest template mwsnap$N" || exit 1
  rm -rf /tmp/mwstorage; [ -d /tmp/mwstorage.snap$N ] && cp -a /tmp/mwstorage.snap$N /tmp/mwstorage
  [ -f test/codes.snap$N.json ] && cp test/codes.snap$N.json test/codes.json; echo restored $N
fi
DIST=/home/claude/mw/v4/dist setsid nohup node test/shimserver.cjs > /tmp/shim.log 2>&1 < /dev/null &
for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; curl -s -m 2 -o /dev/null http://127.0.0.1:8099/ 2>/dev/null && break; done
