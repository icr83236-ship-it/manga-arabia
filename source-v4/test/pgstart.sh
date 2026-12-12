#!/bin/bash
# يشغّل قاعدة الاختبار المحلية إذا كانت متوقفة
if ! /usr/lib/postgresql/16/bin/pg_isready -q -p 5544 -h /tmp; then
  mkdir -p /var/lib/pgtest && chown postgres /var/lib/pgtest
  if [ ! -d /var/lib/pgtest/data ]; then su postgres -c "/usr/lib/postgresql/16/bin/initdb -D /var/lib/pgtest/data -E UTF8 --locale=C.UTF-8 -A trust >/dev/null 2>&1"; fi
  rm -f /var/lib/pgtest/data/postmaster.pid
  su postgres -c "/usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/pgtest/data -o '-p 5544 -k /tmp' -l /var/lib/pgtest/log start >/dev/null 2>&1"
  for i in 1 2 3 4 5 6 7 8; do /usr/lib/postgresql/16/bin/pg_isready -q -p 5544 -h /tmp && break; sleep 1; done
fi
