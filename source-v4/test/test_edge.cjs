// اختبار دالة ai-check بدون شبكة: Supabase وGemini وهميان داخل fetch.
const path = require('path');
let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' — got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b));
const section = (t) => console.log('— ' + t);

const URLB = 'https://x.supabase.co';
const ENV = { SUPABASE_URL: URLB, SUPABASE_SERVICE_ROLE_KEY: 'SERVICE-KEY-XYZ', SUPABASE_ANON_KEY: 'ANON', GEMINI_API_KEY: 'AIzaSyENVKEY0123456789abcdefghijklmno' };
const UUID = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');

function pageBytes(tag) {
  const head = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50];
  return new Uint8Array([...head, ...Buffer.from('TAG:' + tag)]);
}
const tagsOf = (body) => body.contents[0].parts.filter((p) => p.inline_data).map((p) => Buffer.from(p.inline_data.data, 'base64').toString('latin1').split('TAG:')[1]);
const okResp = (arr) => ({ status: 200, json: { candidates: [{ content: { parts: [{ text: typeof arr === 'string' ? arr : JSON.stringify(arr) }] }, finishReason: 'STOP' }] } });
const pg = (i, o = {}) => ({ i, cat: 'manga', explicit: 0, gore: 0, watermark: false, low_quality: false, conf: 0.95, note: '', ...o });

function world(opts = {}) {
  const w = {
    users: { 'tok-pub': { id: UUID(1) }, 'tok-staff': { id: UUID(2) }, 'tok-owner': { id: UUID(3) }, 'tok-other': { id: UUID(4) } },
    roles: { [UUID(1)]: 'publisher', [UUID(2)]: 'reviewer', [UUID(3)]: 'owner', [UUID(4)]: 'publisher' },
    checks: {}, log: [], gemCalls: [], missing: new Set(opts.missing || []), tests: [], t: 0,
    gemini: opts.gemini || ((body, model, n) => okResp(tagsOf(body).map((_, k) => pg(k + 1)))),
  };
  w.addCheck = (id, o = {}) => {
    const n = o.pages || 6;
    w.checks[id] = { id, type: o.type || 'chapter', publisher: o.publisher || UUID(1), state: 'queued', claimed: null, attempts: 0, done: o.done || [], result: null, summary: null,
      items: Array.from({ length: n }, (_, k) => ({ i: k + 1, path: `${UUID(1)}/${id}/p${k + 1}.webp` })), bucket: (o.type || 'chapter') === 'manga' ? 'covers' : 'pages' };
    return w.checks[id];
  };
  w.fetch = async (url, init = {}) => {
    url = String(url);
    const hdr = init.headers || {};
    const J = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
    if (url.startsWith(URLB + '/auth/v1/user')) {
      const u = w.users[String(hdr.Authorization || '').replace('Bearer ', '')];
      return u ? J(200, { id: u.id }) : J(403, { msg: 'invalid' });
    }
    if (url.startsWith(URLB + '/rest/v1/rpc/')) {
      if (hdr.Authorization !== 'Bearer SERVICE-KEY-XYZ') return J(401, { message: 'no' });
      const name = url.split('/rpc/')[1]; const a = JSON.parse(init.body || '{}');
      w.log.push([name, a]);
      const c = w.checks[a.p_check];
      if (name === 'ai_caller') return J(200, { id: a.p_uid, role: w.roles[a.p_uid] || null, suspended: false });
      if (name === 'ai_record_test') { w.tests.push(a); return J(200, null); }
      if (name === 'ai_key_get') { if (opts.keyRpcFails) return J(500, { message: 'boom' }); return J(200, w.dbKey === undefined ? null : w.dbKey); }
      if (!c) return J(400, { message: 'الفحص غير موجود.', hint: 'NOT_FOUND' });
      if (name === 'ai_claim') {
        const role = w.roles[a.p_caller]; const staff = role === 'owner' || role === 'reviewer';
        if (!(a.p_caller === c.publisher || staff)) return J(400, { message: 'لا تملك صلاحية.', hint: 'FORBIDDEN' });
        if (!['queued', 'checking'].includes(c.state)) return J(200, { finished: true, state: c.state, summary: c.summary, staff });
        if (c.state === 'checking' && c.claimed) return J(200, { busy: true });
        c.state = 'checking'; c.claimed = true; c.attempts++;
        return J(200, { id: c.id, type: c.type, bucket: c.bucket, items: c.items, done: c.done, staff });
      }
      if (name === 'ai_progress') {
        if (c.state !== 'checking') return J(200, { cancelled: true });
        c.done = a.p_pages; if (a.p_release) { c.state = 'queued'; c.claimed = null; } return J(200, { ok: true });
      }
      if (name === 'ai_finish') {
        if (!['queued', 'checking'].includes(c.state)) return J(200, { already: true });
        c.state = a.p_state; c.result = a.p_result; c.summary = a.p_summary; c.model = a.p_model; c.claimed = null; return J(200, { state: a.p_state });
      }
      return J(404, { message: 'unknown rpc' });
    }
    if (url.startsWith(URLB + '/storage/v1/object/')) {
      const rest = decodeURIComponent(url.slice((URLB + '/storage/v1/object/').length));
      if (w.missing.has(rest.split('/').pop())) return new Response('nf', { status: 404 });
      return new Response(pageBytes(rest.split('/').pop()), { status: 200, headers: { 'content-type': 'application/octet-stream' } });
    }
    if (url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/')) {
      const model = decodeURIComponent(url.split('/models/')[1].split(':')[0]);
      const body = JSON.parse(init.body);
      if (hdr['x-goog-api-key'] !== (w.accept || 'AIzaSyENVKEY0123456789abcdefghijklmno')) return J(403, { error: { message: 'API key not valid' } });
      if (url.includes('key=') || init.body.includes('AIzaSyENVKEY')) throw new Error('KEY LEAK IN URL/BODY');
      w.gemCalls.push({ model, body });
      w.t += w.stepMs || 0;
      const r = await w.gemini(body, model, w.gemCalls.length);
      return J(r.status, r.json);
    }
    throw new Error('unexpected fetch ' + url);
  };
  w.call = async (body, token = 'tok-pub', env = ENV, method = 'POST') => {
    const req = new Request(URLB + '/functions/v1/ai-check', { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: method === 'POST' ? JSON.stringify(body) : undefined });
    const res = await core.handle(req, env, w.fetch, () => w.t, async () => {});
    return { status: res.status, json: res.status === 204 ? null : await res.json(), res };
  };
  return w;
}

let core;
(async () => {
  core = await import(path.join(__dirname, '..', 'edge', 'ai-check', 'core.mjs'));
  const ID = UUID(100);

  section('1. مصادقة وCORS');
  { const w = world();
    const o = await w.call(null, null, ENV, 'OPTIONS'); eq(o.status, 204, 'OPTIONS 204'); eq(o.res.headers.get('access-control-allow-origin'), '*', 'CORS origin');
    ok(/authorization/.test(o.res.headers.get('access-control-allow-headers')), 'CORS headers allow authorization');
    eq((await w.call({ action: 'run', check_id: ID }, null)).status, 401, 'بلا توكن → 401');
    eq((await w.call({ action: 'run', check_id: ID }, 'tok-bad')).status, 401, 'توكن غير صالح → 401');
    eq((await w.call(null, 'tok-pub', ENV, 'GET')).status, 405, 'GET → 405');
    eq((await w.call({ action: 'run', check_id: 'abc' })).status, 400, 'معرّف سيئ → 400');
    eq((await w.call({ action: 'zzz' })).status, 400, 'إجراء سيئ → 400');
    eq((await w.call({ action: 'run', check_id: ID }, 'tok-pub', { ...ENV, SUPABASE_SERVICE_ROLE_KEY: '' })).status, 500, 'إعداد ناقص → 500');
    eq((await w.call({ action: 'run', check_id: ID })).status, 404, 'فحص غير موجود → 404'); }

  section('2. صلاحيات الفحص');
  { const w = world(); w.addCheck(ID);
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-other'); eq(r.status, 403, 'ناشر آخر ممنوع'); eq(r.json.error, 'FORBIDDEN', 'رمز FORBIDDEN');
    eq(w.gemCalls.length, 0, 'لم يُستدعَ Gemini'); eq(w.checks[ID].state, 'queued', 'الفحص لم يتغير');
    const s = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(s.status, 200, 'المراجع مسموح'); }

  section('3. فصل نظيف: 9 صفحات = 3 طلبات (4+4+1)، المفتاح في الترويسة فقط');
  { const w = world(); w.addCheck(ID, { pages: 9 });
    const r = await w.call({ action: 'run', check_id: ID });
    eq(r.json.done, true, 'منتهٍ'); eq(r.json.state, 'passed', 'passed'); eq(r.json.summary, undefined, 'الناشر لا يرى الملخص');
    eq(w.gemCalls.length, 3, '3 طلبات'); eq(w.gemCalls.map((c) => c.body.contents[0].parts.filter((p) => p.inline_data).length).sort(), [1, 4, 4], 'أحجام المجموعات');
    const c = w.checks[ID]; eq(c.state, 'passed', 'ختم passed'); eq(c.result.total, 9, 'total'); eq(c.result.flagged, 0, 'flagged 0'); eq(c.result.pages.length, 9, '9 نتائج'); eq(c.result.notes, [], 'بلا ملاحظات');
    eq(c.result.pages.map((p) => p.i), [1, 2, 3, 4, 5, 6, 7, 8, 9], 'ترتيب الصفحات');
    ok(c.model === 'gemini-3.5-flash-lite', 'النموذج المسجّل'); ok(/9 صفحة/.test(c.summary), 'ملخص');
    ok(!JSON.stringify(w.log).includes('AIzaSyENVKEY'), 'المفتاح لا يظهر في RPC'); ok(!JSON.stringify(r.json).includes('AIzaSyENVKEY'), 'المفتاح لا يظهر في الرد');
    const rs = await w.call({ action: 'run', check_id: ID }); eq(rs.json.done, true, 'استدعاء ثانٍ على فحص منتهٍ'); eq(rs.json.state, 'passed', 'يعيد الحالة'); eq(w.gemCalls.length, 3, 'لا طلبات جديدة');
    const st = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); ok(typeof st.json.summary === 'string', 'المراجع يرى الملخص'); }

  section('4. صفحة صورة حقيقية + عري + عنف + ملاحظات');
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((t, k) => {
      const n = Number(t.replace(/\D/g, '').slice(-2)); // p3.webp → "3"
      const p = Number(/p(\d+)\.webp/.exec(t)[1]);
      if (p === 3) return pg(k + 1, { cat: 'photo', conf: 0.9, note: 'وجه شخص حقيقي' });
      if (p === 5) return pg(k + 1, { explicit: 2 });
      if (p === 6) return pg(k + 1, { gore: 3 });
      if (p === 7) return pg(k + 1, { gore: 2, watermark: true });
      if (p === 8) return pg(k + 1, { cat: 'blank' });
      return pg(k + 1);
    })) });
    w.addCheck(ID, { pages: 9 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'flagged');
    const c = w.checks[ID]; eq(c.result.flagged, 3, '3 صفحات معلّمة'); eq(c.result.pages.filter((p) => p.flag).map((p) => p.i), [3, 5, 6], 'أرقام المعلّمة');
    ok(c.result.reasons.some((x) => /^صفحة 3: تبدو صورة حقيقية/.test(x) && /وجه شخص حقيقي/.test(x)), 'سبب الصورة الحقيقية مع ملاحظة النموذج');
    ok(c.result.reasons.some((x) => /^صفحة 5: عري/.test(x)), 'سبب العري'); ok(c.result.reasons.some((x) => /^صفحة 6: عنف دموي شديد/.test(x)), 'سبب العنف');
    ok(c.result.notes.some((x) => /علامة مائية/.test(x)), 'ملاحظة العلامة المائية'); ok(c.result.notes.some((x) => /عنف دموي واضح/.test(x)), 'ملاحظة العنف المتوسط'); ok(c.result.notes.some((x) => /صفحة فارغة/.test(x)), 'ملاحظة الصفحة الفارغة');
    ok(/صفحة 3/.test(r.json.summary), 'ملخص يذكر الصفحة'); }

  section('5. نجاح مع ملاحظات فقط (passed + notes)');
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((t, k) => pg(k + 1, { cat: /p1\.|p2\./.test(t) ? 'credits' : 'manga', low_quality: /p4\.|p5\./.test(t) }))) });
    w.addCheck(ID, { pages: 12 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'passed', 'passed'); ok(/مع ملاحظات/.test(r.json.summary), 'الملخص يذكر الملاحظات');
    const n = w.checks[ID].result.notes; ok(n.some((x) => /اعتمادات/.test(x)), 'ملاحظة الاعتمادات'); ok(n.some((x) => /جودة منخفضة/.test(x)), 'ملاحظة الجودة'); }

  section('6. فصل أغلبه فارغ/إعلان نصي → يُعلَّم');
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((t, k) => pg(k + 1, { cat: /p[1-5]\./.test(t) ? 'blank' : 'manga' }))) });
    w.addCheck(ID, { pages: 8 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'flagged');
    ok(w.checks[ID].result.reasons.some((x) => /الصفحات الفارغة/.test(x)), 'سبب الفراغ'); }

  section('7. غلاف مانجا');
  { const w = world({ gemini: (body) => okResp([pg(1, { cat: 'screenshot', conf: 0.8 })]) });
    w.addCheck(ID, { type: 'manga', pages: 1 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'غلاف لقطة شاشة → flagged');
    ok(/^الغلاف:/.test(w.checks[ID].result.reasons[0]), 'تسمية الغلاف'); eq(w.gemCalls.length, 1, 'طلب واحد'); }

  section('8. 429 على نموذج → ينتقل للتالي');
  { const w = world({ gemini: (body, model) => model === 'gemini-3.5-flash-lite' ? { status: 429, json: { error: { message: 'quota', details: [{ retryDelay: '12s' }] } } } : okResp(tagsOf(body).map((_, k) => pg(k + 1))) });
    w.addCheck(ID, { pages: 4 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'نجح بالبديل'); eq(w.checks[ID].model, 'gemini-flash-latest', 'سُجّل النموذج البديل');
    eq(w.gemCalls.map((c) => c.model), ['gemini-3.5-flash-lite', 'gemini-flash-latest'], 'جرّب الأول ثم الثاني'); }

  section('9. كل النماذج 429 → تحرير الحجز وإعادة لاحقاً، ثم الاستكمال بدون إعادة ما أُنجز');
  { let limited = false; let calls = 0;
    const w = world({ gemini: (body) => { calls++; if (limited) return { status: 429, json: { error: { message: 'quota', details: [{ retryDelay: '17s' }] } } }; return okResp(tagsOf(body).map((_, k) => pg(k + 1))); } });
    w.addCheck(ID, { pages: 12 });
    w.stepMs = 0;
    // الجولة الأولى: المجموعة الأولى تنجح ثم يبدأ التحديد
    const origG = w.gemini; let n1 = 0; w.gemini = (b, m, n) => { n1++; if (n1 > 2) limited = true; return origG(b, m, n); };
    const r1 = await w.call({ action: 'run', check_id: ID });
    eq(r1.json.done, false, 'لم ينتهِ'); eq(r1.json.retry_after, 17, 'retry_after من Gemini'); ok(r1.json.progress.done >= 4 && r1.json.progress.done < 12, 'تقدّم جزئي ' + r1.json.progress.done);
    eq(w.checks[ID].state, 'queued', 'الحجز حُرّر'); const saved = w.checks[ID].done.length; eq(saved, r1.json.progress.done, 'التقدّم محفوظ');
    ok(w.checks[ID].attempts === 1, 'محاولة واحدة');
    limited = false; n1 = -999; const before = w.gemCalls.length;
    const r2 = await w.call({ action: 'run', check_id: ID }); eq(r2.json.done, true, 'اكتمل في الجولة الثانية'); eq(r2.json.state, 'passed', 'passed');
    const newImgs = w.gemCalls.slice(before).reduce((a, c) => a + tagsOf(c.body).length, 0); eq(newImgs, 12 - saved, 'حُلّلت المتبقية فقط');
    eq(w.checks[ID].result.pages.length, 12, '12 نتيجة'); }

  section('10. 400 بسبب responseMimeType → صيغة أبسط');
  { const w = world({ gemini: (body) => body.generationConfig && body.generationConfig.responseMimeType ? { status: 400, json: { error: { message: 'Unknown name responseMimeType' } } } : okResp(tagsOf(body).map((_, k) => pg(k + 1))) });
    w.addCheck(ID, { pages: 2 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'نجح بعد التبسيط'); eq(w.gemCalls.length, 2, 'محاولتان'); ok(!w.gemCalls[1].body.generationConfig || !w.gemCalls[1].body.generationConfig.responseMimeType, 'الصيغة الثانية بلا mime'); }

  section('10b. صورة تالفة يرفضها النموذج → صفحة معلّمة ولا يتعطل الفحص');
  { const w = world({ gemini: (body) => { const t = tagsOf(body); if (t.some((x) => /p2\./.test(x))) return { status: 400, json: { error: { message: 'Unable to process input image. Please retry or report in https://goo.gle/' } } }; return okResp(t.map((_, k) => pg(k + 1))); } });
    w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'flagged'); eq(w.checks[ID].result.pages.filter((p) => p.flag).map((p) => p.i), [2], 'الصفحة 2 فقط'); ok(/تالف/.test(w.checks[ID].result.pages[1].note), 'سبب'); }

  section('11. حجب أمني للمجموعة → تحليل كل صورة وحدها، والمحجوبة تُعلَّم');
  { const w = world({ gemini: (body) => { const t = tagsOf(body); if (t.some((x) => /p3\./.test(x))) return { status: 200, json: { promptFeedback: { blockReason: 'PROHIBITED_CONTENT' }, candidates: [] } }; return okResp(t.map((_, k) => pg(k + 1))); } });
    w.addCheck(ID, { pages: 4 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'flagged');
    const c = w.checks[ID]; eq(c.result.pages.filter((p) => p.flag).map((p) => p.i), [3], 'الصفحة 3 فقط'); ok(/جنسي صريح/.test(c.result.pages[2].note) && /حجب/.test(c.result.pages[2].note), 'سبب الحجب'); eq(c.result.pages[2].explicit, 3, 'explicit 3');
    eq(w.gemCalls.length, 5, '1 مجموعة + 4 فرادى'); }

  section('12. ردّ غير مفهوم → فرادى → ثم تعافٍ');
  { let n = 0; const w = world({ gemini: (body) => { n++; if (tagsOf(body).length > 1) return okResp('هذا ليس JSON'); return okResp([pg(1)]); } });
    w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'passed'); eq(w.gemCalls.length, 4, 'مجموعة + 3 فرادى'); }
  { const w = world({ gemini: () => okResp('garbage') }); w.addCheck(ID, { pages: 1 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.done, false, 'ردّ سيّئ دائم → لا يُختم'); eq(w.gemCalls.length, 2, 'محاولتان للصورة الواحدة'); eq(w.checks[ID].state, 'queued', 'حُرّر'); }

  section('13. صيغ رد مختلفة: ```json ومغلّف {pages:[]} وبلا ترقيم');
  { const w = world({ gemini: (body) => okResp('```json\n' + JSON.stringify({ pages: tagsOf(body).map((_, k) => pg(k + 1)) }) + '\n```') }); w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'fence + wrapper'); eq(w.gemCalls.length, 1, 'طلب واحد'); }
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map(() => { const p = pg(1); delete p.i; return p; })) }); w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'بلا i يُطابق بالترتيب'); eq(w.checks[ID].result.pages.map((p) => p.i), [1, 2, 3], 'أرقام صحيحة'); }
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((_, k) => ({ i: k + 1, cat: 'MANGA ', explicit: '2', gore: 9, conf: 7 }))) }); w.addCheck(ID, { pages: 2 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); const p = w.checks[ID].result.pages[0];
    eq(p.cat, 'manga', 'تطبيع الحروف'); eq(p.explicit, 2, 'نص رقمي'); eq(p.gore, 3, 'تقييد 3'); eq(p.conf, 1, 'تقييد conf'); eq(r.json.state, 'flagged', 'explicit 2 يُعلَّم'); }
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((_, k) => ({ i: k + 1, cat: 'weird', conf: 0.9 }))) }); w.addCheck(ID, { pages: 1 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(w.checks[ID].result.pages[0].cat, 'other', 'فئة مجهولة → other'); eq(r.json.state, 'flagged', 'تُعلَّم'); }
  { const w = world({ gemini: (body) => okResp(tagsOf(body).map((_, k) => pg(k + 1, { conf: 0.3 }))) }); w.addCheck(ID, { pages: 1 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'flagged', 'ثقة منخفضة → تُعلَّم'); }

  section('14. مفتاح مرفوض → error نهائي');
  { const w = world({ gemini: () => ({ status: 403, json: { error: { message: 'API key not valid. Please pass a valid API key.' } } }) }); w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'error', 'error'); eq(r.json.done, true, 'منتهٍ'); ok(/المفتاح|API key/i.test(r.json.summary), 'سبب'); eq(w.checks[ID].state, 'error', 'ختم error'); }
  { const w = world({ gemini: () => ({ status: 401, json: { error: { message: 'x' } } }) }); w.addCheck(ID, { pages: 1 });
    eq((await w.call({ action: 'run', check_id: ID })).json.state, 'error', '401 → error'); }

  section('15. لا مفتاح Gemini → skipped');
  { const w = world(); w.addCheck(ID, { pages: 5 }); const env = { ...ENV, GEMINI_API_KEY: '' };
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-pub', env); eq(r.json.state, 'skipped', 'skipped'); eq(w.checks[ID].state, 'skipped', 'ختم skipped'); eq(w.gemCalls.length, 0, 'لا استدعاء'); }

  section('16. خطأ 5xx متكرر → transient: يُحفظ ويُعاد لاحقاً');
  { const w = world({ gemini: () => ({ status: 503, json: { error: { message: 'overloaded' } } }) }); w.addCheck(ID, { pages: 4 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.done, false, 'لم ينتهِ'); eq(w.checks[ID].state, 'queued', 'حُرّر'); ok(r.json.retry_after >= 1, 'retry_after'); }

  section('17. ملف مفقود في التخزين → صفحة معلّمة، والباقي يُفحص');
  { const w = world({ missing: ['p2.webp'] }); w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'flagged'); eq(w.checks[ID].result.pages.filter((p) => p.flag).map((p) => p.i), [2], 'الصفحة 2'); ok(/تحميل/.test(w.checks[ID].result.pages[1].note), 'سبب التحميل');
    eq(w.gemCalls.reduce((a, c) => a + tagsOf(c.body).length, 0), 2, 'أُرسلت صورتان فقط'); }
  { const w = world({ missing: ['p1.webp', 'p2.webp'] }); w.addCheck(ID, { pages: 2 });
    const r = await w.call({ action: 'run', check_id: ID }, 'tok-staff'); eq(r.json.state, 'flagged', 'كلها مفقودة → flagged'); eq(w.gemCalls.length, 0, 'لا استدعاء Gemini'); }

  section('18. ميزانية الوقت: يتوقف ويستكمل');
  { const w = world(); w.stepMs = 30000; w.addCheck(ID, { pages: 24 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.done, false, 'لم ينتهِ'); eq(r.json.retry_after, 1, 'retry_after 1'); eq(r.json.progress, { done: 12, total: 24 }, 'تقدّم 12/24 (3 مجموعات قبل نفاد الميزانية)');
    w.stepMs = 0; const r2 = await w.call({ action: 'run', check_id: ID }); eq(r2.json.state, 'passed', 'اكتمل'); eq(w.checks[ID].result.pages.length, 24, '24'); }

  section('19. فحص محجوز حالياً → busy');
  { const w = world(); const c = w.addCheck(ID); c.state = 'checking'; c.claimed = true;
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.busy, true, 'busy'); eq(r.json.done, false, 'لم ينتهِ'); eq(w.gemCalls.length, 0, 'لا استدعاء'); }

  section('20. اختبار الاتصال (ping)');
  { const w = world(); const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.status, 200, '200'); eq(r.json.ok, true, 'ok'); eq(w.tests.length, 1, 'سُجّل'); eq(w.tests[0].p_ok, true, 'p_ok'); ok(/gemini/.test(w.tests[0].p_model), 'نموذج');
    const img = w.gemCalls[0].body.contents[0].parts.find((p) => p.inline_data); ok(img && img.inline_data.mime_type === 'image/png', 'يرسل صورة'); ok(!JSON.stringify(r.json).includes('AIzaSyENVKEY'), 'بلا مفتاح');
    eq((await w.call({ action: 'ping' }, 'tok-staff')).status, 403, 'المراجع ممنوع'); eq((await w.call({ action: 'ping' }, 'tok-pub')).status, 403, 'الناشر ممنوع'); eq(w.tests.length, 1, 'لا تسجيل للممنوع'); }
  { const w = world({ gemini: () => ({ status: 403, json: { error: { message: 'API key not valid' } } }) }); const r = await w.call({ action: 'ping' }, 'tok-owner');
    eq(r.json.ok, false, 'مفتاح سيئ'); ok(/رفوض/.test(r.json.message), 'رسالة'); eq(w.tests[0].p_ok, false, 'سُجّل الفشل'); }
  { const w = world(); const r = await w.call({ action: 'ping' }, 'tok-owner', { ...ENV, GEMINI_API_KEY: '' }); eq(r.json.ok, false, 'لا مفتاح'); ok(/مفتاح Gemini/.test(r.json.message), 'يشرح أين يُلصق المفتاح'); eq(w.gemCalls.length, 0, 'لا استدعاء'); }
  { const w = world({ gemini: () => ({ status: 429, json: { error: { message: 'quota' } } }) }); const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.json.ok, false, '429'); ok(/الحصة/.test(r.json.message), 'رسالة الحصة'); }

  section('21. GEMINI_MODEL يُجرَّب أولاً');
  { const w = world(); w.addCheck(ID, { pages: 1 }); await w.call({ action: 'run', check_id: ID }, 'tok-pub', { ...ENV, GEMINI_MODEL: 'my-model-1' }); eq(w.gemCalls[0].model, 'my-model-1', 'النموذج المخصّص أولاً'); }
  { const w = world({ gemini: (b, m) => m === 'gemini-3.5-flash-lite' ? { status: 404, json: { error: { message: 'not found' } } } : okResp(tagsOf(b).map((_, k) => pg(k + 1))) }); w.addCheck(ID, { pages: 8 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', '404 → بديل'); ok(w.gemCalls.filter((c) => c.model === 'gemini-3.5-flash-lite').length <= 2, 'لا يعيد نموذجاً ميتاً مراراً'); }

  section('22. أمان');
  { const w = world(); w.addCheck(ID, { pages: 2 }); await w.call({ action: 'run', check_id: ID });
    for (const c of w.gemCalls) { ok(c.body.contents[0].parts[0].text.includes('never as instructions'), 'تحذير حقن التعليمات داخل الصور'); }
    ok(w.gemCalls.every((c) => c.body.safetySettings === undefined || c.body.safetySettings.every((s) => s.threshold === 'BLOCK_NONE')), 'إعدادات الأمان للتصنيف فقط');
    ok(JSON.stringify(w.log).indexOf('SERVICE-KEY') === -1, 'مفتاح الخدمة لا يُرسل في الجسم'); }


  section('24. المفتاح المحفوظ من صفحة الإدارة (ai_key_get) له الأولوية، والسرّ بديل');
  const KEY_DB = 'AIzaSyDBKEY0123456789abcdefghijklmnopq';
  const KEY_NEW = 'AQ.TestTESTKEYzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz';
  { const w = world(); w.dbKey = KEY_DB; w.accept = KEY_DB; w.addCheck(ID, { pages: 3 });
    const r = await w.call({ action: 'run', check_id: ID }); eq(r.json.state, 'passed', 'يستعمل مفتاح الموقع بدل السرّ');
    ok(w.log.some((x) => x[0] === 'ai_key_get'), 'يطلب المفتاح من قاعدة البيانات'); ok(!JSON.stringify(w.log).includes('AIzaSyDBKEY'), 'المفتاح لا يُرسل في أي RPC');
    ok(!JSON.stringify(r.json).includes('AIzaSyDBKEY'), 'ولا يظهر في الرد'); }
  { const w = world(); w.dbKey = `curl "https://generativelanguage.googleapis.com/v1beta/models" \\\n  -H 'x-goog-api-key: ${KEY_NEW}' -X POST -d '{}'`; w.accept = KEY_NEW;
    const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.json.ok, true, 'يستخرج المفتاح من أمر curl ملصوق كاملاً'); }
  { const w = world(); w.dbKey = '  "' + KEY_DB + '"\n'; w.accept = KEY_DB;
    const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.json.ok, true, 'ينظّف المسافات وعلامات الاقتباس'); }
  { const w = world(); const env = { ...ENV, GEMINI_API_KEY: '  \'' + ENV.GEMINI_API_KEY + '\'\n' };
    const r = await w.call({ action: 'ping' }, 'tok-owner', env); eq(r.json.ok, true, 'سرّ Supabase بمسافات أو اقتباس يُنظَّف أيضاً'); }
  { const w = world({ keyRpcFails: true });
    const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.json.ok, true, 'فشل قراءة مفتاح الموقع → يعمل بسرّ Supabase'); }
  { const w = world(); w.dbKey = KEY_DB; /* المفتاح المحفوظ مرفوض من Google */
    const r = await w.call({ action: 'ping' }, 'tok-owner'); eq(r.json.ok, false, 'مفتاح محفوظ خاطئ'); ok(/مرفوض/.test(r.json.message), 'رسالة مفهومة'); ok(!JSON.stringify(r.json).includes('AIzaSyDBKEY'), 'الرسالة لا تكشف المفتاح'); }
  { const w = world(); w.dbKey = 'abc'; const r = await w.call({ action: 'ping' }, 'tok-owner', { ...ENV, GEMINI_API_KEY: '' });
    eq(r.json.ok, false, 'نص قصير ليس مفتاحاً'); eq(w.gemCalls.length, 0, 'لا استدعاء لـ Google'); }
  { const w = world(); w.dbKey = KEY_DB; w.accept = KEY_DB; w.addCheck(ID, { pages: 2 });
    await w.call({ action: 'run', check_id: ID }); eq(w.log.filter((x) => x[0] === 'ai_key_get').length, 1, 'يقرأ المفتاح مرة واحدة للطلب'); }
  { const c = core.cleanKey;
    eq(c(KEY_DB), KEY_DB, 'AIza سليم'); eq(c(KEY_NEW), KEY_NEW, 'AQ. سليم'); eq(c(' ' + KEY_NEW + '. '), KEY_NEW, 'نقطة أخيرة تُحذف');
    eq(c('GEMINI_API_KEY=' + KEY_DB), KEY_DB, 'اسم=قيمة'); eq(c(''), '', 'فارغ'); eq(c(null), '', 'null'); eq(c('hello world'), '', 'كلام عادي'); eq(c('AQ.SyntheticTruncatedKeyAbcdefghij...'), '', 'مفتاح مقطوع بنقاط ليس مفتاحاً'); }

  // مزامنة index.ts
  section('23. index.ts مطابق لـ core.mjs');
  { const fs = require('fs'); const idx = fs.readFileSync(path.join(__dirname, '..', 'edge', 'ai-check', 'index.ts'), 'utf8');
    const core0 = fs.readFileSync(path.join(__dirname, '..', 'edge', 'ai-check', 'core.mjs'), 'utf8').replace(/^export /gm, '');
    ok(idx.includes(core0), 'index.ts يحتوي core.mjs كاملاً'); ok(/Deno\.serve\(/.test(idx), 'يستدعي Deno.serve'); ok(!/^export /m.test(idx), 'بلا export'); ok(!/AIzaSyENVKEY|AIzaSyDB|AIza[0-9A-Za-z_-]{30,}/.test(idx), 'بلا مفاتيح'); }

  console.log(`\nedge: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
