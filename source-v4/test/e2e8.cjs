// المرحلة 8: تمرير على شاشة موبايل (Pixel 7) لكل الشاشات: لا تمدد أفقي، لا أخطاء، لقطات للمراجعة البصرية (داكن + فاتح)
const L = require('./lib.cjs'); const { ok, U } = L; const fs = require('fs'); const path = require('path');
const { mid, cid1, cid2, cidEmpty } = require('./state2.json');
const SH = path.join(__dirname, 'shots');
const names = {};
async function overflow(p) {
  return p.evaluate(() => {
    const W = document.documentElement.clientWidth, bad = [];
    document.querySelectorAll('body *').forEach(e => {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height) return;
      if (r.right <= W + 1 && r.left >= -1) return;
      if (getComputedStyle(e).position === 'fixed') return;
      let a = e.parentElement, sc = false;
      while (a && a !== document.body) { const cs = getComputedStyle(a); if (/(auto|scroll|hidden|clip)/.test(cs.overflowX) && a.scrollWidth > a.clientWidth) { sc = true; break; } a = a.parentElement; }
      if (!sc) bad.push(e.tagName.toLowerCase() + '.' + String(e.className).slice(0, 30) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
    });
    return { sw: document.documentElement.scrollWidth, W, bad: bad.slice(0, 5) };
  });
}
async function visit(p, tag, hash, opt = {}) {
  await p.goto(L.APP + hash); await L.ready(p);
  await p.waitForFunction(() => !document.querySelector('#view .skel, #view .loading, .spinner') , null, { timeout: 8000 }).catch(() => { });
  await p.waitForTimeout(opt.wait || 700);
  await L.noRawHtml(p, hash);
  const o = await overflow(p);
  ok(o.sw <= o.W + 1 && !o.bad.length, `${tag} ${hash}: بلا تمدد أفقي (${o.sw}/${o.W}) ${o.bad.join(' | ')}`);
  const n = (names[tag] = (names[tag] || 0) + 1);
  await p.screenshot({ path: path.join(SH, `p8_${tag}_${String(n).padStart(2, '0')}_${hash.replace(/[^a-z0-9]+/gi, '_').slice(0, 28)}.png`), fullPage: !!opt.full });
}
(async () => {
  // مواد إضافية للتخطيط: 11 مانجا موافق عليها بعناوين مختلفة الطول (لاختبار الشبكة والتفاف النص)
  const titles = ['قاتل الظلال', 'عودة الملك المنسي إلى عرشه بعد ألف عام من الغياب والحروب', 'نجمة', 'مدرسة الأبطال الصغار', 'سيد السيف الأخير', 'حكاية البحر', 'ما وراء الجدار الكبير', 'وردة الصحراء', 'الطاهي الأسطوري', 'فرقة الليل', 'ساحر القرية'];
  const gen = ['أكشن', 'رعب', 'خيال', 'دراما', 'كوميديا', 'مغامرة'];
  for (let i = 0; i < titles.length; i++) {
    const r = await L.sql(`do $$ declare nid uuid := gen_random_uuid(); begin
      create temp table _m on commit drop as select * from public.mangas where id='${mid}';
      update _m set id=nid, title='${titles[i]}', views=${(i + 1) * 137}, rating_avg=${(3 + (i % 3) * 0.7).toFixed(2)}, rating_count=${i + 2}, genres=array['${gen[i % 6]}','${gen[(i + 2) % 6]}'], published_at=now()-interval '${i} days', last_chapter_at=now()-interval '${i} hours';
      insert into public.mangas select * from _m; end $$;`);
    if (r.err && /ERROR/.test(r.err)) { console.log('seed err', r.err.slice(0, 300)); break; }
  }
  console.log('   عدد المانجا الموافق عليها:', (await L.sql("select count(*) from mangas where status='approved' and chapters_count>0")).out.trim());

  const vc = await L.ctx('phone'); const vis = await L.page(vc, 'v');
  for (const h of ['#/', '#/browse', '#/browse?q=' + encodeURIComponent('سيف'), '#/manga/' + mid, '#/publisher/pub1', '#/user/reader2', '#/login', '#/join', '#/nope', '#/read/' + cid1, '#/manga/00000000-0000-0000-0000-000000000000']) await visit(vis, 'visitor', h, { full: true });
  // القارئ: وضع «صفحة بصفحة»
  await vis.evaluate(() => localStorage.setItem('mw_read', JSON.stringify({ mode: 'p', fit: 'w', gap: true }))); await visit(vis, 'visitor', '#/read/' + cid1);

  const u2c = await L.ctx('phone'); const u2 = await L.page(u2c, 'u2'); await L.loginUI(u2, U.u2);
  for (const h of ['#/', '#/library', '#/notifications', '#/me', '#/settings', '#/become-publisher', '#/manga/' + mid]) await visit(u2, 'reader', h, { full: true });
  await u2.click('#top [data-act=theme], [data-act=theme]').catch(() => { });

  const pc = await L.ctx('phone'); const pb = await L.page(pc, 'p'); await L.loginUI(pb, U.pub1);
  for (const h of ['#/dash', '#/dash/manga/new', '#/dash/manga/' + mid, '#/dash/chapter/new?manga=' + mid, '#/dash/chapter/' + cid1, '#/dash/chapter/' + cid2]) await visit(pb, 'pub', h, { full: true });

  await pb.goto(L.APP + '#/dash/manga/' + mid); await L.ready(pb); await pb.waitForSelector('.ch-list');
  const pvt = await L.vtext(pb); ok(pvt.includes('فصول مخفية عن القرّاء') && pvt.includes('الصفحات مرفوعة بترتيب خاطئ'), 'الناشر يرى الفصل المؤرشف وسببه في صفحة المانجا');
  await pb.goto(L.APP + '#/dash/chapter/' + cid2); await L.ready(pb); await pb.waitForSelector('.pgt');
  ok((await L.vtext(pb)).includes('مخفية (الفصل مؤرشف)'), 'معاينة صفحات الفصل المؤرشف توضح أنها مخفية');
  const rc = await L.ctx('phone'); const rv = await L.page(rc, 'r'); await L.loginUI(rv, U.rev1);
  for (const h of ['#/review', '#/review/manga/' + mid, '#/review/history', '#/review/reports', '#/review/comments', '#/review/archive']) await visit(rv, 'rev', h, { full: true });

  const oc = await L.ctx('phone'); const ow = await L.page(oc, 'o'); await L.loginUI(ow, U.owner);
  for (const t of ['overview', 'users', 'invites', 'requests', 'publishers', 'mangas', 'settings', 'audit', 'health']) await visit(ow, 'admin', '#/admin?tab=' + t, { full: true });

  // الوضع الفاتح لأهم الشاشات
  const lc = await L.ctx('phone'); const lt = await L.page(lc, 'l'); await lt.addInitScript(() => localStorage.setItem('mw_theme', 'light')); await L.loginUI(lt, U.u2);
  for (const h of ['#/', '#/browse', '#/manga/' + mid, '#/library', '#/read/' + cid1]) await visit(lt, 'light', h, { full: true });
  const lc2 = await L.ctx('phone'); const lo = await L.page(lc2, 'lo'); await lo.addInitScript(() => localStorage.setItem('mw_theme', 'light')); await L.loginUI(lo, U.owner);
  for (const h of ['#/admin?tab=overview', '#/admin?tab=users', '#/review', '#/dash']) await visit(lo, 'lightadmin', h, { full: true });
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
