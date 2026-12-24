// المرحلة 7: الإعدادات والملف الشخصي، صفحة الناشر والمتابعة، الإشعارات (فصل جديد)، التصفح والبحث، صفحات الخطأ
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path');
const IMG = n => path.join(__dirname, 'img', n);
const { mid, cidEmpty } = require('./state2.json');
const q1 = async s => ((await L.sql(s)).out || '').trim();
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: 8000 }).then(() => true).catch(() => false);
const pollDb = async (sql, want, ms = 6000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await q1(sql); if (v === want) return v; await new Promise(r => setTimeout(r, 150)); } return v; };
(async () => {
  const log = s => console.log('\n# ' + s);
  const r1c = await L.ctx('phone'); const rd1 = await L.page(r1c, 'reader1'); await L.loginUI(rd1, U.u1);
  const vc = await L.ctx('desktop'); const vis = await L.page(vc, 'visitor'); await vis.goto(L.APP + '#/'); await L.ready(vis);
  const uid1 = await q1("select id from profiles where username='reader1'");

  log('الإعدادات: الملف الشخصي');
  await L.open(rd1, '#/settings'); await rd1.waitForSelector('form[data-form=saveProfile]');
  await rd1.fill('#sn', 'نور الهدى'); await rd1.fill('#sb', 'أحب المانجا الكلاسيكية وقصص المغامرات.'); await rd1.fill('#su', 'ab'); await rd1.click('form[data-form=saveProfile] button[type=submit]');
  ok(await toastHas(rd1, 'اسم المستخدم'), 'اسم مستخدم قصير يُرفض برسالة');
  await rd1.fill('#su', 'owner'); await rd1.click('form[data-form=saveProfile] button[type=submit]'); ok(await toastHas(rd1, 'مأخوذ'), 'اسم مستخدم مأخوذ يُرفض');
  await rd1.fill('#su', 'noor_1'); await rd1.click('form[data-form=saveProfile] button[type=submit]'); ok(await toastHas(rd1, 'حُفظ الملف الشخصي'), 'حُفظ الملف');
  ok((await q1("select display_name||'|'||username||'|'||bio from profiles where id='" + uid1 + "'")).startsWith('نور الهدى|noor_1|أحب المانجا'), 'القاعدة محدّثة');
  await rd1.waitForSelector('#bottom a'); ok((await rd1.locator('#bottom a').count()) === 6, 'الشريط السفلي سليم بعد حفظ الملف (بيانات الحساب لم تتلف)');
  ok((await q1("select role from profiles where id='" + uid1 + "'")) === 'user', 'والرتبة لم تتغير');
  await L.shot(rd1, 'p7_settings_phone');
  // لا يمكن تغيير الرتبة عبر update_profile
  const tk = await L.token(rd1); const esc = await L.rpcIn(rd1, 'update_profile', { p: { role: 'owner', trust: 'green' } }, tk); ok((await q1("select role from profiles where id='" + uid1 + "'")) === 'user', 'محاولة رفع الرتبة عبر update_profile لا أثر لها');
  // الصورة الشخصية
  await rd1.setInputFiles('#avf', IMG('cover2.jpg')); await rd1.waitForSelector('#cvp'); ok(true, 'تظهر نافذة ضبط الصورة قبل الرفع');
  await rd1.click('.modal .acts button.primary'); ok(await toastHas(rd1, 'تم تحديث الصورة'), 'رفع الصورة الشخصية');
  const av = await q1("select avatar_path from profiles where id='" + uid1 + "'"); ok(av.startsWith(uid1 + '/'), 'مسار الصورة تحت مجلد العضو: ' + av);
  ok((await q1(`select count(*) from storage.objects where bucket_id='avatars' and name='${av}'`)) === '1', 'والملف موجود فعلاً في التخزين');
  await rd1.waitForSelector('form[data-form=saveProfile] .av img'); await rd1.waitForTimeout(500);
  ok(await rd1.evaluate(() => { const i = document.querySelector('form[data-form=saveProfile] .av img'); return !!i && i.complete && i.naturalWidth > 0; }), 'الصورة تُحمَّل وتظهر');
  const avBad = await L.rpcIn(rd1, 'update_profile', { p: { avatar: 'someone-else/x.webp' } }, tk); ok(avBad.status >= 400, 'الخادم يرفض مسار صورة خارج مجلد العضو');
  await rd1.click('[data-act=avatarDel]'); ok((await pollDb("select avatar_path is null from profiles where id='" + uid1 + "'", 't')) === 't', 'إزالة الصورة');
  ok((await pollDb(`select count(*) from storage.objects where bucket_id='avatars' and name='${av}'`, '0')) === '0', 'وحُذف ملفها من التخزين');

  log('الخصوصية والإشعارات');
  await L.open(rd1, '#/settings'); await rd1.waitForSelector('form[data-form=savePrivacy]');
  const sw = n => rd1.locator(`form[data-form=savePrivacy] [name=${n}]`);
  if (await sw('stats').isChecked()) await sw('stats').click(); if (!(await sw('favorites').isChecked())) await sw('favorites').click(); if (await sw('new_chapter').isChecked()) await sw('new_chapter').click();
  await rd1.click('form[data-form=savePrivacy] button[type=submit]'); ok(await toastHas(rd1, 'حُفظت'), 'حُفظت الخصوصية والإشعارات');
  ok((await q1("select privacy::text||'|'||(notif_prefs->>'new_chapter') from profiles where id='" + uid1 + "'")).includes('"stats": false') && (await q1("select notif_prefs->>'new_chapter' from profiles where id='" + uid1 + "'")) === 'false', 'القاعدة: إخفاء الإحصاءات + إيقاف إشعار الفصول');
  await vis.goto(L.APP + '#/user/noor_1'); await L.ready(vis); await vis.waitForSelector('h1');
  ok((await vis.locator('.stats').count()) === 0, 'الزائر لا يرى إحصاءات من أخفاها');
  ok((await L.vtext(vis)).includes('المفضلة'), 'ويرى مفضلته لأنه أظهرها');
  const pj = JSON.stringify((await L.rpcIn(vis, 'get_profile', { p_ref: 'noor_1' }, null)).body); ok(!/"email"|u1@mw/.test(pj), 'ولا يُسرَّب بريده في الملف العام');
  await vis.goto(L.APP + '#/user/reader1'); await L.ready(vis); await vis.waitForSelector('.empty'); ok((await L.vtext(vis)).includes('العضو غير موجود'), 'الاسم القديم لم يعد يعمل');
  await vis.goto(L.APP + '#/user/reader2'); await L.ready(vis); await vis.waitForSelector('h1'); ok((await vis.locator('.stats').count()) === 1 && !(await L.vtext(vis)).includes('المفضلة'), 'الافتراضي: إحصاءات ظاهرة والمفضلة مخفية');

  log('تغيير كلمة المرور');
  await L.open(rd1, '#/settings'); await rd1.waitForSelector('form[data-form=changePw]');
  await rd1.fill('#pw1', 'new-pass-777'); await rd1.fill('#pw2', 'new-pass-778'); await rd1.click('form[data-form=changePw] button[type=submit]'); ok(await toastHas(rd1, 'غير متطابقتين'), 'عدم التطابق يُرفض');
  await rd1.fill('#pw1', 'new-pass-777'); await rd1.fill('#pw2', 'new-pass-777'); await rd1.click('form[data-form=changePw] button[type=submit]'); ok(await toastHas(rd1, 'تم تغيير كلمة المرور'), 'تم التغيير');
  await rd1.click('[data-act=logout]'); await rd1.waitForFunction(() => !JSON.parse(localStorage.getItem('mw_session') || 'null')); ok(true, 'خروج');
  await L.loginUI(rd1, U.u1, true); await rd1.waitForSelector('#lerr:not([hidden])'); ok(true, 'كلمة المرور القديمة لا تعمل');
  await L.loginUI(rd1, { email: U.u1.email, password: 'new-pass-777' }); ok(!(await L.hash(rd1)).startsWith('#/login'), 'والجديدة تعمل');

  log('المظهر');
  await L.open(rd1, '#/settings'); const th0 = await rd1.evaluate(() => document.documentElement.dataset.theme || 'dark'); ok(th0 === 'dark', 'الافتراضي داكن');
  await rd1.click('#view [data-act=theme]'); const th1 = await rd1.evaluate(() => document.documentElement.dataset.theme); ok(th1 === 'light', 'التبديل إلى الفاتح');
  await rd1.reload(); await L.ready(rd1); ok((await rd1.evaluate(() => document.documentElement.dataset.theme)) === 'light', 'يبقى الفاتح بعد إعادة التحميل');
  await L.shot(rd1, 'p7_light_settings'); await L.open(rd1, '#/'); await rd1.waitForSelector('h1'); await L.shot(rd1, 'p7_light_home');
  await L.open(rd1, '#/settings'); await rd1.click('#view [data-act=theme]'); ok((await rd1.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'والعودة للداكن');

  log('صفحة الناشر العامة + المتابعة + الإبلاغ');
  await vis.goto(L.APP + '#/publisher/pub1'); await L.ready(vis); await vis.waitForSelector('h1');
  const pt = await L.vtext(vis); ok(pt.includes('فريق الشمس') && pt.includes('سيف الفجر'), 'اسم الفريق وأعماله ظاهرة');
  ok((await vis.locator('[data-act=follow]').count()) === 0, 'الزائر لا يرى زر المتابعة');
  ok((await vis.locator('.mcard').count()) === 1, 'بطاقة مانجا واحدة (المنشورة فقط)');
  await vis.goto(L.APP + '#/publisher/nobody'); await L.ready(vis); await vis.waitForSelector('.empty'); ok((await L.vtext(vis)).includes('الناشر غير موجود'), 'ناشر غير موجود: رسالة واضحة');
  await L.open(rd1, '#/publisher/pub1'); await rd1.waitForSelector('[data-act=follow]');
  await rd1.click('[data-act=follow]'); ok((await pollDb("select count(*) from user_follows where follower_id='" + uid1 + "'", '1')) === '1', 'متابعة الناشر');
  await rd1.waitForFunction(() => document.querySelector('[data-act=follow]').textContent.includes('إلغاء')); ok(true, 'الزر يتحوّل إلى «إلغاء المتابعة»');
  await rd1.click('[data-act=follow]'); ok((await pollDb("select count(*) from user_follows where follower_id='" + uid1 + "'", '0')) === '0', 'إلغاء المتابعة'); await rd1.click('[data-act=follow]'); await pollDb("select count(*) from user_follows where follower_id='" + uid1 + "'", '1');
  await rd1.click('[data-act=reportTarget][data-type=publisher]'); await rd1.waitForSelector('.modal #rr'); await rd1.selectOption('.modal #rr', 'violation'); await rd1.fill('.modal #rd', 'ينشر أعمالاً منسوخة'); await rd1.locator('.modal .acts button').last().click();
  { const okT = await toastHas(rd1, 'شكراً'); if (!okT) console.log('   toasts:', JSON.stringify(await rd1.evaluate(() => Array.from(document.querySelectorAll('.toast')).map(x => x.textContent)))); ok(okT, 'إرسال بلاغ عن ناشر'); } ok((await pollDb("select count(*) from reports where target_type='publisher'", '1')) === '1', 'البلاغ في القاعدة');
  const pc = await L.ctx('desktop'); const pub = await L.page(pc, 'pub1'); await L.loginUI(pub, U.pub1);
  await L.open(pub, '#/publisher/pub1'); await pub.waitForSelector('h1'); ok((await pub.locator('[data-act=follow]').count()) === 0, 'الناشر لا يرى زر متابعة نفسه');

  log('فصل جديد → إشعارات الأعضاء حسب تفضيلاتهم');
  const r2c = await L.ctx('desktop'); const rd2 = await L.page(r2c, 'reader2'); await L.loginUI(rd2, U.u2); const tok2 = await L.token(rd2);
  await L.rpcIn(rd2, 'lib_set', { p_manga: mid, p_patch: { status: 'reading', notify: true } }, tok2);
  const rc = await L.ctx('desktop'); const rev = await L.page(rc, 'rev1'); await L.loginUI(rev, U.rev1);
  await L.open(pub, '#/dash/chapter/' + cidEmpty); await pub.waitForSelector('#pgf', { state: 'attached' });
  await pub.fill('form[data-form=saveChapter] [name=number]', '3'); await pub.fill('form[data-form=saveChapter] [name=title]', 'المواجهة');
  await pub.setInputFiles('#pgf', ['c3p1.jpg', 'c3p2.jpg'].map(IMG));
  await pub.waitForFunction(() => document.querySelectorAll('.pgt').length === 2 && !document.body.innerText.includes('جارٍ الرفع'), null, { timeout: 30000 });
  await pub.click('[data-act=submitChapter]'); await L.modalConfirm(pub); await pub.waitForFunction(() => location.hash.startsWith('#/dash/manga/'), null, { timeout: 10000 });
  ok((await q1(`select status from chapters where id='${cidEmpty}'`)) === 'pending', 'الفصل 3 قيد المراجعة');
  const before2 = +(await q1("select count(*) from notifications where type='new_chapter'"));
  const dec = await L.rpcIn(rev, 'rev_decide', { p_type: 'chapter', p_id: cidEmpty, p_decision: 'approved' }, await L.token(rev)); ok(dec.status === 200, 'المراجع يقبل الفصل');
  ok((await q1(`select status from chapters where id='${cidEmpty}'`)) === 'published', 'نُشر الفصل 3');
  const nn = async u => +(await q1(`select count(*) from notifications where type='new_chapter' and user_id=(select id from profiles where username='${u}') and link='#/read/${cidEmpty}'`));
  ok((await nn('reader2')) === 1, 'reader2 (مكتبة + تنبيه) وصله إشعار الفصل الجديد');
  ok((await nn('noor_1')) === 0, 'noor_1 (أوقف إشعار الفصول) لم يصله شيء رغم متابعته للناشر');
  ok((await nn('pub1')) === 0, 'والناشر لا يُنبَّه بفصله');
  ok(+(await q1("select count(*) from notifications where type='new_chapter'")) === before2 + 1, 'إشعار واحد بالضبط لا مكرر');
  await L.open(rd2, '#/notifications'); await rd2.waitForSelector('[data-act=notifOpen]');
  const items = await rd2.locator('[data-act=notifOpen]').count(); ok(items >= 2, 'قائمة الإشعارات (' + items + ')');
  const unreadBadge = async () => rd2.evaluate(() => { const b = document.querySelector('#top .bell .badge-n, #top [href="#/notifications"] .badge-n'); return b ? +b.textContent : 0; });
  const dbUn = +(await q1("select count(*) from notifications where read_at is null and user_id=(select id from profiles where username='reader2')")); for (let i = 0; i < 40 && (await unreadBadge()) !== dbUn; i++) await L.wait(200); const ub0 = await unreadBadge(); ok(ub0 === dbUn && dbUn >= 1, 'شارة الجرس تطابق غير المقروء (' + ub0 + ' = ' + dbUn + ')');
  await rd2.click('[data-act=notifOpen]:has-text("فصل جديد: سيف الفجر")'); await rd2.waitForFunction(id => location.hash === '#/read/' + id, cidEmpty, { timeout: 8000 }); ok(true, 'الضغط على الإشعار يفتح الفصل');
  ok((await pollDb(`select (read_at is not null) from notifications where link='#/read/${cidEmpty}' and user_id=(select id from profiles where username='reader2')`, 't')) === 't', 'ويُعلَّم مقروءاً');
  await rd2.waitForSelector('.reader, #rd, [data-reader]', { timeout: 8000 }).catch(() => { }); await L.open(rd2, '#/notifications'); await rd2.waitForSelector('[data-act=notifOpen]');
  if (await rd2.locator('[data-act=notifAll]').count()) { await rd2.click('[data-act=notifAll]'); await rd2.waitForFunction(() => !document.querySelector('[data-act=notifAll]')); }
  ok((await pollDb("select count(*) from notifications where read_at is null and user_id=(select id from profiles where username='reader2')", '0')) === '0', 'تعليم الكل كمقروء');
  ok((await unreadBadge()) === 0, 'وتختفي شارة الجرس');
  const other = await L.rpcIn(rd1, 'notif_read', { p_ids: [await q1("select id from notifications where user_id=(select id from profiles where username='reader2') limit 1")] }, await L.token(rd1));
  ok((await q1("select count(*) from notifications where read_at is null and user_id=(select id from profiles where username='reader2')")) === '0', 'تعليم إشعار غيره لا يؤثر');
  await L.open(rd2, '#/library'); await rd2.waitForSelector('h1'); await rd2.waitForTimeout(400); console.log('   مكتبة reader2:', (await L.vtext(rd2)).replace(/\s+/g, ' ').slice(0, 140));

  log('التصفح والبحث');
  const B = async (h, sel = '#br-res .grid, #br-res .empty') => { await vis.goto(L.APP + h); await L.ready(vis); await vis.waitForSelector(sel); await vis.waitForTimeout(150); };
  await B('#/browse'); ok((await vis.locator('#br-res .mcard').count()) === 1 && (await vis.innerText('#br-res')).includes('1 نتيجة'), 'التصفح بلا فلتر: عمل واحد + عدّاد نتائج');
  for (const [q, want, why] of [['سيف', 1, 'جزء من الاسم'], ['سَيْفُ الفَجْر', 1, 'مع التشكيل'], ['سـيـف', 1, 'مع التطويل'], ['الشمس', 1, 'اسم الناشر'], ['zzzz', 0, 'كلمة غير موجودة'], ['%%%', 0, 'رموز بحث خاصة لا تطابق كل شيء'], ['_', 0, 'شرطة سفلية'], ['x'.repeat(400), 0, 'نص طويل جداً']]) {
    await B('#/browse?q=' + encodeURIComponent(q)); const n = await vis.locator('#br-res .mcard').count(); ok(n === want, `بحث «${q.length > 20 ? q.slice(0, 6) + '…' : q}» (${why}): ${n}`);
  }
  await B('#/browse?q=zzzz'); await vis.click('#br-res a:has-text("مسح البحث")'); await vis.waitForSelector('#br-res .mcard'); ok(true, 'زر «مسح البحث» يعيد القائمة');
  await B('#/browse?g=' + encodeURIComponent('أكشن')); ok((await vis.locator('#br-res .mcard').count()) === 1, 'تصنيف «أكشن» → 1');
  await B('#/browse?g=' + encodeURIComponent('رعب')); ok((await vis.locator('#br-res .mcard').count()) === 0, 'تصنيف «رعب» → لا شيء');
  await B('#/browse?g=' + encodeURIComponent('أكشن,رعب')); ok((await vis.locator('#br-res .mcard').count()) === 0, 'تصنيفان معاً يُطبَّقان بالتقاطع (لا مانجا فيها «رعب»)');
  await B('#/browse?c=25'); ok((await vis.locator('#br-res .mcard').count()) === 0, '«25+ فصل» → لا شيء');
  await B('#/browse?c=1&sort=alpha'); ok((await vis.locator('#br-res .mcard').count()) === 1, 'ترتيب أبجدي + فصل واحد على الأقل');
  await B('#/browse?r=4'); const rn = await vis.locator('#br-res .mcard').count(); console.log('   تقييم 4+:', rn, ' | التقييم الفعلي:', await q1(`select rating_avg||'/'||rating_count from mangas where id='${mid}'`));
  // الفلاتر من الواجهة
  await B('#/browse'); await vis.click('details summary'); await vis.click('label.chip:has-text("أكشن")'); await vis.selectOption('#bo', 'rating'); await vis.click('form[data-form=browse] details button[type=submit]');
  await vis.waitForFunction(() => location.hash.includes('g=') && location.hash.includes('sort=rating')); await vis.waitForSelector('#br-res .mcard'); ok(true, 'نموذج التصفية يبني الرابط ويطبّقه');
  await vis.fill('#top input[name=q]', 'الفجر'); await vis.press('#top input[name=q]', 'Enter'); await vis.waitForFunction(() => location.hash.includes('q='));
  await vis.waitForSelector('#br-res .mcard'); ok(true, 'بحث الشريط العلوي يعمل');
  await L.shot(vis, 'p7_browse');

  log('صفحات الخطأ والروابط التالفة');
  for (const [h, w] of [['#/nonexistent-page', 'غير موجودة'], ['#/manga/not-a-uuid', ''], ['#/read/not-a-uuid', ''], ['#/manga/00000000-0000-4000-8000-000000000000', ''], ['#/user/' + 'a'.repeat(200), ''], ['#/publisher/%E0%A4%A', '']]) {
    await vis.goto(L.APP + h); await L.ready(vis); await vis.waitForTimeout(500);
    const t = (await vis.innerText('#view')).trim(); ok(t.length > 5 && !/undefined|null|NaN|\[object/.test(t), `الرابط ${h.slice(0, 40)}: رسالة مفهومة («${t.replace(/\s+/g, ' ').slice(0, 40)}»)`);
  }
  await L.open(pub, '#/dash/chapter/00000000-0000-4000-8000-000000000000'); await pub.waitForTimeout(600); ok(!/undefined|NaN|\[object/.test(await pub.innerText('#view')), 'فصل غير موجود في لوحة الناشر: بلا أخطاء خام');
  await L.open(rd1, '#/dash'); await rd1.waitForTimeout(500); ok(!(await rd1.locator('.stats').count()), 'العضو العادي لا يرى لوحة الناشر');

  await L.close();
  process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.error('CRASH', e); await L.crashShots(); process.exit(2); });
