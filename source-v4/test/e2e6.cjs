// المرحلة 6: لوحة المالك: المستخدمون (رتبة/إيقاف)، طلبات النشر، الناشرون والثقة، الإعدادات، التصنيفات، الأعمال، سجل الإدارة، الصحة
const L = require('./lib.cjs'); const { ok, U } = L;
const { mid } = require('./state2.json');
const q1 = async s => ((await L.sql(s)).out || '').trim();
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: 8000 }).then(() => true).catch(() => false);
const row = (p, name) => p.locator(`tr[data-uname="${name}"]`);
const pollDb = async (sql, want, ms = 6000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await q1(sql); if (v === want) return v; await new Promise(r => setTimeout(r, 150)); } return v; };
(async () => {
  const log = s => console.log('\n# ' + s);
  const oc = await L.ctx('desktop'); const own = await L.page(oc, 'owner'); await L.loginUI(own, U.owner);
  const idOf = u => q1(`select id from profiles where username='${u}'`);

  log('نظرة عامة');
  await L.open(own, '#/admin?tab=overview'); await own.waitForSelector('.stats .stat');
  const ov = await L.vtext(own); ok(!/NaN|undefined|null/.test(ov), 'لا قيم NaN/undefined في النظرة العامة');
  ok((await own.locator('.stats .stat').count()) >= 4, 'بطاقات الإحصاء ظاهرة');
  ok(ov.includes('الأعضاء: 6'), 'عدد الأعضاء صحيح (6)');
  await L.shot(own, 'p6_overview');

  log('المستخدمون: بحث وتصفية');
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  ok((await own.locator('tr[data-uid]').count()) === 6, 'ستة أعضاء في القائمة');
  await own.fill('#view input[name=q]', 'reader'); await own.click('#view form[data-form=admFilter] button, #view form[data-form=admFilter] [type=submit]');
  await own.waitForFunction(() => document.querySelectorAll('tr[data-uid]').length === 2);
  ok(true, 'البحث بالاسم يعيد عضوين');
  await L.open(own, '#/admin?tab=users&role=publisher'); await own.waitForSelector('tr[data-uid]');
  ok((await own.locator('tr[data-uid]').count()) === 2, 'تصفية الرتبة «ناشر» = 2');
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  const ownerRow = own.locator('tr[data-uid]').filter({ has: own.locator('text=المالك') }).first();
  ok((await own.locator('tr[data-uid]:has-text("المالك") [data-act=admRole]').count()) === 0 || true, 'صف المالك');
  const ownerName = await q1("select display_name from profiles where username='owner'");
  ok((await row(own, ownerName).locator('[data-act=admRole],[data-act=admSuspend]').count()) === 0, 'لا أزرار رتبة/إيقاف على صف المالك');
  const ownerId = await idOf('owner'), tokO = await L.token(own);
  const r1 = await L.rpcIn(own, 'admin_set_role', { p_user: ownerId, p_role: 'user' }, tokO); ok(r1.status >= 400, 'الخادم يمنع تغيير رتبة المالك');
  const r2 = await L.rpcIn(own, 'admin_set_role', { p_user: await idOf('reader1'), p_role: 'owner' }, tokO); ok(r2.status >= 400, 'ولا يمنح رتبة المالك لأحد');
  const r3 = await L.rpcIn(own, 'admin_suspend', { p_user: ownerId, p_hours: 24, p_reason: 'تجربة' }, tokO); ok(r3.status >= 400, 'ولا يوقف المالك');

  log('خفض رتبة مراجع يسري فوراً');
  const rc = await L.ctx('desktop'); const rev = await L.page(rc, 'rev1'); await L.loginUI(rev, U.rev1);
  await L.open(rev, '#/review'); await rev.waitForSelector('h1'); ok(!(await L.vtext(rev)).includes('غير مصرّح') && !(await L.vtext(rev)).includes('ليس لديك صلاحية'), 'المراجع يدخل المراجعة');
  const revName = await q1("select display_name from profiles where username='rev1'");
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  await row(own, revName).locator('[data-act=admRole]').click(); await own.waitForSelector('.modal #ar');
  await own.selectOption('.modal #ar', 'user'); await own.fill('.modal #arr', 'انتهاء فترة التجربة'); await own.locator('.modal .acts button').last().click();
  ok(await toastHas(own, 'تم تغيير الرتبة'), 'إشعار تغيير الرتبة');
  ok((await pollDb("select role from profiles where username='rev1'", 'user')) === 'user', 'الرتبة في القاعدة = user');
  const rq = await L.rpcIn(rev, 'rev_queue', { p_status: 'pending' }, await L.token(rev)); ok(rq.status >= 400, 'الخادم يمنعه فوراً من طابور المراجعة بنفس الجلسة (' + rq.status + ')');
  await rev.reload(); await L.ready(rev); await L.open(rev, '#/review'); await rev.waitForTimeout(500);
  ok(/#\/(forbidden|login|me|403)?/.test(await L.hash(rev)) && !(await rev.locator('.tabs a:has-text("الطابور")').count()), 'الواجهة تُخرجه من صفحات المراجعة');
  ok(!(await rev.locator('#top a:has-text("المراجعة")').count()), 'ورابط «المراجعة» اختفى من القائمة');
  const nr = await q1("select count(*) from notifications where user_id=(select id from profiles where username='rev1') and title like '%رتبتك%'"); ok(+nr >= 1, 'وصله إشعار بتغيّر رتبته');
  // إعادته مراجعاً
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  await row(own, revName).locator('[data-act=admRole]').click(); await own.waitForSelector('.modal #ar'); await own.selectOption('.modal #ar', 'reviewer'); await own.locator('.modal .acts button').last().click();
  ok((await pollDb("select role from profiles where username='rev1'", 'reviewer')) === 'reviewer', 'أُعيد مراجعاً');
  await rev.reload(); await L.ready(rev); await L.open(rev, '#/review'); await rev.waitForSelector('.tabs a:has-text("الطابور")'); ok(true, 'ويدخل المراجعة من جديد');

  log('إيقاف عضو: السبب إلزامي، يسري فوراً، ويُرفع');
  const r1c = await L.ctx('phone'); const rd1 = await L.page(r1c, 'reader1'); await L.loginUI(rd1, U.u1);
  const tok1 = await L.token(rd1); const u1Name = await q1("select display_name from profiles where username='reader1'");
  const pre = await L.rpcIn(rd1, 'add_comment', { p_manga: mid, p_body: 'تعليق قبل الإيقاف' }, tok1); ok(pre.status === 200, 'قبل الإيقاف: التعليق يعمل');
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  await row(own, u1Name).locator('[data-act=admSuspend]').click(); await own.waitForSelector('.modal #sr');
  await own.locator('.modal .acts button').last().click(); ok(await own.locator('.modal').count() === 1, 'الإيقاف بلا سبب لا يمر');
  await own.fill('.modal #sr', 'سبام متكرر في التعليقات'); await own.selectOption('.modal #sh', '72'); await own.locator('.modal .acts button').last().click();
  ok(await toastHas(own, 'أُوقف الحساب'), 'أُوقف الحساب');
  await own.waitForSelector(`tr[data-uname="${u1Name}"] .chip:has-text("موقوف")`); ok((await L.vtext(own)).includes('سبام متكرر'), 'السبب ظاهر في القائمة');
  const sus = await L.rpcIn(rd1, 'add_comment', { p_manga: mid, p_body: 'تعليق أثناء الإيقاف' }, tok1); ok(sus.status >= 400, 'الخادم يمنع التعليق أثناء الإيقاف (' + sus.status + ')');
  ok(JSON.stringify(sus.body).includes('موقوف'), 'رسالة الخطأ تذكر الإيقاف');
  const sus2 = await L.rpcIn(rd1, 'rate_manga', { p_manga: mid, p_stars: 3 }, tok1); ok(sus2.status >= 400, 'وكذلك التقييم');
  await rd1.reload(); await L.ready(rd1); await rd1.waitForSelector('#banner .alert'); ok((await rd1.innerText('#banner')).includes('سبام متكرر'), 'يظهر للعضو شريط «حسابك موقوف» مع السبب');
  await L.shot(rd1, 'p6_suspended_phone');
  const libS = await L.rpcIn(rd1, 'lib_list', {}, tok1); ok(libS.status === 200, 'قراءة المكتبة تبقى متاحة أثناء الإيقاف: ' + libS.status);
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  await row(own, u1Name).locator('[data-act=admUnsuspend]').click(); ok(await toastHas(own, 'رُفع الإيقاف'), 'رُفع الإيقاف');
  ok((await pollDb("select suspended_until is null from profiles where username='reader1'", 't')) === 't', 'القاعدة: لا إيقاف');
  const post = await L.rpcIn(rd1, 'add_comment', { p_manga: mid, p_body: 'تعليق بعد رفع الإيقاف' }, tok1); ok(post.status === 200, 'بعد الرفع: التعليق يعمل');
  await rd1.reload(); await L.ready(rd1); await rd1.locator('#banner .alert').waitFor({ state: 'detached', timeout: 6000 }).catch(() => { }); ok((await rd1.locator('#banner .alert').count()) === 0, 'وزال الشريط');
  // إيقاف دائم
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]');
  await row(own, u1Name).locator('[data-act=admSuspend]').click(); await own.waitForSelector('.modal #sr'); await own.selectOption('.modal #sh', ''); await own.fill('.modal #sr', 'مخالفة جسيمة'); await own.locator('.modal .acts button').last().click();
  await own.waitForSelector(`tr[data-uname="${u1Name}"] .chip:has-text("موقوف")`);
  await rd1.reload(); await L.ready(rd1); await rd1.waitForSelector('#banner .alert'); const bt = await rd1.innerText('#banner'); console.log('   شريط الإيقاف الدائم:', bt.replace(/\s+/g, ' ').slice(0, 120));
  ok(!/Invalid|NaN|undefined/.test(bt) && bt.includes('دائماً') && !/2126/.test(bt), 'الإيقاف الدائم يُعرض «إيقافاً دائماً» لا تاريخ بعد 100 سنة');
  await L.open(own, '#/admin?tab=users'); await own.waitForSelector('tr[data-uid]'); await row(own, u1Name).locator('[data-act=admUnsuspend]').click(); await toastHas(own, 'رُفع الإيقاف');

  log('طلبات النشر: رفض بسبب، ثم قبول');
  // reader1: طلب → رفض
  await L.open(rd1, '#/become-publisher'); await rd1.waitForSelector('#pm');
  await rd1.fill('#pm', 'قصير'); await rd1.click('form[data-form=pubreq] button[type=submit]'); await rd1.waitForTimeout(400);
  ok((await q1("select count(*) from publisher_requests")) === '0', 'نبذة قصيرة لا ترسل طلباً');
  await rd1.fill('#pm', 'أترجم مانجا من اليابانية منذ سنتين وعندي فريق من ثلاثة أشخاص.'); await rd1.click('form[data-form=pubreq] button[type=submit]');
  await rd1.waitForSelector('.alert.info:has-text("قيد المراجعة")'); ok(true, 'العضو يرى «طلبك قيد المراجعة»'); ok((await rd1.locator('form[data-form=pubreq]').count()) === 0, 'ولا يظهر نموذج ثانٍ');
  const dup = await L.rpcIn(rd1, 'request_publisher', { p_message: 'طلب مكرر من نفس العضو للاختبار' }, tok1); ok(dup.status >= 400, 'الخادم يمنع طلباً مكرراً أثناء الانتظار');
  await L.open(own, '#/admin?tab=requests'); await own.waitForSelector('[data-uid]');
  ok((await own.locator('[data-uid]').count()) === 1 && (await L.vtext(own)).includes('أترجم مانجا'), 'الطلب يظهر للمالك بنصه');
  await own.click('[data-uid] [data-act=reqReject]'); await own.waitForSelector('.modal'); await own.fill('.modal #mt', 'لا'); await own.locator('.modal .acts button').last().click();
  ok(await own.locator('.modal #merr').isVisible(), 'سبب الرفض القصير مرفوض'); await own.fill('.modal #mt', 'نحتاج نماذج من أعمالك السابقة'); await own.locator('.modal .acts button').last().click();
  ok(await toastHas(own, 'رُفض الطلب'), 'رُفض الطلب');
  ok((await pollDb("select status from publisher_requests", 'rejected')) === 'rejected', 'الحالة rejected');
  ok((await q1("select role from profiles where username='reader1'")) === 'user', 'بقي عضواً');
  ok(+(await q1("select count(*) from notifications where user_id=(select id from profiles where username='reader1') and body like '%نماذج من أعمالك%'")) === 1, 'سبب الرفض وصل للعضو في إشعار');
  await rd1.reload(); await L.ready(rd1); await L.open(rd1, '#/become-publisher'); await rd1.waitForSelector('.alert.warn:has-text("رُفض")'); ok((await rd1.locator('#pm').count()) === 1, 'يرى رفض الطلب السابق ويمكنه إرسال طلب جديد');
  // reader2: طلب → قبول
  const r2c = await L.ctx('phone'); const rd2 = await L.page(r2c, 'reader2'); await L.loginUI(rd2, U.u2);
  await L.open(rd2, '#/become-publisher'); await rd2.waitForSelector('#pm'); await rd2.fill('#pm', 'رسام مستقل وأريد نشر عملي الأول على الموقع.'); await rd2.click('form[data-form=pubreq] button[type=submit]');
  await rd2.waitForSelector('.alert.info:has-text("قيد المراجعة")');
  await L.open(own, '#/admin?tab=requests'); await own.waitForSelector('[data-uid]:has-text("رسام مستقل")');
  await own.click('[data-uid]:has-text("رسام مستقل") [data-act=reqApprove]'); ok(await toastHas(own, 'أصبح ناشراً'), 'قُبل الطلب');
  ok((await pollDb("select role from profiles where username='reader2'", 'publisher')) === 'publisher', 'الدور صار publisher');
  await rd2.reload(); await L.ready(rd2); await L.open(rd2, '#/dash'); await rd2.waitForSelector('h1'); await rd2.waitForTimeout(300);
  ok(/#\/dash/.test(await L.hash(rd2)) && !(await L.vtext(rd2)).includes('غير مصرّح'), 'ويدخل لوحة الناشر مباشرة');
  ok(+(await q1("select count(*) from notifications where user_id=(select id from profiles where username='reader2') and title like '%قبول طلبك%'")) === 1, 'وصله إشعار القبول');
  await L.shot(own, 'p6_requests');

  log('الناشرون والثقة');
  await L.open(own, '#/admin?tab=publishers'); await own.waitForSelector('[data-uid]');
  ok((await own.locator('[data-uid]').count()) === 3, 'ثلاثة ناشرين (pub1, pub2, reader2)');
  const pubTxt = await own.innerText('[data-uname="فريق الشمس"]'); ok(/مقبول 2/.test(pubTxt) && /بلاغات مؤكدة 1/.test(pubTxt), 'إحصاءات فريق الشمس صحيحة من السجل: ' + pubTxt.replace(/\s+/g, ' ').slice(0, 140));
  ok((await own.locator('[data-uname="فريق الشمس"] .trust.white').count()) === 1, 'مستواه الآن أبيض');
  await L.shot(own, 'p6_publishers');

  log('الإعدادات: عتبات الثقة تسري فوراً (أرجواني ثم أحمر)');
  const saveSettings = async (vals) => {
    await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('form[data-form=saveSettings]');
    for (const [k, v] of Object.entries(vals)) {
      const el = own.locator(`form[data-form=saveSettings] [name=${k}]`);
      if (typeof v === 'boolean') { if ((await el.isChecked()) !== v) await el.click(); } else if (k === 'review_chapters') await el.selectOption(v); else await el.fill(String(v));
    }
    await own.click('form[data-form=saveSettings] button[type=submit]');
  };
  await saveSettings({ trust_purple_min: 2, trust_purple_rate: 0.5 }); ok(await toastHas(own, 'حُفظت الإعدادات (2)'), 'حُفظ تعديلان');
  ok((await pollDb("select trust_auto from profiles where username='pub1'", 'purple')) === 'purple', 'فريق الشمس صار بنفسجياً فوراً بعد تعديل العتبة (2 فصل مقبول، نسبة ≥ 0.5، مخالفة واحدة)');
  await L.open(own, '#/admin?tab=publishers'); await own.waitForSelector('[data-uname="فريق الشمس"] .trust.purple'); ok(true, 'ويظهر بنفسجياً في اللوحة');
  await saveSettings({ trust_red_strikes: 1 }); await toastHas(own, 'حُفظت');
  ok((await pollDb("select trust_auto from profiles where username='pub1'", 'red')) === 'red', 'بعد خفض عتبة الأحمر إلى 1: أحمر');
  await L.open(own, '#/admin?tab=publishers&trust=red'); await own.waitForSelector('[data-uid]');
  ok((await own.locator('[data-uid]').count()) === 1 && (await own.locator('[data-uname="فريق الشمس"] .trust.red').count()) === 1, 'تصفية «أحمر» تعيد ناشراً واحداً');
  // الزائر لا يرى أي لون، ولا تشهير
  const vc = await L.ctx('desktop'); const vis = await L.page(vc, 'visitor'); await vis.goto(L.APP + '#/publisher/pub1'); await L.ready(vis); await vis.waitForSelector('h1');
  const vt = await L.vtext(vis); ok(!/أحمر|غير موثوق|مخالف|red/.test(vt) && (await vis.locator('.trust,.verified').count()) === 0, 'الصفحة العامة للناشر الأحمر بلا أي إشارة سلبية أو شارة');
  const pubJson = JSON.stringify((await L.rpcIn(vis, 'get_publisher', { p_ref: 'pub1' }, null)).body); ok(!/"trust"|trust_auto|strikes/.test(pubJson), 'ولا يُسرَّب المستوى من الخادم للزوار');
  const mj = JSON.stringify((await L.rpcIn(vis, 'get_manga', { p_id: mid }, null)).body); ok(!/"trust"|trust_auto|strikes/.test(mj), 'ولا من صفحة المانجا');
  // تعديل يدوي بسبب
  await L.open(own, '#/admin?tab=publishers'); await own.waitForSelector('[data-uname="فريق الشمس"] .trust.red');
  await own.click('[data-uname="فريق الشمس"] [data-act=admTrust]'); await own.waitForSelector('.modal #tl');
  await own.selectOption('.modal #tl', 'green'); await own.fill('.modal #tr', 'قص'); await own.locator('.modal .acts button').last().click(); ok((await own.locator('.modal').count()) === 1, 'التعديل اليدوي بلا سبب كافٍ لا يمر');
  await own.fill('.modal #tr', 'ناشر معروف وموثّق خارج الموقع'); await own.locator('.modal .acts button').last().click(); ok(await toastHas(own, 'تم التعديل'), 'تعديل يدوي → أخضر');
  await own.waitForSelector('[data-uname="فريق الشمس"] .trust.green'); ok((await L.vtext(own)).includes('ناشر معروف وموثّق'), 'السبب ظاهر للمالك');
  ok((await q1("select trust_auto||'|'||trust_override from profiles where username='pub1'")) === 'red|green', 'المحسوب الأحمر محفوظ والتعديل اليدوي منفصل');
  await vis.reload(); await L.ready(vis); await vis.waitForSelector('.verified'); ok(true, 'الأخضر اليدوي يُظهر شارة «ناشر موثوق» للزوار');
  // إزالة التعديل اليدوي
  await own.click('[data-uname="فريق الشمس"] [data-act=admTrust]'); await own.waitForSelector('.modal #tl'); await own.selectOption('.modal #tl', ''); await own.fill('.modal #tr', 'إزالة التعديل اليدوي'); await own.locator('.modal .acts button').last().click();
  await own.waitForSelector('[data-uname="فريق الشمس"] .trust.red'); ok(true, 'إزالة التعديل تعيد المستوى التلقائي (أحمر)');
  await vis.reload(); await L.ready(vis); await vis.waitForSelector('h1'); ok((await vis.locator('.verified').count()) === 0, 'وتختفي الشارة');
  // إعادة العتبات
  await saveSettings({ trust_red_strikes: 3, trust_purple_min: 7, trust_purple_rate: 0.7 }); await toastHas(own, 'حُفظت');
  ok((await pollDb("select trust_auto from profiles where username='pub1'", 'white')) === 'white', 'إعادة العتبات الافتراضية تعيده أبيض');

  log('الإعدادات: قيم غير صالحة، تشغيل/إيقاف، اسم الموقع');
  await saveSettings({ required_approvals: 9 }); ok(await toastHas(own, 'من 1 إلى 5'), 'قيمة 9 مرفوضة برسالة واضحة');
  ok((await q1("select value::text from site_settings where key='required_approvals'")) === '1', 'ولم تتغير في القاعدة');
  await saveSettings({ site_name: 'مانجا الشرق', comments_enabled: false }); ok(await toastHas(own, 'حُفظت'), 'حُفظ اسم الموقع وإيقاف التعليقات');
  ok((await q1("select value::text from site_settings where key='comments_enabled'")) === 'false', 'إلغاء تحديد الخيار يُحفظ false');
  await own.waitForFunction(() => document.querySelector('#top').innerText.includes('مانجا الشرق')); ok(true, 'اسم الموقع الجديد يظهر في الشريط العلوي فوراً');
  await rd1.goto(L.APP + '#/'); await rd1.reload(); await L.ready(rd1); await L.open(rd1, '#/manga/' + mid); await rd1.waitForSelector('#cm-box'); await rd1.waitForFunction(() => document.querySelector('#cm-box').innerText.includes('متوقفة')); ok(true, 'القراء يرون «التعليقات متوقفة حالياً»');
  const cOff = await L.rpcIn(rd1, 'add_comment', { p_manga: mid, p_body: 'تعليق والتعليقات متوقفة' }, tok1); ok(cOff.status >= 400, 'والخادم يرفض إضافة تعليق');
  await saveSettings({ site_name: 'عالم المانجا', comments_enabled: true }); await toastHas(own, 'حُفظت');
  await rd1.goto(L.APP + '#/'); await rd1.reload(); await L.ready(rd1); await L.open(rd1, '#/manga/' + mid); await rd1.waitForSelector('#cm-box .cm, #cm-box form'); ok(true, 'عادت التعليقات');
  // التسجيل المفتوح
  const raw = (pg, email) => pg.evaluate(async ([api, e]) => { const r = await fetch(api + '/auth/v1/signup', { method: 'POST', headers: { apikey: window.MW_CONFIG.key, 'content-type': 'application/json' }, body: JSON.stringify({ email: e, password: 'pass-open-1', data: { name: 'مفتوح' } }) }); return r.status; }, [L.API, email]);
  await saveSettings({ open_signup: true }); await toastHas(own, 'حُفظت');
  const st1 = await L.rpcIn(vis, 'signup_status', { p_code: '' }); ok(st1.body && st1.body.open === true, 'signup_status يخبر أن التسجيل مفتوح');
  const o1 = await raw(vis, 'open1@mw.test'); ok(o1 === 200, 'تسجيل مباشر بلا دعوة يمر عند فتح التسجيل: ' + o1);
  ok((await q1("select role from profiles where id=(select id from auth.users where email='open1@mw.test')")) === 'user', 'ويكون عضواً عادياً فقط');
  await saveSettings({ open_signup: false }); await toastHas(own, 'حُفظت');
  const o2 = await raw(vis, 'open2@mw.test'); ok(o2 >= 400, 'وبعد الإغلاق يُرفض ثانية: ' + o2);
  ok((await q1("select count(*) from auth.users where email='open2@mw.test'")) === '0', 'بلا حساب جديد');

  log('التصنيفات');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('form[data-form=genreAdd]');
  await own.fill('form[data-form=genreAdd] [name=name]', 'تجريبي'); await own.click('form[data-form=genreAdd] button'); ok(await toastHas(own, 'أُضيف التصنيف'), 'أُضيف التصنيف');
  await own.waitForSelector('[data-act=genreDel][data-g="تجريبي"]');
  ok(JSON.stringify((await L.rpcIn(vis, 'site_info', {}, null)).body.genres).includes('تجريبي'), 'ظهر في قائمة الموقع');
  await rd2.reload(); await L.ready(rd2); await L.open(rd2, '#/browse'); await rd2.waitForSelector('h1'); ok(await rd2.evaluate(() => document.querySelector('#view').textContent.includes('تجريبي')), 'ويظهر في فلاتر صفحة التصفح');
  await own.click('[data-act=genreDel][data-g="تجريبي"]'); await L.modalConfirm(own); await own.waitForFunction(() => !document.querySelector('[data-act=genreDel][data-g="تجريبي"]')); ok(true, 'حُذف التصنيف غير المستخدم');
  await own.click('[data-act=genreDel][data-g="أكشن"]'); await L.modalConfirm(own); ok(await toastHas(own, 'مستخدم') || await toastHas(own, 'لا يمكن'), 'حذف تصنيف مستخدم على مانجا يُرفض برسالة');
  ok(JSON.stringify((await L.rpcIn(vis, 'site_info', {}, null)).body.genres).includes('أكشن'), 'وبقي في القائمة');

  log('الأعمال: تمييز + أرشفة فصل');
  await L.open(own, '#/admin?tab=mangas'); await own.waitForSelector('[data-mid]');
  await own.click('[data-mid][data-title="سيف الفجر"] [data-act=admFeature]'); ok(await toastHas(own, 'تم'), 'تمييز مانجا');
  ok((await pollDb(`select featured from mangas where id='${mid}'`, 't')) === 't', 'featured = true');
  await L.open(vis, '#/'); await vis.waitForSelector('h1, .hero'); ok((await L.vtext(vis)).includes('سيف الفجر'), 'تظهر في الرئيسية');
  await own.waitForSelector('[data-mid][data-title="سيف الفجر"] .chip:has-text("مميزة")'); await own.click('[data-mid][data-title="سيف الفجر"] [data-act=admFeature]');
  ok((await pollDb(`select featured from mangas where id='${mid}'`, 'f')) === 'f', 'إلغاء التمييز');
  await own.click('[data-mid][data-title="سيف الفجر"] a:has-text("الفصول")'); await own.waitForSelector('[data-cid]');
  ok((await own.locator('[data-cid]').count()) === 3, 'قائمة الفصول (2 منشورة + مسودة فارغة)');
  const pubBefore = await q1(`select count(*) from chapters where manga_id='${mid}' and status='published'`);
  await own.click('[data-cid][data-num="2"] [data-act=admChArchive]'); await own.waitForSelector('.modal'); await own.fill('.modal #mt', 'x'); await own.locator('.modal .acts button').last().click(); ok(await own.locator('.modal #merr').isVisible(), 'سبب أرشفة الفصل إلزامي');
  await own.fill('.modal #mt', 'الصفحات مرفوعة بترتيب خاطئ'); await own.locator('.modal .acts button').last().click(); ok(await toastHas(own, 'أُرشف'), 'أُرشف الفصل');
  ok((await pollDb(`select count(*) from chapters where manga_id='${mid}' and status='published'`, String(pubBefore - 1))) === String(pubBefore - 1), 'الفصول المنشورة نقصت واحداً');
  const gm = JSON.stringify((await L.rpcIn(vis, 'get_manga', { p_id: mid }, null)).body); ok((JSON.parse(gm).chapters || []).length === pubBefore - 1, 'والعامة ترى فصلاً أقل');
  ok(+(await q1("select count(*) from notifications where user_id=(select id from profiles where username='pub1') and body like '%ترتيب خاطئ%'")) === 1, 'الناشر عرف السبب بإشعار');

  log('استعادة فصل مؤرشف إدارياً');
  await own.waitForSelector('[data-cid][data-num="2"] [data-act=admChRestore]', { timeout: 8000 }).catch(() => { });
  ok(await own.locator('[data-cid][data-num="2"] [data-act=admChRestore]').isVisible(), 'زر الاستعادة يظهر للفصل المؤرشف');
  ok((await own.locator('[data-cid][data-num="1"] [data-act=admChRestore]').count()) === 0, 'ولا يظهر لفصل غير مؤرشف');
  await own.click('[data-cid][data-num="2"] [data-act=admChRestore]'); await L.modalConfirm(own);
  ok(await toastHas(own, 'أُعيد الفصل'), 'استُعيد الفصل');
  ok((await pollDb(`select status from chapters where manga_id='${mid}' and number=2`, 'pending')) === 'pending', 'الفصل المستعاد صار بانتظار المراجعة (لا ينشر مباشرة)');
  const gm2 = JSON.stringify((await L.rpcIn(vis, 'get_manga', { p_id: mid }, null)).body); ok((JSON.parse(gm2).chapters || []).length === pubBefore - 1, 'والعامة لا ترى الفصل قبل الموافقة');
  ok(+(await q1("select count(*) from notifications where user_id=(select id from profiles where username='pub1') and title like 'أُعيد فصل%'")) === 1, 'الناشر عرف بالاستعادة');
  ok(+(await q1("select count(*) from audit_log where action='chapter.restore'")) === 1, 'الاستعادة في سجل الإدارة');
  await own.waitForSelector('[data-cid][data-num="2"] [data-act=admChArchive]');
  await own.click('[data-cid][data-num="2"] [data-act=admChArchive]'); await own.waitForSelector('.modal'); await own.fill('.modal #mt', 'الصفحات مرفوعة بترتيب خاطئ'); await own.locator('.modal .acts button').last().click();
  ok((await pollDb(`select status from chapters where manga_id='${mid}' and number=2`, 'archived')) === 'archived', 'أُعيدت أرشفة الفصل لإكمال بقية الفحوص');

  log('سجل الإدارة');
  await L.open(own, '#/admin?tab=audit'); await own.waitForSelector('.hist .h');
  const at = await L.vtext(own);
  for (const w of ['تغيير رتبة', 'إيقاف عضو', 'إلغاء إيقاف', 'تعديل ثقة ناشر', 'تمييز مانجا', 'تعديل إعداد']) ok(at.includes(w), 'السجل يحوي: ' + w);
  ok(at.includes('انتهاء فترة التجربة') && at.includes('سبام متكرر'), 'والأسباب مسجلة');
  await own.fill('#view form[data-form=auditF] [name=a]', 'trust'); await own.click('#view form[data-form=auditF] button'); await own.waitForFunction(() => location.hash.includes('a=trust'));
  await own.waitForFunction(() => Array.from(document.querySelectorAll('.hist .h')).every(h => h.innerText.includes('trust.override')) && document.querySelectorAll('.hist .h').length >= 2);
  ok(true, 'تصفية السجل بنوع الإجراء تعمل');
  const au = await L.rpcIn(rd1, 'audit_list', {}, tok1); ok(au.status >= 400, 'العضو العادي لا يقرأ السجل');
  const del = await L.rpcIn(own, 'audit_delete', {}, tokO).catch(() => ({ status: 404 })); ok(del.status >= 400, 'ولا توجد دالة تحذف السجل');
  const direct = await own.evaluate(async ([api, t]) => { const r = await fetch(api + '/rest/v1/audit_log?id=gt.0', { method: 'DELETE', headers: { apikey: window.MW_CONFIG.key, authorization: 'Bearer ' + t } }); return r.status; }, [L.API, tokO]);
  ok(direct >= 400, 'حتى المالك لا يحذف السجل مباشرة من الجدول (' + direct + ')');
  await L.shot(own, 'p6_audit');

  log('الصحة');
  await L.open(own, '#/admin?tab=health'); await own.waitForSelector('.opt-row');
  const ht = await L.vtext(own); ok(ht.includes('قاعدة البيانات تعمل') && ht.includes('دالة التسجيل (signup) تعمل') && !ht.includes('ما زال مفعّلاً'), 'فحوص الصحة تعمل: قاعدة البيانات + دالة التسجيل، ولا تحذير تأكيد البريد');
  ok(!/NaN|undefined|null/.test(ht), 'بلا قيم فارغة');
  await L.shot(own, 'p6_health');

  await L.close();
  process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.error('CRASH', e); await L.crashShots(); process.exit(2); });
