// اختبار دالة signup بدون شبكة: Supabase وهمي داخل fetch.
const path = require('path');
let pass = 0; let fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  ✗ ' + m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + ' — got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b));
const URLB = 'https://x.supabase.co'; const KEY = 'SERVICE-KEY-XYZ';
const ENV = { SUPABASE_URL: URLB, SUPABASE_SERVICE_ROLE_KEY: KEY };

function world(o = {}) {
  const w = { gate: o.gate || (() => ({ status: 200, json: { ok: true } })), admin: o.admin || (() => ({ status: 200, json: { id: 'u1' } })), calls: [] };
  w.f = async (url, init) => {
    const u = String(url); const body = init.body ? JSON.parse(init.body) : null;
    w.calls.push({ url: u, headers: init.headers, body });
    const r = u.endsWith('/rest/v1/rpc/signup_gate') ? w.gate(body) : u.endsWith('/auth/v1/admin/users') ? w.admin(body) : { status: 404, json: {} };
    if (r.throw) throw new Error('network');
    return new Response(JSON.stringify(r.json), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
  return w;
}
(async () => {
  const { handle } = await import(path.join(__dirname, '..', 'edge', 'signup', 'core.mjs'));
  const call = async (w, body, { method = 'POST', headers = {}, raw } = {}) => {
    const r = await handle(new Request('http://e/functions/v1/signup', { method, headers: { 'content-type': 'application/json', ...headers }, body: method === 'POST' ? (raw !== undefined ? raw : JSON.stringify(body)) : undefined }), ENV, w.f);
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { } return { status: r.status, body: j, text: t, headers: r.headers };
  };
  const good = { email: ' New@Example.COM ', password: 'secret-pass-1', name: '  سارة   أحمد ', username: 'Sara_90', code: '' };

  console.log('— الأساسيات');
  let w = world(); let r = await handle(new Request('http://e/', { method: 'OPTIONS' }), ENV, w.f);
  eq([r.status, r.headers.get('access-control-allow-origin')], [204, '*'], 'OPTIONS يرد 204 مع CORS');
  r = await handle(new Request('http://e/', { method: 'GET' }), ENV, w.f); eq(r.status, 405, 'GET مرفوض');
  r = await handle(new Request('http://e/', { method: 'POST', body: '{}' }), { SUPABASE_URL: URLB }, w.f); eq(r.status, 500, 'بلا مفتاح خدمة: خطأ إعداد');
  eq((await call(w, null, { raw: '{bad' })).status, 400, 'JSON فاسد مرفوض');
  eq((await call(w, null, { raw: '[1]' })).status, 400, 'مصفوفة بدل كائن مرفوضة');
  eq((await call(w, null, { raw: JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(5000) }) })).status, 413, 'طلب ضخم مرفوض');
  eq(w.calls.length, 0, 'الطلبات المرفوضة مبكراً لا تصل لقاعدة البيانات');

  console.log('— نجاح كامل');
  w = world(); r = await call(w, good, { headers: { 'cf-connecting-ip': '5.6.7.8', 'x-forwarded-for': '9.9.9.9, 1.1.1.1' } });
  eq([r.status, r.body], [200, { ok: true }], 'تسجيل ناجح');
  const g = w.calls[0], a = w.calls[1];
  eq(g.body, { p_ip: '5.6.7.8', p_code: '' }, 'البوابة تستلم عنوان cf-connecting-ip أولاً');
  eq(a.body.email, 'new@example.com', 'البريد يُنظَّف ويُصغَّر');
  eq(a.body.email_confirm, true, 'الحساب يُنشأ مؤكَّد البريد');
  eq(a.body.user_metadata, { name: 'سارة أحمد', username: 'sara_90' }, 'الاسم والمستخدم يُنظَّفان ولا شيء آخر');
  ok(a.headers.Authorization === 'Bearer ' + KEY && a.headers.apikey === KEY, 'الاستدعاء بمفتاح الخدمة');
  ok(!r.text.includes(KEY), 'مفتاح الخدمة لا يظهر في الرد');
  w = world(); await call(w, { ...good, role: 'owner', user_metadata: { role: 'owner' }, app_metadata: { role: 'owner' }, code: 'abcde-fghij' });
  eq(Object.keys(w.calls[1].body).sort(), ['email', 'email_confirm', 'password', 'user_metadata'], 'لا يُمرَّر role ولا app_metadata من المتصفح');
  eq([w.calls[0].body.p_code, w.calls[1].body.user_metadata.invite_code, 'role' in w.calls[1].body.user_metadata], ['ABCDEFGHIJ'.toLowerCase() === 'abcdefghij' ? 'abcdefghij' : '', 'abcdefghij', false], 'رمز الدعوة يُنظَّف ويمرّ للمشغّل فقط');
  w = world(); await call(w, good, { headers: { 'x-forwarded-for': '9.9.9.9, 1.1.1.1' } }); eq(w.calls[0].body.p_ip, '9.9.9.9', 'بدون cf: أول عنوان من x-forwarded-for');
  w = world(); await call(w, good); eq(w.calls[0].body.p_ip, 'unknown', 'بلا ترويسات: unknown');

  console.log('— البوابة');
  w = world({ gate: () => ({ status: 400, json: { code: 'P0001', message: 'محاولات تسجيل كثيرة', hint: 'RATE_LIMITED' } }) }); r = await call(w, good);
  eq([r.status, r.body.error], [429, 'RATE_LIMITED'], 'حد الشبكة: 429'); eq(w.calls.length, 1, 'ولا يُنشأ حساب');
  w = world({ gate: () => ({ status: 200, json: { ok: false, code: 'SIGNUP_CLOSED', message: 'التسجيل مغلق.' } }) }); r = await call(w, good);
  eq([r.status, r.body.error, r.body.message], [403, 'SIGNUP_CLOSED', 'التسجيل مغلق.'], 'التسجيل مغلق: 403 برسالة عربية'); eq(w.calls.length, 1, 'ولا يُنشأ حساب');
  w = world({ gate: () => ({ status: 200, json: { ok: false, code: 'INVITE_INVALID', message: 'رمز الدعوة غير صالح.' } }) }); r = await call(w, { ...good, code: 'AAAAA-BBBBB' });
  eq([r.status, r.body.error], [400, 'INVITE_INVALID'], 'رمز دعوة غير صالح: 400');
  w = world({ gate: () => ({ status: 500, json: { message: 'boom internal secret' } }) }); r = await call(w, good);
  eq([r.status, r.body.error], [502, 'GATE_FAILED'], 'فشل البوابة: 502'); ok(!r.text.includes('boom'), 'ولا تسريب لنص الخطأ الداخلي');
  w = world({ gate: () => ({ throw: true }) }); r = await call(w, good); eq(r.status, 502, 'انقطاع الشبكة عن قاعدة البيانات: 502');

  console.log('— التحقق من المدخلات (بعد احتساب المحاولة)');
  for (const [b, code, msg] of [
    [{ ...good, email: 'not-an-email' }, 'BAD_EMAIL', 'بريد بلا @'], [{ ...good, email: 'a@b' }, 'BAD_EMAIL', 'بريد بلا نطاق'], [{ ...good, email: 'a b@c.de' }, 'BAD_EMAIL', 'بريد بمسافة'],
    [{ ...good, email: 'a'.repeat(250) + '@b.co' }, 'BAD_EMAIL', 'بريد طويل جداً'], [{ ...good, email: 5 }, 'BAD_EMAIL', 'بريد ليس نصاً'],
    [{ ...good, password: 'short' }, 'BAD_PASSWORD', 'كلمة مرور قصيرة'], [{ ...good, password: 12345678 }, 'BAD_PASSWORD', 'كلمة مرور ليست نصاً'], [{ ...good, password: 'ع'.repeat(40) }, 'BAD_PASSWORD', 'أكثر من 72 بايت'],
    [{ ...good, username: 'a b' }, 'BAD_USERNAME', 'مستخدم بمسافة'], [{ ...good, username: 'ab' }, 'BAD_USERNAME', 'مستخدم قصير'], [{ ...good, username: 'x'.repeat(25) }, 'BAD_USERNAME', 'مستخدم طويل'],
  ]) { w = world(); r = await call(w, b); eq([r.status, r.body.error], [400, code], 'رفض: ' + msg); ok(w.calls.every((c) => !c.url.includes('/admin/users')), 'ولا إنشاء حساب: ' + msg); eq(w.calls.length, 1, 'المحاولة المرفوضة احتُسبت في البوابة: ' + msg); }
  w = world(); r = await call(w, { email: 'a@b.co', password: 'pass-word-1' }); eq([r.status, 'name' in w.calls[1].body.user_metadata], [200, false], 'الاسم والمستخدم اختياريان');

  console.log('— ردود Supabase Auth');
  const adm = (status, json) => world({ admin: () => ({ status, json }) });
  w = adm(422, { code: 422, error_code: 'email_exists', msg: 'A user with this email address has already been registered' }); r = await call(w, good); eq([r.status, r.body.error], [409, 'EMAIL_EXISTS'], 'بريد مسجّل: 409');
  w = adm(422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' }); r = await call(w, good); eq(r.status, 409, 'user_already_exists: 409');
  w = adm(422, { code: 422, error_code: 'weak_password', msg: 'Password should be...' }); r = await call(w, good); eq([r.status, r.body.error], [400, 'BAD_PASSWORD'], 'كلمة مرور ضعيفة');
  w = adm(422, { code: 422, error_code: 'validation_failed', msg: 'Unable to validate email address' }); r = await call(w, good); eq([r.status, r.body.error], [400, 'BAD_EMAIL'], 'بريد غير صالح من Auth');
  w = adm(429, { msg: 'rate' }); r = await call(w, good); eq(r.status, 429, 'حد Auth');
  w = adm(500, { code: 500, error_code: 'unexpected_failure', msg: 'Database error creating new user: SECRET internal trigger text' }); r = await call(w, good);
  eq([r.status, r.body.error], [400, 'CREATE_FAILED'], 'فشل المشغّل: رسالة عامة'); ok(!r.text.includes('SECRET') && !r.text.includes('trigger'), 'ولا تسريب لنص الخطأ الداخلي');
  w = world({ admin: () => ({ throw: true }) }); r = await call(w, good); eq([r.status, r.body.error], [502, 'AUTH_DOWN'], 'انقطاع خدمة الحسابات: 502');
  ok(r.headers.get('cache-control') === 'no-store' && r.headers.get('access-control-allow-origin') === '*', 'no-store وCORS على كل رد');

  console.log(`\n=== ${pass} passed, ${fail} failed ===`);
  process.exit(fail ? 1 : 0);
})();
