// المرحلة 14 (4.1): التسجيل لا يتوقف على «Confirm email» — يُشغَّل والخادم الوهمي بوضع AUTOCONFIRM=0
// (أي كأن إعداد تأكيد البريد في Supabase مفعّل)، بعد e2e1 على القاعدة نفسها.
const fs = require('fs'); const ANON = fs.readFileSync(__dirname + '/.anon', 'utf8').trim();
const L = require('./lib.cjs'); const { ok, U } = L;
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const log = s => console.log('\n# ' + s);
const hasText = (p, t) => p.waitForFunction(t => document.body.innerText.includes(t), t, { timeout: 8000 }).then(() => true).catch(() => false);
const fn = (body, ip) => fetch(L.API + '/functions/v1/signup', { method: 'POST', headers: { 'content-type': 'application/json', apikey: ANON, 'x-test-ip': ip || '198.51.100.9' }, body: JSON.stringify(body) }).then(async r => ({ status: r.status, body: await r.json().catch(() => null) }));
async function signupUI(p, d, { code } = {}) {
  await p.goto(L.APP + '#/join' + (code ? '?code=' + encodeURIComponent(code) : '')); await L.ready(p); await p.waitForSelector('form[data-form=join]');
  await p.fill('[name=name]', d.name); await p.fill('[name=username]', d.username); await p.fill('[name=email]', d.email); await p.fill('[name=password]', d.password); await p.fill('[name=password2]', d.password);
  await p.click('form[data-form=join] button[type=submit]');
}
(async () => {
  fs.rmSync('/tmp/nofn', { force: true });
  await L.sql("update public.site_settings set value='true' where key='open_signup'");
  const st = await (await fetch(L.API + '/auth/v1/settings')).json();
  ok(st.mailer_autoconfirm === false, 'شرط الاختبار: الخادم يحاكي «Confirm email» مفعّلاً');
  const raw = await fetch(L.API + '/auth/v1/signup', { method: 'POST', headers: { 'content-type': 'application/json', apikey: ANON }, body: JSON.stringify({ email: 'direct@mw.test', password: 'direct-pass-1' }) }).then(r => r.json());
  ok(!raw.access_token, 'التسجيل المباشر عبر Supabase Auth بلا جلسة (هذا ما كان يفشل عند المالك)');

  log('تسجيل بلا دعوة والتأكيد مفعّل: يدخل فوراً');
  const c = await L.ctx('phone'); const v = await L.page(c, 'visitor');
  const N = { name: 'عضو جديد', username: 'freshone', email: 'freshone@mw.test', password: 'fresh-pass-123' };
  await signupUI(v, N);
  await v.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 15000 }).catch(() => { });
  ok(!(await L.hash(v)).startsWith('#/join'), 'خرج من صفحة التسجيل: ' + await L.hash(v));
  ok(!(await v.innerText('body')).includes('تأكيد البريد'), 'لا رسالة «تأكيد البريد» ولا طلب من المالك');
  ok(await v.locator('a[href="#/me"]').first().isVisible(), 'سُجّل الدخول تلقائياً');
  ok(await q1("select email_confirmed_at is not null from auth.users where email='freshone@mw.test'") === 't', 'البريد مؤكَّد من السيرفر');
  ok(await q1("select role from profiles where username='freshone'") === 'user', 'الدور عضو');
  await L.shot(v, 'p14_signup_ok');

  log('تسجيل ببريد موجود');
  const v2 = await L.page(await L.ctx('phone'), 'dup');
  await signupUI(v2, { ...N, username: 'freshtwo' });
  ok(await hasText(v2, 'مسجّل مسبقاً'), 'رسالة واضحة: البريد مسجّل مسبقاً');
  ok(await q1("select count(*) from auth.users where email='freshone@mw.test'") === '1', 'ولا حساب مكرر');

  log('حماية: الدالة لا تمنح دور ولا تتخطى الإغلاق');
  const esc = await fn({ email: 'esc14@mw.test', password: 'escalate-pass-1', role: 'owner', user_metadata: { role: 'owner' } });
  ok(esc.status === 200, 'تسجيل عبر الدالة مباشرة: ' + esc.status);
  ok(await q1("select role from profiles p join auth.users u on u.id=p.id where u.email='esc14@mw.test'") === 'user', 'role=owner من المتصفح يُتجاهل');
  await L.sql("update public.site_settings set value='false' where key='open_signup'");
  const cl = await fn({ email: 'closed14@mw.test', password: 'closed-pass-123' });
  ok(cl.status === 403 && cl.body.error === 'SIGNUP_CLOSED', 'عند الإغلاق: الدالة ترفض 403');
  ok(await q1("select count(*) from auth.users where email='closed14@mw.test'") === '0', 'ولا يُنشأ حساب');
  const v3 = await L.page(await L.ctx('phone'), 'closedui'); await signupUI(v3, { name: 'مغلق', username: 'closedone', email: 'closed14b@mw.test', password: 'closed-pass-123' });
  ok(await hasText(v3, 'مغلق'), 'الواجهة تعرض أن التسجيل مغلق');

  log('الدعوة والتسجيل مغلق: تعمل والتأكيد مفعّل');
  const o = await L.page(await L.ctx('desktop'), 'owner'); await L.loginUI(o, U.owner); await o.waitForTimeout(1200);
  const inv = await L.rpcIn(o, 'invite_create', { p_role: 'publisher', p_note: 'e2e14' }, await L.token(o)); const code = inv.body.code; ok(inv.status === 200 && code, 'دعوة ناشر');
  const bad = await fn({ email: 'badinv@mw.test', password: 'badinv-pass-1', code: 'AAAAA-BBBBB-CCCCC-DDDDD' });
  ok(bad.status === 400 && bad.body.error === 'INVITE_INVALID', 'رمز مزيف مرفوض');
  const v4 = await L.page(await L.ctx('phone'), 'invited'); await signupUI(v4, { name: 'ناشر مدعو', username: 'invited14', email: 'invited14@mw.test', password: 'invited-pass-1' }, { code });
  await v4.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 15000 }).catch(() => { });
  ok(await q1("select role from profiles where username='invited14'") === 'publisher', 'الدعوة تمنح دور ناشر ويدخل مباشرة');
  const reuse = await fn({ email: 'reuse14@mw.test', password: 'reuse-pass-123', code });
  ok(reuse.status === 400 && reuse.body.error === 'INVITE_INVALID', 'الدعوة لا تُستعمل مرتين');

  log('حد الشبكة');
  let last = 0; const seen = [];
  for (let i = 0; i < 31; i++) { const r = await fn({ email: 'nope', password: 'x' }, '203.0.113.200'); seen.push(r.status); last = r.status; }
  ok(seen.slice(0, 30).every(s => s !== 429) && last === 429, 'بعد 30 محاولة بالساعة من الشبكة نفسها: 429 (' + seen.filter(s => s === 429).length + ' محظورة)');
  const other = await fn({ email: 'other-net@mw.test', password: 'other-pass-123' }, '203.0.113.201'); ok(other.status === 403 || other.status === 200, 'شبكة أخرى لا تتأثر: ' + other.status);

  log('الاحتياط: لو الدالة غير منشورة يرجع المسار القديم برسالة واضحة');
  await L.sql("update public.site_settings set value='true' where key='open_signup'");
  fs.writeFileSync('/tmp/nofn', '1');
  const v5 = await L.page(await L.ctx('phone'), 'nofn'); await signupUI(v5, { name: 'احتياط', username: 'fallback1', email: 'fallback1@mw.test', password: 'fallback-pass-1' });
  ok(await hasText(v5, 'تأكيد البريد'), 'بلا الدالة: الرسالة القديمة (تحتاج تأكيد البريد) بدل خطأ غامض');
  fs.rmSync('/tmp/nofn', { force: true });
  await L.sql("update public.site_settings set value='false' where key='open_signup'");
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
