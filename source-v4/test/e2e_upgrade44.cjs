// بعد الترقية من 4.2: الأعضاء القدامى يدخلون، والأعمال القديمة تفتح، والميزات الجديدة موجودة
const L = require('./lib.cjs'); const { ok, U } = L;
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
(async () => {
  const c = await L.ctx('phone'); const own = await L.page(c, 'owner'); const errs = []; own.on('pageerror', e => errs.push(e.message));
  const mid = await q1("select m.id from public.mangas m where m.status='approved' and exists(select 1 from public.chapters c where c.manga_id=m.id and c.status='published') limit 1");
  const cid = await q1(`select id from public.chapters where manga_id='${mid}' and status='published' order by number limit 1`);
  const title = await q1(`select title from public.mangas where id='${mid}'`);
  const g = await L.page(await L.ctx('phone'), 'guest'); g.on('pageerror', e => errs.push(e.message));
  await L.open(g, '#/manga/' + mid); await g.waitForSelector('#view .page'); await L.wait(1200); ok((await L.vtext(g)).includes(title), 'العمل القديم يظهر للزائر');
  await L.open(g, '#/read/' + cid); await g.waitForSelector('.rd-v .pg img', { timeout: 10000 }); await g.waitForFunction(() => document.querySelector('.rd-v .pg img').naturalWidth > 0, null, { timeout: 10000 }).catch(() => { });
  ok(await g.locator('.rd-v .pg img').first().evaluate(i => i.naturalWidth > 0), 'صفحات الفصل القديم تظهر');
  await L.loginUI(own, U.owner); ok(!(await L.hash(own)).startsWith('#/login'), 'المالك القديم يدخل بكلمة مروره');
  await L.open(own, '#/quick'); await own.waitForSelector('#qkf', { state: 'attached' }); ok(true, 'صفحة الرفع السريع تعمل');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('#wmprev'); ok(true, 'إعدادات العلامة المائية تظهر');
  ok(errs.length === 0, 'بلا أخطاء ' + errs.join(' | '));
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e.message); await L.close(); process.exit(1); });
