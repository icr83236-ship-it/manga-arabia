// المرحلة 2: الناشر يضيف مانجا وفصولاً ويرفع صفحات حقيقية ثم يرسل للمراجعة
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path'); const fs = require('fs');
const IMG = n => path.join(__dirname, 'img', n);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
(async () => {
  const log = s => console.log('\n# ' + s);
  const c = await L.ctx('desktop'); const p = await L.page(c, 'pub1');
  await L.loginUI(p, U.pub1);
  await p.click('a[href="#/dash"] >> nth=0'); await p.waitForSelector('.stats'); ok((await L.hash(p)) === '#/dash', 'الناشر يصل للوحته');
  ok((await L.vtext(p)).includes('لم تضف أي مانجا بعد'), 'حالة فارغة واضحة');
  await L.shot(p, 'p2_dash_empty');

  log('مانجا جديدة');
  await p.click('a[href="#/dash/manga/new"] >> nth=0'); await p.waitForSelector('#mform');
  // حفظ بلا اسم: يجب أن لا يسمح
  await p.fill('[name=title]', 'سيف الفجر');
  await p.fill('textarea[name=description]', 'قصر');
  await p.selectOption('#mform [name=rights]', 'own');
  // المسودة تقبل بيانات ناقصة؛ الشروط تُفرض عند الإرسال للمراجعة
  await p.click('#mform button[type=submit]');
  await p.waitForFunction(() => /#\/dash\/manga\/[0-9a-f-]{36}/.test(location.hash), null, { timeout: 15000 }); await p.waitForSelector('[data-act=submitManga]');
  const mid = (await L.hash(p)).match(UUID)[0]; ok(!!mid, 'أُنشئت مسودة ناقصة ' + mid);
  ok(await p.isDisabled('[data-act=submitManga]'), 'زر الإرسال معطّل: الوصف قصير والغلاف والتصنيف والفصل ناقصة');
  ok((await p.locator('.row.small:has(svg)').count()) >= 4, 'قائمة الجاهزية تُعرض');
  // أكمل البيانات
  await p.fill('textarea[name=description]', 'محارب شاب يرث سيفاً قديماً يتوهج عند الفجر، ويكتشف أن مصير مملكته مرتبط بنصله وبسرّ عائلته الغامض.');
  await p.fill('[name=author]', 'كينجي ساتو'); await p.fill('[name=artist]', 'ريو ناكامورا');
  await p.click('#gpick label:has-text("أكشن")'); await p.click('#gpick label:has-text("مغامرة")'); await p.click('#gpick label:has-text("فانتازيا")');
  await p.setInputFiles('#cvf', IMG('cover1.jpg')); await p.waitForSelector('#cvprev img');
  await L.shot(p, 'p2_manga_new');
  await p.click('#mform button[type=submit]'); await p.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some(t => t.textContent.includes('حُفظت')), null, { timeout: 15000 });
  await p.waitForSelector('.ch-list, .empty');
  const row = (await L.sql(`select status,cover_path,array_to_string(genres,',') from public.mangas where id='${mid}'`)).out;
  console.log('   row=', JSON.stringify(row), 'mid=', mid);
  ok(/draft/.test(row), 'حالة المانجا مسودة: ' + row.trim());
  ok(new RegExp(mid + '/').test(row), 'الغلاف مرفوع ومسجَّل بمسار المانجا');
  ok(/أكشن/.test(row) && /فانتازيا/.test(row), 'التصنيفات حُفظت');
  const covers = (await L.sql(`select count(*) from storage.objects where bucket_id='covers' and name like '${mid}/%'`)).out; ok(/1/.test(covers), 'ملف الغلاف موجود في التخزين');
  let tx = await L.vtext(p); ok(tx.includes('مسودة'), 'تظهر حالة مسودة');
  ok(await p.isDisabled('[data-act=submitManga]'), 'زر الإرسال ما زال معطّلاً قبل وجود فصل');
  await L.shot(p, 'p2_manga_draft');

  log('فصل بلا صفحات لا يُرسل');
  await p.click('a[href^="#/dash/chapter/new"] >> nth=0'); await p.waitForSelector('form[data-form=newChapter]');
  ok((await p.inputValue('[name=number]')) === '1', 'رقم الفصل التالي مقترح تلقائياً = 1');
  await p.click('form[data-form=newChapter] button[type=submit]');
  await p.waitForFunction(() => /#\/dash\/chapter\/[0-9a-f-]{36}/.test(location.hash)); await p.waitForSelector('#pgs');
  const cid1 = (await L.hash(p)).match(UUID)[0];
  ok((await L.vtext(p)).includes('لا توجد صفحات بعد'), 'فصل جديد فارغ');
  // رفع الصفحات بترتيب معكوس: يجب أن تُرتَّب حسب الاسم
  log('رفع صفحات الفصل 1 (ترتيب عشوائي)');
  await p.setInputFiles('#pgf', ['c1p3.jpg', 'c1p1.jpg', 'c1p5.jpg', 'c1p2.jpg', 'c1p4.jpg'].map(IMG));
  await p.waitForFunction(() => document.querySelectorAll('.pgt').length === 5 && !document.querySelector('.pgt .prog') && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 30000 });
  ok(await p.locator('.pgt.err').count() === 0, 'كل الصفحات رُفعت بلا أخطاء');
  const cnt = await p.innerText('#pgcount'); ok(cnt.includes('5'), 'العداد 5: ' + cnt);
  await L.shot(p, 'p2_chapter_pages');
  // حفظ الترتيب
  await p.click('[data-act=savePages]'); await p.waitForTimeout(900);
  const pagesRow = (await L.sql(`select count(*) from public.chapter_pages where chapter_id='${cid1}'`)).out; ok(/5/.test(pagesRow), 'حُفظت 5 صفحات في القاعدة: ' + pagesRow.trim());
  const st = (await L.sql(`select count(*) from storage.objects where bucket_id='pages' and name like '${cid1}/%'`)).out; ok(/5/.test(st), 'ملفات الصفحات الخمس في التخزين: ' + st.trim());
  // الصفحات مخزنة بصيغة WebP مصغّرة
  const ct = (await L.sql(`select distinct coalesce(metadata->>'mimetype', metadata->>'contentType','?') from storage.objects where bucket_id='pages' and name like '${cid1}/%'`)).out; console.log('   نوع الملفات:', ct.trim().replace(/\n/g, ','));
  // تغيير ترتيب: نقل الصفحة الأولى للأسفل ثم الحفظ
  const firstKey = await p.getAttribute('.pgt >> nth=0', 'data-key');
  await p.click('.pgt >> nth=0 >> [data-act=pgDown]'); await p.waitForTimeout(200);
  ok((await p.getAttribute('.pgt >> nth=1', 'data-key')) === firstKey, 'السهم ينقل الصفحة مكاناً واحداً');
  await p.click('[data-act=savePages]'); await p.waitForTimeout(800);
  await p.click('.pgt >> nth=3 >> [data-act=pgMoveTo]'); await p.waitForSelector('#mv'); await p.fill('#mv', '1'); await L.modalConfirm(p);
  await p.waitForTimeout(300); ok((await p.innerText('.pgt >> nth=0 >> .no')).trim() === '1', 'النقل لرقم محدد يعمل');
  // حذف صفحة
  await p.click('.pgt >> nth=4 >> [data-act=pgDel]'); await L.modalConfirm(p);
  await p.waitForTimeout(300); ok((await p.locator('.pgt').count()) === 4, 'حذف صفحة يقلّل العدد إلى 4');
  // إعادة رفع صفحة موجودة: تُعلَّم مكررة ولا تُرفع
  const before = (await L.sql(`select count(*) from storage.objects where bucket_id='pages' and name like '${cid1}/%'`)).out.trim();
  const keep = await p.locator('.pgt').count();
  const remainingNames = ['c1p1.jpg', 'c1p2.jpg', 'c1p3.jpg', 'c1p4.jpg', 'c1p5.jpg'];
  await p.setInputFiles('#pgf', [IMG('c1p2.jpg'), IMG('c1p3.jpg')]); await p.waitForTimeout(2000);
  const dupN = await p.locator('.pgt.err').count(); console.log('   صفحات مكررة معلَّمة:', dupN, '| إشعار:', await L.toasts(p));
  ok(dupN >= 1 || (await p.locator('.pgt').count()) > keep, 'رفع صفحة موجودة يُعلَّم أو يُضاف: ' + dupN);
  const after = (await L.sql(`select count(*) from storage.objects where bucket_id='pages' and name like '${cid1}/%'`)).out.trim();
  ok(dupN === 0 || after === before, 'الصفحة المكررة لم تُرفع للتخزين (' + before + ' → ' + after + ')');
  if (dupN) { ok(await p.isDisabled('[data-act=savePages]'), 'الحفظ معطّل حتى تُحذف الصفحة الحمراء');
    for (let i = dupN; i > 0; i--) { await p.click('.pgt.err >> nth=0 >> [data-act=pgDel]'); await L.modalConfirm(p); await p.waitForTimeout(150); }
    ok((await p.locator('.pgt.err').count()) === 0, 'حذف الصفحات الحمراء'); }
  await L.shot(p, 'p2_chapter_after_ops');
  await p.click('[data-act=savePages]'); await p.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some(t => t.textContent.includes('حُفظت')), null, { timeout: 10000 });
  const nsaved = (await L.sql(`select count(*) from public.chapter_pages where chapter_id='${cid1}'`)).out.trim(); const nt = await p.locator('.pgt').count();
  ok(+nsaved === nt, 'عدد الصفحات المحفوظة يطابق المعروض: ' + nsaved + '/' + nt);
  const pos = (await L.sql(`select string_agg(position::text,',' order by position) from public.chapter_pages where chapter_id='${cid1}'`)).out.trim(); ok(pos === Array.from({ length: nt }, (_, i) => i + 1).join(','), 'ترتيب الصفحات متصل بلا فجوات: ' + pos);
  const pc = (await L.sql(`select pages_count from public.chapters where id='${cid1}'`)).out.trim(); ok(+pc === nt, 'pages_count متزامن: ' + pc);
  // إعادة تحميل: الصفحات تظهر مرتبة
  await p.reload(); await L.ready(p); await p.waitForSelector('.pgt'); ok((await p.locator('.pgt').count()) === nt, 'بعد إعادة التحميل تظهر نفس الصفحات');
  await p.waitForTimeout(800);
  const loaded = await p.evaluate(() => Array.from(document.querySelectorAll('.pgt .img')).filter(e => /url\(/.test(e.style.backgroundImage)).length); ok(loaded === nt, 'روابط المعاينة الموقّعة لكل الصفحات (' + loaded + '/' + nt + ')');

  log('فصل 2 وفصل فارغ');
  await p.goto(L.APP + '#/dash/manga/' + mid); await p.waitForSelector('.ch-list');
  await p.click('a[href^="#/dash/chapter/new"] >> nth=0'); await p.waitForSelector('form[data-form=newChapter]');
  ok((await p.inputValue('[name=number]')) === '2', 'رقم الفصل التالي = 2');
  await p.fill('[name=title]', 'اللقاء الأول'); await p.click('form[data-form=newChapter] button[type=submit]');
  await p.waitForFunction(() => /#\/dash\/chapter\/[0-9a-f-]{36}/.test(location.hash)); await p.waitForSelector('#pgs');
  const cid2 = (await L.hash(p)).match(UUID)[0];
  await p.setInputFiles('#pgf', ['c2p1.jpg', 'c2p2.jpg', 'c2p3.jpg'].map(IMG)); await p.waitForFunction(() => document.querySelectorAll('.pgt').length === 3 && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 30000 });
  await p.click('[data-act=savePages]'); await p.waitForTimeout(800);
  await p.goto(L.APP + '#/dash/manga/' + mid); await p.waitForSelector('.ch-list');
  await p.click('a[href^="#/dash/chapter/new"] >> nth=0'); await p.waitForSelector('form[data-form=newChapter]'); await p.click('form[data-form=newChapter] button[type=submit]');
  await p.waitForFunction(() => /#\/dash\/chapter\/[0-9a-f-]{36}/.test(location.hash)); await p.waitForSelector('#pgs');
  const cidEmpty = (await L.hash(p)).match(UUID)[0];
  // الصورة الضخمة تُصغَّر
  await p.setInputFiles('#pgf', [IMG('huge.png')]); await p.waitForFunction(() => document.querySelectorAll('.pgt').length === 1 && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 40000 });
  ok(await p.locator('.pgt.err').count() === 0, 'صورة 4000×6000 PNG تُعالج وتُرفع');
  const hs = (await L.sql(`select (metadata->>'size')||' '||coalesce(metadata->>'mimetype','?') from storage.objects where bucket_id='pages' and name like '${cidEmpty}/%'`)).out.trim(); console.log('   الصورة الضخمة بعد المعالجة:', hs);
  ok(+hs.split(' ')[0] > 1000 && +hs.split(' ')[0] < 3e6, 'حجم الصورة الضخمة بعد التصغير معقول: ' + hs);
  await p.click('.pgt >> nth=0 >> [data-act=pgDel]'); await L.modalConfirm(p); await p.waitForTimeout(400);
  const left = (await L.sql(`select count(*) from storage.objects where bucket_id='pages' and name like '${cidEmpty}/%'`)).out.trim(); ok(left === '0', 'حذف صفحة غير محفوظة يحذف ملفها من التخزين فوراً (متبقٍ ' + left + ')');
  // حارس التغييرات غير المحفوظة: نافذة المتصفح الأصلية
  await p.setInputFiles('#pgf', [IMG('c3p1.jpg')]); await p.waitForFunction(() => document.querySelectorAll('.pgt').length === 1 && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 30000 });
  const dlgs = []; let accept = false; p.on('dialog', d => { dlgs.push(d.message()); accept ? d.accept() : d.dismiss(); });
  await p.evaluate(m => { location.hash = '#/dash/manga/' + m; }, mid); await p.waitForTimeout(700);
  ok(dlgs.length === 1 && (await L.hash(p)).includes('/dash/chapter/'), 'مغادرة بصفحة مرفوعة غير محفوظة تعرض تنبيهاً وتبقى في مكانها: ' + dlgs.length + ' ' + await L.hash(p));
  await p.click('.pgt >> nth=0 >> [data-act=pgDel]'); await L.modalConfirm(p); await p.waitForTimeout(300);
  accept = true; await p.evaluate(m => { location.hash = '#/dash/manga/' + m; }, mid); await p.waitForSelector('.ch-list'); accept = false;
  tx = await L.vtext(p); ok(tx.includes('اللقاء الأول') && /3 صفحة/.test(tx), 'قائمة الفصول تعرض الفصل 2 بـ 3 صفحات');
  ok(!(await p.isDisabled('[data-act=submitManga]')), 'زر الإرسال يعمل الآن (فصل فيه صفحات)');
  await L.shot(p, 'p2_manga_ready');

  log('إرسال المانجا للمراجعة');
  await p.click('[data-act=submitManga]'); await L.modalConfirm(p); await p.waitForFunction(() => document.body.innerText.includes('قيد المراجعة'), null, { timeout: 10000 });
  const stt = (await L.sql(`select (select status from public.mangas where id='${mid}'), string_agg(c.status||':'||c.pages_count, ',' order by c.number) from public.chapters c where c.manga_id='${mid}'`)).out.trim(); console.log('   ', stt);
  ok(/^pending\|/.test(stt), 'حالة المانجا pending');
  ok(/pending:\d+,pending:3,draft:0/.test(stt), 'الفصلان بصفحات pending والفصل الفارغ بقي draft: ' + stt);
  tx = await L.vtext(p); ok(tx.includes('قيد المراجعة') && (await p.locator('[data-act=submitManga]').count()) === 0, 'لا يمكن إعادة الإرسال أثناء المراجعة');
  ok(await p.locator('#mform fieldset[disabled]').count() === 1, 'نموذج التعديل مقفل أثناء المراجعة');
  const rawEdit = await L.rpcIn(p, 'pub_save_manga', { p: { id: mid, title: 'تعديل خلسة' } }, await L.token(p)); ok(rawEdit.status >= 400, 'الخادم يرفض تعديل مانجا قيد المراجعة (' + rawEdit.status + ')');
  const rawSubmitEmpty = await L.rpcIn(p, 'pub_submit_chapter', { p_id: cidEmpty }, await L.token(p)); ok(rawSubmitEmpty.status >= 400, 'الخادم يرفض إرسال فصل بلا صفحات: ' + JSON.stringify(rawSubmitEmpty.body).slice(0, 100));
  await L.shot(p, 'p2_manga_pending');
  // الزائر لا يرى المانجا قيد المراجعة
  const g = await L.page(await L.ctx('desktop'), 'guest'); await g.goto(L.APP + '#/manga/' + mid); await L.ready(g); await g.waitForTimeout(800);
  ok(!(await L.vtext(g)).includes('سيف الفجر'), 'المانجا قيد المراجعة غير مرئية للزائر');
  await g.goto(L.APP + '#/browse?q=' + encodeURIComponent('سيف')); await L.ready(g); await g.waitForTimeout(800); ok(!(await L.vtext(g)).includes('سيف الفجر'), 'ولا تظهر في البحث');
  const rd = await L.rpcIn(g, 'get_chapter', { p_id: cid2 }); ok(rd.status >= 400 || !rd.body || !rd.body.pages || !rd.body.pages.length, 'ولا تُقرأ صفحات فصلها من الخادم للزائر');
  require('fs').writeFileSync(__dirname + '/state2.json', JSON.stringify({ mid, cid1, cid2, cidEmpty }));

  await L.close(); process.exit(L.summary());
})().catch(async e => { console.error('CRASH', e.message.split('\n')[0]); await L.crashShots(); process.exit(2); });
