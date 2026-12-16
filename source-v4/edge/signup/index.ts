// @ts-nocheck
// ملف مولَّد من core.mjs بواسطة tools/build_edge.cjs — لا تعدّله يدوياً.
// signup — إنشاء حساب جديد من جهة السيرفر بحيث لا يتوقف التسجيل على إعداد «Confirm email» في Supabase
// ولا على رسائل البريد (حصتها المجانية صغيرة). البريد يُعتبر مؤكَّداً، ثم تسجّل الواجهة الدخول بكلمة المرور.
// الصلاحيات: لا يُمنح أي دور من هنا؛ الدور يأتي من رمز الدعوة فقط داخل مشغّل قاعدة البيانات.
// مفتاح الخدمة يأتي من أسرار الدالة (SUPABASE_SERVICE_ROLE_KEY) ولا يُطبع ولا يُرسل للمتصفح.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function respond(status, obj) {
  return new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const bad = (status, error, message) => respond(status, { ok: false, error, message });

async function fetchT(f, url, init, ms) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try { return await f(url, { ...init, signal: ac.signal }); } finally { clearTimeout(t); }
}

function clientIp(req) {
  const h = (k) => String(req.headers.get(k) || '').split(',')[0].trim();
  return h('cf-connecting-ip') || h('x-real-ip') || h('x-forwarded-for') || 'unknown';
}

async function handle(req, env, f = fetch) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return bad(405, 'METHOD', 'طريقة غير مدعومة.');
  const base = String(env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !key) return bad(500, 'CONFIG', 'إعداد الدالة ناقص.');

  let raw = '';
  try { raw = await req.text(); } catch { raw = ''; }
  if (raw.length > 4096) return bad(413, 'TOO_BIG', 'الطلب كبير.');
  let b = null;
  try { b = JSON.parse(raw || '{}'); } catch { b = null; }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return bad(400, 'BAD_JSON', 'طلب غير صالح.');

  const H = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
  const rpc = async (name, args) => {
    const r = await fetchT(f, `${base}/rest/v1/rpc/${name}`, { method: 'POST', headers: H, body: JSON.stringify(args) }, 15000);
    const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* not json */ }
    if (!r.ok) { const e = new Error((j && j.message) || 'rpc'); e.hint = j && j.hint; e.status = r.status; throw e; }
    return j;
  };

  const email = String(b.email == null ? '' : b.email).trim().toLowerCase();
  const password = typeof b.password === 'string' ? b.password : '';
  const name = String(b.name == null ? '' : b.name).replace(/\s+/g, ' ').trim().slice(0, 40);
  const username = String(b.username == null ? '' : b.username).trim().toLowerCase();
  const code = String(b.code == null ? '' : b.code).replace(/[^A-Za-z0-9]/g, '').slice(0, 40);

  try {
    // الحد لكل شبكة يُحسب أولاً (حتى للمحاولات غير الصالحة) كي لا تُستعمل الدالة للإغراق
    const gate = await rpc('signup_gate', { p_ip: clientIp(req), p_code: code });
    if (gate && gate.ok === false) return bad(gate.code === 'SIGNUP_CLOSED' ? 403 : 400, gate.code || 'DENIED', gate.message || 'لا يمكن إنشاء الحساب.');
  } catch (e) {
    if (e.hint === 'RATE_LIMITED') return bad(429, 'RATE_LIMITED', e.message);
    return bad(502, 'GATE_FAILED', 'تعذّر الاتصال بقاعدة البيانات. حاول بعد قليل.');
  }

  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return bad(400, 'BAD_EMAIL', 'البريد الإلكتروني غير صالح.');
  if (password.length < 8) return bad(400, 'BAD_PASSWORD', 'كلمة المرور قصيرة. استخدم 8 أحرف على الأقل.');
  if (new TextEncoder().encode(password).length > 72) return bad(400, 'BAD_PASSWORD', 'كلمة المرور طويلة جداً (الحد 72 حرفاً).');
  if (username && !/^[a-z0-9_]{3,24}$/.test(username)) return bad(400, 'BAD_USERNAME', 'اسم المستخدم: 3 إلى 24 حرفاً إنكليزياً أو أرقاماً أو شرطة سفلية.');

  let r;
  try {
    r = await fetchT(f, `${base}/auth/v1/admin/users`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { name: name || undefined, username: username || undefined, invite_code: code || undefined } }),
    }, 20000);
  } catch {
    return bad(502, 'AUTH_DOWN', 'تعذّر الاتصال بخدمة الحسابات. حاول بعد قليل.');
  }
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = null; }
  if (r.ok) return respond(200, { ok: true });
  const ec = String((j && (j.error_code || j.code)) || '');
  if (/email_exists|user_already_exists|already.*registered/i.test(ec + ' ' + String((j && (j.msg || j.message)) || ''))) return bad(409, 'EMAIL_EXISTS', 'هذا البريد مسجّل مسبقاً. سجّل الدخول بدل إنشاء حساب جديد.');
  if (/weak_password/i.test(ec)) return bad(400, 'BAD_PASSWORD', 'كلمة المرور ضعيفة. اختر كلمة أطول وأصعب.');
  if (/validation_failed|email_address_invalid/i.test(ec)) return bad(400, 'BAD_EMAIL', 'البريد الإلكتروني غير صالح.');
  if (r.status === 429) return bad(429, 'RATE_LIMITED', 'محاولات كثيرة. انتظر قليلاً ثم حاول.');
  // فشل المشغّل (مثلاً الدعوة استُهلكت للتو) أو خطأ آخر: لا نعرض نص الخطأ الداخلي
  return bad(400, 'CREATE_FAILED', 'تعذّر إنشاء الحساب. تأكد من رمز الدعوة أو أعد المحاولة بعد قليل.');
}

Deno.serve((req) => handle(req, Deno.env.toObject(), fetch));
