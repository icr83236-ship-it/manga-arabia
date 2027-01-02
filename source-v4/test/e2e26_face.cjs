// 5.0.4: بصمة وجه المالك — تسجيل من جهاز معتمد، دخول من جهاز جديد بعد ٢٤ ساعة، ومحاولات منتحل
// تُشغَّل على قاعدة فارغة: bash test/up.sh reset && node test/e2e26_face.cjs
// الوجوه: صور محلية للاختبار (test/e2e26_face.py)، لا تُنشر.
const L = require('./lib.cjs'), A = require('./api.cjs'); const { U, ok, wait } = L;
const fs = require('fs'), path = require('path'), cp = require('child_process');
cp.execSync(`python3 -I ${path.join(__dirname, 'e2e26_face.py')}`);
const img = n => 'data:image/png;base64,' + fs.readFileSync(`/tmp/e26/${n}.png`).toString('base64');
const q = async s => String((await L.sql(s)).out ?? '').trim();
const rpc = async (t, fn, a) => { try { return await A.rpc(t, fn, a || {}); } catch (e) { return { err: e.hint || e.message }; } };
const addCode = c => L.sql(`insert into public.owner_codes(code_hash, uses_left, expires_at) values (public._dev_hash('${c}'), 1, now() + interval '1 day')`);
const text = p => p.innerText('#view');
const has = (p, t, ms = 60000) => p.waitForFunction(t => document.querySelector('#view').innerText.includes(t), t, { timeout: ms }).then(() => true).catch(() => false);

// كاميرا وهمية: تختار الصورة حسب التعليمة الظاهرة، مع اهتزاز وإضاءة متغيّرة مثل كاميرا حقيقية
const fakeCam = imgs => {
  const pics = {}; for (const k in imgs) { pics[k] = new Image(); pics[k].src = imgs[k]; }
  const c = document.createElement('canvas'); c.width = 640; c.height = 480; const x = c.getContext('2d');
  let last = 'front';
  const draw = () => {
    const t = (document.querySelector('.facemsg') || {}).textContent || '';
    if (t.includes('ليمينك')) last = 'right'; else if (t.includes('ليسارك')) last = 'left'; else if (t.includes('فمك')) last = 'mouth'; else if (t.includes('مباشرة')) last = 'front';
    const im = pics[window.__who === 'other' && last === 'front' ? 'other' : last];
    if (!im || !im.complete) return;
    x.filter = `brightness(${(0.93 + Math.random() * 0.14).toFixed(3)})`;
    x.fillStyle = '#222'; x.fillRect(0, 0, 640, 480);
    x.drawImage(im, Math.random() * 8 - 4, Math.random() * 8 - 4, 640, 480);
  };
  const md = navigator.mediaDevices || (navigator.mediaDevices = {});
  md.getUserMedia = async () => {
    if (window.__camDeny) throw new DOMException('denied', 'NotAllowedError');
    await Promise.all(Object.values(pics).map(i => i.decode())); last = 'front'; draw(); setInterval(draw, 100);
    const s = c.captureStream(10); window.__camStream = s; return s;
  };
};

(async () => {
  const imgs = Object.fromEntries(['front', 'right', 'left', 'mouth', 'other'].map(n => [n, img(n)]));
  const code = await q('select public.bootstrap_owner_invite()');
  await A.signup(U.owner.email, U.owner.password, { invite_code: code, name: U.owner.name, username: U.owner.username });
  await A.signup(U.u1.email, U.u1.password, { name: U.u1.name, username: U.u1.username });
  await L.sql("update public.site_settings set value='true' where key='owner_lock'");
  await addCode('FACETRUSTED1');

  const open = async name => { const c = await L.ctx('phone'); await c.addInitScript(fakeCam, imgs); const p = await L.page(c, name); await L.loginUI(p, U.owner); return p; };

  console.log('# الجهاز المعتمد: تسجيل الوجه');
  const a = await open('trusted');
  await a.waitForSelector('form[data-form=devEnroll]');
  ok((await a.$('[data-act=faceRecover]')) === null, 'قبل التسجيل: لا يوجد زر الدخول بالوجه');
  await a.fill('[name=code]', 'FACE-TRUS-TED1'); await a.click('form[data-form=devEnroll] button[type=submit]');
  await a.waitForSelector('#facecard', { timeout: 15000 });
  ok((await text(a)).includes('سجّل وجهي'), 'بطاقة بصمة الوجه في حماية الحساب');
  await L.noRawHtml(a, 'حماية الحساب');
  await a.evaluate(() => { window.__camDeny = true; });
  await a.click('[data-act=faceEnroll]'); await wait(1500);
  ok((await L.toasts(a)).includes('الكاميرا') && (await a.$('#facecard [data-act=faceEnroll]')) !== null, 'رفض الكاميرا: رسالة وزر');
  await a.evaluate(() => { window.__camDeny = false; });
  await a.click('[data-act=faceEnroll]'); await a.waitForFunction(() => window.__camStream, null, { timeout: 20000 });
  await a.click('#facecard [data-act=reload]'); await wait(1200);
  ok(await a.evaluate(() => window.__camStream.getTracks().every(t => t.readyState === 'ended')) && (await a.$('#facecard [data-act=faceEnroll]')) !== null, 'الإلغاء يطفي الكاميرا ويرجع البطاقة');
  await a.click('[data-act=faceEnroll]');
  await a.waitForSelector('.facecam video', { timeout: 10000 });
  await L.shot(a, 'face_scan');
  const done = await a.waitForFunction(() => document.querySelector('#view').innerText.includes('مسجّلة'), null, { timeout: 90000 }).then(() => true).catch(() => false);
  ok(done, 'تسجّل الوجه: ' + (await L.toasts(a)));
  ok(await q('select jsonb_array_length(descriptors) from public.owner_face') === '3', '٣ لقطات محفوظة (مستقيم/يمين/يسار)');
  ok(await a.evaluate(() => window.__camStream.getTracks().every(t => t.readyState === 'ended')), 'الكاميرا انطفت');
  await L.shot(a, 'face_security', true);

  console.log('# جهاز جديد: الدخول بالوجه (فتح الفم)');
  const b = await open('newphone');
  await b.route('**/rest/v1/rpc/face_challenge', async route => { const r = await route.fetch(); const j = await r.json(); if (j.ok) j.gesture = 'mouth'; await route.fulfill({ response: r, json: j }); });
  await b.waitForSelector('[data-act=faceRecover]', { timeout: 15000 });
  await L.shot(b, 'face_device_page');
  await b.click('[data-act=faceRecover]');
  ok(await has(b, 'تم التحقق من وجهك', 90000), 'نجح: ' + (await text(b)).replace(/\s+/g, ' ').slice(0, 160));
  await L.shot(b, 'face_pending');
  const hours = +await q("select round(extract(epoch from pending_until - now())/3600) from public.owner_devices where pending_until is not null");
  ok(hours === 24, 'يتفعّل بعد ٢٤ ساعة: ' + hours);
  ok(await q("select count(*) from public.notifications where title like '%ببصمة الوجه%'") >= '1', 'تنبيه للمالك');
  await b.reload(); await L.ready(b);
  ok(await has(b, 'تم التحقق من وجهك', 15000), 'بعد التحديث: ما زال ينتظر');
  const bt = await L.token(b);
  ok((await rpc(bt, 'my_profile')).err === 'DEVICE' && (await rpc(bt, 'device_list')).err === 'DEVICE', 'الجهاز المنتظر لا يملك صلاحية');

  console.log('# الجهاز المعتمد يرى الطلب');
  await L.open(a, '#/security'); await a.waitForSelector('#facecard');
  ok((await text(a)).includes('طلب الدخول ببصمة الوجه') && (await text(a)).includes('ينتظر التفعيل'), 'تنبيه وجهاز منتظر');
  await L.shot(a, 'face_security_pending', true);

  console.log('# بعد ٢٤ ساعة');
  await L.sql("update public.owner_devices set pending_until = now() - interval '1 second' where pending_until is not null");
  await b.reload(); await L.ready(b);
  ok(await has(b, 'الأجهزة المعتمدة', 20000), 'يفتح تلقائياً بعد الموعد');
  ok((await rpc(bt, 'my_profile')).role === 'owner', 'صلاحية المالك رجعت');

  console.log('# منتحل: وجه ثاني');
  const cc = await open('impostor');
  await cc.waitForSelector('[data-act=faceRecover]', { timeout: 15000 });
  await cc.evaluate(() => { window.__who = 'other'; });
  await cc.click('[data-act=faceRecover]');
  ok(await has(cc, 'ما تطابق الوجه', 90000), 'وجه مختلف مرفوض: ' + (await text(cc)).replace(/\s+/g, ' ').slice(0, 120));
  ok(await q("select count(*) from public.owner_devices where revoked_at is null") === '2', 'ما انضاف جهاز');
  ok(await q("select count(*) from public.audit_log where action='owner.face_fail'") === '1', 'مسجّلة بالسجل');
  await L.shot(cc, 'face_fail');

  console.log('# حماية الخادم');
  const t = (await A.login(U.owner.email, U.owner.password)).access_token;
  const refs = JSON.parse(await q('select descriptors from public.owner_face'));
  let ch = await rpc(t, 'face_challenge');
  let r = await rpc(t, 'face_recover', { p_challenge: ch.id, p_front: refs[0], p_gesture: refs[1], p_key: 'e'.repeat(64), p_name: 'x' });
  ok(r.ok === false && r.reason === 'FACE', 'إعادة إرسال نفس الأرقام مرفوضة ' + JSON.stringify(r));
  r = await rpc(t, 'face_recover', { p_challenge: ch.id, p_front: refs[0], p_gesture: refs[1], p_key: 'e'.repeat(64), p_name: 'x' });
  ok(r.reason === 'CHALLENGE', 'التحدي مرة واحدة');
  const near = (v, s) => v.map((x, i) => +(x + ((i % 7) - 3) * s).toFixed(5));
  ch = await rpc(t, 'face_challenge');
  r = await rpc(t, 'face_recover', { p_challenge: ch.id, p_front: near(refs[0], 0.003), p_gesture: near(refs[1], 0.003), p_key: 'e'.repeat(64), p_name: 'x' });
  ok(r.reason === 'RATE', '٣ محاولات باليوم فقط ' + JSON.stringify(r));
  ok((await rpc(t, 'face_ref_set', { p_descriptors: refs })).err === 'DEVICE', 'جلسة غير معتمدة لا تغيّر الوجه');
  ok((await rpc(t, 'face_ref_delete')).err === 'DEVICE', 'ولا تحذفه');
  const u = (await A.login(U.u1.email, U.u1.password)).access_token;
  ok((await rpc(u, 'face_challenge')).err === 'FORBIDDEN', 'العضو العادي ممنوع');
  ok((await rpc(u, 'face_ref_set', { p_descriptors: refs })).err === 'FORBIDDEN', 'ولا يسجّل وجهاً');
  ok(!!(await rpc(null, 'face_challenge')).err, 'الزائر ممنوع');
  ok((await A.call('GET', '/rest/v1/owner_face?select=*', { token: t })).status >= 400, 'الجدول غير مقروء');

  console.log('# إلغاء طلب منتظر من الجهاز المعتمد');
  await L.sql('delete from public.rate_events');
  ch = await rpc(t, 'face_challenge');
  r = await rpc(t, 'face_recover', { p_challenge: ch.id, p_front: near(refs[0], 0.004), p_gesture: near(refs[1], 0.004), p_key: 'f'.repeat(64), p_name: 'غريب' });
  ok(r.ok === true, 'طلب جديد ' + JSON.stringify(r));
  ok((await rpc(t, 'device_verify', { p_key: 'f'.repeat(64) })).reason === 'PENDING', 'التأكيد ينتظر');
  await L.open(a, '#/security'); await a.waitForSelector('#facecard');
  const row = a.locator('.opt-row', { hasText: 'غريب' });
  await row.locator('[data-act=devRevoke]').click(); await L.modalConfirm(a); await wait(1500);
  ok((await rpc(t, 'device_verify', { p_key: 'f'.repeat(64) })).reason === 'UNKNOWN', 'الملغى لا يتفعّل');

  console.log('# حذف البصمة');
  await a.waitForSelector('[data-act=faceDelete]'); await a.click('[data-act=faceDelete]'); await L.modalConfirm(a); await wait(1500);
  ok(await q('select count(*) from public.owner_face') === '0', 'انحذفت');
  const d = await open('newphone2');
  await d.waitForSelector('form[data-form=devEnroll]');
  ok((await d.$('[data-act=faceRecover]')) === null, 'بعد الحذف: لا يوجد زر الوجه');

  await L.close(); process.exit(L.summary());
})().catch(async e => { console.error(e.stack); await L.crashShots(); process.exit(1); });
