// مساعد اختبار: ينفّذ دوال RPC كما تفعل PostgREST (بدور anon أو authenticated) فوق قاعدة محلية
const { spawnSync } = require('child_process');
const DB = process.env.MWDB || 'mwtest';
function run(sql, { raw = false } = {}) {
  const r = spawnSync('psql', ['-h', '/tmp', '-p', '5544', '-U', 'postgres', '-d', DB, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    const m = /ERROR:\s+([^\n]*)/.exec(r.stderr || '');
    const h = /HINT:\s+([^\n]*)/.exec(r.stderr || '');
    const e = new Error(m ? m[1] : (r.stderr || 'psql failed'));
    e.hint = h ? h[1].trim() : null; e.stderr = r.stderr; e.pg = true;
    throw e;
  }
  return raw ? r.stdout : r.stdout.trim();
}
// ينفّذ SQL كمدير (postgres)
function admin(sql) { return run(sql); }
function q1(sql) { return admin(sql); }
function claimsSql(uid, ip) {
  const claims = uid ? JSON.stringify({ sub: uid, role: 'authenticated' }) : '{}';
  const headers = JSON.stringify({ 'x-forwarded-for': ip || '203.0.113.7' });
  return `set local role ${uid ? 'authenticated' : 'anon'};
do $$ begin perform set_config('request.jwt.claims', $c$${claims}$c$, true); perform set_config('request.headers', $h$${headers}$h$, true); end $$;`;
}
// rpc(uid|null, 'fn', {args}) => JSON  أو يرمي خطأ فيه .hint
function rpc(uid, fn, args = {}, ip) {
  const sql = `begin;\n${claimsSql(uid, ip)}\nselect _t.rpc('${fn}', $a$${JSON.stringify(args)}$a$::jsonb);\ncommit;`;
  const out = run(sql);
  const last = out.split('\n').filter(Boolean).pop();
  return last === undefined ? null : JSON.parse(last);
}
// svc('fn', {args}) => ينفّذ بدور service_role كما تفعل دالة Edge بمفتاح الخدمة
function svc(fn, args = {}) {
  const sql = `begin;\nset local role service_role;\ndo $$ begin perform set_config('request.jwt.claims', $c$${JSON.stringify({ role: 'service_role' })}$c$, true); end $$;\nselect _t.rpc('${fn}', $a$${JSON.stringify(args)}$a$::jsonb);\ncommit;`;
  const out = run(sql);
  const last = out.split('\n').filter(Boolean).pop();
  return last === undefined ? null : JSON.parse(last);
}
// sqlAs(uid, 'select ...') لتجربة وصول مباشر للجداول بدور المتصفح
function sqlAs(uid, stmt, ip) {
  return run(`begin;\n${claimsSql(uid, ip)}\n${stmt.replace(/;\s*$/, '')};\ncommit;`);
}
let pass = 0, fail = 0; const fails = [];
function ok(cond, name) { if (cond) { pass++; } else { fail++; fails.push(name); console.log('  ✗ FAIL:', name); } }
function canon(x) { if (Array.isArray(x)) return x.map(canon); if (x && typeof x === 'object') { const o = {}; for (const k of Object.keys(x).sort()) o[k] = canon(x[k]); return o; } return x; }
function eq(a, b, name) { const A = JSON.stringify(canon(a)), B = JSON.stringify(canon(b)); if (A === B) pass++; else { fail++; fails.push(name); console.log('  ✗ FAIL:', name, '\n     got:', A, '\n     exp:', B); } }
function expectErr(fn, hint, name) {
  try { fn(); fail++; fails.push(name); console.log('  ✗ FAIL (no error):', name); }
  catch (e) {
    if (hint && e.hint !== hint && !(e.message || '').includes(hint)) { fail++; fails.push(name); console.log('  ✗ FAIL:', name, '- expected', hint, 'got hint=', e.hint, 'msg=', e.message); }
    else pass++;
  }
}
function summary() { console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log(fails.join('\n')); process.exit(1); } }
function uuid() { return require('crypto').randomUUID(); }
function section(n) { console.log('\n## ' + n); }
module.exports = { run, admin, q1, rpc, svc, sqlAs, ok, eq, expectErr, summary, uuid, section };
