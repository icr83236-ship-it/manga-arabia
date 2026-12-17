// المرحلة 15 (4.1): المالك يلصق مفتاح Gemini في صفحة الإدارة (بدون لوحة Supabase) فيُحفظ ويُختبر تلقائياً.
// تُشغَّل بعد e2e12 (أو بعد e2e1) على القاعدة نفسها. دالة ai-check الحقيقية تعمل داخل خادم الاختبار وGemini وهمي.
const L = require('./lib.cjs'); const { ok, U } = L; const fs = require('fs');
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const log = s => console.log('\n# ' + s);
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: 15000 }).then(() => true).catch(() => false);
const mode = m => fs.writeFileSync('/tmp/fakegem.json', JSON.stringify({ mode: m }));
const GOOD = 'AQ.E2EGOODKEY0123456789abcdefghijklmnopqrst';
const BAD = 'AQ.E2EBADKEY0123456789abcdefghijklmnopqrstuv';
const lastKeys = () => { try { return fs.readFileSync('/tmp/fakegem.keys', 'utf8').trim().split('\n'); } catch { return []; } };
(async () => {
  await L.sql("delete from public.private_secrets");
  const A0 = +(await q1("select count(*) from public.audit_log where action in ('ai.key_set','ai.key_clear')"));
  const co = await L.ctx('phone', { viewport: { width: 360, height: 780 }, screen: { width: 360, height: 780 } }); const own = await L.page(co, 'owner'); await L.loginUI(own, U.owner);
  const wide = await L.ctx('desktop'); const own2 = await L.page(wide, 'owner2'); await L.loginUI(own2, U.owner);

  log('الواجهة: خانة المفتاح في إعدادات المالك');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('form[data-form=aiKeySave]');
  let t = await L.vtext(own); ok(t.includes('مفتاح الذكاء الاصطناعي (Gemini)') && t.includes('لم يُحفظ مفتاح بعد'), 'الخانة ظاهرة والحالة: لا مفتاح');
  ok(await own.locator('#ai_key').isVisible() && await own.locator('[data-act=aiKeyClear]').count() === 0, 'خانة اللصق ظاهرة ولا يوجد زر حذف قبل الحفظ');
  const ov = await own.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); ok(ov, 'لا تمرير أفقي بعرض 360');
  await own.locator('form[data-form=aiKeySave]').scrollIntoViewIfNeeded(); await own.evaluate(() => window.scrollBy(0, -260)); await L.shot(own, 'p15_key_empty');

  log('بلا مفتاح أبداً: اختبار الاتصال يشرح أين يُلصق');
  mode('nokey'); await own.click('[data-act=aiPing]'); ok(await toastHas(own, 'غير مضبوط'), 'رسالة واضحة'); ok(await toastHas(own, 'خانة'), 'تذكر خانة «مفتاح Gemini»');

  log('اللصق: أمر curl كامل يكفي (يستخرج الموقع المفتاح)');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('#ai_key');
  const blob = `curl "https://generativelanguage.googleapis.com/v1beta/interactions" \\\n  -H 'Content-Type: application/json' \\\n  -H 'x-goog-api-key: ${GOOD}' \\\n  -X POST -d '{"model":"gemini-4-hydrogen"}'`;
  mode('clean'); fs.writeFileSync('/tmp/fakegem.keys', '');
  await own.fill('#ai_key', blob); await own.click('form[data-form=aiKeySave] button.primary');
  ok(await toastHas(own, 'الاتصال سليم'), 'يُحفظ ثم يُختبر تلقائياً: «الاتصال سليم»');
  ok(await q1("select value from public.private_secrets where key='gemini_api_key'") === GOOD, 'المخزَّن هو المفتاح وحده نظيفاً (بلا كلام curl)');
  await own.waitForFunction(() => document.body.innerText.includes('المفتاح محفوظ'), null, { timeout: 8000 }); t = await L.vtext(own);
  ok(t.includes(GOOD.slice(-4)) && !t.includes(GOOD) && !t.includes('E2EGOODKEY'), 'تظهر آخر 4 رموز فقط ولا يظهر المفتاح');
  ok(await own.locator('#ai_key').inputValue() === '', 'الخانة تُفرَّغ بعد الحفظ');
  ok(await own.locator('[data-act=aiKeyClear]').count() === 1, 'يظهر زر حذف المفتاح');
  ok(lastKeys().some(k => GOOD.endsWith(k)), 'اختبار الاتصال استعمل مفتاح الموقع وليس سرّ الدالة (الأولوية للمحفوظ)');
  ok((await q1("select value->>'ok' from site_settings where key='ai_last_test'")) === 'true', 'ونتيجة الاختبار مسجّلة');
  await own.waitForTimeout(3500); await own.locator('form[data-form=aiKeySave]').scrollIntoViewIfNeeded(); await own.evaluate(() => window.scrollBy(0, -260)); await L.shot(own, 'p15_key_saved');

  log('المفتاح لا يخرج من الخادم');
  const raw = await own.evaluate(async ([api, k]) => { const r = await fetch(api + '/rest/v1/private_secrets?select=*', { headers: { apikey: window.MW_CONFIG.key, authorization: 'Bearer ' + k } }); return r.status + ' ' + (await r.text()).slice(0, 120); }, [L.API, await L.token(own)]);
  ok(!raw.includes('E2EGOODKEY') && /^(401|403|404)/.test(raw), 'الجدول لا يُقرأ عبر REST حتى بجلسة المالك: ' + raw.slice(0, 60));
  const st = await own.evaluate(async ([api, k]) => { const r = await fetch(api + '/rest/v1/rpc/ai_key_get', { method: 'POST', headers: { apikey: window.MW_CONFIG.key, authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: '{}' }); return r.status + ' ' + (await r.text()).slice(0, 100); }, [L.API, await L.token(own)]);
  ok(!st.includes('E2EGOODKEY') && /^(401|403|404)/.test(st), 'ولا دالة القراءة (لدالة Edge فقط): ' + st.slice(0, 60));

  log('مفتاح مرفوض من Google: رسالة واضحة، ومقطوع بنقاط: يُرفض');
  await own.fill('#ai_key', BAD); await own.click('form[data-form=aiKeySave] button.primary');
  ok(await toastHas(own, 'لم ينجح') && await toastHas(own, 'مرفوض'), 'المفتاح الخاطئ: «حُفظ لكنه لم ينجح … مرفوض»');
  await own.waitForFunction(() => document.body.innerText.includes(String.fromCharCode(0x0645) + 'حفوظ') || true);
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('#ai_key');
  await own.fill('#ai_key', 'AQ.SyntheticTruncatedKeyAbcdefghij...'); await own.click('form[data-form=aiKeySave] button.primary');
  ok(await toastHas(own, 'لم أجد مفتاحاً'), 'المقطوع بنقاط: «لم أجد مفتاحاً داخل النص» ويشرح كيف ينسخ');
  ok((await q1("select value from public.private_secrets where key='gemini_api_key'")) === BAD, 'الرفض لا يمس المحفوظ');
  await own.fill('#ai_key', 'hello'); await own.click('form[data-form=aiKeySave] button.primary'); ok(await toastHas(own, 'لم أجد مفتاحاً'), 'نص عادي مرفوض');

  log('الفحص الفعلي يعمل بالمفتاح المحفوظ');
  fs.writeFileSync('/tmp/fakegem.keys', ''); mode('clean');
  const cnt0 = +(await q1("select count(*) from public.ai_checks"));
  const body = await own.evaluate(async ([api, tk]) => { const r = await fetch(api + '/functions/v1/ai-check', { method: 'POST', headers: { authorization: 'Bearer ' + tk, apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'ping' }) }); return r.json(); }, [L.API, await L.token(own)]);
  ok(body.ok === false && /مرفوض/.test(body.message) && lastKeys().some(k => BAD.endsWith(k)), 'ping عبر الواجهة البرمجية يستعمل المفتاح المحفوظ (الخاطئ هنا فيُرفض)');
  ok(!JSON.stringify(body).includes('E2EBADKEY'), 'والرد لا يكشف المفتاح'); void cnt0;

  log('غير المالك لا يرى الخانة ولا يستدعي الدوال');
  const rv = await L.page(await L.ctx('desktop'), 'rev'); await L.loginUI(rv, U.rev1); const tk = await L.token(rv);
  const res = await rv.evaluate(async ([api, tk, key]) => { const o = {}; for (const f of ['ai_key_status', 'ai_key_clear']) { const r = await fetch(api + '/rest/v1/rpc/' + f, { method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + tk, 'content-type': 'application/json' }, body: '{}' }); o[f] = r.status; } const r2 = await fetch(api + '/rest/v1/rpc/ai_key_set', { method: 'POST', headers: { apikey: key, authorization: 'Bearer ' + tk, 'content-type': 'application/json' }, body: JSON.stringify({ p_value: 'AQ.REVIEWERTRYTOSETKEY0123456789abcdef' }) }); o.set = r2.status; return o; }, [L.API, tk, await rv.evaluate(() => window.MW_CONFIG.key)]);
  ok(res.ai_key_status >= 400 && res.ai_key_clear >= 400 && res.set >= 400, 'المراجع مرفوض: ' + JSON.stringify(res));
  ok(!(await q1("select value from public.private_secrets where key='gemini_api_key'")).includes('REVIEWER'), 'ولم يتغير المفتاح');

  log('حذف المفتاح');
  await L.open(own2, '#/admin?tab=settings'); await own2.waitForSelector('[data-act=aiKeyClear]'); await own2.click('[data-act=aiKeyClear]'); await L.modalConfirm(own2);
  await own2.waitForFunction(() => document.body.innerText.includes('لم يُحفظ مفتاح بعد'), null, { timeout: 8000 }).catch(() => {});
  ok(+(await q1("select count(*) from public.private_secrets")) === 0, 'حُذف من قاعدة البيانات');
  ok((await L.vtext(own2)).includes('لم يُحفظ مفتاح بعد'), 'والحالة ترجع «لم يُحفظ مفتاح»');
  ok(+(await q1("select count(*) from public.audit_log where action in ('ai.key_set','ai.key_clear')")) - A0 === 3 && (await q1("select count(*) from public.audit_log where after::text like '%E2EGOODKEY%'")) === '0', 'العمليات في سجل الإدارة بلا قيمة المفتاح');
  await L.open(own2, '#/admin?tab=audit'); ok(await own2.waitForFunction(() => document.body.innerText.includes('حفظ مفتاح الذكاء الاصطناعي'), null, { timeout: 8000 }).then(() => true).catch(() => false), 'وتظهر بالعربية في سجل الإدارة');
  await L.shot(own2, 'p15_key_cleared');

  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
