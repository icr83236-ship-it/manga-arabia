// المرحلة 3: المراجعة (سبب إلزامي، طلب تعديل، رفض وأرشفة، قبول) وظهور العمل للجمهور
const L = require('./lib.cjs'); const { ok, U } = L; const st = require('./state2.json');
(async () => {
  const log = s => console.log('\n# ' + s);
  const rc = await L.ctx('desktop'); const r = await L.page(rc, 'rev1'); await L.loginUI(r, U.rev1);
  const pc = await L.ctx('desktop'); const p = await L.page(pc, 'pub1'); await L.loginUI(p, U.pub1);
  const { mid } = st;

  log('طابور المراجعة');
  await r.click('a[href="#/review"] >> nth=0'); await r.waitForFunction(() => location.hash === '#/review' && /لوحة المراجعة/.test((document.querySelector('#view h1') || {}).textContent || ''), null, { timeout: 10000 }); await r.waitForSelector('.q-item, .empty');
  let tx = await L.vtext(r); ok(tx.includes('سيف الفجر'), 'المراجع يرى المانجا في الطابور');
  await L.shot(r, 'p3_queue');
  await r.click(`a[href="#/review/manga/${mid}"]`); await r.waitForSelector('form[data-form=decide]');
  await r.waitForTimeout(1200);
  const imgs = await r.evaluate(() => Array.from(document.querySelectorAll('.thumbs img')).map(i => i.complete && i.naturalWidth > 0));
  ok(imgs.length >= 5 && imgs.every(Boolean), 'معاينات الصفحات تُحمَّل بروابط موقّعة (' + imgs.filter(Boolean).length + '/' + imgs.length + ')');
  tx = await L.vtext(r); ok(tx.includes('فريق الشمس') && tx.includes('قبول') , 'تفاصيل الناشر والقرار ظاهرة');
  ok(!/\d\.00/.test(tx), 'أرقام الفصول بلا أصفار زائدة');
  await L.shot(r, 'p3_detail');

  log('السبب إلزامي');
  await r.click('label.check:has-text("طلب تعديل")'); await r.waitForSelector('#rejbox:not([hidden])');
  await r.click('form[data-form=decide] button[type=submit]'); await r.waitForTimeout(500);
  ok((await L.toasts(r)).includes('سبباً'), 'طلب تعديل بلا سبب يُرفض برسالة: ' + await L.toasts(r));
  ok((await L.sql(`select status from public.mangas where id='${mid}'`)).out.trim() === 'pending', 'الحالة لم تتغير');
  const raw = await L.rpcIn(r, 'rev_decide', { p_type: 'manga', p_id: mid, p_decision: 'rejected', p_reason: '', p_category: 'quality', p_with_chapters: true }, await L.token(r));
  ok(raw.status >= 400, 'الخادم أيضاً يرفض الرفض بلا سبب (' + raw.status + ')');
  const raw2 = await L.rpcIn(r, 'rev_decide', { p_type: 'manga', p_id: mid, p_decision: 'rejected', p_reason: 'abc', p_category: 'quality', p_with_chapters: true }, await L.token(r));
  ok(raw2.status >= 400, 'وسبب أقصر من 5 أحرف مرفوض');
  const raw3 = await L.rpcIn(p, 'rev_decide', { p_type: 'manga', p_id: mid, p_decision: 'approved', p_reason: null, p_category: null, p_with_chapters: true }, await L.token(p));
  ok(raw3.status >= 400, 'الناشر لا يستطيع اعتماد عمله بنفسه من الخادم (' + raw3.status + ')');

  log('طلب تعديل');
  await r.fill('#dr', 'الوصف يحتاج إعادة صياغة وتصحيح اسم المؤلف.');
  await r.click('form[data-form=decide] button[type=submit]'); await L.modalConfirm(r);
  await r.waitForFunction(() => location.hash === '#/review', null, { timeout: 8000 });
  ok((await L.sql(`select status from public.mangas where id='${mid}'`)).out.trim() === 'changes_requested', 'الحالة changes_requested');
  const ch1 = (await L.sql(`select string_agg(status,',' order by number) from public.chapters where manga_id='${mid}'`)).out.trim(); console.log('   حالات الفصول:', ch1);
  // الناشر يرى السبب والإشعار
  await L.open(p, '#/notifications'); await p.waitForSelector('a.q-item[data-act=notifOpen], .empty');
  await p.waitForFunction(() => { const t = document.querySelector('#view').innerText; return t.includes('تعديل') && t.includes('سيف الفجر'); }, null, { timeout: 8000 }).catch(() => { });
  tx = await L.vtext(p); ok(tx.includes('تعديل') && tx.includes('سيف الفجر'), 'الناشر يتلقى إشعار طلب التعديل');
  await L.shot(p, 'p3_pub_notifications');
  await L.open(p, '#/dash/manga/' + mid); await p.waitForSelector('#mform'); tx = await L.vtext(p);
  ok(tx.includes('طلب المراجعون تعديلاً') && tx.includes('الوصف يحتاج إعادة صياغة'), 'سبب طلب التعديل ظاهر للناشر في صفحة العمل');
  ok(await p.locator('#mform fieldset[disabled]').count() === 0, 'النموذج مفتوح للتعديل');
  await p.fill('textarea[name=description]', 'محارب شاب يرث سيفاً قديماً يتوهج عند الفجر، فيكتشف أن مصير مملكته مرتبط بنصله وبسرّ عائلته الغامض، ويبدأ رحلة طويلة نحو الشمال.');
  await p.click('#mform button[type=submit]'); await p.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some(t => t.textContent.includes('حُفظت')));
  await p.click('[data-act=submitManga]'); await L.modalConfirm(p); await p.waitForFunction(() => document.body.innerText.includes('قيد المراجعة'), null, { timeout: 8000 });
  const ev = (await L.sql(`select string_agg(event,',' order by created_at) from public.review_log where manga_id='${mid}' and target_type='manga'`)).out.trim(); ok(/submitted,changes_requested,resubmitted/.test(ev), 'سجل الأحداث: ' + ev);

  log('رفض مع نوع المشكلة ثم أرشفة');
  await L.open(r, '#/review/manga/' + mid); await r.waitForSelector('form[data-form=decide]');
  await r.click('label.check:has-text("رفض")'); await r.waitForSelector('#catbox:not([hidden])');
  await r.selectOption('#dc', 'quality'); await r.fill('#dr', 'جودة الصفحات منخفضة وبعضها مقطوع من الأطراف.');
  await r.click('form[data-form=decide] button[type=submit]'); await L.modalConfirm(r); await r.waitForFunction(() => location.hash === '#/review', null, { timeout: 8000 });
  const row = (await L.sql(`select status||'|'||coalesce(archive_kind,'')||'|'||coalesce(archive_reason,'') from public.mangas where id='${mid}'`)).out.trim(); ok(/^archived\|rejected\|جودة/.test(row), 'المانجا مؤرشفة كـ rejected مع السبب: ' + row);
  const g = await L.page(await L.ctx('desktop'), 'guest'); await L.open(g, '#/manga/' + mid); await g.waitForTimeout(800);
  ok(!(await L.vtext(g)).includes('محارب شاب'), 'المانجا المرفوضة مخفية عن الزوار');
  const pubRpc = await L.rpcIn(g, 'get_manga', { p_id: mid }); console.log('   get_manga للزائر:', pubRpc.status, JSON.stringify(pubRpc.body).slice(0, 80));
  ok(pubRpc.status >= 400 || !pubRpc.body || !pubRpc.body.manga, 'الخادم لا يعيد بيانات المانجا المرفوضة للزائر');
  const g2 = await L.rpcIn(g, 'search_manga', { p_q: 'سيف' }); ok(!JSON.stringify(g2.body).includes(mid), 'ولا تظهر في نتائج البحث العامة');
  await L.open(p, '#/dash/manga/' + mid); await p.waitForSelector('#mform'); tx = await L.vtext(p);
  ok(tx.includes('رُفضت هذه المانجا') && tx.includes('جودة الصفحات منخفضة'), 'الناشر يرى سبب الرفض');
  const ar = await L.rpcIn(r, 'archive_list', {}, await L.token(r)); ok(ar.status === 200 && JSON.stringify(ar.body).includes(mid), 'المراجع يرى العمل في الأرشيف');
  await L.open(r, '#/review/archive'); await r.waitForSelector('.q-item, .empty, .panel'); await L.shot(r, 'p3_archive');
  const tr = (await L.sql(`select trust_auto from public.profiles where username='pub1'`)).out.trim(); console.log('   مستوى ثقة الناشر:', tr);

  log('الناشر يعدّل ويعيد الإرسال بعد الرفض');
  ok(await p.locator('#mform fieldset[disabled]').count() === 0, 'المرفوض قابل للتعديل');
  await p.fill('textarea[name=description]', 'محارب شاب يرث سيفاً قديماً يتوهج عند الفجر، فيكتشف أن مصير مملكته مرتبط بنصله وبسرّ عائلته الغامض. نسخة معدّلة بصفحات أوضح.');
  await p.click('#mform button[type=submit]'); await p.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some(t => t.textContent.includes('حُفظت')));
  await p.click('[data-act=submitManga]'); await L.modalConfirm(p); await p.waitForFunction(() => document.body.innerText.includes('قيد المراجعة'), null, { timeout: 8000 });
  ok((await L.sql(`select status from public.mangas where id='${mid}'`)).out.trim() === 'pending', 'أُعيد إرسالها: pending');

  log('القبول');
  await L.open(r, '#/review/manga/' + mid); await r.waitForSelector('form[data-form=decide]');
  ok((await r.locator('.hist .h').count()) >= 4, 'سجل العمل يعرض القرارات السابقة (' + await r.locator('.hist .h').count() + ')');
  await r.click('form[data-form=decide] button[type=submit]'); await L.modalConfirm(r); await r.waitForFunction(() => location.hash === '#/review', null, { timeout: 8000 });
  const fin = (await L.sql(`select (select status||'|'||chapters_count from public.mangas where id='${mid}'), string_agg(status,',' order by number) from public.chapters where manga_id='${mid}'`)).out.trim(); console.log('   ', fin);
  ok(/^approved\|2\|published,published,draft$/.test(fin), 'المانجا approved وفصلاها منشوران والفصل الفارغ بقي مسودة: ' + fin);
  // ظهور للجمهور
  await L.open(g, '#/'); await g.waitForTimeout(1200); tx = await L.vtext(g); ok(tx.includes('سيف الفجر'), 'تظهر في الرئيسية');
  await L.shot(g, 'p3_home_public');
  await g.goto(L.APP + '#/browse?q=' + encodeURIComponent('سيف')); await L.ready(g); await g.waitForSelector('.mcard, .empty'); ok((await L.vtext(g)).includes('سيف الفجر'), 'وتظهر في البحث');
  await L.open(g, '#/manga/' + mid); await g.waitForSelector('.mhead, .ch-list'); await g.waitForTimeout(800); tx = await L.vtext(g);
  ok(tx.includes('سيف الفجر') && tx.includes('كينجي ساتو') && tx.includes('فانتازيا'), 'صفحة المانجا تعرض البيانات');
  ok(!tx.includes('2.00') && !/\b1\.00\b/.test(tx), 'أرقام الفصول نظيفة');
  await L.shot(g, 'p3_manga_public');
  const nChs = await g.locator('.ch-list a').count(); ok(nChs === 2, 'يظهر فصلان فقط (الفارغ لا يظهر): ' + nChs);
  const ntf = await L.sql(`select string_agg(type,',' order by created_at) from public.notifications n where user_id=(select id from public.profiles where username='pub1')`); console.log('   إشعارات الناشر:', ntf.out.trim());
  require('fs').writeFileSync(__dirname + '/state3.json', JSON.stringify(st));
  await L.close(); process.exit(L.summary());
})().catch(async e => { console.error('CRASH', e.message.split('\n')[0]); await L.crashShots(); process.exit(2); });
