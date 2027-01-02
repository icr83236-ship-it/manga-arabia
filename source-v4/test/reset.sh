#!/bin/bash
# يعيد بناء قاعدة الاختبار من الصفر: shim + كل ملفات sql بالترتيب
P="psql -h /tmp -p 5544 -U postgres -X -q -v ON_ERROR_STOP=1"
$P -d postgres -c "drop database if exists mwtest" -c "create database mwtest" || exit 1
# الأدوار عامة على مستوى العنقود، نحذفها إن وجدت
for r in anon authenticated service_role; do psql -h /tmp -p 5544 -U postgres -X -q -d postgres -c "drop role if exists $r" 2>/dev/null; done
$P -d mwtest -f /home/claude/mw/v4/test/shim.sql || exit 1
for f in /home/claude/mw/v4/sql/[0-9]*.sql; do
  echo "== $f"; $P -d mwtest -f "$f" || exit 1
done
# الاختبارات القديمة تنشئ أعمالها بلا ترخيص؛ نجعل الافتراضي «عملي الخاص» هنا فقط (e2e21 يعيده للقيمة الحقيقية)
$P -d mwtest -c "alter table public.mangas alter column rights set default 'own'" || exit 1
# جوائز الحساب الجديد عشوائية؛ تُطفأ في الاختبارات حتى تبقى النتائج ثابتة (e2e23 يشغّلها)
$P -d mwtest -c "update public.site_settings set value='false' where key='gift_on'" || exit 1
echo OK
