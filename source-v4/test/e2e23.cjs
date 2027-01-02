// 5.1: فحص العمر بالكاميرا (كاميرا وهمية + أداة الوجه الحقيقية) وجوائز Pro
// وجوه الفحص: شخصية لعبة (ليست إنساناً حقيقياً) من عينات مكتبة face-api، لا تُنشر مع الموقع:
//   face_sym.png (مستقيم) · face_a640.png (ملفوف لجهة) · face_left.png (ملفوف للجهة الثانية) — كلها 640×480
const fs = require('fs');
const L = require('./lib.cjs'), A = require('./api.cjs'); const { U, ok, wait } = L;
const DIR = '/tmp/facetest/';
const img = n => 'data:image/png;base64,' + fs.readFileSync(DIR + n).toString('base64');
const code = r => (r && (r.hint || r.code || r.message)) || JSON.stringify(r);
const rpc = async (t, fn, a) => { try { return await A.rpc(t, fn, a); } catch (e) { return { hint: e.hint, message: e.message }; } };
// كاميرا وهمية: ترسم صورة الوجه المطلوبة (window.__cam) على لوحة وتبثها
const fakeCam = imgs => {
  window.__cam = 'front';
  const c = document.createElement('canvas'); c.width = 640; c.height = 480; const x = c.getContext('2d');
  const pics = {}; for (const k in imgs) { pics[k] = new Image(); pics[k].src = imgs[k]; }
  const draw = () => { const im = pics[window.__cam]; if (im && im.complete) x.drawImage(im, 0, 0, 640, 480); };
  const md = navigator.mediaDevices || (navigator.mediaDevices = {});
  md.getUserMedia = async () => {
    if (window.__camDeny) throw new DOMException('denied', 'NotAllowedError');
    await Promise.all(Object.values(pics).map(i => i.decode())); draw(); window.__camTimer = setInterval(draw, 100);
    const s = c.captureStream(10); window.__camStream = s; return s;
  };
};
(async () => {
  const missing = ['face_sym.png', 'face_a640.png', 'face_left.png'].filter(n => !fs.existsSync(DIR + n));
  if (missing.length) { console.log('وجوه الفحص غير موجودة:', missing.join(' ')); process.exit(1); }
  const imgs = { front: img('face_sym.png'), right: img('face_a640.png'), left: img('face_left.png') };
  const set = async (k, v) => L.sql(`insert into public.site_settings(key,value) values('${k}','${v}') on conflict(key) do update set value=excluded.value`);
  await set('open_signup', 'true'); await set('gift_on', 'true'); await set('gift_odds', '{"week":100,"month":0,"five":0,"year":0}'); await set('pro_on', 'false');
  await L.sql('delete from public.rate_events').catch(() => { });
  const mid = (await L.sql("select id from public.mangas where title='سيف الفجر' order by created_at limit 1")).out.trim();
  await L.sql(`update public.mangas set age_rating=1 where id='${mid}'`);
  ok((await L.sql(`select age_rating from public.mangas where id='${mid}'`)).out.trim() === '1', 'تجهيز: مانجا 16+');

  const uc = await L.ctx('phone'), oc = await L.ctx('phone');
  await uc.addInitScript(fakeCam, imgs);
  const u = await L.page(uc, 'user'), o = await L.page(oc, 'owner');
  const stamp = Date.now() % 100000;
  const me = { email: `age${stamp}@mw.test`, password: 'pass-age-123', name: 'عضو الفحص', username: 'age' + stamp };

  // ١) حساب جديد يربح (النسبة 100% بالاختبار)، ومحفوظة لأن Pro مغلق
  await L.joinUI(u, '', me);
  await u.waitForSelector('.modal .giftwin', { timeout: 10000 });
  let t = await u.innerText('.modal'); ok(t.includes('ربحت أسبوع Pro') && t.includes('محفوظة'), 'نافذة الجائزة: أسبوع محفوظ — ' + t.replace(/\s+/g, ' ').slice(0, 90));
  await L.shot(u, 'gift_modal'); await L.modalConfirm(u); await wait(800);
  const uid = (await L.sql(`select id from public.profiles where username='${me.username}'`)).out.trim();
  ok((await L.sql(`select count(*) from public.gifts where user_id='${uid}' and source='random' and seen_at is not null and applied_at is null`)).out.trim() === '1', 'الجائزة مسجّلة: عشوائية، شوهدت، لم تتفعّل');

  // ٢) الرئيسية: تذكير الفحص، ولا تظهر مانجا 16+
  await L.open(u, '#/'); await u.waitForSelector('#agenudge');
  ok(!(await L.vtext(u)).includes('سيف الفجر'), 'قبل الفحص: مانجا 16+ مخفية');
  await L.shot(u, 'age_home_before');
  await L.open(u, '#/manga/' + mid); await u.waitForSelector('#view .lockbox, #view h1'); await wait(500);
  t = await L.vtext(u); ok(!t.includes('الفصل 1') && (await u.$('#view a[href="#/age"]')) !== null, 'قفل المانجا: زر فحص العمر');
  await L.shot(u, 'age_lock');

  // ٣) حسابي: زر الفحص والجائزة المحفوظة
  await L.open(u, '#/me'); await u.waitForSelector('.giftsaved', { timeout: 8000 });
  ok((await L.vtext(u)).includes('أسبوع Pro'), 'حسابي: جوائزك المحفوظة');
  ok((await u.$('#agecard a[href="#/age"]')) !== null, 'حسابي: زر فحص العمر');
  await L.shot(u, 'age_me', true);

  // ٤) رفض الكاميرا: رسالة واضحة وزر إعادة
  await L.open(u, '#/age'); await u.waitForSelector('[data-act=ageStart]');
  await L.noRawHtml(u, 'صفحة الفحص'); await L.shot(u, 'age_intro');
  await u.evaluate(() => { window.__camDeny = true; });
  await u.click('[data-act=ageStart]'); await u.waitForFunction(() => document.querySelector('#view').innerText.includes('ما انسمحت'), null, { timeout: 30000 });
  ok(true, 'رفض الكاميرا: رسالة');
  await u.evaluate(() => { window.__camDeny = false; });

  // ٥) الإلغاء يطفي الكاميرا
  await u.click('#agebox [data-act=ageStart]'); await u.waitForFunction(() => window.__camStream, null, { timeout: 20000 });
  await u.click('#agebox [data-act=reload]'); await wait(800);
  ok(await u.evaluate(() => window.__camStream.getTracks().every(tr => tr.readyState === 'ended')), 'الإلغاء يطفي الكاميرا');

  // ٦) الفحص الكامل: مستقيم ← لف لجهة ← الجهة الثانية
  await u.waitForSelector('[data-act=ageStart]');
  await u.evaluate(() => { window.__cam = 'front'; window.__camStream = null; });
  await u.click('[data-act=ageStart]');
  await u.waitForSelector('#agemsg', { timeout: 5000 });
  await u.waitForFunction(() => (document.querySelector('#agemsg') || {}).textContent?.includes('لجهة وحدة'), null, { timeout: 80000 });
  await L.shot(u, 'age_scan');
  await u.evaluate(() => { window.__cam = 'right'; });
  await u.waitForFunction(() => (document.querySelector('#agemsg') || {}).textContent?.includes('للجهة الثانية'), null, { timeout: 40000 });
  await u.evaluate(() => { window.__cam = 'left'; });
  await u.waitForFunction(() => document.querySelector('#view').innerText.includes('فئتك:'), null, { timeout: 40000 });
  t = await L.vtext(u); ok(t.includes('18 فما فوق'), 'النتيجة: 18 فما فوق — ' + t.replace(/\s+/g, ' ').slice(0, 80));
  await L.shot(u, 'age_done');
  ok(await u.evaluate(() => window.__camStream.getTracks().every(tr => tr.readyState === 'ended')), 'الكاميرا انطفت بعد النتيجة');
  let row = (await L.sql(`select age_band || '|' || age_method from public.profiles where id='${uid}'`)).out.trim();
  ok(row === 'adult|face', 'محفوظة: ' + row);
  ok((await L.sql(`select count(*) from public.audit_log where action='user.age_face' and target_id='${uid}'`)).out.trim() === '1', 'سجل: فحص بالكاميرا');

  // ٧) بعد الفحص: تظهر 16+، ولا تذكير، ولا إعادة فحص
  await L.open(u, '#/'); await wait(1500);
  ok((await L.vtext(u)).includes('سيف الفجر') && !(await u.$('#agenudge')), 'بعد الفحص: 16+ ظاهرة بلا تذكير');
  await L.open(u, '#/age'); await wait(800);
  ok(!(await u.$('[data-act=ageStart]')), 'لا يُعاد الفحص');
  const utok = await L.token(u);
  let r = await rpc(utok, 'age_face_check', { p_age: 40, p_frames: 20 }); ok(/AGE_SET/.test(code(r)), 'الخادم: AGE_SET — ' + code(r));

  // ٨) الخادم: حدود القيم والصلاحيات
  const me2 = { email: `age${stamp}b@mw.test`, password: 'pass-age-456', name: 'عضو ثاني', username: 'ageb' + stamp };
  await set('gift_on', 'false');
  await A.signup(me2.email, me2.password, { name: me2.name, username: me2.username });
  const t2 = (await A.login(me2.email, me2.password)).access_token;
  ok((await L.sql(`select count(*) from public.gifts g join public.profiles p on p.id=g.user_id where p.username='${me2.username}'`)).out.trim() === '0', 'السحب مطفأ: لا جائزة');
  r = await rpc(t2, 'age_face_check', { p_age: 30, p_frames: 3 }); ok(/BAD_SCAN/.test(code(r)), 'لقطات قليلة مرفوضة');
  r = await rpc(t2, 'age_face_check', { p_age: 150, p_frames: 20 }); ok(/BAD_SCAN/.test(code(r)), 'عمر غير معقول مرفوض');
  r = await rpc(t2, 'gift_grant', { p_username: me2.username, p_prize: 'year' }); ok(/FORBIDDEN/.test(code(r)), 'العضو لا يوزّع جوائز — ' + code(r));
  r = await rpc(t2, 'gift_admin', {}); ok(/FORBIDDEN/.test(code(r)), 'العضو لا يرى لوحة الجوائز');
  r = await rpc(t2, '_gift_give', { p_uid: uid, p_prize: 'year', p_source: 'owner', p_by: uid }); ok(!r.id && (r.hint || r.message), 'الدوال الداخلية مغلقة');
  r = await rpc(t2, 'gift_seen', { p_id: (await L.sql(`select id from public.gifts where user_id='${uid}' limit 1`)).out.trim() }); ok(r && r.ok, 'gift_seen لغير صاحبها لا يؤثر');
  r = await rpc(t2, 'age_face_check', { p_age: 14.2, p_frames: 12 }); ok(r.age_band === 'under16', 'أقل من 16 — ' + code(r));
  const me3 = { email: `age${stamp}c@mw.test`, password: 'pass-age-789', name: 'عضو ثالث', username: 'agec' + stamp };
  await A.signup(me3.email, me3.password, { name: me3.name, username: me3.username });
  r = await rpc((await A.login(me3.email, me3.password)).access_token, 'age_face_check', { p_age: 19.6, p_frames: 12 }); ok(r.age_band === 'teen', 'المراهق 16 – 17 — ' + code(r));

  // ٩) المالك: زر الجائزة جنب العضو
  await L.loginUI(o, U.owner);
  await L.open(o, '#/admin?tab=users'); await o.waitForSelector('#view tr[data-login]');
  const trSel = `#view tr[data-login="${me.username}"]`;
  ok((await o.innerText(trSel)).includes('بفحص الوجه'), 'المستخدمون: «بفحص الوجه»');
  await o.click(trSel + ' [data-act=admGift]'); await o.waitForSelector('.modal #agp'); await o.selectOption('#agp', 'month');
  await L.modalConfirm(o); await wait(1200);
  ok((await L.toasts(o)).includes('وصلت الجائزة'), 'إشعار الإرسال');
  ok((await L.sql(`select count(*) from public.gifts where user_id='${uid}' and source='owner' and prize='month'`)).out.trim() === '1', 'جائزة المالك مسجّلة');
  ok((await L.sql(`select count(*) from public.notifications where user_id='${uid}' and title like '%شهر%'`)).out.trim() === '1', 'العضو وصله إشعار');

  // ١٠) لوحة الاشتراكات والجوائز
  await L.open(o, '#/admin?tab=pro'); await o.waitForSelector('#giftgrant');
  await o.fill('#ggu', '@' + me.username); await o.selectOption('#ggp', 'five'); await o.click('#giftgrant button[type=submit]'); await wait(1500);
  ok((await L.sql(`select count(*) from public.gifts where user_id='${uid}' and prize='five'`)).out.trim() === '1', 'إرسال باسم المستخدم');
  await o.waitForSelector('#giftconfig');
  await o.fill('#go_week', '3'); await o.fill('#go_month', '1'); await o.fill('#go_five', '0.5'); await o.fill('#go_year', '0.2'); await o.fill('#gcap', '7');
  await o.check('#giftconfig [name=on]'); await o.click('#giftconfig button[type=submit]'); await wait(1500);
  row = (await L.sql("select string_agg(key||'='||value::text, ' ' order by key) from public.site_settings where key like 'gift%'")).out.trim();
  ok(/gift_daily_cap=7/.test(row) && /"week": 3/.test(row) && /"year": 0.2/.test(row) && /gift_on=true/.test(row), 'إعدادات الجوائز محفوظة — ' + row);
  ok((await o.innerText('#giftlog')).includes(me.username), 'قائمة الرابحين');
  ok(await o.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'اللوحة بلا تمرير جانبي');
  await L.shot(o, 'gift_admin', true);
  r = await rpc((await A.login(U.owner.email, U.owner.password)).access_token, 'gift_config', { p_on: true, p_week: 90, p_month: 20, p_five: 0, p_year: 0, p_cap: 5 });
  ok(/BAD_VALUE/.test(code(r)), 'مجموع النسب فوق 100 مرفوض');

  // ١١) فتح Pro يفعّل الجوائز المحفوظة (7 + 30 + 150 = 187 يوماً)
  await L.sql("update public.site_settings set value='true' where key='pro_on'");
  row = (await L.sql(`select count(*) filter (where applied_at is null) || '|' || (select round(extract(epoch from (until - now()))/86400)::int from public.pro_subs where user_id='${uid}') from public.gifts where user_id='${uid}'`)).out.trim();
  ok(row === '0|187', 'كلها تفعّلت: ' + row);
  await L.open(u, '#/me'); await u.waitForSelector('#view h1'); await wait(2500);
  while (await u.$('.modal .giftwin')) { ok((await u.innerText('.modal')).includes('فعّال'), 'جائزة المالك تظهر مفعّلة'); await L.modalConfirm(u); await wait(1200); }
  ok(!(await u.$('.giftsaved')), 'لا جوائز محفوظة بعد التفعيل');
  await set('pro_on', 'false');

  // ١٢) تطبيق قديم: يطلب التحديث قبل الكاميرا
  const ac = await L.ctx('phone', { userAgent: 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 MangaArabiaApp/47000' });
  const a = await L.page(ac, 'oldapp'); const me4 = { email: `age${stamp}d@mw.test`, password: 'pass-age-000', name: 'تطبيق قديم', username: 'aged' + stamp };
  await A.signup(me4.email, me4.password, { name: me4.name, username: me4.username });
  await L.loginUI(a, me4); await L.open(a, '#/age'); await a.waitForSelector('#view h1');
  ok((await L.vtext(a)).includes('حدّث التطبيق') && !(await a.$('[data-act=ageStart]')), 'تطبيق قديم: يطلب التحديث');
  await L.shot(a, 'age_oldapp');

  await L.sql(`update public.mangas set age_rating=0 where id='${mid}'`);
  await set('gift_on', 'false');
  await L.close();
  process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.log('CRASH', e.message); await L.crashShots(); console.log(L.errs.join('\n')); await L.close(); process.exit(1); });
