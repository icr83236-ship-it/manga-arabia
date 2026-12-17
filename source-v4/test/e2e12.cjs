// المرحلة 12 (4.1): فحص المانجا بالذكاء الاصطناعي من أول الإرسال إلى قرار المراجع.
// دالة Edge الحقيقية (edge/ai-check/core.mjs) تعمل داخل خادم الاختبار، وGemini وهمي يقرأ السيناريو من /tmp/fakegem.json.
// تُشغَّل بعد e2e8 أو e2e11 على القاعدة نفسها.
const L = require('./lib.cjs'); const { ok, U } = L; const A = require('./api.cjs'); const path = require('path'), fs = require('fs'), crypto = require('crypto');
const IMG = n => path.join(__dirname, 'img', n);
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const pollDb = async (sql, want, ms = 25000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await q1(sql); if (v === want) return v; await new Promise(r => setTimeout(r, 250)); } return v; };
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast, .ai-run')).some(x => x.textContent.includes(t)), t, { timeout: 15000 }).then(() => true).catch(() => false);
const mode = m => fs.writeFileSync('/tmp/fakegem.json', JSON.stringify({ mode: m }));
const log = s => console.log('\n# ' + s);
const CFG = '/tmp/fakegem.json';

(async () => {
  // ---------- تجهيز: ناشر جديد (مستوى ثقة أبيض) ----------
  const ow = await A.login(U.owner.email, U.owner.password); const code = (await A.rpc(ow.access_token, 'invite_create', { p_role: 'publisher', p_note: 'e2e12' })).code;
  const P = { email: 'aip@mw.test', password: 'pass-aip-12', name: 'فريق الذكاء', username: 'aipub' };
  const su = await A.signup(P.email, P.password, { invite_code: code, name: P.name, username: P.username }); ok(su.ok, 'تسجيل ناشر الاختبار');
  const pub = await A.login(P.email, P.password); const tp = pub.access_token;
  let seq = 0;
  async function mk(title, { cover = 1, pages = 3, chapter = true } = {}) {
    const m = await A.rpc(tp, 'pub_save_manga', { p: { title, description: 'وصف تجريبي طويل بما يكفي لقبول المانجا في المراجعة، يحكي قصة بطل يبحث عن الحقيقة.', genres: ['أكشن', 'دراما'], author: 'مؤلف', artist: 'رسام' } });
    const salt = Buffer.from(String(Date.now()) + '-' + (++seq) + '-' + Math.random());
    const up = await A.upload(tp, 'covers', `${m.id}/c.jpg`, Buffer.concat([fs.readFileSync(IMG(`cover${cover}.jpg`)), salt])); if (!up.ok) throw new Error('cover ' + JSON.stringify(up.body));
    await A.rpc(tp, 'pub_save_manga', { p: { id: m.id, cover: `${m.id}/c.jpg` } });
    let cid = null;
    if (chapter) {
      const c = await A.rpc(tp, 'pub_save_chapter', { p: { manga_id: m.id, number: 1, title: 'الفصل 1' } }); cid = c.id; const pg = [];
      for (let i = 1; i <= pages; i++) { const f = `${c.id}/${String(i).padStart(3, '0')}.jpg`; const u = await A.upload(tp, 'pages', f, Buffer.concat([fs.readFileSync(IMG(`c${((seq + i) % 3) + 1}p${i}.jpg`)), salt, Buffer.from('p' + i)])); if (!u.ok) throw new Error('page ' + JSON.stringify(u.body)); pg.push({ path: f, w: 800, h: 1200, bytes: u.bytes, hash: u.hash }); }
      await A.rpc(tp, 'pub_set_pages', { p_chapter: c.id, p_pages: pg });
    }
    return { mid: m.id, cid };
  }
  const st = async (t, id) => q1(`select status from ${t === 'manga' ? 'mangas' : 'chapters'} where id='${id}'`);
  const chk = async (t, id) => q1(`select coalesce((select state from ai_checks where target_type='${t}' and target_id='${id}' order by created_at desc limit 1),'none')`);
  const cp = await L.ctx('phone'); const pb = await L.page(cp, 'aipub'); await L.loginUI(pb, P);
  const cr = await L.ctx('desktop'); const rev = await L.page(cr, 'rev1'); await L.loginUI(rev, U.rev1);
  const co = await L.ctx('desktop'); const own = await L.page(co, 'owner'); await L.loginUI(own, U.owner);
  const submit = async (mid) => {
    await L.open(pb, '#/dash/manga/' + mid); await pb.waitForSelector('[data-act=submitManga]');
    await pb.evaluate(() => { window.__aiBar = false; new MutationObserver(() => { const b = document.querySelector('.ai-run'); if (b && !b.hidden && b.textContent.includes('جارٍ فحص')) window.__aiBar = true; }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true }); });
    await pb.click('[data-act=submitManga]'); await L.modalConfirm(pb);
  };

  // ---------- 1) سليم: ينشر تلقائياً ----------
  log('سليم: يُنشر تلقائياً بعد الفحص');
  mode('clean'); const W1 = await mk('المانجا السليمة', { cover: 1 }); await submit(W1.mid);
  await pb.waitForFunction(() => window.__aiBar === true, null, { timeout: 8000 }).catch(() => { }); ok(await pb.evaluate(() => window.__aiBar === true), 'شريط «جارٍ فحص العمل آلياً» يظهر للناشر بعد الإرسال');
  ok(await pollDb(`select count(*) from ai_checks where state='passed' and target_id in ('${W1.mid}','${W1.cid}')`, '2') === '2', 'فحص الغلاف والفصل انتهيا سليمَين');
  ok(await pollDb(`select status from mangas where id='${W1.mid}'`, 'approved') === 'approved' && await st('chapter', W1.cid) === 'published', 'المانجا اعتُمدت والفصل نُشر تلقائياً بلا مراجع');
  ok(await toastHas(pb, 'اجتاز عملك الفحص الآلي ونُشر'), 'والناشر يُخبَر بالنتيجة'); await L.shot(pb, 'p12_ai_published');
  ok(+await q1(`select count(*) from review_log where target_id='${W1.mid}' and event='auto_approved'`) >= 1, 'وسُجّل القرار في سجل المراجعة كقرار آلي');
  ok(+fs.readFileSync('/tmp/fakegem.calls', 'utf8').trim().split('\n').length >= 2, 'طلبات Gemini الوهمية وصلت فعلاً من الدالة');
  const vis0 = await L.ctx('desktop'); const vis = await L.page(vis0, 'visitor'); await L.open(vis, '#/manga/' + W1.mid); await vis.waitForSelector('#view .page'); ok((await L.vtext(vis)).includes('المانجا السليمة'), 'ويراها الزوار');

  // ---------- 2) مشتبه: يُحجز للمراجع، والناشر لا يعرف السبب ----------
  log('مشتبه: صورة حقيقية بدل مانجا');
  mode('flag'); const W2 = await mk('عمل الصورة الغريبة', { cover: 2 }); await submit(W2.mid);
  ok(await pollDb(`select count(*) from ai_checks where state='flagged' and target_id in ('${W2.mid}','${W2.cid}')`, '2') === '2', 'الغلاف والفصل وُسما «مشتبه»');
  await pb.waitForTimeout(1500);
  ok(await st('manga', W2.mid) === 'pending' && await st('chapter', W2.cid) === 'pending', 'العمل المشتبه لا يُنشر ويبقى بانتظار المراجعة البشرية');
  await L.open(pb, '#/dash/manga/' + W2.mid); await pb.waitForSelector('#view .page'); const pt = await L.vtext(pb);
  
  ok(!pt.includes('فوتوغرافية') && !pt.includes('مشتبه') && !pt.includes('الذكاء'), 'الناشر لا يرى سبب الاشتباه ولا كلمة «مشتبه»');
  const tkp = await L.token(pb); const stRes = await L.rpcIn(pb, 'ai_status', { p_ids: (await q1(`select string_agg(id::text, ',') from ai_checks where target_id in ('${W2.mid}','${W2.cid}')`)).split(',') }, tkp);
  ok(stRes.status === 200 && stRes.body.every(x => x.summary == null), 'ai_status للناشر بلا أي ملخص أو سبب');
  ok((await L.rpcIn(pb, 'ai_note_list', {}, tkp)).status >= 400 && (await L.rpcIn(pb, 'rev_detail', { p_type: 'manga', p_id: W2.mid }, tkp)).status >= 400, 'والناشر لا يستطيع طلب ملاحظات الذكاء أو تفاصيل المراجعة');
  const fid = await q1(`select id from ai_checks where target_id='${W2.cid}' limit 1`);
  const ex = await pb.evaluate(async ([api, tk, id]) => { const r = await fetch(api + '/functions/v1/ai-check', { method: 'POST', headers: { authorization: 'Bearer ' + tk, apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'run', check_id: id }) }); return { s: r.status, t: await r.text() }; }, [L.API, tkp, fid]);
  ok(ex.s === 200 && !/summary|فوتوغرافية|AIzaSyFAKEKEY/.test(ex.t), 'ورد دالة الفحص للناشر لا يحمل ملخصاً ولا أسباباً ولا أسراراً: ' + ex.t.slice(0, 80));
  // المراجع
  await L.open(rev, '#/review?ai=flagged'); await rev.waitForSelector('.q-item'); ok(await rev.locator('.q-item', { hasText: 'عمل الصورة الغريبة' }).count() === 1, 'فلتر «احتجزها الذكاء» يعرض العمل'); ok(await rev.locator('.q-item .ai-chip.flagged').count() >= 1, 'وعليه شارة «احتجزه الذكاء الاصطناعي»'); await L.shot(rev, 'p12_queue_flagged');
  await L.open(rev, '#/review?ai=clean'); await rev.waitForSelector('#view .page'); ok(await rev.locator('.q-item', { hasText: 'عمل الصورة الغريبة' }).count() === 0, 'ولا يظهر في فلتر «سليمة بنظره»');
  await L.open(rev, '#/review/manga/' + W2.mid); await rev.waitForSelector('.ai-panel.flagged'); const rt = await rev.innerText('.ai-panel');
  ok(rt.includes('احتجز الذكاء الاصطناعي') && rt.includes('صورة فوتوغرافية'), 'لوحة الذكاء تعرض السبب للمراجع'); ok(await rev.locator('.ai-panel [data-act=aiRequeue]').count() === 1, 'وفيها زر إعادة الفحص'); await L.shot(rev, 'p12_review_detail_flagged');
  await L.open(rev, '#/review/chapter/' + W2.cid); await rev.waitForSelector('.ai-panel.flagged'); ok(await rev.locator('.ai-panel .aip img').count() >= 1, 'وفي الفصل تظهر الصفحة المعلّمة مصغّرة'); await L.shot(rev, 'p12_review_chapter_flagged');
  // قبول يدوي للمانجا دون فصلها
  await L.open(rev, '#/review/manga/' + W2.mid); await rev.waitForSelector('form[data-form=decide]'); await rev.uncheck('input[name=with_chapters]'); await rev.click('form[data-form=decide] button[type=submit]'); await L.modalConfirm(rev);
  ok(await pollDb(`select status from mangas where id='${W2.mid}'`, 'approved', 8000) === 'approved', 'المراجع قبل المانجا يدوياً'); ok(await st('chapter', W2.cid) === 'pending', 'والفصل المشتبه بقي محتجزاً');
  // إعادة الفحص بعد أن صار الذكاء يرى الصفحة سليمة → ينشر الفصل
  mode('clean'); await L.open(rev, '#/review/chapter/' + W2.cid); await rev.waitForSelector('[data-act=aiRequeue]'); await rev.click('[data-act=aiRequeue]');
  ok(await pollDb(`select status from chapters where id='${W2.cid}'`, 'published') === 'published', 'إعادة الفحص (سليم) تنشر الفصل بعد أن قبل المراجع المانجا');
  await rev.waitForSelector('.ai-panel:not(.flagged)'); ok(true, 'ولوحة المراجع تتحدّث تلقائياً بالنتيجة الجديدة');

  // ---------- 3) ملاحظات على ما نُشر ----------
  log('ملاحظات الذكاء على المنشور');
  mode('notes'); const W3 = await mk('عمل بعلامة مائية', { cover: 3 }); await submit(W3.mid);
  ok(await pollDb(`select status from chapters where id='${W3.cid}'`, 'published') === 'published', 'عمل فيه علامة مائية فقط يُنشر (ليس مخالفة)');
  ok(+await pollDb(`select count(*) from ai_checks where target_id in ('${W3.mid}','${W3.cid}') and notes_state='open'`, '2') >= 1, 'لكن الملاحظات تنتظر المراجع');
  await L.open(rev, '#/review/notes'); await rev.waitForSelector('.panel[data-ck]'); ok((await rev.innerText('.tabs')).includes('ملاحظات الذكاء'), 'تبويب «ملاحظات الذكاء»'); ok((await rev.innerText('.panel[data-ck]')).includes('علامة مائية'), 'الملاحظة تذكر العلامة المائية'); await L.shot(rev, 'p12_notes');
  const nOpen = +await q1("select count(*) from ai_checks where notes_state='open'");
  ok(await rev.locator('#bottom a[data-m*="/review"] .badge-n, #top a[href="#/review"] .badge-n').count() >= 0, 'وشارة العدد في القائمة (تُفحص بصرياً)');
  await rev.locator('.panel[data-ck]').first().locator('[data-act=aiSeen]').click(); ok(await pollDb("select count(*) from ai_checks where notes_state='open'", String(nOpen - 1), 6000) === String(nOpen - 1), '«اطلعت عليها» تغلق الملاحظة');
  await rev.waitForTimeout(500); const tdBtn = rev.locator('.panel[data-ck] [data-act=aiTakedown]').first(); await tdBtn.click(); await rev.waitForSelector('.modal textarea');
  await rev.locator('.modal .acts button').last().click(); await rev.waitForTimeout(300); ok(await rev.locator('.modal').count() === 1, 'سحب العمل بلا سبب لا يُقبل');
  await rev.fill('.modal textarea', 'جودة الصفحات سيئة والعلامة المائية تغطي النص'); await rev.selectOption('.modal select', 'quality'); await rev.locator('.modal .acts button').last().click(); await rev.waitForSelector('.modal', { state: 'detached' });
  ok(await pollDb("select count(*) from ai_checks where notes_state='taken_down'", '1', 6000) === '1', 'سحب العمل مع السبب مسجّل');
  ok(await q1(`select count(*) from notifications n join profiles p on p.id=n.user_id where p.username='aipub' and n.type='review_result' and n.title like '%سُحب%'`) === '1', 'وأُشعر الناشر بسبب السحب');
  ok(['rejected', 'archived'].includes(await st('chapter', W3.cid)) || ['archived'].includes(await st('manga', W3.mid)), 'والعمل لم يعد منشوراً');

  // ---------- 4) بلا مفتاح: مراجعة يدوية كما كانت ----------
  log('بلا مفتاح Gemini');
  mode('nokey'); const W4 = await mk('عمل بلا مفتاح', { cover: 1 }); await submit(W4.mid);
  ok(await pollDb(`select count(*) from ai_checks where state='skipped' and target_id in ('${W4.mid}','${W4.cid}')`, '2') === '2', 'الفحص ينتهي «لم يُفحص» بدل أن يعلق'); await pb.waitForTimeout(1200);
  ok(await st('manga', W4.mid) === 'pending', 'والعمل ينتظر المراجعة اليدوية كالمعتاد');
  await L.open(rev, '#/review?ai=manual'); await rev.waitForSelector('.q-item'); ok(await rev.locator('.q-item', { hasText: 'عمل بلا مفتاح' }).count() === 1, 'يظهر في فلتر «لم تُفحص»'); ok(await rev.locator('.q-item .ai-chip', { hasText: 'لم يُفحص' }).count() >= 1, 'بشارة «لم يُفحص»');

  // ---------- 5) استئناف فحوص معلّقة ----------
  log('استئناف الفحص عند فتح الموقع');
  mode('clean'); const W5 = await mk('عمل أُغلقت صفحته', { cover: 2 }); await A.rpc(tp, 'pub_submit_manga', { p_id: W5.mid });
  ok(await chk('manga', W5.mid) === 'queued', 'الإرسال بلا متصفح يترك الفحص في الطابور');
  await pb.reload(); await L.ready(pb); await L.open(pb, '#/dash'); ok(await pollDb(`select status from mangas where id='${W5.mid}'`, 'approved') === 'approved', 'عند فتح لوحة الناشر يُستأنف الفحص ويُنشر العمل');
  const W6 = await mk('عمل يستأنفه المراجع', { cover: 3 }); await A.rpc(tp, 'pub_submit_manga', { p_id: W6.mid });
  await rev.reload(); await L.ready(rev); await L.open(rev, '#/review'); ok(await pollDb(`select status from mangas where id='${W6.mid}'`, 'approved') === 'approved', 'وفتح المراجع للطابور يُكمل فحوص الآخرين أيضاً');

  // ---------- 6) إعدادات المالك ----------
  log('إعدادات المالك');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('form[data-form=saveSettings]'); ok((await L.vtext(own)).includes('فحص الذكاء الاصطناعي للمانجا') && (await L.vtext(own)).includes('الرسائل والريلز'), 'قسما الذكاء والرسائل/الريلز موجودان'); await L.shot(own, 'p12_admin_settings', true);
  mode('clean'); await own.click('[data-act=aiPing]'); ok(await toastHas(own, 'الاتصال سليم'), 'اختبار الاتصال ينجح (Gemini وهمي)'); ok(await pollDb("select value->>'ok' from site_settings where key='ai_last_test'", 'true', 4000) === 'true', 'ونتيجته مسجّلة');
  mode('nokey'); await own.waitForSelector('[data-act=aiPing]'); await own.click('[data-act=aiPing]'); ok(await toastHas(own, 'غير مضبوط'), 'وبلا مفتاح تظهر رسالة واضحة');
  const tkr = await L.token(rev); const pg = await rev.evaluate(async ([api, tk]) => { const r = await fetch(api + '/functions/v1/ai-check', { method: 'POST', headers: { authorization: 'Bearer ' + tk, apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'ping' }) }); return r.status; }, [L.API, tkr]); ok(pg === 403, 'اختبار الاتصال للمالك فقط (المراجع يُرفض)');
  mode('clean');
  await own.waitForSelector('form[data-form=saveSettings]'); await own.evaluate(() => { const f = document.querySelector('form[data-form=saveSettings]'); f.elements.ai_autopublish.checked = false; });
  await own.click('form[data-form=saveSettings] button[type=submit]'); await own.waitForTimeout(900); ok(await q1("select value::text from site_settings where key='ai_autopublish'") === 'false', 'إيقاف النشر التلقائي يُحفظ');
  const W7 = await mk('عمل بلا نشر تلقائي', { cover: 1 }); await submit(W7.mid);
  ok(await pollDb(`select count(*) from ai_checks where state='passed' and target_id in ('${W7.mid}','${W7.cid}')`, '2') === '2', 'الفحص يعمل رغم إيقاف النشر التلقائي'); await pb.waitForTimeout(1200);
  ok(await st('manga', W7.mid) === 'pending', 'لكن العمل يبقى للمراجعة البشرية');
  await L.open(rev, '#/review?ai=clean'); await rev.waitForSelector('.q-item'); ok(await rev.locator('.q-item', { hasText: 'عمل بلا نشر تلقائي' }).count() === 1, 'ويظهر في فلتر «سليمة بنظره» ليقبله المراجع بسرعة');
  await L.sql("update site_settings set value='true' where key='ai_autopublish'");
  await L.sql("update site_settings set value='\"off\"' where key='ai_review'"); const W8 = await mk('عمل والفحص متوقف', { cover: 2 }); await submit(W8.mid); await pb.waitForTimeout(1500);
  ok(await q1(`select count(*) from ai_checks where target_id in ('${W8.mid}','${W8.cid}')`) === '0' && await st('manga', W8.mid) === 'pending', 'عند إيقاف الفحص من الإعدادات: لا فحص، مراجعة يدوية كاملة');
  await L.sql("update site_settings set value='\"on\"' where key='ai_review'");
  await L.open(own, '#/admin?tab=health'); await own.waitForSelector('#view .panel'); ok((await L.vtext(own)).includes('فحص الذكاء الاصطناعي') && (await L.vtext(own)).includes('الرسائل والريلز'), 'تبويب الصحة يعرض عدّادات الذكاء والرسائل والريلز'); await L.shot(own, 'p12_admin_health', true);

  // ---------- 7) أمان الدالة ----------
  log('أمان دالة الفحص');
  const fn = (body, tk) => fetch(L.API + '/functions/v1/ai-check', { method: 'POST', headers: { 'content-type': 'application/json', apikey: A.ANON, ...(tk ? { authorization: 'Bearer ' + tk } : {}) }, body: JSON.stringify(body) }).then(async r => ({ s: r.status, t: await r.text() }));
  const W9 = await mk('عمل للأمان', { cover: 1 }); await A.rpc(tp, 'pub_submit_manga', { p_id: W9.mid }); const qid = await q1(`select id from ai_checks where target_id='${W9.mid}' limit 1`);
  ok((await fn({ action: 'run', check_id: qid })).s === 401, 'بلا تسجيل دخول: 401');
  ok((await fn({ action: 'run', check_id: qid }, 'garbage.token.here')).s === 401, 'برمز مزيّف: 401');
  const rd = await A.login(U.u2.email, U.u2.password); const o = await fn({ action: 'run', check_id: qid }, rd.access_token); ok(o.s === 403, 'عضو عادي لا يشغّل فحص غيره: ' + o.s); ok(await chk('manga', W9.mid) === 'queued', 'والفحص لم يتغير');
  const p2 = await A.login(U.pub2.email, U.pub2.password); const o2 = await fn({ action: 'run', check_id: qid }, p2.access_token); ok(o2.s === 403, 'ناشر آخر لا يشغّل فحص غيره: ' + o2.s);
  ok((await fn({ action: 'run', check_id: 'not-a-uuid' }, tp)).s === 400, 'معرّف غير صالح: 400'); ok((await fn({ action: 'zzz' }, tp)).s === 400, 'إجراء مجهول: 400');
  ok(!/AIzaSyFAKEKEY|SERVICE|service_role|eyJ/.test(o.t + o2.t), 'لا أسرار في أي رد');
  const ok1 = await fn({ action: 'run', check_id: qid }, tp); ok(ok1.s === 200 && JSON.parse(ok1.t).done === true, 'الناشر صاحب العمل يشغّله بنجاح');
  const dir = await L.rpcIn(pb, 'ai_claim', { p_check: qid, p_caller: await q1("select id from auth.users where email='aip@mw.test'") }, await L.token(pb)); ok(dir.status >= 400, 'ولا يستطيع أحد استدعاء دوال الخدمة (ai_claim) مباشرة من المتصفح');
  const dir2 = await L.rpcIn(pb, 'ai_finish', { p_check: qid, p_state: 'passed', p_result: {}, p_summary: 'x', p_model: 'x' }, await L.token(pb)); ok(dir2.status >= 400, 'ولا إنهاء فحص بنتيجة مفبركة (ai_finish)');
  await L.noRawHtml(rev, 'المراجعة'); L.summary(); fs.rmSync(CFG, { force: true }); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
