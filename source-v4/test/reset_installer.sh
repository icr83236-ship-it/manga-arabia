#!/bin/bash
# يبني قاعدة الاختبار بأمر المثبّت الواحد (مع http وهمي يقرأ من /tmp/sqlsrv) ثم يعيد التشغيل لاختبار التكرار
P="psql -h /tmp -p 5544 -U postgres -X -q -v ON_ERROR_STOP=1"
cp /home/claude/mw/v4/sql/*.sql /tmp/sqlsrv/ && chmod -R a+rX /tmp/sqlsrv
$P -d postgres -c "drop database if exists mwtest" -c "create database mwtest" || exit 1
$P -d mwtest -f /home/claude/mw/v4/test/shim.sql || exit 1
$P -d mwtest <<'SQL' || exit 1
create type extensions.http_response as (status int, content_type text, headers text[], content text);
create function extensions.http_get(u text) returns extensions.http_response language plpgsql as $f$
begin return (200, 'text/plain', null, pg_read_file('/tmp/sqlsrv/' || regexp_replace(u, '^.*/', '')))::extensions.http_response; end $f$;
create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as 'select true';
SQL
sed -e "s|__BASE__|https://example.test/sql/|" -e '/create extension if not exists http/d' /home/claude/mw/v4/tools/installer.sql > /tmp/installer_test.sql
echo "== أول تشغيل"; $P -d mwtest -f /tmp/installer_test.sql 2>&1 | tail -3 || exit 1
echo "== تشغيل ثانٍ (إعادة التثبيت فوق الأول)"; $P -d mwtest -f /tmp/installer_test.sql 2>&1 | tail -5
echo OK
