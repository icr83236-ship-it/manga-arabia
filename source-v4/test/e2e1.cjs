// المرحلة 1: المالك، الدعوات، التسجيل المغلق، الصلاحيات، الدخول والخروج
const L = require('./lib.cjs'); const { ok, U } = L;
(async () => {
  const log = s => console.log('\n# ' + s);
  // ---- 1) موقع بلا مالك ----
  log('موقع جديد بلا مالك');
  // التسجيل مفتوح افتراضياً في 4.1 (تُختبر الحالة المفتوحة في e2e13)؛ هنا نغلقه لاختبار وضع الدعوة فقط
  await L.sql("update public.site_settings set value='false' where key='open_signup'");
  const cO = await L.ctx('desktop'); const o = await L.page(cO, 'owner');
  await o.goto(L.APP); await L.ready(o);
  ok((await L.hash(o)) === '#/join', 'يوجّه لصفحة الانضمام إذا لا مالك: ' + await L.hash(o));
  // رمز خاطئ
  await o.fill('[name=code]', 'AAAAA-BBBBB-CCCCC-DDDDD'); await o.fill('[name=name]', 'متطفل'); await o.fill('[name=email]', 'x@mw.test');
  await o.fill('[name=password]', 'whatever-123'); await o.fill('[name=password2]', 'whatever-123');
  await o.click('form[data-form=join] button[type=submit]');
  await o.waitForSelector('#jerr:not([hidden])');
  ok((await o.innerText('#jerr')).includes('رمز الدعوة غير صالح'), 'رمز خاطئ يُرفض برسالة واضحة');
  const n0 = (await L.sql("select count(*) from auth.users")).out.trim();
  ok(n0 === '0' || n0.endsWith('0'), 'لم يُنشأ أي حساب بالرمز الخاطئ: ' + n0);
  // محاولة تسجيل مباشرة بالـ API بلا دعوة (تجاوز الواجهة)
  const direct = await L.rpcIn(o, 'signup_status', { p_code: '' });
  ok(direct.status === 200 && direct.body.open === false, 'signup_status يخبر أن التسجيل مغلق');
  const rawSignup = await o.evaluate(async api => { const r = await fetch(api + '/auth/v1/signup', { method: 'POST', headers: { apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'bypass@mw.test', password: 'bypass-pass-1', data: { name: 'تجاوز' } }) }); return r.status; }, L.API);
  ok(rawSignup >= 400, 'تسجيل مباشر بلا دعوة عبر GoTrue مرفوض: ' + rawSignup);
  const n1 = (await L.sql("select count(*) from auth.users")).out.trim();
  ok(n1.endsWith('0'), 'ما زال عدد الحسابات صفراً بعد محاولة التجاوز: ' + n1);

  // ---- 2) إنشاء المالك بالرمز الأولي ----
  log('إنشاء المالك');
  const code = (await L.sql('select public.bootstrap_owner_invite()')).out.trim();
  ok(/^[A-Za-z0-9-]{16,}$/.test(code), 'رمز المالك الأولي: ' + code);
  await L.joinUI(o, code, U.owner);
  await o.waitForFunction(() => location.hash === '#/admin', null, { timeout: 8000 }).catch(() => { });
  ok((await L.hash(o)) === '#/admin', 'بعد التسجيل ينتقل المالك للإدارة: ' + await L.hash(o));
  await o.waitForSelector('.stats'); ok((await L.vtext(o)).includes('لوحة الإدارة'), 'تظهر لوحة الإدارة');
  const roleRow = (await L.sql("select role from public.profiles where username='owner'")).out;
  ok(/owner/.test(roleRow), 'دور المالك في قاعدة البيانات owner');
  // لا يمكن استعمال رمز المالك مرتين، ولا يوجد مالك ثانٍ
  const o2 = await L.page(await L.ctx('desktop'), 'dup');
  await L.joinUI(o2, code, { ...U.u1, email: 'dup@mw.test', username: 'dupuser' });
  await o2.waitForSelector('#jerr:not([hidden])'); ok((await o2.innerText('#jerr')).includes('غير صالح'), 'رمز المالك لا يعمل مرتين');
  await L.shot(o, 'p1_admin_overview');

  // ---- 3) دعوات ----
  log('الدعوات من لوحة المالك');
  await o.goto(L.APP + '#/admin?tab=invites'); await o.waitForSelector('form[data-form=invCreate]');
  const codes = {};
  for (const k of ['pub1', 'pub2', 'rev1', 'u1', 'u2']) {
    await o.selectOption('[name=role]', U[k].role); await o.fill('[name=note]', 'لـ ' + U[k].name);
    const prev = await o.evaluate(() => { const e = document.querySelector('#invcode'); return e ? e.textContent.trim() : ''; });
    await o.click('form[data-form=invCreate] button[type=submit]');
    await o.waitForFunction(pv => { const e = document.querySelector('#invcode'); return e && e.textContent.trim() && e.textContent.trim() !== pv; }, prev, { timeout: 6000 });
    codes[k] = (await o.innerText('#invcode')).trim(); ok(/^[A-Za-z0-9-]{16,}$/.test(codes[k]), 'رمز دعوة ' + k);
    await o.waitForTimeout(150);
  }
  require('fs').writeFileSync(__dirname + '/codes.json', JSON.stringify(codes));
  await o.reload(); await L.ready(o); await o.waitForSelector('.opt-row');
  const t = await L.vtext(o); ok(t.includes('ناشر') && t.includes('مراجع') && t.includes('فعّالة'), 'قائمة الدعوات تعرض الدعوات الفعّالة');
  ok(!t.includes(codes.pub1), 'الرمز لا يظهر ثانية في القائمة بعد إعادة التحميل');
  await L.shot(o, 'p1_invites');

  // ---- 4) تسجيل الأعضاء بالدعوات (كل واحد في متصفح مستقل) ----
  log('تسجيل الأعضاء بالدعوات');
  const ctxs = {}, pages = {};
  for (const k of ['pub1', 'pub2', 'rev1', 'u1', 'u2']) {
    ctxs[k] = await L.ctx(k === 'u2' ? 'phone' : 'desktop'); pages[k] = await L.page(ctxs[k], k);
    await L.joinUI(pages[k], codes[k], U[k]);
    const home = { publisher: '#/dash', reviewer: '#/review', user: '#/' }[U[k].role];
    await pages[k].waitForFunction(h => location.hash === h, home, { timeout: 8000 }).catch(() => { });
    ok((await L.hash(pages[k])) === home, k + ' يصل لصفحته الرئيسية ' + home + ' (فعلياً ' + await L.hash(pages[k]) + ')');
    const r = (await L.sql(`select role from public.profiles where username='${U[k].username}'`)).out;
    ok(r.includes(U[k].role), k + ' دوره في القاعدة ' + U[k].role);
  }
  // رمز مستعمل لا يعمل
  const reuse = await L.page(await L.ctx('desktop'), 'reuse');
  await L.joinUI(reuse, codes.pub1, { ...U.u2, email: 'reuse@mw.test', username: 'reuseuser' });
  await reuse.waitForSelector('#jerr:not([hidden])'); ok((await reuse.innerText('#jerr')).includes('غير صالح'), 'دعوة مستعملة لا تعمل');

  // ---- 5) الصلاحيات من الواجهة ومن الخادم ----
  log('الصلاحيات');
  const u1 = pages.u1;
  for (const h of ['#/admin', '#/review', '#/dash']) {
    await u1.goto(L.APP + h); await L.ready(u1); await u1.waitForTimeout(400);
    const tx = await L.vtext(u1); ok(!tx.includes('لوحة الإدارة') && !tx.includes('طابور المراجعة') && !tx.includes('لوحة الناشر'), 'العضو العادي لا يرى ' + h);
  }
  await L.shot(u1, 'p1_forbidden_user');
  const tk = await L.token(u1);
  for (const fn of ['admin_users', 'admin_stats', 'invite_list', 'settings_get', 'rev_queue', 'pub_dashboard', 'audit_list', 'report_list', 'archive_list']) {
    const r = await L.rpcIn(u1, fn, {}, tk); ok(r.status >= 400, 'الخادم يرفض ' + fn + ' للعضو العادي (' + r.status + ')');
  }
  const asAnon = await L.rpcIn(u1, 'admin_users', {}, null); ok(asAnon.status >= 400, 'الخادم يرفض admin_users للزائر');
  // محاولة رفع الدور مباشرة بالجدول (يجب أن تفشل)
  const patch = await u1.evaluate(async ([api, tok]) => { const r = await fetch(api + '/rest/v1/profiles?username=eq.reader1', { method: 'PATCH', headers: { apikey: window.MW_CONFIG.key, authorization: 'Bearer ' + tok, 'content-type': 'application/json', prefer: 'return=representation' }, body: JSON.stringify({ role: 'owner' }) }); return [r.status, await r.text()]; }, [L.API, tk]);
  const still = (await L.sql("select role from public.profiles where username='reader1'")).out; ok(still.includes('user') && !still.includes('owner'), 'تعديل الدور مباشرة فشل (' + patch[0] + ') ودور u1 بقي user');
  const pub1p = pages.pub1; const tkp = await L.token(pub1p);
  for (const fn of ['admin_users', 'rev_queue', 'invite_create']) { const r = await L.rpcIn(pub1p, fn, fn === 'invite_create' ? { p_role: 'owner' } : {}, tkp); ok(r.status >= 400, 'الناشر ممنوع من ' + fn + ' (' + r.status + ')'); }
  await pub1p.goto(L.APP + '#/admin'); await L.ready(pub1p); await pub1p.waitForTimeout(300); ok(!(await L.vtext(pub1p)).includes('لوحة الإدارة'), 'الناشر لا يرى لوحة الإدارة');
  const revp = pages.rev1; await revp.goto(L.APP + '#/admin'); await L.ready(revp); await revp.waitForTimeout(300); ok(!(await L.vtext(revp)).includes('لوحة الإدارة'), 'المراجع لا يرى لوحة الإدارة');
  await revp.goto(L.APP + '#/dash'); await L.ready(revp); await revp.waitForTimeout(300); ok(!(await L.vtext(revp)).includes('لوحة الناشر'), 'المراجع لا يرى لوحة الناشر');
  // الزائر يُحوَّل لتسجيل الدخول ثم يعود للوجهة
  const guest = await L.page(await L.ctx('desktop'), 'guest');
  await guest.goto(L.APP + '#/library'); await L.ready(guest); await guest.waitForTimeout(300);
  ok((await L.hash(guest)).startsWith('#/login'), 'الزائر يُحوَّل لتسجيل الدخول من مكتبتي: ' + await L.hash(guest));
  await guest.fill('[name=email]', U.u1.email); await guest.fill('[name=password]', U.u1.password); await guest.click('form[data-form=login] button[type=submit]');
  await guest.waitForFunction(() => location.hash === '#/library', null, { timeout: 8000 }).catch(() => { });
  ok((await L.hash(guest)) === '#/library', 'بعد الدخول يعود إلى الوجهة المطلوبة: ' + await L.hash(guest));

  // ---- 6) الدخول والخروج والجلسات ----
  log('الدخول والخروج');
  const g2 = await L.page(await L.ctx('desktop'), 'g2');
  await L.loginUI(g2, { ...U.u1, password: 'wrong-pass-123' }, true); await g2.waitForSelector('#lerr:not([hidden])');
  ok((await g2.innerText('#lerr')).length > 5, 'كلمة مرور خاطئة تظهر رسالة: ' + await g2.innerText('#lerr'));
  for (let i = 0; i < 5; i++) { await g2.fill('[name=password]', 'wrong-pass-12' + i); await g2.click('form[data-form=login] button[type=submit]'); await g2.waitForTimeout(250); }
  await g2.waitForTimeout(300); const lt = await g2.innerText('#lerr'); ok(/انتظر/.test(lt), 'بعد محاولات خاطئة متكررة يظهر قفل مؤقت: ' + lt);
  await g2.evaluate(() => localStorage.removeItem('mw_lock')); await g2.evaluate(() => { for (const k of Object.keys(localStorage)) if (/lock|fail/i.test(k)) localStorage.removeItem(k); });
  await g2.reload(); await L.ready(g2);
  await g2.fill('[name=email]', U.u1.email); await g2.fill('[name=password]', U.u1.password); await g2.click('form[data-form=login] button[type=submit]');
  await g2.waitForFunction(() => !location.hash.startsWith('#/login'), null, { timeout: 8000 }); ok(true, 'دخول صحيح بعد مسح القفل المحلي');
  // الجلسة تبقى بعد إعادة التحميل
  await g2.reload(); await L.ready(g2); ok((await g2.locator('a[href="#/me"]').count()) > 0, 'الجلسة تبقى بعد إعادة تحميل الصفحة');
  // نفس الحساب في جهاز ثانٍ
  const g3 = await L.page(await L.ctx('phone'), 'g3'); await L.loginUI(g3, U.u1); await g3.reload(); await L.ready(g3);
  ok((await g3.locator('a[href="#/me"]').count()) > 0, 'الدخول من جهاز ثانٍ بنفس الحساب ينجح');
  // الخروج
  await g2.goto(L.APP + '#/me'); await L.ready(g2); await g2.click('[data-act=logout]'); await g2.waitForTimeout(600);
  ok((await g2.locator('a[href="#/login"]').count()) > 0, 'بعد الخروج يظهر زر الدخول');
  ok((await g2.evaluate(() => localStorage.getItem('mw_session'))) === null, 'الجلسة محذوفة من المتصفح عند الخروج');
  // لا يمكن الدخول بحساب غير موجود
  const g4 = await L.page(await L.ctx('desktop'), 'g4'); await L.loginUI(g4, { email: 'nobody@mw.test', password: 'nobody-pass-1' }, true);
  await g4.waitForSelector('#lerr:not([hidden])'); ok(true, 'حساب غير موجود يعطي خطأ: ' + await g4.innerText('#lerr'));

  await L.shot(pages.pub1, 'p1_pub_dash_empty');
  await L.shot(pages.rev1, 'p1_rev_empty');
  await L.close(); process.exit(L.summary());
})().catch(e => { console.error('CRASH', e); process.exit(2); });
