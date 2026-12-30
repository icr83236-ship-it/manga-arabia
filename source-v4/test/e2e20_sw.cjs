// عامل الخدمة: فتح فوري من الجهاز، حفظ الصور، العمل بلا إنترنت، ووصول التحديثات
const L = require('./lib.cjs'), fs = require('fs'), { execSync } = require('child_process');
const ROOT = __dirname + '/..';
const build = () => execSync(`node build.cjs --url http://127.0.0.1:54321 --key "$(cat test/.anon)" --out dist/index.html`, { cwd: ROOT, shell: '/bin/bash' });
const ctl = p => p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
const cacheKeys = (p, name) => p.evaluate(async n => (await (await caches.open(n)).keys()).map(r => r.url), name);

(async () => {
  const c = await L.ctx('phone', { serviceWorkers: 'allow' }); const p = await L.page(c, 'sw');
  await p.goto(L.APP); await L.ready(p); await ctl(p);
  L.ok(true, 'عامل الخدمة تثبّت وتحكّم بالصفحة');
  const nav = await p.reload(); await L.ready(p);
  L.ok(nav.fromServiceWorker(), 'الفتح الثاني من ذاكرة الجهاز');
  await p.waitForSelector('.ugrid .ucard, .ugrid a', { timeout: 8000 });
  await p.waitForTimeout(1200);
  let keys = await cacheKeys(p, 'mw-img');
  L.ok(keys.some(k => k.includes('/public/covers/')), 'الأغلفة محفوظة (' + keys.length + ')');

  // قراءة فصل: صفحاته تُحفظ بدون رمز التوقيع
  const ch = await L.sql(`select c.id from chapters c join mangas m on m.id=c.manga_id join chapter_pages g on g.chapter_id=c.id where c.status='published' and m.status='approved' and m.age_rating=0 limit 1`);
  const id = ch.out.trim().split('\n')[0];
  await p.goto(L.APP + '#/read/' + id); await p.waitForSelector('.rd-v .pg img[src]', { timeout: 8000 });
  await p.waitForFunction(() => { const i = document.querySelector('.rd-v .pg img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 });
  await p.waitForTimeout(600);
  keys = await cacheKeys(p, 'mw-img');
  const pages = keys.filter(k => k.includes('/pages/'));
  L.ok(pages.length > 0 && pages.every(k => !k.includes('token')), 'صفحات الفصل محفوظة بدون الرمز (' + pages.length + ')');

  // بلا إنترنت: الرئيسية تفتح من المحفوظ
  await p.goto(L.APP); await L.ready(p); await p.waitForTimeout(800);
  await c.setOffline(true);
  await p.reload(); await L.ready(p);
  const t = await p.locator('#view').innerText();
  L.ok(/آخر التحديثات/.test(t) && await p.locator('.ugrid a').count() > 0, 'الرئيسية تعمل بلا إنترنت');
  const img = await p.evaluate(() => [...document.querySelectorAll('.ugrid img')].filter(i => i.complete && i.naturalWidth > 0).length);
  L.ok(img > 0, 'الأغلفة تظهر بلا إنترنت (' + img + ')');
  await c.setOffline(false);

  // تغيير الإعدادات على الخادم يصل رغم الفتح من المحفوظ
  L.ok(!!(await p.evaluate(() => (JSON.parse(localStorage.getItem('mw_boot1') || '{}').site || {}).name)), 'إعدادات الإقلاع محفوظة');
  await L.sql(`insert into site_settings(key,value) values('site_name', to_jsonb('اسم مجرب'::text)) on conflict(key) do update set value=excluded.value`);
  await p.reload(); await L.ready(p);
  await p.waitForFunction(() => document.querySelector('#top .logo').textContent.includes('اسم مجرب'), null, { timeout: 8000 });
  L.ok(true, 'الاسم الجديد وصل بعد الفتح من المحفوظ');
  await L.sql(`update site_settings set value=to_jsonb('عالم المانجا'::text) where key='site_name'`);

  // نشر نسخة جديدة: تصل وحدها بفتح واحد
  const before = await p.evaluate(() => window.MW_BUILD);
  const css = ROOT + '/src/brands.css', orig = fs.readFileSync(css, 'utf8');
  try {
    fs.writeFileSync(css, orig + '\n.mw-test-marker{color:red}\n'); build();
    await p.reload();
    await p.waitForFunction(b => window.MW_BUILD && window.MW_BUILD !== b && window.__mwBooted, before, { timeout: 20000 });
    L.ok(true, 'التحديث الجديد تفعّل وحده');
    const shells = await p.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('mw-shell-')));
    L.ok(shells.length === 1, 'النسخة القديمة انحذفت (' + shells.join(',') + ')');
  } finally { fs.writeFileSync(css, orig); build(); }

  // ملفات الموقع الأخرى لا يعترضها العامل
  const other = await p.goto(L.APP + 'sw.js'); L.ok(!other.fromServiceWorker(), 'الملفات الأخرى من الشبكة');
  L.summary(); await L.close();
})().catch(async e => { console.error(e); await L.crashShots(); process.exit(1); });
