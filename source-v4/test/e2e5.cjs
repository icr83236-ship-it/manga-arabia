// المرحلة 5: إشراف المراجعين (بلاغات، تعليقات) + دورة الأرشيف (أرشفة المالك، استعادة، حذف، حذف نهائي مع الملفات)
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path');
const IMG = n => path.join(__dirname, 'img', n);
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const { mid } = require('./state2.json');
const q1 = async s => ((await L.sql(s)).out || '').trim();
const askFill = async (p, text) => { await p.waitForSelector('.modal'); await p.fill('.modal #mt', text); await p.locator('.modal .acts button').last().click(); };
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: 8000 }).then(() => true).catch(() => false);
(async () => {
  const log = s => console.log('\n# ' + s);
  const rc = await L.ctx('desktop'); const rev = await L.page(rc, 'rev1'); await L.loginUI(rev, U.rev1);
  const r2c = await L.ctx('phone'); const r2 = await L.page(r2c, 'reader2'); await L.loginUI(r2, U.u2);
  const r1c = await L.ctx('desktop'); const r1 = await L.page(r1c, 'reader1'); await L.loginUI(r1, U.u1);
  const tok2 = await L.token(r2), tok1 = await L.token(r1);

  // ---- تجهيز: تعليقان جديدان من reader2، وبلاغ من reader1 على أحدهما
  const bad = (await L.rpcIn(r2, 'add_comment', { p_manga: mid, p_body: 'تعليق مسيء للاختبار' }, tok2)).body;
  const fine = (await L.rpcIn(r2, 'add_comment', { p_manga: mid, p_body: 'تعليق عادي ومحترم' }, tok2)).body;
  const badId = bad.id || (bad.comment && bad.comment.id), fineId = fine.id || (fine.comment && fine.comment.id);
  ok(!!badId && !!fineId, 'تعليقان جُهّزا');
  const rep = await L.rpcIn(r1, 'submit_report', { p_type: 'comment', p_target: badId, p_reason: 'abusive_comment', p_details: 'ألفاظ غير لائقة' }, tok1); ok(rep.status === 200, 'بلاغ على التعليق قُبل');

  log('البلاغات عند المراجع');
  await L.open(rev, '#/review/reports'); await rev.waitForSelector('[data-rid]');
  const dbOpen = +(await q1("select count(*) from reports where status in ('new','reviewing')"));
  ok((await rev.locator('[data-rid]').count()) === dbOpen && dbOpen >= 3, 'الواجهة تعرض كل البلاغات المفتوحة (' + dbOpen + ')');
  ok((await L.vtext(rev)).includes('لا يُحذف أي محتوى تلقائياً'), 'تنبيه عدم الحذف التلقائي ظاهر');
  await rev.selectOption('select[data-nav=type]', 'manga'); await rev.waitForFunction(() => location.hash.includes('type=manga'));
  await rev.waitForFunction(() => document.querySelectorAll('[data-rid]').length === 1);
  ok((await rev.locator('[data-rid]').count()) === 1, 'تصفية النوع «مانجا» تُبقي بلاغ المانجا فقط');
  await L.shot(rev, 'p5_reports');
  const rid = await rev.getAttribute('[data-rid]', 'data-rid');
  // قيد الفحص: بلا ملاحظة
  await rev.click('[data-rid] button[data-s=reviewing]'); ok(await toastHas(rev, 'حُدّثت'), 'تحديث الحالة يعطي إشعاراً');
  await rev.waitForSelector('[data-rid] .chip:has-text("قيد الفحص")');
  ok((await q1(`select status from reports where id='${rid}'`)) === 'reviewing', 'الحالة في القاعدة = reviewing');
  // التأكيد يتطلب ملاحظة ≥5 أحرف
  await rev.click('[data-rid] button[data-s=confirmed]'); await rev.waitForSelector('.modal');
  await rev.fill('.modal #mt', 'نعم'); await rev.locator('.modal .acts button').last().click();
  ok(await rev.locator('.modal #merr').isVisible(), 'ملاحظة قصيرة تُرفض مع رسالة');
  ok((await q1(`select status from reports where id='${rid}'`)) === 'reviewing', 'لم تتغير الحالة بملاحظة قصيرة');
  await rev.fill('.modal #mt', 'تم التحقق من المحتوى وهو مخالف فعلاً'); await rev.locator('.modal .acts button').last().click();
  await rev.waitForSelector('.modal', { state: 'detached' });
  await rev.waitForSelector('.empty'); ok((await rev.locator('[data-rid]').count()) === 0, 'البلاغ المؤكد يغادر قائمة «المفتوحة»');
  const row = await q1(`select status||'|'||handled_note||'|'||(handled_by is not null) from reports where id='${rid}'`);
  ok(/^confirmed\|تم التحقق.*\|true$/.test(row), 'التأكيد حُفظ مع الملاحظة والمُعالِج: ' + row);
  await L.open(rev, '#/review/reports?s=confirmed'); await rev.waitForSelector('[data-rid]');
  ok((await L.vtext(rev)).includes('عالجه: المراجع علي'), 'الواجهة تعرض من عالج البلاغ');
  ok((await L.vtext(rev)).includes('تم التحقق من المحتوى'), 'وملاحظة القرار');
  // البلاغ المؤكد يُحسب في سجل الناشر
  const conf = await q1(`select count(*) from reports where publisher_id=(select publisher_id from mangas where id='${mid}') and status='confirmed'`); ok(+conf === 1, 'بلاغ مؤكد واحد مسجّل على الناشر');
  // لا حذف تلقائي
  ok((await q1(`select status from mangas where id='${mid}'`)) === 'approved', 'المانجا لم تُحذف تلقائياً بسبب البلاغ');
  // الكل / غير مؤكد
  await L.open(rev, '#/review/reports?s=all'); await rev.waitForSelector('[data-rid]');
  ok((await rev.locator('[data-rid]').count()) >= 3, 'عرض «الكل» يشمل المعالَجة');
  await rev.locator('[data-rid]:has-text("ألفاظ غير لائقة") button[data-s=unconfirmed]').click(); await askFill(rev, 'العبارة ليست مسيئة بعد الفحص');
  await rev.waitForSelector('[data-rid]:has-text("ألفاظ غير لائقة") .chip:has-text("غير مؤكد")');
  ok((await q1(`select status from reports where target_id='${badId}'`)) === 'unconfirmed', 'تعليم «غير مؤكد» يعمل');
  const conf2 = await q1(`select count(*) from reports where publisher_id is not null and status='confirmed'`); ok(+conf2 === 1, 'غير المؤكد لا يدخل في حساب الثقة');
  // زائر لا يستطيع قراءة البلاغات
  const anon = await L.rpcIn(rev, 'report_list', { p_status: 'all' }, null); ok(anon.status >= 400, 'الزائر لا يقرأ البلاغات (' + anon.status + ')');
  const u1rep = await L.rpcIn(r1, 'report_list', { p_status: 'all' }, tok1); ok(u1rep.status >= 400, 'العضو العادي لا يقرأ البلاغات (' + u1rep.status + ')');
  const u1set = await L.rpcIn(r1, 'report_set_status', { p_id: rid, p_status: 'closed' }, tok1); ok(u1set.status >= 400, 'العضو العادي لا يغيّر حالة بلاغ');

  log('إشراف التعليقات');
  await L.open(rev, '#/review/comments'); await rev.waitForSelector('h1');
  await rev.waitForFunction(() => document.querySelectorAll('[data-cid]').length >= 1 || document.querySelector('.empty'));
  ok((await rev.locator('[data-cid]:has-text("تعليق مسيء للاختبار")').count()) === 0, 'تعليق بلاغه «غير مؤكد» لا يبقى في قائمة «عليها بلاغات»');
  await L.open(rev, '#/review/comments?f=all'); await rev.waitForSelector('[data-cid]');
  ok((await rev.locator('[data-cid]:has-text("تعليق مسيء للاختبار")').count()) === 1, 'لكنه موجود في «الكل»');
  ok((await rev.locator('[data-cid]:has-text("تعليق عادي")').count()) === 1, 'والتعليق السليم أيضاً');
  await rev.locator('[data-cid]:has-text("تعليق مسيء") [data-act=cmHideMod]').click(); await rev.waitForSelector('.modal');
  await rev.fill('.modal #mt', 'قصير'); await rev.locator('.modal .acts button').last().click();
  ok(await rev.locator('.modal #merr').isVisible(), 'سبب الإخفاء القصير يُرفض');
  await rev.fill('.modal #mt', 'ألفاظ مسيئة تخالف قواعد المجتمع'); await rev.locator('.modal .acts button').last().click(); await rev.waitForSelector('.modal', { state: 'detached' });
  for (let i = 0; i < 40 && (await q1(`select hidden_at is not null from comments where id='${badId}'`)) !== 't'; i++) await rev.waitForTimeout(150);
  const hid = await q1(`select (hidden_at is not null)::text||'|'||hidden_reason from comments where id='${badId}'`); ok(/^true\|ألفاظ مسيئة/.test(hid), 'الإخفاء حُفظ مع السبب: ' + hid);
  // الآخرون لا يرونه
  const lc = async (pg, tok) => (await L.rpcIn(pg, 'list_comments', { p_manga: mid, p_chapter: null, p_page: 1, p_sort: 'new' }, tok)).body;
  const asVisitor = await lc(rev, null); const txt = JSON.stringify(asVisitor);
  ok(!txt.includes('تعليق مسيء للاختبار'), 'الزائر لا يستلم نص التعليق المخفي من الخادم'); ok(txt.includes('تعليق عادي'), 'التعليق السليم ما زال ظاهراً');
  await L.open(r1, '#/manga/' + mid); await r1.waitForSelector('#cm-box .cm'); await r1.waitForTimeout(300);
  ok(!(await r1.innerText('#cm-box')).includes('تعليق مسيء للاختبار'), 'القارئ الآخر لا يرى التعليق المخفي في الصفحة');
  // المخفية
  await L.open(rev, '#/review/comments?f=hidden'); await rev.waitForSelector('[data-cid]');
  ok((await rev.locator('[data-cid]').first().innerText()).includes('سبب الإخفاء: ألفاظ مسيئة'), 'قائمة المخفية تعرض السبب');
  await L.shot(rev, 'p5_comments_hidden');
  await rev.click('[data-cid]:has-text("ألفاظ مسيئة") [data-act=cmUnhideMod]');
  await rev.waitForFunction(() => !document.body.innerText.includes('سبب الإخفاء: ألفاظ'));
  ok((await q1(`select hidden_at is null from comments where id='${badId}'`)) === 't', 'إظهار التعليق يعمل');
  ok(JSON.stringify(await lc(rev, null)).includes('تعليق مسيء للاختبار'), 'التعليق عاد ظاهراً للجميع بعد الإظهار');
  const hiddenByUser = await L.rpcIn(r2, 'comment_hide', { p_id: fineId, p_reason: 'لا يحق لي ذلك' }, tok2); ok(hiddenByUser.status >= 400, 'العضو العادي لا يستطيع إخفاء تعليقات غيره');

  log('سجل القرارات');
  await L.open(rev, '#/review/history'); await rev.waitForSelector('.hist .h');
  const ht = await L.vtext(rev); ok(ht.includes('سيف الفجر') && /رُفض|رفض/.test(ht) && /قُبل|قبول|اعتماد/.test(ht), 'السجل يعرض الرفض والقبول السابقين');
  ok(!/\d+\.\d\d\b/.test(ht), 'أرقام الفصول بلا كسور زائدة (2.00)');
  await rev.selectOption('select[data-nav=d]', 'rejected'); await rev.waitForFunction(() => location.hash.includes('d=rejected'));
  await rev.waitForFunction(() => Array.from(document.querySelectorAll('.hist .h')).every(h => h.classList.contains('rejected')) && document.querySelectorAll('.hist .h').length >= 1);
  ok(true, 'تصفية السجل بالقرار «مرفوض» تعمل');
  await L.shot(rev, 'p5_history');

  // ---------- دورة حياة مانجا ناشر 2 ----------
  log('ناشر 2 يبني مانجا حقيقية (غلاف + فصل بصفحتين) ويرسلها');
  const p2c = await L.ctx('desktop'); const pub2 = await L.page(p2c, 'pub2'); await L.loginUI(pub2, U.pub2);
  await pub2.goto(L.APP + '#/dash/manga/new'); await pub2.waitForSelector('#mform');
  await pub2.fill('[name=title]', 'ظل القمر'); await pub2.fill('textarea[name=description]', 'فتاة تحمل لعنة قمرية قديمة تتحول بها إلى ظل يقتفي أثر من سرقوا ذاكرة قريتها.');
  await pub2.click('#gpick label:has-text("أكشن")'); await pub2.click('#gpick label:has-text("فانتازيا")');
  await pub2.selectOption('#mform [name=rights]', 'own');
  await pub2.setInputFiles('#cvf', IMG('cover2.jpg')); await pub2.waitForSelector('#cvprev img');
  await pub2.click('#mform button[type=submit]'); await pub2.waitForFunction(() => /#\/dash\/manga\/[0-9a-f-]{36}/.test(location.hash), null, { timeout: 15000 });
  await pub2.waitForSelector('[data-act=submitManga]'); const mid2 = (await L.hash(pub2)).match(UUID)[0];
  await pub2.click('a[href^="#/dash/chapter/new"] >> nth=0'); await pub2.waitForSelector('form[data-form=newChapter]'); await pub2.click('form[data-form=newChapter] button[type=submit]');
  await pub2.waitForFunction(() => /#\/dash\/chapter\/[0-9a-f-]{36}/.test(location.hash)); await pub2.waitForSelector('#pgs');
  const cidB = (await L.hash(pub2)).match(UUID)[0];
  await pub2.setInputFiles('#pgf', ['c3p1.jpg', 'c3p2.jpg'].map(IMG));
  await pub2.waitForFunction(() => document.querySelectorAll('.pgt').length === 2 && !document.querySelector('.pgt .prog') && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 30000 });
  await pub2.click('[data-act=savePages]'); await pub2.waitForTimeout(900);
  await pub2.goto(L.APP + '#/dash/manga/' + mid2); await L.ready(pub2); await pub2.waitForSelector('[data-act=submitManga]');
  await pub2.waitForFunction(() => !document.querySelector('[data-act=submitManga]').disabled, null, { timeout: 8000 });
  await pub2.click('[data-act=submitManga]'); await L.modalConfirm(pub2); await pub2.waitForFunction(() => document.body.innerText.includes('بانتظار المراجعة') || document.body.innerText.includes('قيد المراجعة'), null, { timeout: 8000 });
  ok((await q1(`select status from mangas where id='${mid2}'`)) === 'pending', 'المانجا قيد المراجعة');
  const covN = () => q1(`select count(*) from storage.objects where bucket_id='covers' and name like '${mid2}/%'`), pgN = () => q1(`select count(*) from storage.objects where bucket_id='pages' and name like '${cidB}/%'`);
  ok((await covN()) === '1' && (await pgN()) === '2', 'ملفات حقيقية في التخزين: غلاف 1 + صفحتان');

  log('المالك يؤرشف المانجا من لوحة الإدارة (السبب إلزامي)');
  const oc = await L.ctx('desktop'); const own = await L.page(oc, 'owner'); await L.loginUI(own, U.owner);
  await L.open(own, '#/admin?tab=mangas'); await own.waitForSelector('[data-mid]');
  await own.fill('#view input[name=q]', 'ظل القمر'); await own.click('#view form[data-form=admFilter] button'); await own.waitForFunction(() => location.hash.includes('q='));
  await own.waitForFunction(() => document.querySelectorAll('[data-mid]').length === 1 && document.querySelector('[data-mid]').dataset.title === 'ظل القمر');
  ok((await own.locator('[data-mid]').count()) === 1, 'بحث الأعمال يعمل');
  await own.click('[data-mid] [data-act=admArchive]'); await own.waitForSelector('.modal'); await own.fill('.modal #mt', 'لا'); await own.locator('.modal .acts button').last().click();
  ok(await own.locator('.modal #merr').isVisible(), 'سبب الأرشفة القصير يُرفض');
  await own.fill('.modal #mt', 'نسخة مسروقة من عمل منشور لدى جهة أخرى'); await own.locator('.modal .acts button').last().click(); await own.waitForSelector('.modal', { state: 'detached' });
  await own.waitForSelector('[data-mid] .st:has-text("مؤرشف")');
  ok((await q1(`select status||'|'||archive_kind||'|'||archive_reason from mangas where id='${mid2}'`)).startsWith('archived|deleted|نسخة مسروقة'), 'أُرشفت المانجا بالسبب');
  const vis = await L.rpcIn(rev, 'get_manga', { p_id: mid2 }, null); ok(vis.status === 200 && vis.body === null, 'الزائر لا يرى المانجا المؤرشفة (null من الخادم)');
  const srch = JSON.stringify((await L.rpcIn(rev, 'search_manga', { p_q: 'ظل القمر' }, null)).body); ok(!srch.includes('ظل القمر'), 'ولا تظهر في البحث العام');
  await L.open(pub2, '#/dash/manga/' + mid2); await pub2.waitForSelector('.alert.bad');
  ok((await L.vtext(pub2)).includes('نسخة مسروقة'), 'الناشر يرى سبب الأرشفة في صفحة المانجا');
  const nt = await q1(`select count(*) from notifications where title like '%ظل القمر%' and user_id=(select id from profiles where username='pub2')`); ok(+nt >= 1, 'وصل إشعار للناشر');
  // الطابور لا يعرض عملاً مؤرشفاً
  await L.open(rev, '#/review'); await rev.waitForSelector('h1'); await rev.waitForTimeout(400);
  ok(!(await L.vtext(rev)).includes('ظل القمر'), 'الطابور لا يعرض مانجا مؤرشفة');

  log('الأرشيف: بحث + استعادة (مراجع) — بلا زر حذف نهائي للمراجع');
  await L.open(rev, '#/review/archive'); await rev.waitForSelector('[data-aid]');
  ok((await rev.locator('[data-aid]:has-text("ظل القمر")').count()) === 1, 'المانجا في الأرشيف');
  ok((await rev.locator('[data-act=archPurge]').count()) === 0, 'المراجع لا يرى زر الحذف النهائي');
  await rev.fill('#view input[name=q]', 'غير موجود'); await rev.click('#view form[data-form=archSearch] button'); await rev.waitForFunction(() => location.hash.includes('q='));
  await rev.waitForSelector('.empty'); ok((await rev.locator('[data-aid]').count()) === 0, 'بحث الأرشيف يُصفّي');
  await L.open(rev, '#/review/archive?q=' + encodeURIComponent('ظل') + '&k=deleted'); await rev.waitForSelector('[data-aid]');
  const purgeByRev = await L.rpcIn(rev, 'archive_purge', { p_id: mid2 }, await L.token(rev)); ok(purgeByRev.status >= 400, 'الخادم يمنع المراجع من الحذف النهائي (' + purgeByRev.status + ')');
  await rev.click('[data-aid] [data-act=archRestore]'); await L.modalConfirm(rev); await rev.waitForFunction(() => !document.querySelector('[data-aid]'));
  ok((await q1(`select status from mangas where id='${mid2}'`)) === 'pending', 'الاستعادة تعيدها لطابور المراجعة');
  ok((await q1(`select event from review_log where manga_id='${mid2}' order by id desc limit 1`)) === 'restored', 'حدث «استُعيدت» في السجل');
  await L.open(rev, '#/review'); await rev.waitForSelector('h1'); await rev.waitForFunction(() => document.body.innerText.includes('ظل القمر'), null, { timeout: 8000 });
  ok(true, 'تظهر في طابور المراجعة بعد الاستعادة');
  await L.open(pub2, '#/dash/manga/' + mid2); await pub2.waitForSelector('[data-act=deleteManga]'); ok((await q1(`select count(*) from storage.objects where bucket_id='pages' and name like '${cidB}/%'`)) === '2', 'ملفات الصفحات سليمة بعد الاستعادة');

  log('الناشر ينقل المانجا للأرشيف (سبق إرسالها → لا حذف نهائي) ثم المالك يحذف نهائياً');
  await pub2.click('[data-act=deleteManga]'); await L.modalConfirm(pub2); await pub2.waitForFunction(() => location.hash === '#/dash');
  const stNow = await q1(`select status||'|'||coalesce(archive_kind,'') from mangas where id='${mid2}'`); ok(stNow === 'archived|deleted', 'حذف الناشر ينقلها للأرشيف (لا حذف نهائي): ' + stNow);
  await L.open(own, '#/review/archive'); await own.waitForSelector('[data-aid]'); ok((await own.locator('[data-aid]:has-text("ظل القمر") [data-act=archPurge]').count()) === 1, 'المالك يرى زر الحذف النهائي');
  const hist = await own.locator('[data-aid]:has-text("ظل القمر") details summary').innerText(); ok(/\(\d+\)/.test(hist), 'سجل قرارات المانجا مرفق: ' + hist);
  await own.click('[data-aid]:has-text("ظل القمر") [data-act=archPurge]'); await L.modalConfirm(own);
  await own.waitForFunction(() => !document.body.innerText.includes('ظل القمر'), null, { timeout: 8000 });
  ok((await q1(`select count(*) from mangas where id='${mid2}'`)) === '0', 'حُذفت نهائياً من القاعدة');
  ok((await q1(`select count(*) from chapters where manga_id='${mid2}'`)) === '0', 'وحُذفت فصولها');
  await own.waitForTimeout(800);
  ok((await covN()) === '0' && (await pgN()) === '0', 'وحُذفت ملفاتها من التخزين: غلاف ' + (await covN()) + ' / صفحات ' + (await pgN()));
  const aud = await q1("select string_agg(action, ',' order by id) from audit_log where action like 'manga.%' or action like 'report.%' or action like 'comment.%'"); console.log('   audit:', aud);
  ok(/manga\.archive/.test(aud) && /manga\.purge/.test(aud) && /report\.confirmed/.test(aud) && /comment\.hide/.test(aud) && /comment\.unhide/.test(aud), 'سجل الإدارة يحوي أرشفة وحذف نهائي وتأكيد بلاغ وإخفاء/إظهار تعليق');

  await L.close();
  process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.error('CRASH', e); await L.crashShots(); process.exit(2); });
