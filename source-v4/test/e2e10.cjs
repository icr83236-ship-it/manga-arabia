// المرحلة 10: حذف الحساب من الإعدادات (يُشغَّل بعد e2e7 على لقطة 7 المبنية على SQL الحالي)
const L = require('./lib.cjs'); const { ok, U } = L;
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
(async () => {
  const c = await L.ctx('phone'); const o = await L.page(c, 'o'); await L.loginUI(o, U.owner);
  const t = await L.token(o); const inv = await L.rpcIn(o, 'invite_create', { p_role: 'user' }, t); const code = inv.body.code; ok(inv.status === 200 && code, 'رمز دعوة لمستخدم تجريبي');
  const D = { email: 'del1@mw.test', password: 'pass-del1-xx', name: 'سيغادر', username: 'del1' };
  const c2 = await L.ctx('phone'); const p = await L.page(c2, 'd'); await L.joinUI(p, code, D); await p.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 8000 });
  ok(await q1(`select count(*) from auth.users where email='${D.email}'`) === '1', 'الحساب التجريبي أُنشئ');
  await L.open(p, '#/settings'); await p.waitForSelector('form[data-form=delAccount]');
  const vt = await L.vtext(p); ok(vt.includes('حذف الحساب') && vt.includes('مشفّرة'), 'قسم حذف الحساب يظهر مع شرح التشفير'); await L.noRawHtml(p, 'الإعدادات');
  await p.screenshot({ path: __dirname + '/shots/p10_settings.png', fullPage: true });
  // كلمة مرور خاطئة
  await p.fill('form[data-form=delAccount] [name=pw]', 'wrong-pass-1'); await p.click('form[data-form=delAccount] button[type=submit]');
  await p.waitForTimeout(1500); ok((await L.toasts(p)).includes('كلمة المرور غير صحيحة') || (await L.vtext(p)).includes('كلمة المرور غير صحيحة'), 'كلمة مرور خاطئة تُرفض برسالة واضحة');
  ok(await p.locator('.modal').count() === 0, 'ولا يظهر تأكيد الحذف');
  ok(await q1(`select count(*) from auth.users where email='${D.email}'`) === '1', 'والحساب باقٍ');
  // صحيحة لكن يلغي في التأكيد
  await p.fill('form[data-form=delAccount] [name=pw]', D.password); await p.click('form[data-form=delAccount] button[type=submit]'); await L.modalCancel(p);
  ok(await q1(`select count(*) from auth.users where email='${D.email}'`) === '1', 'إلغاء التأكيد لا يحذف شيئاً');
  ok((await L.hash(p)).includes('settings'), 'ويبقى في الإعدادات');
  // يؤكد
  await p.click('form[data-form=delAccount] button[type=submit]'); await L.modalConfirm(p); await p.waitForFunction(() => !JSON.parse(localStorage.getItem('mw_session') || 'null'), null, { timeout: 8000 });
  await p.waitForTimeout(600);
  ok(await q1(`select count(*) from auth.users where email='${D.email}'`) === '0', 'حُذف الحساب فعلاً (البريد وكلمة المرور)');
  ok(await q1(`select count(*) from public.profiles where username='${D.username}'`) === '0', 'والملف الشخصي');
  ok(await q1(`select count(*) from public.audit_log where action='account.self_delete'`) === '1', 'ومسجّل في سجل الإدارة');
  ok((await L.hash(p)) === '#/' && !(await L.vtext(p)).includes('سجّل الدخول لمتابعة'), 'عاد للرئيسية كزائر'); ok((await L.toasts(p)).includes('تم حذف حسابك'), 'رسالة تأكيد الحذف');
  await L.loginUI(p, D, true); await p.waitForTimeout(1500); ok((await p.innerText('#lerr')).includes('غير صحيحة'), 'الدخول بالحساب المحذوف يفشل');
  // المالك: لا نموذج حذف
  await L.open(o, '#/settings'); await o.waitForSelector('#view .page'); ok(await o.locator('form[data-form=delAccount]').count() === 0 && (await L.vtext(o)).includes('حساب المالك لا يُحذف من هنا'), 'المالك لا يرى زر حذف');
  // ناشر لديه أعمال: يُرفض بالرسالة
  const c3 = await L.ctx('phone'); const pb = await L.page(c3, 'pb'); await L.loginUI(pb, U.pub1); await L.open(pb, '#/settings'); await pb.waitForSelector('form[data-form=delAccount]');
  await pb.fill('form[data-form=delAccount] [name=pw]', U.pub1.password); await pb.click('form[data-form=delAccount] button[type=submit]'); await L.modalConfirm(pb); await pb.waitForTimeout(1500);
  ok(((await L.toasts(pb)) + (await L.vtext(pb))).includes('لديك أعمال على الموقع'), 'ناشر لديه أعمال: رسالة واضحة بدل الحذف');
  ok(await q1(`select count(*) from auth.users where email='${U.pub1.email}'`) === '1', 'وحسابه باقٍ');
  ok(await pb.evaluate(() => !!localStorage.getItem('mw_session')), 'وما زال مسجلاً');
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
