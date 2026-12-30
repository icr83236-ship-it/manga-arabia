// 5.0: حفظ الفصل على التلفون وقراءته بلا إنترنت
const L = require('./lib.cjs'); const { U, ok, wait } = L;
(async () => {
  const id = (await L.sql(`select c.id from chapters c join mangas m on m.id=c.manga_id where c.status='published' and m.status='approved' and m.age_rating=0 and not m.is_pro
      and exists(select 1 from chapter_pages p where p.chapter_id=c.id and p.url is null and p.age_rating=0) and not exists(select 1 from chapter_pages p where p.chapter_id=c.id and (p.url is not null or p.age_rating>0)) limit 1`)).out.trim();
  const c = await L.ctx('phone', { serviceWorkers: 'allow' }); const p = await L.page(c, 'off');
  await p.goto(L.APP); await L.ready(p); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15000 });
  await L.loginUI(p, U.owner);
  await L.open(p, '#/read/' + id); await p.waitForSelector('#rdsave');
  const n = await p.locator('.rd-v .pg').count();
  await p.click('#rdsave');
  await p.waitForFunction(() => (JSON.parse(localStorage.getItem('mw_off1') || '[]')).length === 1, null, { timeout: 20000 });
  ok(true, 'انحفظ الفصل (' + n + ' صفحات)');
  const keys = await p.evaluate(async () => (await (await caches.open('mw-offline')).keys()).map(r => r.url));
  ok(keys.filter(k => k.includes('/pages/')).length === n && !keys.some(k => k.includes('token')), 'كل الصفحات بالذاكرة الدائمة');
  await L.shot(p, 'offline_reader');

  await p.evaluate(async () => { await caches.delete('mw-img'); });
  await c.setOffline(true);
  await p.goto(L.APP + '#/offline'); await p.reload(); await L.ready(p); await p.waitForSelector('.q-item a[href^="#/read/"]');
  ok(true, 'قائمة المحفوظة تفتح بلا إنترنت'); await L.shot(p, 'offline_list');
  await p.click('.q-item a[href^="#/read/"]'); await p.waitForSelector('.rd-v .pg img[src]');
  for (let i = 0; i < n; i++) { await p.locator('.rd-v .pg').nth(i).scrollIntoViewIfNeeded(); await wait(250); }
  const shown = await p.evaluate(() => [...document.querySelectorAll('.rd-v .pg img')].filter(i => i.complete && i.naturalWidth > 0).length);
  ok(shown === n, 'كل الصفحات تظهر بلا إنترنت (' + shown + '/' + n + ')');
  await p.reload(); await L.ready(p); await p.waitForSelector('.rd-v .pg img[src]');
  await p.waitForFunction(() => { const i = document.querySelector('.rd-v .pg img'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 });
  ok(true, 'إعادة فتح الفصل نفسه بلا إنترنت');

  await p.goto(L.APP + '#/offline'); await p.waitForSelector('[data-act=offDel]');
  await p.click('[data-act=offDel]'); await wait(800);
  const left = await p.evaluate(async () => [(JSON.parse(localStorage.getItem('mw_off1') || '[]')).length, (await (await caches.open('mw-offline')).keys()).length]);
  ok(left[0] === 0 && left[1] === 0, 'الحذف يمسح الصفحات (' + left + ')');
  await c.setOffline(false);
  await L.close(); process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.error(e); await L.crashShots(); process.exit(1); });
