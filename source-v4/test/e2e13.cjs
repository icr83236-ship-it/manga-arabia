// المرحلة 13 (4.1): التسجيل المفتوح — أي شخص ينشئ حسابه بنفسه بدون دعوة (والدعوة تبقى اختيارية لمنح دور خاص).
// تُشغَّل بعد e2e1 على القاعدة نفسها (e2e1 يغلق التسجيل أولاً، وهنا نفتحه ثم نعيده مغلقاً في النهاية).
const L = require('./lib.cjs'); const { ok, U } = L;
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const log = s => console.log('\n# ' + s);
const hasText = (p, t) => p.waitForFunction(t => document.body.innerText.includes(t), t, { timeout: 8000 }).then(() => true).catch(() => false);
(async () => {
  await L.sql("update public.site_settings set value='true' where key='open_signup'");
  const c = await L.ctx('phone', { viewport: { width: 360, height: 780 }, screen: { width: 360, height: 780 } }); const v = await L.page(c, 'visitor');

  log('زائر: أزرار إنشاء الحساب ظاهرة');
  await v.goto(L.APP + '#/'); await L.ready(v); await v.waitForSelector('#view .page');
  ok(await v.locator('.join-cta a[href="#/join"]').isVisible(), 'شريط «انضم» ظاهر للزائر في الرئيسية على الهاتف');
  ok(!(await v.locator('a.join-top').isVisible()), 'ولا يزدحم الشريط العلوي بالهاتف (زر «حساب جديد» مخفي)');
  const dsk = await L.page(await L.ctx('desktop'), 'dsk'); await dsk.goto(L.APP + '#/'); await L.ready(dsk); await dsk.waitForSelector('#view .page');
  ok(await dsk.locator('a.join-top').isVisible(), 'وعلى الحاسوب يظهر زر «حساب جديد» في الأعلى');
  const ov = await v.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); ok(ov[0] <= ov[1] + 1, 'لا تمرير أفقي بعرض 360 مع الزرّين: ' + ov.join('/'));
  await L.shot(v, 'p13_home_360');
  await L.open(v, '#/login'); await v.waitForSelector('form[data-form=login]');
  ok(await hasText(v, 'ما عندك حساب'), 'صفحة الدخول تعرض «ما عندك حساب؟»'); ok(await v.locator('.authbox a[href="#/join"]').first().isVisible(), 'وزر «إنشاء حساب جديد» في صفحة الدخول');
  ok(!(await v.innerText('#view')).includes('تُنشأ بدعوة'), 'لا عبارة «بدعوة من إدارة الموقع» عند فتح التسجيل');
  await L.shot(v, 'p13_login_open');

  log('تسجيل بلا أي دعوة');
  await v.click('.authbox a[href="#/join"]'); await v.waitForSelector('form[data-form=join]');
  ok(!(await v.locator('#jc').isVisible()), 'حقل الدعوة مخفي (داخل «عندي رمز دعوة»)');
  ok(!(await v.locator('#jc').evaluate(e => e.required)), 'حقل الدعوة غير إلزامي');
  await L.shot(v, 'p13_join_open');
  const N = { name: 'زائرة جديدة', username: 'newvisitor', email: 'newvisitor@mw.test', password: 'visitor-pass-1' };
  await v.fill('[name=name]', N.name); await v.fill('[name=username]', N.username); await v.fill('[name=email]', N.email);
  await v.fill('[name=password]', N.password); await v.fill('[name=password2]', N.password);
  await v.click('form[data-form=join] button[type=submit]');
  await v.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 15000 }).catch(() => { });
  ok(!(await L.hash(v)).startsWith('#/join'), 'خرج من صفحة التسجيل بعد النجاح: ' + await L.hash(v));
  ok(await q1("select role from profiles where username='newvisitor'") === 'user', 'الحساب أُنشئ بدور «عضو» فقط');
  ok(await v.locator('a[href="#/me"]').first().isVisible(), 'يظهر زر «حسابي» بدل الدخول (مسجّل دخول تلقائياً)');
  ok(await v.locator('a[href="#/join"]').count() === 0, 'يختفي زر وشريط الانضمام بعد التسجيل');
  await L.shot(v, 'p13_after_signup');

  log('الحساب الجديد يشتغل فعلاً: مكتبة ورسالة وريل');
  await L.open(v, '#/library'); await v.waitForSelector('#view .page'); ok(await hasText(v, 'مكتبت'), 'المكتبة تفتح');
  await L.open(v, '#/messages'); await v.waitForSelector('#view .page'); ok(await hasText(v, 'الرسائل'), 'الرسائل تفتح');
  await L.open(v, '#/reels/new'); await v.waitForSelector('#view .page'); ok(await hasText(v, 'ريل'), 'الريلز تفتح للعضو الجديد (النشر للجميع)');
  // خروج ثم دخول بنفس البيانات
  await v.evaluate(() => { localStorage.clear(); }); await v.goto(L.APP + '#/login'); await v.reload(); await L.ready(v);
  await L.loginUI(v, N); await v.waitForFunction(() => !location.hash.startsWith('#/login'), null, { timeout: 15000 }).catch(() => { });
  ok(!(await L.hash(v)).startsWith('#/login'), 'يسجّل الدخول لاحقاً بنفس البريد وكلمة المرور');

  log('لا تصعيد صلاحيات: طلب دور المالك من المتصفح لا يفيد');
  const raw = await v.evaluate(async api => {
    const r = await fetch(api + '/auth/v1/signup', { method: 'POST', headers: { apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'esc@mw.test', password: 'escalate-pass-1', data: { role: 'owner', name: 'مصعّد' } }) });
    return r.status;
  }, L.API);
  ok(raw < 300, 'تسجيل مباشر عبر GoTrue يعمل بالتسجيل المفتوح: ' + raw);
  ok(await q1("select role from profiles p join auth.users u on u.id=p.id where u.email='esc@mw.test'") === 'user', 'وحتى بطلب role=owner يبقى «عضو»');
  ok(await q1("select count(*) from profiles where role='owner'") === '1', 'يبقى مالك واحد فقط');

  log('الدعوة ما زالت تمنح دوراً خاصاً (اختيارية)');
  const o = await L.page(await L.ctx('desktop'), 'owner'); await L.loginUI(o, U.owner); await o.waitForTimeout(1500);
  const tk = await L.token(o); const inv = await L.rpcIn(o, 'invite_create', { p_role: 'publisher' }, tk); const code = inv.body.code; ok(inv.status === 200 && code, 'المالك ينشئ دعوة ناشر');
  const v2 = await L.page(await L.ctx('phone'), 'withinvite'); const P = { name: 'ناشر مدعو', username: 'invitedpub', email: 'invitedpub@mw.test', password: 'invited-pass-1' };
  await v2.goto(L.APP + '#/join?code=' + encodeURIComponent(code)); await L.ready(v2); await v2.waitForSelector('form[data-form=join]');
  ok(await v2.locator('#jc').isVisible(), 'حقل الدعوة يظهر مفتوحاً إذا جاء الرمز من الرابط');
  await v2.fill('[name=name]', P.name); await v2.fill('[name=username]', P.username); await v2.fill('[name=email]', P.email); await v2.fill('[name=password]', P.password); await v2.fill('[name=password2]', P.password);
  await v2.click('form[data-form=join] button[type=submit]'); await v2.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 15000 }).catch(() => { });
  ok(await q1("select role from profiles where username='invitedpub'") === 'publisher', 'الدعوة تمنح دور الناشر حتى مع التسجيل المفتوح');
  const v3 = await L.page(await L.ctx('phone'), 'badcode'); await v3.goto(L.APP + '#/join'); await L.ready(v3); await v3.waitForSelector('form[data-form=join]');
  await v3.click('summary'); await v3.fill('#jc', 'AAAAA-BBBBB-CCCCC-DDDDD'); await v3.fill('[name=name]', 'سيء'); await v3.fill('[name=email]', 'bad@mw.test'); await v3.fill('[name=password]', 'whatever-123'); await v3.fill('[name=password2]', 'whatever-123');
  await v3.click('form[data-form=join] button[type=submit]'); await v3.waitForSelector('#jerr:not([hidden])');
  ok((await v3.innerText('#jerr')).includes('رمز الدعوة غير صالح'), 'رمز خاطئ يُرفض حتى مع التسجيل المفتوح');
  ok(await q1("select count(*) from auth.users where email='bad@mw.test'") === '0', 'ولا يُنشأ حساب بالرمز الخاطئ');

  log('إغلاق التسجيل من المالك يرجّع وضع الدعوة');
  await L.open(o, '#/admin?tab=settings'); await o.waitForSelector('form[data-form=saveSettings]');
  ok(await hasText(o, 'فتح التسجيل للجميع'), 'خيار «فتح التسجيل للجميع» موجود عند المالك');
  await L.sql("update public.site_settings set value='false' where key='open_signup'");
  const v4 = await L.page(await L.ctx('phone'), 'closed'); await v4.goto(L.APP + '#/'); await L.ready(v4); await v4.waitForSelector('#view .page');
  ok(await v4.locator('a[href="#/join"]').count() === 0, 'عند الإغلاق يختفي زر «حساب جديد»');
  await L.open(v4, '#/login'); ok(await hasText(v4, 'بدعوة من إدارة الموقع'), 'صفحة الدخول ترجع تذكر الدعوة');
  await L.open(v4, '#/join'); await v4.waitForSelector('form[data-form=join]'); ok(await v4.locator('#jc').isVisible() && await v4.locator('#jc').evaluate(e => e.required), 'حقل الدعوة إلزامي ظاهر عند الإغلاق');

  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
