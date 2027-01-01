// خادم اختبار محلي يحاكي واجهات Supabase (Auth + REST/RPC + Storage) فوق Postgres المحلي.
// الغرض: تشغيل الواجهة الحقيقية في متصفح حقيقي مع سياسات RLS الحقيقية. هذا ليس Supabase نفسه.
// API  :  http://127.0.0.1:54321   (يشبه https://xxxx.supabase.co)
// APP  :  http://127.0.0.1:8099    (يخدم dist/ ويشبه GitHub Pages، أصل مختلف لاختبار CORS)
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawn } = require('child_process');

const API_PORT = +process.env.API_PORT || 54321, APP_PORT = +process.env.APP_PORT || 8099;
const DB = process.env.MWDB || 'mwtest';
const SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret-1234';
const TTL = +process.env.JWT_TTL || 3600;
const STORE = process.env.STORE || '/tmp/mwstorage';
const DIST = process.env.DIST || path.join(__dirname, '..', 'dist');
const AUTOCONFIRM = process.env.AUTOCONFIRM !== '0';

const b64u = b => Buffer.from(b).toString('base64url');
function sign(payload) {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' })), p = b64u(JSON.stringify(payload));
  const s = crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url');
  return `${h}.${p}.${s}`;
}
function verify(tok) {
  const parts = (tok || '').split('.');
  if (parts.length !== 3) return { err: 'bad' };
  const s = crypto.createHmac('sha256', SECRET).update(parts[0] + '.' + parts[1]).digest('base64url');
  if (s !== parts[2]) return { err: 'bad' };
  let p; try { p = JSON.parse(Buffer.from(parts[1], 'base64url').toString()); } catch { return { err: 'bad' }; }
  if (p.exp && p.exp < Math.floor(Date.now() / 1000)) return { err: 'expired' };
  return { p };
}
const ANON = sign({ role: 'anon', iss: 'supabase', iat: 1700000000, exp: 4102444800 });

function psql(sql) {
  return new Promise(resolve => {
    const p = spawn('psql', ['-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', DB, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1']);
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('close', code => resolve({ code, out: out.trim(), err }));
    p.stdin.end(sql);
  });
}
const tag = () => '$q' + crypto.randomBytes(6).toString('hex') + '$';
function lit(v) { const t = tag(); return `${t}${v}${t}`; }
function pgError(err) {
  const m = /ERROR:\s+([^\n]*)/.exec(err || ''), h = /HINT:\s+([^\n]*)/.exec(err || ''), c = /ERROR:\s+([0-9A-Z]{5}):/.exec(err || '');
  return { message: m ? m[1] : 'db error', hint: h ? h[1].trim() : null, raw: err };
}
function ctxSql(role, uid, ip, sid, ua) {
  const claims = role === 'service_role' ? '{"role":"service_role"}' : uid ? JSON.stringify({ sub: uid, role: 'authenticated', session_id: sid || undefined }) : '{}';
  const headers = JSON.stringify({ 'x-forwarded-for': ip, 'user-agent': ua || undefined });
  return `set local role ${role};\nselect set_config('request.jwt.claims', ${lit(claims)}, true), set_config('request.headers', ${lit(headers)}, true);`;
}

const CORS = {
  'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info, x-upsert, cache-control, prefer, x-test-ip, accept-profile, content-profile',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-max-age': '600', 'access-control-expose-headers': 'content-length, content-range'
};
function send(res, code, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf ? body : (typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { ...CORS, ...(isBuf || typeof body === 'string' ? {} : { 'content-type': 'application/json' }), ...headers });
  res.end(data);
}
function readBody(req) { return new Promise(r => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => r(Buffer.concat(c))); }); }

// ---------- الحالة ----------
const refresh = new Map(); // refresh_token -> {uid, sid}
const stats = { rpc: 0, upload: 0 };

// وضع المفاتيح الجديدة (sb_publishable_...): تُرسل في apikey فقط، وإرسالها في Authorization يفشل لأنها ليست JWT
const PUB = process.env.PUBLISHABLE ? 'sb_publishable_' + crypto.createHash('sha256').update('mwtest').digest('hex').slice(0, 24) : null;
function who(req) {
  const ak = req.headers['apikey'];
  if (PUB) {
    const au = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
    if (ak !== PUB && !(ak && verify(ak).p)) return { fail: [401, { message: 'Invalid API key' }] };
    if (au === PUB || /^sb_/.test(au)) return { fail: [401, { code: 'PGRST301', message: 'Invalid JWT' }] };
    if (!au) return { role: 'anon', uid: null };
  }
  if (ak && ak !== ANON && ak !== PUB && !verify(ak).p) return { fail: [401, { message: 'Invalid API key', hint: 'Double check your Supabase `anon` or `service_role` API key.' }] };
  const a = (req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
  if (!a || a === ANON) return { role: 'anon', uid: null };
  const v = verify(a);
  if (v.err === 'expired') return { fail: [401, { code: 'PGRST301', details: null, hint: null, message: 'JWT expired' }] };
  if (v.err) return { fail: [401, { code: 'PGRST301', details: null, hint: null, message: 'JWSError JWSInvalidSignature' }] };
  return { role: v.p.role === 'authenticated' ? 'authenticated' : v.p.role === 'service_role' ? 'service_role' : 'anon', uid: v.p.sub || null, sid: v.p.session_id || null };
}
const ipOf = req => req.headers['x-test-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '0.0.0.0';

async function userObj(uid) {
  const r = await psql(`select row_to_json(u) from (select id, email, raw_user_meta_data as user_metadata, created_at, last_sign_in_at, 'authenticated' as aud, 'authenticated' as role from auth.users where id = '${uid}') u`);
  return r.out ? JSON.parse(r.out) : null;
}
// كما في Supabase: كل تسجيل دخول يفتح جلسة (auth.sessions)، ومعرّفها يبقى ثابتاً عند تجديد الرمز
async function sessionFor(uid, sid) {
  const now = Math.floor(Date.now() / 1000);
  if (!sid) sid = (await psql(`insert into auth.sessions(user_id) values ('${uid}') returning id`)).out.split('\n')[0];
  const access = sign({ sub: uid, role: 'authenticated', aud: 'authenticated', session_id: sid, iat: now, exp: now + TTL });
  const rt = crypto.randomBytes(9).toString('base64url'); refresh.set(rt, { uid, sid });
  return { access_token: access, token_type: 'bearer', expires_in: TTL, expires_at: now + TTL, refresh_token: rt, user: await userObj(uid) };
}
const gErr = (res, status, error_code, msg) => send(res, status, { code: status, error_code, msg });

async function handleAuth(req, res, u, body) {
  const p = u.pathname.replace('/auth/v1', '');
  const j = () => { try { return JSON.parse(body.toString() || '{}'); } catch { return {}; } };
  if (p === '/settings' && req.method === 'GET') return send(res, 200, { external: { email: true }, disable_signup: false, mailer_autoconfirm: AUTOCONFIRM, phone_autoconfirm: false });
  if (p === '/signup' && req.method === 'POST') {
    const b = j(); const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return gErr(res, 422, 'validation_failed', 'Unable to validate email address: invalid format');
    if (pw.length < 6) return gErr(res, 422, 'weak_password', 'Password should be at least 6 characters.');
    const r = await psql(`select 1 from auth.users where email = ${lit(email)}`);
    if (r.out) return gErr(res, 422, 'user_already_exists', 'User already registered');
    const ins = await psql(`insert into auth.users(email, encrypted_password, raw_user_meta_data, email_confirmed_at) values (${lit(email)}, extensions.crypt(${lit(pw)}, extensions.gen_salt('bf')), ${lit(JSON.stringify(b.data || {}))}::jsonb, ${AUTOCONFIRM ? 'now()' : 'null'}) returning id`);
    if (ins.code !== 0) return gErr(res, 500, 'unexpected_failure', 'Database error saving new user'); // نفس سلوك GoTrue: يخفي نص الخطأ
    const uid = ins.out.split('\n')[0];
    if (!AUTOCONFIRM) return send(res, 200, await userObj(uid));
    return send(res, 200, await sessionFor(uid));
  }
  if (p === '/admin/users' && req.method === 'POST') {
    const w = who(req); if (w.fail || w.role !== 'service_role') return gErr(res, 403, 'not_admin', 'User not allowed');
    const b = j(); const email = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return gErr(res, 422, 'validation_failed', 'Unable to validate email address: invalid format');
    if (pw.length < 6) return gErr(res, 422, 'weak_password', 'Password should be at least 6 characters.');
    const r = await psql(`select 1 from auth.users where email = ${lit(email)}`);
    if (r.out) return gErr(res, 422, 'email_exists', 'A user with this email address has already been registered');
    const ins = await psql(`insert into auth.users(email, encrypted_password, raw_user_meta_data, email_confirmed_at) values (${lit(email)}, extensions.crypt(${lit(pw)}, extensions.gen_salt('bf')), ${lit(JSON.stringify(b.user_metadata || {}))}::jsonb, ${b.email_confirm ? 'now()' : 'null'}) returning id`);
    if (ins.code !== 0) return gErr(res, 500, 'unexpected_failure', 'Database error creating new user');
    return send(res, 200, await userObj(ins.out.split('\n')[0]));
  }
  if (p === '/token' && req.method === 'POST') {
    const gt = u.searchParams.get('grant_type'), b = j();
    if (gt === 'password') {
      const email = String(b.email || '').trim().toLowerCase();
      const r = await psql(`select id from auth.users where email = ${lit(email)} and encrypted_password = extensions.crypt(${lit(String(b.password || ''))}, encrypted_password)`);
      if (!r.out) return gErr(res, 400, 'invalid_credentials', 'Invalid login credentials');
      await psql(`update auth.users set last_sign_in_at = now() where id = '${r.out}'`);
      return send(res, 200, await sessionFor(r.out));
    }
    if (gt === 'refresh_token') {
      const r = refresh.get(b.refresh_token);
      if (!r || !(await psql(`select 1 from auth.sessions where id = '${r.sid}'`)).out) return gErr(res, 400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
      refresh.delete(b.refresh_token);
      return send(res, 200, await sessionFor(r.uid, r.sid));
    }
    return gErr(res, 400, 'validation_failed', 'unsupported grant_type');
  }
  if (p === '/logout' && req.method === 'POST') return send(res, 204, '');
  if (p === '/user') {
    const w = who(req); if (w.fail || !w.uid) return gErr(res, 401, 'no_authorization', 'This endpoint requires a Bearer token');
    if (req.method === 'GET') return send(res, 200, await userObj(w.uid));
    if (req.method === 'PUT') {
      const b = j();
      if (b.password) {
        if (String(b.password).length < 6) return gErr(res, 422, 'weak_password', 'Password should be at least 6 characters.');
        await psql(`update auth.users set encrypted_password = extensions.crypt(${lit(String(b.password))}, extensions.gen_salt('bf')) where id = '${w.uid}'`);
      }
      if (b.data) await psql(`update auth.users set raw_user_meta_data = raw_user_meta_data || ${lit(JSON.stringify(b.data))}::jsonb where id = '${w.uid}'`);
      return send(res, 200, await userObj(w.uid));
    }
  }
  return gErr(res, 404, 'not_found', 'not found');
}

async function handleRest(req, res, u, body) {
  const m = /^\/rest\/v1\/rpc\/([a-z_0-9]+)$/.exec(u.pathname);
  if (!m || req.method !== 'POST') return send(res, 404, { code: 'PGRST202', message: 'not found' });
  const w = who(req); if (w.fail) return send(res, w.fail[0], w.fail[1]);
  stats.rpc++;
  const args = body.length ? body.toString() : '{}';
  const sql = `begin;\n${ctxSql(w.role, w.uid, ipOf(req), w.sid, req.headers['user-agent'])}\nset local request.path = '/rpc/${m[1].replace(/[^a-z0-9_]/gi, '')}';\nselect public._pre_request();\nselect coalesce(_t.rpc(${lit(m[1])}, ${lit(args)}::jsonb)::text, 'null');\ncommit;`;
  const r = await psql(sql);
  if (r.code !== 0) {
    const e = pgError(r.err);
    if (/function .* not found/.test(e.message)) return send(res, 404, { code: 'PGRST202', message: e.message, details: null, hint: null });
    if (/permission denied/.test(e.message)) return send(res, 403, { code: '42501', message: e.message, details: null, hint: null });
    return send(res, 400, { code: 'P0001', message: e.message, details: null, hint: e.hint });
  }
  const last = r.out.split('\n').filter(Boolean).pop();
  return send(res, 200, last === undefined || last === 'null' ? 'null' : last, { 'content-type': 'application/json' });
}

// ---------- Storage ----------
const fpath = (b, n) => path.join(STORE, b, ...n.split('/'));
function safeName(n) { return n && !n.includes('..') && !n.startsWith('/') && !/[\0\\]/.test(n); }
async function objAllowed(w, bucket, name, ip) { // هل يرى هذا الدور الكائن (سياسة SELECT الحقيقية)
  const r = await psql(`begin;\n${ctxSql(w.role, w.uid, ip, w.sid)}\nselect count(*) from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)};\ncommit;`);
  return r.code === 0 && /\b1\b/.test(r.out.split('\n').filter(Boolean).pop() || '');
}
async function handleStorage(req, res, u, body) {
  const p = decodeURIComponent(u.pathname.replace('/storage/v1', ''));
  const w = who(req);
  let m;
  // قراءة عامة
  if (req.method === 'GET' && (m = /^\/object\/public\/([^/]+)\/(.+)$/.exec(p))) {
    const b = await psql(`select public from storage.buckets where id = ${lit(m[1])}`);
    if (b.out !== 't') return send(res, 400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    return serveFile(res, m[1], m[2]);
  }
  // قراءة بتوقيع
  if (req.method === 'GET' && (m = /^\/object\/sign\/([^/]+)\/(.+)$/.exec(p))) {
    const v = verify(u.searchParams.get('token') || '');
    if (!v.p || v.p.url !== m[1] + '/' + m[2]) return send(res, 400, { statusCode: '400', error: 'InvalidJWT', message: v.err === 'expired' ? 'jwt expired' : 'invalid signature' });
    return serveFile(res, m[1], m[2]);
  }
  if (w.fail) return send(res, w.fail[0], w.fail[1]);
  // قراءة بالمصادقة (دالة Edge تقرأ الصور بمفتاح الخدمة)
  if (req.method === 'GET' && (m = /^\/object\/([^/]+)\/(.+)$/.exec(p)) && m[1] !== 'public' && m[1] !== 'sign') {
    if (w.role !== 'service_role' && !(await objAllowed(w, m[1], m[2], ipOf(req)))) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    return serveFile(res, m[1], m[2]);
  }
  // توقيع دفعة
  if (req.method === 'POST' && (m = /^\/object\/sign\/([^/]+)$/.exec(p))) {
    let b; try { b = JSON.parse(body.toString()); } catch { b = {}; }
    const out = [];
    for (const nm of (b.paths || []).slice(0, 400)) {
      if (!safeName(nm) || !(await objAllowed(w, m[1], nm, ipOf(req)))) { out.push({ error: 'Object not found', path: nm, signedURL: null }); continue; }
      const now = Math.floor(Date.now() / 1000);
      out.push({ error: null, path: nm, signedURL: `/object/sign/${m[1]}/${nm}?token=${sign({ url: m[1] + '/' + nm, iat: now, exp: now + (b.expiresIn || 3600) })}` });
    }
    return send(res, 200, out);
  }
  // توقيع ملف واحد
  if (req.method === 'POST' && (m = /^\/object\/sign\/([^/]+)\/(.+)$/.exec(p))) {
    let b; try { b = JSON.parse(body.toString()); } catch { b = {}; }
    if (!safeName(m[2]) || !(await objAllowed(w, m[1], m[2], ipOf(req)))) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    const now = Math.floor(Date.now() / 1000);
    return send(res, 200, { signedURL: `/object/sign/${m[1]}/${m[2]}?token=${sign({ url: m[1] + '/' + m[2], iat: now, exp: now + (b.expiresIn || 3600) })}` });
  }
  // رفع
  if ((req.method === 'POST' || req.method === 'PUT') && (m = /^\/object\/([^/]+)\/(.+)$/.exec(p))) {
    if (!w.uid) return send(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    const [, bucket, name] = m;
    if (!safeName(name)) return send(res, 400, { statusCode: '400', error: 'InvalidKey', message: 'Invalid key' });
    const bk = await psql(`select coalesce(file_size_limit::text, ''), coalesce(array_to_string(allowed_mime_types, ','), '') from storage.buckets where id = ${lit(bucket)}`);
    if (!bk.out) return send(res, 400, { statusCode: '404', error: 'Bucket not found', message: 'Bucket not found' });
    const [lim, mimes] = bk.out.split('|');
    const ct = (req.headers['content-type'] || 'application/octet-stream').split(';')[0];
    if (lim && body.length > +lim) return send(res, 413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' });
    if (mimes && !mimes.split(',').includes(ct)) return send(res, 415, { statusCode: '415', error: 'invalid_mime_type', message: `mime type ${ct} is not supported` });
    const upsert = req.headers['x-upsert'] === 'true';
    const meta = JSON.stringify({ size: body.length, mimetype: ct });
    const mk = (verb) => verb === 'ins'
      ? `insert into storage.objects(bucket_id, name, owner, owner_id, metadata) values (${lit(bucket)}, ${lit(name)}, '${w.uid}', '${w.uid}', ${lit(meta)}::jsonb)`
      : `update storage.objects set metadata = ${lit(meta)}::jsonb where bucket_id = ${lit(bucket)} and name = ${lit(name)}`;
    let r;
    const ex = await psql(`select 1 from storage.objects where bucket_id = ${lit(bucket)} and name = ${lit(name)}`);
    if (ex.out && !upsert) return send(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' });
    r = await psql(`begin;\n${ctxSql(w.role, w.uid, ipOf(req), w.sid)}\n${mk(ex.out ? 'upd' : 'ins')};\ncommit;`);
    if (r.code !== 0) return send(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
    if (ex.out) { // التحديث يحتاج صفاً مرئياً فعلاً: تأكد من أنه عدّل
      const chk = await objAllowed(w, bucket, name, ipOf(req)); if (!chk) { return send(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' }); }
    }
    fs.mkdirSync(path.dirname(fpath(bucket, name)), { recursive: true });
    fs.writeFileSync(fpath(bucket, name), body); fs.writeFileSync(fpath(bucket, name) + '.ct', ct);
    stats.upload++;
    return send(res, 200, { Id: crypto.randomUUID(), Key: `${bucket}/${name}` });
  }
  // حذف
  if (req.method === 'DELETE' && (m = /^\/object\/([^/]+)$/.exec(p))) {
    let b; try { b = JSON.parse(body.toString()); } catch { b = {}; }
    const gone = [];
    for (const nm of (b.prefixes || [])) {
      if (!safeName(nm)) continue;
      const r = await psql(`begin;\n${ctxSql(w.role, w.uid, ipOf(req), w.sid)}\ndelete from storage.objects where bucket_id = ${lit(m[1])} and name = ${lit(nm)} returning name;\ncommit;`);
      if (r.code === 0 && r.out.split('\n').includes(nm)) { gone.push({ name: nm, bucket_id: m[1] }); try { fs.unlinkSync(fpath(m[1], nm)); fs.unlinkSync(fpath(m[1], nm) + '.ct'); } catch {} }
    }
    return send(res, 200, gone);
  }
  return send(res, 404, { statusCode: '404', error: 'not_found', message: 'not found' });
}
function serveFile(res, bucket, name) {
  if (!safeName(name) || !fs.existsSync(fpath(bucket, name))) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
  const ct = fs.existsSync(fpath(bucket, name) + '.ct') ? fs.readFileSync(fpath(bucket, name) + '.ct', 'utf8') : 'application/octet-stream';
  return send(res, 200, fs.readFileSync(fpath(bucket, name)), { 'content-type': ct, 'cache-control': 'max-age=3600' });
}

// ---------- دالة Edge (ai-check) تعمل بكودها الحقيقي، وGemini وهمي يقرأ السيناريو من /tmp/fakegem.json ----------
let EDGE = null;
const FAKE_CFG = '/tmp/fakegem.json';
function fakeGemini(url, init, cfg) {
  const J = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
  const body = JSON.parse(init.body);
  const usedKey = String((init.headers || {})['x-goog-api-key'] || '');
  fs.appendFileSync('/tmp/fakegem.keys', usedKey.slice(-9) + '\n');
  if (/BADKEY/.test(usedKey)) return J(403, { error: { message: 'API key not valid. Please pass a valid API key.' } });
  const parts = body.contents[0].parts.filter(p => p.inline_data);
  if (cfg.mode === 'down') return J(503, { error: { message: 'overloaded' } });
  if (cfg.mode === 'rate') return J(429, { error: { message: 'quota exceeded' } });
  if (!parts.length) return J(200, { candidates: [{ content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' }] });
  const arr = parts.map((_, k) => {
    const o = { i: k + 1, cat: 'manga', explicit: 0, gore: 0, watermark: false, low_quality: false, conf: 0.95, note: '' };
    if (cfg.mode === 'flag' && k === 0) { o.cat = 'photo'; o.conf = 0.2; o.note = 'صورة فوتوغرافية حقيقية وليست مانجا'; }
    if (cfg.mode === 'notes') o.watermark = true;
    return o;
  });
  fs.appendFileSync('/tmp/fakegem.calls', JSON.stringify({ n: parts.length, mode: cfg.mode || 'clean' }) + '\n');
  return J(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(arr) }] }, finishReason: 'STOP' }] });
}
let EDGE_SIGNUP = null;
async function handleSignupFn(req, res, u, body) {
  if (fs.existsSync('/tmp/nofn')) return send(res, 404, { message: 'Function not found' }); // محاكاة: الدالة غير منشورة
  if (!EDGE_SIGNUP) EDGE_SIGNUP = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'edge', 'signup', 'core.mjs')).href);
  const env = { SUPABASE_URL: 'http://127.0.0.1:' + API_PORT, SUPABASE_SERVICE_ROLE_KEY: sign({ role: 'service_role', iss: 'supabase', iat: 1700000000, exp: 4102444800 }) };
  const headers = { ...req.headers, 'x-forwarded-for': req.headers['x-test-ip'] || '127.0.0.1' };
  const r = await EDGE_SIGNUP.handle(new Request('http://edge.local' + u.pathname, { method: req.method, headers, body: body.length && req.method === 'POST' ? body : undefined }), env, fetch);
  return send(res, r.status, await r.text(), { 'content-type': 'application/json' });
}
async function handleFunctions(req, res, u, body) {
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (u.pathname === '/functions/v1/signup') return handleSignupFn(req, res, u, body);
  if (u.pathname !== '/functions/v1/ai-check') return send(res, 404, { message: 'Function not found' });
  if (!EDGE) EDGE = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'edge', 'ai-check', 'core.mjs')).href);
  let cfg = { mode: 'nokey' }; try { cfg = JSON.parse(fs.readFileSync(FAKE_CFG, 'utf8')); } catch { }  // بلا ملف سيناريو = لا مفتاح Gemini (السلوك الافتراضي قبل الإعداد)
  const env = { SUPABASE_URL: 'http://127.0.0.1:' + API_PORT, SUPABASE_SERVICE_ROLE_KEY: sign({ role: 'service_role', iss: 'supabase', iat: 1700000000, exp: 4102444800 }), SUPABASE_ANON_KEY: ANON, ...(cfg.mode === 'nokey' ? {} : { GEMINI_API_KEY: 'AIzaSyFAKEKEY0123456789abcdefghijklmnop' }) };
  const f = async (url, init) => String(url).startsWith('https://generativelanguage.googleapis.com') ? fakeGemini(url, init, cfg) : fetch(url, init);
  const r = await EDGE.handle(new Request('http://edge.local' + u.pathname, { method: req.method, headers: req.headers, body: body.length ? body : undefined }), env, f, Date.now, ms => new Promise(r => setTimeout(r, Math.min(ms, 50))));
  const txt = await r.text();
  return send(res, r.status, txt, { 'content-type': 'application/json' });
}

// ---------- أدوات الاختبار فقط ----------
async function handleTest(req, res, u, body) {
  if (u.pathname === '/__test/sql' && req.method === 'POST') {
    const r = await psql(body.toString());
    return send(res, 200, { code: r.code, out: r.out, err: r.err });
  }
  if (u.pathname === '/__test/stats') return send(res, 200, stats);
  if (u.pathname === '/__test/reset-storage') { fs.rmSync(STORE, { recursive: true, force: true }); refresh.clear(); return send(res, 200, { ok: true }); }
  return send(res, 404, {});
}

const api = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    const u = new URL(req.url, 'http://x'); const body = await readBody(req);
    if (u.pathname.startsWith('/auth/v1/')) return await handleAuth(req, res, u, body);
    if (u.pathname.startsWith('/rest/v1/')) return await handleRest(req, res, u, body);
    if (u.pathname.startsWith('/storage/v1/')) return await handleStorage(req, res, u, body);
    if (u.pathname.startsWith('/functions/v1/')) return await handleFunctions(req, res, u, body);
    if (u.pathname.startsWith('/__test/')) return await handleTest(req, res, u, body);
    return send(res, 404, { message: 'not found' });
  } catch (e) { console.error('shim error', e); send(res, 500, { message: String(e) }); }
});
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const app = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); let f = u.pathname === '/' ? '/index.html' : u.pathname;
  const fp = path.join(DIST, f.replace(/\.\./g, ''));
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(fs.readFileSync(fp));
});
api.listen(API_PORT, '127.0.0.1', () => console.log('API  http://127.0.0.1:' + API_PORT));
app.listen(APP_PORT, '127.0.0.1', () => console.log('APP  http://127.0.0.1:' + APP_PORT));
console.log('ANON_KEY=' + ANON);
fs.writeFileSync(path.join(__dirname, '.anon'), ANON);
if (PUB) fs.writeFileSync(path.join(__dirname, '.pub'), PUB);
