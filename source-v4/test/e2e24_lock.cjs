// قفل حساب المالك على أجهزته: الخادم (كل الطلبات + التخزين + كلمة السر) ثم الواجهة
const L = require('./lib.cjs'), A = require('./api.cjs'); const { U, ok, wait } = L;
const hintOf = e => e && (e.hint || e.message);
const rpc = async (t, fn, a) => { try { return await A.rpc(t, fn, a || {}); } catch (e) { return { err: hintOf(e) }; } };
const q = async s => ((await L.sql(s)).out || '').trim();
const addCode = (c, n = 1) => L.sql(`insert into public.owner_codes(code_hash, uses_left, expires_at) values (public._dev_hash('${c}'), ${n}, now() + interval '1 day')`);
const key = c => c.repeat(32);
(async () => {
  const code = await q('select public.bootstrap_owner_invite()');
  await A.signup(U.owner.email, U.owner.password, { invite_code: code, name: U.owner.name, username: U.owner.username });
  await A.signup(U.u1.email, U.u1.password, { name: U.u1.name, username: U.u1.username });
  ok(await q("select role from public.profiles where username='owner'") === 'owner', 'أُنشئ المالك');
  let o = await A.login(U.owner.email, U.owner.password);
  ok(!(await rpc(o.access_token, 'my_profile')).err, 'قبل القفل: المالك يعمل');
  await L.sql("update public.site_settings set value='true' where key='owner_lock'");

  // ---------- الخادم ----------
  for (const fn of ['my_profile', 'home_data', 'admin_users', 'dm_list', 'notif_list', 'settings_get', 'device_list', 'device_code', 'owner_set_password']) {
    const r = await rpc(o.access_token, fn, fn === 'owner_set_password' ? { p_new: 'x'.repeat(12) } : fn === 'admin_users' ? { p_role: 'all', p_q: '', p_page: 1 } : fn === 'dm_list' ? { p_page: 1, p_filter: 'all' } : fn === 'notif_list' ? { p_page: 1 } : {});
    ok(r.err === 'DEVICE', 'جلسة غير معتمدة ممنوعة: ' + fn + ' → ' + JSON.stringify(r).slice(0, 80));
  }
  ok(!(await rpc(null, 'home_data')).err && !(await rpc(null, 'site_info')).err, 'الزائر يعمل');
  let st = await rpc(o.access_token, 'device_status');
  ok(st.owner === true && st.ok === false, 'device_status يقول غير معتمد');
  ok(+await q("select count(*) from public.notifications n join public.profiles p on p.id=n.user_id where p.role='owner' and n.title like '%غير معتمد%'") === 1, 'تنبيه المالك مرة');
  const up = await A.upload(o.access_token, 'covers', '00000000-0000-0000-0000-000000000000/c.jpg', __dirname + '/img/c1p1.jpg');
  ok(!up.ok, 'الرفع بالتخزين ممنوع');
  const u = await A.login(U.u1.email, U.u1.password);
  ok((await rpc(u.access_token, 'my_profile')).role === 'user' && !(await rpc(u.access_token, 'home_data')).err, 'المستخدم العادي لا يتأثر');
  ok((await rpc(u.access_token, 'device_enroll', { p_code: 'x', p_key: key('a'), p_name: 'x' })).err === 'FORBIDDEN', 'المستخدم لا يعتمد جهاز مالك');
  let r = await rpc(o.access_token, 'device_enroll', { p_code: 'WRONG-CODE-0000', p_key: key('a'), p_name: 'تلفون' });
  ok(r.ok === false && r.reason === 'CODE', 'رمز غلط');
  await addCode('2345ABCDEFGH', 2);
  r = await rpc(o.access_token, 'device_enroll', { p_code: '٢٣٤٥-abcd efgh', p_key: key('a'), p_name: 'تلفوني' });
  ok(r.ok === true && r.left === 1, 'رمز صحيح (أرقام عربية وأحرف صغيرة) ' + JSON.stringify(r));
  ok((await rpc(o.access_token, 'my_profile')).role === 'owner', 'بعد الاعتماد يعمل');
  ok((await A.upload(o.access_token, 'avatars', u.user.id + '/x.jpg', __dirname + '/img/c1p1.jpg')).ok === false, 'لا يرفع بمجلد غيره');
  const o2 = await A.login(U.owner.email, U.owner.password);
  ok((await rpc(o2.access_token, 'my_profile')).err === 'DEVICE', 'جلسة جديدة تحتاج تأكيد');
  ok((await rpc(o2.access_token, 'device_verify', { p_key: key('b') })).reason === 'UNKNOWN', 'مفتاح غريب مرفوض');
  ok((await rpc(o2.access_token, 'device_verify', { p_key: key('a') })).ok === true, 'المفتاح الصحيح يقبل');
  ok((await rpc(o2.access_token, 'my_profile')).role === 'owner', 'الجلسة الثانية صارت معتمدة');
  // كلمة السر لا تتغير من واجهة المصادقة
  await A.call('PUT', '/auth/v1/user', { body: { password: 'hacker-new-pass' }, token: o2.access_token });
  ok(!(await A.login(U.owner.email, 'hacker-new-pass')) && !!(await A.login(U.owner.email, U.owner.password)), 'كلمة السر لا تتغير من برّه');
  // جهاز ثاني برمز من جهاز معتمد
  const dc = await rpc(o2.access_token, 'device_code');
  ok(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(dc.code || ''), 'رمز جديد ' + dc.code);
  const o3 = await A.login(U.owner.email, U.owner.password);
  ok((await rpc(o3.access_token, 'device_enroll', { p_code: dc.code, p_key: key('c'), p_name: 'آيباد' })).ok === true, 'اعتماد جهاز ثاني');
  ok((await rpc(o3.access_token, 'device_enroll', { p_code: dc.code, p_key: key('d'), p_name: 'x' })).ok === false, 'الرمز مرة واحدة');
  const list = await rpc(o2.access_token, 'device_list');
  ok(list.items.length === 2 && list.items.filter(x => x.current).length === 1, 'قائمة الأجهزة');
  const other = list.items.find(x => !x.current);
  ok((await rpc(o2.access_token, 'device_revoke', { p_id: list.items.find(x => x.current).id })).err === 'BAD_VALUE', 'لا يلغي جهازه');
  ok((await rpc(o2.access_token, 'device_revoke', { p_id: other.id })).ok === true, 'إلغاء الجهاز الثاني');
  ok((await rpc(o3.access_token, 'my_profile')).err === 'DEVICE' && (await rpc(o3.access_token, 'device_verify', { p_key: key('c') })).reason === 'UNKNOWN', 'الملغى لا يرجع');
  // تغيير كلمة السر من جهاز معتمد
  ok((await rpc(o2.access_token, 'owner_set_password', { p_new: 'short' })).err === 'WEAK', 'كلمة قصيرة مرفوضة');
  ok((await rpc(o2.access_token, 'owner_set_password', { p_new: 'new-owner-pass-77' })).ok === true, 'تغيير كلمة السر');
  ok(!!(await A.login(U.owner.email, 'new-owner-pass-77')) && !(await A.login(U.owner.email, U.owner.password)), 'الجديدة تعمل والقديمة لا');
  ok((await rpc(o.access_token, 'my_profile')).err === 'DEVICE', 'الجلسات القديمة خرجت');
  ok(+await q("select count(*) from public.owner_sessions") === 1, 'بقيت جلسة واحدة معتمدة');
  await L.sql("delete from public.rate_events");

  // ---------- الواجهة ----------
  U.owner.password = 'new-owner-pass-77';
  const c1 = await L.ctx('phone'); const p = await L.page(c1, 'owner');
  await L.loginUI(p, U.owner);
  await p.waitForSelector('form[data-form=devEnroll]');
  ok((await L.hash(p)) === '#/device', 'تظهر شاشة اعتماد الجهاز');
  await L.shot(p, 'lock_gate', true);
  await p.goto(L.APP + '#/admin'); await p.waitForSelector('form[data-form=devEnroll]');
  ok((await L.hash(p)) === '#/device', 'لا يفتح الإدارة قبل الاعتماد');
  await p.fill('[name=code]', 'AAAA-BBBB-CCCC'); await p.click('form[data-form=devEnroll] button[type=submit]');
  await p.waitForSelector('#derr:not([hidden])'); ok(/غلط/.test(await p.innerText('#derr')), 'رمز غلط يظهر');
  await addCode('UUUUVVVVWWWW', 3);
  await p.fill('[name=code]', 'uuuu-vvvv-wwww'); await p.click('form[data-form=devEnroll] button[type=submit]');
  await p.waitForSelector('form[data-form=ownerPw]'); ok((await L.hash(p)) === '#/security', 'بعد الرمز تفتح حماية الحساب');
  ok(/هذا الجهاز/.test(await L.vtext(p)), 'يعرض الجهاز الحالي');
  await L.noRawHtml(p, 'security'); await L.shot(p, 'lock_security', true);
  await p.fill('[name=p1]', 'ui-new-password-9'); await p.fill('[name=p2]', 'ui-new-password-9'); await p.click('form[data-form=ownerPw] button[type=submit]');
  await wait(800); ok(!!(await A.login(U.owner.email, 'ui-new-password-9')), 'تغيّرت من الواجهة');
  U.owner.password = 'ui-new-password-9';
  await L.open(p, '#/admin'); await wait(600);
  ok((await L.hash(p)) === '#/admin' && !/غير معتمد/.test(await L.vtext(p)), 'الإدارة تعمل بعد الاعتماد');
  await p.reload(); await L.ready(p); await wait(600);
  ok((await L.hash(p)) === '#/admin', 'بعد إعادة التحميل يبقى معتمداً');
  // خروج ودخول من جديد على نفس الجهاز: بلا رمز
  await L.open(p, '#/me'); await p.waitForSelector('[data-act=logout]'); await p.locator('[data-act=logout]').last().click(); await wait(500);
  await L.loginUI(p, U.owner); await wait(800);
  ok((await L.hash(p)) !== '#/device' && (await L.hash(p)) !== '#/login', 'الجهاز المعتمد يدخل بلا رمز ' + await L.hash(p));
  // جهاز آخر
  const c2 = await L.ctx('phone'); const p2 = await L.page(c2, 'other');
  await L.loginUI(p2, U.owner); await p2.waitForSelector('form[data-form=devEnroll]');
  await p2.goto(L.APP + '#/'); await p2.waitForSelector('form[data-form=devEnroll]');
  ok((await L.hash(p2)) === '#/device', 'جهاز غريب لا يرى شيئاً');
  await p2.locator('[data-act=logout]').click(); await wait(800);
  ok((await L.hash(p2)) === '#/', 'يقدر يسجّل خروج');
  const c3 = await L.ctx('phone'); const p3 = await L.page(c3, 'user');
  await L.loginUI(p3, U.u1); await wait(500); ok((await L.hash(p3)) === '#/', 'المستخدم العادي يدخل طبيعي');
  await L.open(p3, '#/settings'); await p3.waitForSelector('form[data-form=changePw]'); ok(true, 'تغيير كلمة السر للمستخدم كما هو');
  await L.close();
  process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.log(e); await L.crashShots(); process.exit(1); });
