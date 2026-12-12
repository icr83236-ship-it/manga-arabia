// عميل Node بسيط للخادم التجريبي: للتجهيز (seed) وللاختبارات
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const API = process.env.API || 'http://127.0.0.1:54321';
const ANON = fs.readFileSync(path.join(__dirname, '.anon'), 'utf8').trim();
async function call(method, url, { body, token, headers = {}, raw } = {}) {
  const r = await fetch(API + url, { method, headers: { apikey: ANON, authorization: 'Bearer ' + (token || ANON), ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }, body: raw ? raw : (body === undefined ? undefined : JSON.stringify(body)) });
  const t = await r.text(); let j; try { j = t ? JSON.parse(t) : null; } catch { j = t; }
  return { status: r.status, ok: r.ok, body: j };
}
async function rpc(token, fn, args = {}, ip) {
  const r = await call('POST', '/rest/v1/rpc/' + fn, { body: args, token, headers: ip ? { 'x-test-ip': ip } : {} });
  if (!r.ok) { const e = new Error((r.body && r.body.message) || 'rpc failed'); e.hint = r.body && r.body.hint; e.status = r.status; throw e; }
  return r.body;
}
async function signup(email, password, data) { return call('POST', '/auth/v1/signup', { body: { email, password, data } }); }
async function login(email, password) { const r = await call('POST', '/auth/v1/token?grant_type=password', { body: { email, password } }); return r.ok ? r.body : null; }
async function upload(token, bucket, name, file, ct = 'image/jpeg') {
  const buf = Buffer.isBuffer(file) ? file : fs.readFileSync(file);
  const r = await call('POST', `/storage/v1/object/${bucket}/${name}`, { raw: buf, token, headers: { 'content-type': ct, 'x-upsert': 'true' } });
  return { ...r, hash: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length };
}
async function sql(q) { const r = await call('POST', '/__test/sql', { body: undefined, raw: q, headers: { 'content-type': 'text/plain' } }); return r.body; }
module.exports = { API, ANON, call, rpc, signup, login, upload, sql };
