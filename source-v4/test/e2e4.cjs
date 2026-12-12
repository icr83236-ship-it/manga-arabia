// المرحلة 4: القراءة (عمودي/صفحات)، حفظ المكان، التقييم، المكتبة، التعليقات والبلاغات
const L = require('./lib.cjs'); const { ok, U } = L; const st = require('./state2.json'); const { mid, cid1, cid2 } = st;
const scrollAll = async p => { for (let i = 0; i < 12; i++) { await p.evaluate(() => window.scrollBy(0, innerHeight * 0.8)); await p.waitForTimeout(220); } };
(async () => {
  const log = s => console.log('\n# ' + s);
  const u1c = await L.ctx('desktop'); const u1 = await L.page(u1c, 'reader1'); await L.loginUI(u1, U.u1);
  const u2c = await L.ctx('phone'); const u2 = await L.page(u2c, 'reader2'); await L.loginUI(u2, U.u2);
  const uid1 = (await L.sql("select id from public.profiles where username='reader1'")).out.trim();

  log('القراءة العمودية');
  await L.open(u1, '#/manga/' + mid); await u1.waitForSelector('.ch-list a');
  await u1.click('a.btn.primary[href^="#/read/"]'); await u1.waitForSelector('.rd-v .pg');
  ok((await u1.locator('.rd-v .pg').count()) === 4, 'الفصل 1 يعرض 4 صفحات');
  ok(await u1.evaluate(() => document.body.classList.contains('reading')), 'وضع القراءة يخفي الشريط العلوي');
  await scrollAll(u1); await u1.waitForTimeout(500);
  const loaded = await u1.evaluate(() => Array.from(document.querySelectorAll('.rd-v .pg img')).map(i => i.complete && i.naturalWidth > 0));
  ok(loaded.length === 4 && loaded.every(Boolean), 'كل صفحات الفصل تُحمَّل عند التمرير (' + loaded.filter(Boolean).length + '/4)');
  await L.shot(u1, 'p4_reader_vertical');
  await u1.waitForTimeout(3500);
  const prog = (await L.sql(`select page||'|'||(chapter_id='${cid1}') from public.reading_progress where user_id='${uid1}' and manga_id='${mid}'`)).out.trim(); console.log('   التقدّم المحفوظ:', prog);
  ok(/^[23]\|t/.test(prog), 'حُفظ مكان القراءة في الخادم (صفحة أخيرة، الفصل 1): ' + prog);
  const readRow = (await L.sql(`select count(*) from public.read_chapters where user_id='${uid1}' and chapter_id='${cid1}'`)).out.trim(); ok(readRow === '1', 'سُجّل الفصل كمقروء');
  const views = (await L.sql(`select views from public.mangas where id='${mid}'`)).out.trim(); ok(+views >= 1, 'المشاهدات تزداد: ' + views);
  ok(await u1.locator('#rdend').isVisible(), 'بطاقة نهاية الفصل ظاهرة');
  await u1.click('#rdend a.btn.primary'); await u1.waitForFunction(id => location.hash === '#/read/' + id, cid2); await u1.waitForFunction(() => document.querySelectorAll('.rd-v .pg').length === 3, null, { timeout: 10000 }).catch(() => { });
  ok((await u1.locator('.rd-v .pg').count()) === 3, 'الفصل التالي يفتح (3 صفحات)');

  log('استئناف القراءة من آخر مكان');
  await u1.evaluate(() => { const pgs = document.querySelectorAll('.rd-v .pg'); pgs[1].scrollIntoView(); }); await u1.waitForTimeout(3500);
  const p2 = (await L.sql(`select page from public.reading_progress where user_id='${uid1}' and manga_id='${mid}' and chapter_id='${cid2}'`)).out.trim(); ok(+p2 >= 1, 'حُفظت الصفحة الوسطى: ' + p2);
  await u1.reload(); await L.ready(u1); await u1.waitForSelector('.rd-v .pg'); await u1.waitForTimeout(800);
  const cur = await u1.evaluate(() => window.__R && window.__R.cur); const sy = await u1.evaluate(() => window.scrollY); ok(cur >= 1 && sy > 100, 'إعادة التحميل تعيدك لنفس الصفحة (cur=' + cur + ', scrollY=' + Math.round(sy) + ')');

  log('قراءة صفحة بصفحة (من اليمين لليسار)');
  await u1.evaluate(() => window.scrollBy(0, -120)); await u1.waitForTimeout(400); ok(!(await u1.evaluate(() => document.querySelector('#rdbar').classList.contains('off'))), 'التمرير للأعلى يُظهر شريط القارئ');
  await u1.click('[data-act=rdSettings]'); await u1.waitForSelector('.modal'); await u1.check('input[name=mode][value=p]'); await L.modalConfirm(u1);
  await u1.waitForSelector('#rdp'); await u1.waitForTimeout(400);
  const c0 = await u1.innerText('#rdcnt'); await u1.keyboard.press('ArrowLeft'); await u1.waitForTimeout(300); const c1 = await u1.innerText('#rdcnt');
  ok(c0 !== c1, 'السهم الأيسر يتقدّم للصفحة التالية (RTL): ' + c0 + ' → ' + c1);
  await u1.keyboard.press('ArrowRight'); await u1.waitForTimeout(300); ok((await u1.innerText('#rdcnt')) === c0, 'السهم الأيمن يرجع للصفحة السابقة');
  await u1.waitForFunction(() => { const i = document.querySelector('#rdimg'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }); ok(true, 'صورة الصفحة تُعرض');
  for (let i = 0; i < 6; i++) { await u1.keyboard.press('ArrowLeft'); await u1.waitForTimeout(120); }
  ok(await u1.locator('#rdend').isVisible() && !(await u1.locator('#rdp').isVisible()), 'بعد آخر صفحة تظهر بطاقة النهاية');
  await L.shot(u1, 'p4_reader_paged_end');
  await u1.reload(); await L.ready(u1); await u1.waitForSelector('#rdp, #rdend'); ok((await u1.evaluate(() => JSON.parse(localStorage.getItem('mw_read')).mode)) === 'p', 'اختيار وضع القراءة يُحفظ');
  await u1.evaluate(() => localStorage.removeItem('mw_read'));

  log('القراءة على الهاتف');
  await L.open(u2, '#/read/' + cid1); await u2.waitForSelector('.rd-v .pg');
  await u2.waitForTimeout(500); await scrollAll(u2); await u2.waitForTimeout(500);
  const ov = await u2.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); ok(!ov, 'لا يوجد تمرير أفقي في القارئ على الهاتف');
  const l2 = await u2.evaluate(() => Array.from(document.querySelectorAll('.rd-v .pg img')).filter(i => i.naturalWidth > 0).length); ok(l2 === 4, 'صفحات الفصل تُحمَّل على الهاتف: ' + l2);
  await L.shot(u2, 'p4_reader_phone', false);
  await u2.evaluate(() => window.scrollTo(0, 0));

  log('فشل تحميل صورة وإعادة المحاولة');
  u2.__expectAbort = true; let fails = 0; await u2.route(/\/storage\/v1\/object\/sign\/pages\//, r => { if (fails < 6) { fails++; r.abort(); } else r.continue(); });
  await L.open(u2, '#/read/' + cid2); await u2.waitForSelector('.rd-v .pg'); await u2.waitForTimeout(500); await scrollAll(u2);
  await u2.waitForSelector('[data-act=rdRetry]', { timeout: 20000 }).catch(() => { });
  const hasRetry = await u2.locator('[data-act=rdRetry]').count(); ok(hasRetry > 0, 'تظهر أزرار «إعادة المحاولة» عند فشل الصورة (' + hasRetry + ')');
  await u2.unroute(/\/storage\/v1\/object\/sign\/pages\//); fails = 99; setTimeout(() => { u2.__expectAbort = false; }, 1500);
  while (await u2.locator('[data-act=rdRetry]').count()) { await u2.locator('[data-act=rdRetry]').first().click(); await u2.waitForTimeout(500); }
  await scrollAll(u2); await u2.waitForTimeout(800);
  const l3 = await u2.evaluate(() => Array.from(document.querySelectorAll('.rd-v .pg img')).filter(i => i.naturalWidth > 0).length); ok(l3 === 3, 'بعد إعادة المحاولة تُحمَّل كل الصفحات: ' + l3);

  log('زائر يقرأ');
  const g = await L.page(await L.ctx('desktop'), 'guest'); await L.open(g, '#/read/' + cid1); await g.waitForSelector('.rd-v .pg'); await scrollAll(g); await g.waitForTimeout(500);
  ok((await g.evaluate(() => Array.from(document.querySelectorAll('.rd-v .pg img')).filter(i => i.naturalWidth > 0).length)) === 4, 'الزائر يقرأ الفصل المنشور');
  await g.evaluate(() => window.scrollTo(0, 0)); await g.waitForTimeout(300);
  await L.open(g, '#/manga/' + mid); await g.waitForTimeout(500);
  ok((await g.evaluate(() => localStorage.getItem('mw_prog') || '')).includes(cid1), 'مكان القراءة يُحفظ محلياً للزائر');
  const anonRate = await L.rpcIn(g, 'rate_manga', { p_manga: mid, p_stars: 5 }); ok(anonRate.status >= 400, 'الزائر لا يستطيع التقييم من الخادم');
  const anonCm = await L.rpcIn(g, 'add_comment', { p_manga: mid, p_body: 'تعليق زائر' }); ok(anonCm.status >= 400, 'ولا التعليق');

  log('التقييم');
  await L.open(u1, '#/manga/' + mid); await u1.waitForSelector('#myrate');
  await u1.click('#myrate [data-act=rate][data-n="4"]'); await u1.waitForFunction(() => document.querySelector('.rate-big') && document.querySelector('.rate-big').textContent.trim() === '4', null, { timeout: 8000 });
  ok(true, 'تقييم 4 نجوم يظهر كمتوسط 4');
  await L.open(u2, '#/manga/' + mid); await u2.waitForSelector('#myrate'); await u2.click('#myrate [data-act=rate][data-n="5"]');
  await u2.waitForFunction(() => document.querySelector('.rate-big') && document.querySelector('.rate-big').textContent.trim() === '4.5', null, { timeout: 8000 }); ok(true, 'متوسط التقييمين 4.5');
  ok((await L.sql(`select count(*) from public.ratings where manga_id='${mid}'`)).out.trim() === '2', 'صوتان في القاعدة');
  await u1.click('#myrate [data-act=rate][data-n="2"]'); await u1.waitForFunction(() => document.querySelector('.rate-big').textContent.trim() === '3.5', null, { timeout: 8000 });
  ok((await L.sql(`select count(*) from public.ratings where manga_id='${mid}'`)).out.trim() === '2', 'تعديل التقييم لا يضيف صوتاً ثانياً');
  await u2.click('[data-act=unrate]'); await u2.waitForFunction(() => document.querySelector('.rate-big').textContent.trim() === '2', null, { timeout: 8000 }); ok(true, 'إزالة التقييم تعيد حساب المتوسط');
  const bad = await L.rpcIn(u1, 'rate_manga', { p_manga: mid, p_stars: 9 }, await L.token(u1)); ok(bad.status >= 400, 'تقييم خارج 1-5 مرفوض من الخادم');
  await u1.click('#myrate [data-act=rate][data-n="5"]');

  log('المكتبة');
  await u1.waitForTimeout(500);
  await u1.selectOption('[data-change=libShelf]', 'reading'); await u1.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some(t => t.textContent.includes('مكتبتك')));
  await u1.click('[data-act=libFav]'); await u1.waitForFunction(() => document.querySelector('[data-act=libFav]').getAttribute('aria-pressed') === 'true');
  const lib = (await L.sql(`select status||'|'||favorite||'|'||notify from public.library where user_id='${uid1}' and manga_id='${mid}'`)).out.trim(); ok(/^reading\|true\|/.test(lib), 'المكتبة: ' + lib);
  await u1.locator('[data-change=libNotify]').uncheck(); await u1.waitForTimeout(500);
  ok((await L.sql(`select notify from public.library where user_id='${uid1}' and manga_id='${mid}'`)).out.trim() === 'f', 'إيقاف التنبيه يُحفظ');
  await L.open(u1, '#/library'); await u1.waitForSelector('.mcard, .empty'); ok((await L.vtext(u1)).includes('سيف الفجر'), 'المانجا ظاهرة في مكتبتي');
  await L.shot(u1, 'p4_library');
  await L.open(u1, '#/'); await u1.waitForTimeout(1200); ok((await L.vtext(u1)).includes('تابع القراءة'), 'الرئيسية تعرض «تابع القراءة»');

  log('التعليقات');
  await L.open(u1, '#/manga/' + mid); await u1.waitForSelector('form[data-form=cmPost]');
  await u1.fill('form[data-form=cmPost] textarea', 'ما شاء الله، قصة رائعة! <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script>');
  await u1.click('form[data-form=cmPost] button.primary'); await u1.waitForSelector('.cm');
  ok((await u1.locator('.cm').count()) === 1, 'نُشر التعليق');
  ok(!(await u1.evaluate(() => window.__xss)) && (await u1.locator('.cm img[src="x"]').count()) === 0, 'وسوم HTML في التعليق تُعرض نصاً ولا تُنفَّذ');
  ok((await u1.innerText('.cm .body')).includes('<script>'), 'النص الخام ظاهر كما كُتب');
  await L.open(u2, '#/manga/' + mid); await u2.waitForSelector('.cm'); await u2.click('.cm >> nth=0 >> [data-act=cmReply]'); await u2.fill('form.reply textarea', 'أوافقك الرأي تماماً.');
  await u2.click('form.reply button.primary'); await u2.waitForFunction(() => document.querySelectorAll('.cm').length === 2);
  ok((await L.sql(`select parent_id is not null from public.comments where body like 'أوافقك%'`)).out.trim() === 't', 'الرد مرتبط بالتعليق الأصلي');
  await u2.click('.cm .cm >> [data-act=cmLike]'); await u2.waitForTimeout(500);
  ok((await L.sql(`select count(*) from public.comment_likes`)).out.trim() === '1', 'الإعجاب سُجّل'); await u2.click('.cm .cm >> [data-act=cmLike]'); await u2.waitForTimeout(500);
  ok((await L.sql(`select count(*) from public.comment_likes`)).out.trim() === '0', 'إعادة الضغط تلغي الإعجاب');
  await L.shot(u2, 'p4_comments_phone');
  // لا يستطيع أحد تعديل تعليق غيره من الخادم
  const cidA = (await L.sql(`select id from public.comments where body like 'ما شاء الله%'`)).out.trim();
  const editOther = await L.rpcIn(u2, 'edit_comment', { p_id: cidA, p_body: 'مخترق' }, await L.token(u2)); ok(editOther.status >= 400, 'لا يعدّل أحد تعليق غيره (' + editOther.status + ')');
  const delOther = await L.rpcIn(u2, 'delete_comment', { p_id: cidA }, await L.token(u2)); ok(delOther.status >= 400, 'ولا يحذفه');
  const hideUser = await L.rpcIn(u2, 'comment_hide', { p_id: cidA, p_reason: 'تجربة إخفاء' }, await L.token(u2)); ok(hideUser.status >= 400, 'ولا يخفيه (إخفاء للمراجعين فقط)');
  // تعديل الكاتب
  await u1.reload(); await L.ready(u1); await u1.waitForSelector('.cm'); await u1.click('.cm >> nth=0 >> [data-act=cmEdit]'); await u1.waitForSelector('.modal');
  ok((await u1.inputValue('#mt')).includes('ما شاء الله'), 'نافذة التعديل تعرض النص الحالي');
  await u1.fill('#mt', 'ما شاء الله، قصة رائعة بعد القراءة الثانية.'); await L.modalConfirm(u1); await u1.waitForFunction(() => document.body.innerText.includes('بعد القراءة الثانية'));
  ok((await L.sql(`select edited_at is not null from public.comments where id='${cidA}'`)).out.trim() === 't', 'التعديل مسجَّل (edited)');
  // بلاغ على تعليق
  await u2.reload(); await L.ready(u2); await u2.waitForSelector('.cm'); await u2.click('.cm >> nth=0 >> [data-act=reportTarget]'); await u2.waitForSelector('.modal'); await u2.selectOption('#rr', 'abusive_comment'); await u2.fill('#rd', 'يحتوي كلاماً غير لائق'); await L.modalConfirm(u2);
  await u2.waitForTimeout(500); ok((await L.sql(`select count(*) from public.reports where target_type='comment' and target_id='${cidA}'`)).out.trim() === '1', 'بلاغ التعليق وصل للقاعدة');
  await u2.click('.cm >> nth=0 >> [data-act=reportTarget]'); await u2.waitForSelector('.modal'); await L.modalConfirm(u2); await u2.waitForTimeout(500);
  ok((await L.sql(`select count(*) from public.reports where target_type='comment' and target_id='${cidA}'`)).out.trim() === '1', 'تكرار نفس البلاغ لا يضاعفه: ' + await L.toasts(u2));
  // بلاغ على المانجا
  await u2.click('[data-act=reportTarget][data-type=manga]'); await u2.waitForSelector('.modal'); await u2.selectOption('#rr', 'violation'); await u2.fill('#rd', 'محتوى مخالف في الصفحة 3'); await L.modalConfirm(u2); await u2.waitForTimeout(500);
  ok((await L.sql(`select count(*) from public.reports where target_type='manga' and target_id='${mid}'`)).out.trim() === '1', 'بلاغ على المانجا وصل');
  // حذف الكاتب لردّه
  await u2.reload(); await L.ready(u2); await u2.waitForSelector('.cm .cm'); await u2.click('.cm .cm >> [data-act=cmDel]'); await L.modalConfirm(u2);
  await u2.waitForFunction(() => document.querySelectorAll('.cm').length === 1, null, { timeout: 8000 }); ok(!(await L.vtext(u2)).includes('أوافقك'), 'حذف رد بلا ردود يزيله نهائياً');
  // تعليق له ردود: يبقى أثر «حُذف هذا التعليق» ويبقى الرد
  await u1.reload(); await L.ready(u1); await u1.waitForSelector('.cm'); await u1.click('.cm >> nth=0 >> [data-act=cmReply]'); await u1.fill('form.reply textarea', 'رد من الكاتب على نفسه'); await u1.click('form.reply button.primary'); await u1.waitForFunction(() => document.querySelectorAll('.cm').length === 2);
  await u1.click('.cm >> nth=0 >> [data-act=cmDel]'); await L.modalConfirm(u1); await u1.waitForFunction(() => document.body.innerText.includes('حُذف هذا التعليق'), null, { timeout: 8000 });
  ok((await u1.locator('.cm').count()) === 2 && (await L.vtext(u1)).includes('رد من الكاتب'), 'حذف تعليق له ردود يترك أثراً ويحتفظ بالردود');
  const lc = await L.rpcIn(g, 'list_comments', { p_manga: mid, p_chapter: null, p_page: 1, p_sort: 'new' }); ok(lc.status === 200 && !JSON.stringify(lc.body).includes('بعد القراءة'), 'الخادم لا يُرجع نص التعليق المحذوف للعامة');
  require('fs').writeFileSync(__dirname + '/state4.json', JSON.stringify({ ...st, cidA }));
  await L.close(); process.exit(L.summary());
})().catch(async e => { console.error('CRASH', e.message.split('\n')[0]); await L.crashShots(); process.exit(2); });
