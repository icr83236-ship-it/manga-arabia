#!/bin/bash
# ترقية فوق بيانات v4.2 الحقيقية: قاعدة 4.2 + بيانات من الواجهة القديمة، ثم المثبّت 4.4، ثم مقارنة البيانات
cd /home/claude/mw/v4
P="psql -h /tmp -p 5544 -U postgres -X -q -v ON_ERROR_STOP=1"
bash test/pgstart.sh >/dev/null 2>&1
$P -d postgres -c "drop database if exists mwtest" -c "create database mwtest" || exit 1
for r in anon authenticated service_role; do psql -h /tmp -p 5544 -U postgres -X -q -d postgres -c "drop role if exists $r" 2>/dev/null; done
$P -d mwtest -f test/shim.sql || exit 1
for f in /tmp/v42sql/[0-9]*.sql; do $P -d mwtest -f "$f" >/dev/null || exit 1; done
echo "== قاعدة 4.2 جاهزة"
pkill -f shimserver.cjs; sleep 0.5
DIST=/home/claude/mw/v4/dist setsid nohup node test/shimserver.cjs > /tmp/shim.log 2>&1 < /dev/null &
sleep 2
node /tmp/v42app/build.cjs --url http://127.0.0.1:54321 --key "$(cat test/.anon)" --out /home/claude/mw/v4/dist/index.html >/dev/null || exit 1
for t in e2e1 e2e2 e2e3 e2e4; do timeout 300 node test/$t.cjs > /tmp/up_$t.log 2>&1; echo "$t على 4.2: $(grep -E 'passed' /tmp/up_$t.log | tail -1)"; done
snap() {
  $P -d mwtest -At <<'SQL'
select 'users', count(*), md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) from auth.users t;
select 'objects', count(*), md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), '')) from storage.objects t;
select format('select %L, count(*), md5(coalesce(string_agg(md5((to_jsonb(t) - array[''age_rating'',''age_band'',''age_method'',''age_set_at''])::text), '''' order by md5((to_jsonb(t) - array[''age_rating'',''age_band'',''age_method'',''age_set_at''])::text)), '''')) from public.%I t %s;',
  tablename, tablename, case when tablename = 'site_settings' then 'where key in (select key from public._keys_before)' else '' end)
from pg_tables where schemaname = 'public' and tablename <> '_keys_before' order by tablename \gexec
SQL
}
$P -d mwtest -c "create table public._keys_before as select key from public.site_settings"
snap > /tmp/snap_before.txt
cp sql/*.sql /tmp/sqlsrv/ && chmod -R a+rX /tmp/sqlsrv
$P -d mwtest <<'SQL' || exit 1
create type extensions.http_response as (status int, content_type text, headers text[], content text);
create function extensions.http_get(u text) returns extensions.http_response language plpgsql as $f$
begin return (200, 'text/plain', null, pg_read_file('/tmp/sqlsrv/' || regexp_replace(u, '^.*/', '')))::extensions.http_response; end $f$;
create function extensions.http_set_curlopt(a text, b text) returns boolean language sql as 'select true';
SQL
sed -e "s|__BASE__|https://example.test/sql/|" -e '/create extension if not exists http/d' tools/installer.sql > /tmp/installer_test.sql
echo "== تحديث 4.4"; $P -d mwtest -f /tmp/installer_test.sql > /tmp/up_install.log 2>&1 || { tail -5 /tmp/up_install.log; exit 1; }
snap > /tmp/snap_after.txt
if diff /tmp/snap_before.txt /tmp/snap_after.txt; then echo "البيانات مطابقة تماماً ($(wc -l < /tmp/snap_after.txt) جدول)"; else echo "FAIL: البيانات تغيّرت"; fi
echo "== تشغيل ثانٍ"; $P -d mwtest -f /tmp/installer_test.sql > /tmp/up_install2.log 2>&1 && echo ok || tail -5 /tmp/up_install2.log
snap > /tmp/snap_after2.txt; diff /tmp/snap_after.txt /tmp/snap_after2.txt && echo "ثابتة"
$P -d mwtest -At -c "select 'mangas', count(*), max(age_rating) from public.mangas" -c "select 'anon_fns', count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute')" -c "select 'quick_anon', has_function_privilege('anon','public.owner_quick_start(jsonb)','execute'), has_function_privilege('authenticated','public.owner_quick_start(jsonb)','execute')"
# الواجهة الجديدة على البيانات المرقّاة
node build.cjs --url http://127.0.0.1:54321 --key "$(cat test/.anon)" --out dist/index.html >/dev/null && timeout 200 node test/e2e_upgrade44.cjs 2>&1 | grep -E "✗|passed|CRASH|errors"
