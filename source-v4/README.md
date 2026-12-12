# عالم المانجا v4 — المصدر
- `src/` الواجهة (تُبنى إلى ملف واحد بـ `node build.cjs --url <رابط Supabase> --key <المفتاح العام> --out ../index.html`)
- `sql/` و`schema.sql` قاعدة البيانات (Supabase)
- `tools/make_setup.cjs` يولّد صفحة التجهيز `setup.html`
- `test/` الاختبارات (SQL + متصفح)
لا تضع مفتاح service_role / secret في أي مكان هنا أبداً.
