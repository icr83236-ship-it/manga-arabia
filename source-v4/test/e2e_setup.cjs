// اختبار صفحة التجهيز: النسخ، الفحص بمفاتيح صحيحة/خاطئة، رابط الانضمام
const L = require('./lib.cjs'); const { ok } = L; const fs = require('fs');
(async () => {
  const c = await L.ctx('phone'); await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: L.APP }).catch(() => { });
  const p = await L.page(c, 's'); await p.goto(L.APP + 'setup_test.html'); await p.waitForSelector('#cpinst');
  await p.waitForSelector('#filechk div', { timeout: 15000 });
  ok((await p.innerText('#filechk')).includes('متاحة وجاهزة'), 'فحص ملفات القاعدة على الموقع يعمل: ' + (await p.innerText('#filechk')).slice(0, 60));
  await p.click('#cpinst'); const inst = await p.evaluate(() => navigator.clipboard.readText());
  const want = fs.readFileSync(__dirname + '/../tools/installer.sql', 'utf8').replace('__BASE__', 'https://icr83236-ship-it.github.io/manga-arabia/source-v4/sql/').trim();
  ok(inst === want, 'الأمر المنسوخ يطابق ملف المثبّت المفحوص (' + inst.length + ' حرفاً)');
  ok(inst.length < 1500 && !inst.includes('__BASE__') && ['01_core', '99_grants', 'http_get'].every(x => inst.includes(x)), 'الأمر قصير ويشمل كل الملفات');
  ok((await p.innerText('#instkb')).includes('KB'), 'يعرض حجم الأمر');
  // تنظيف ما يلصقه المستخدم في خانة الرابط
  const REF = 'qdtibsevlttwwbqyuqia', GOOD = 'https://' + REF + '.supabase.co', PROD = /^https:\/\/[a-z0-9-]{8,40}\.supabase\.co$/i;
  const nu = s => p.evaluate(x => normUrl(x), s);
  const cases = { 'الرابط كما هو': GOOD, 'شرطة مائلة بالنهاية': GOOD + '/', 'مسافات حوله': '  ' + GOOD + ' \n', 'علامة اتجاه مخفية': '‎' + GOOD + '‏', 'بين علامات ```': '```\n' + GOOD + '\n```', 'بين علامتي اقتباس': '"' + GOOD + '"', 'رمز المشروع فقط': REF, 'رمز المشروع بأحرف كبيرة ومسافة': ' ' + REF.toUpperCase() + ' ', 'رابط لوحة التحكم': 'https://supabase.com/dashboard/project/' + REF + '/settings/general', 'رابط مع مسار': GOOD + '/rest/v1/', 'بدون https': REF + '.supabase.co' };
  for (const [k, v] of Object.entries(cases)) { const r = await nu(v); ok(r === GOOD && PROD.test(r), `تنظيف الرابط (${k}) ← ${r}`); }
  ok((await nu('https://abc.example.com')) === 'https://abc.example.com', 'رابط غريب لا يُحوَّل لرابط Supabase');
  await p.goto(L.APP + 'setup_test.html?p=' + REF); await p.waitForSelector('#cpinst');
  ok((await p.inputValue('#u')) === GOOD, 'الرابط ?p=رمز يملأ الخانة تلقائياً');
  await p.goto(L.APP + 'setup_test.html'); await p.waitForSelector('#cpinst');
  await p.click('#cpinst'); await p.click('details:has(#parts) > summary'); await p.waitForSelector('#parts .btn', { state: 'visible' });
  ok(await p.locator('#parts .btn').count() === 5, 'خمسة أزرار نسخ للأجزاء');
  const sqlAll = fs.readFileSync(__dirname + '/../schema.sql', 'utf8');
  let got = '';
  for (let i = 0; i < 5; i++) {
    await p.locator('#parts .btn').nth(i).click(); await p.waitForTimeout(250);
    const t = await p.evaluate(() => navigator.clipboard.readText()); got += (got ? '\n' : '') + t;
    ok(t.length > 20000 && (await p.locator('#parts .btn').nth(i).textContent()).includes('تم النسخ'), `نسخ الجزء ${i + 1} (${Math.round(t.length / 1024)}KB)`);
  }
  const norm = s => s.replace(/\r/g, '').trim();
  const fileParts = ['01_core', '02_helpers', '03_auth', '04_public', '05_user', '06_publisher', '07_review', '08_admin', '09_storage', '11_v41_messages', '12_v41_reels', '13_v41_ai', '14_v42_import', '15_v43_layers','16_v44_quick', '17_v45_pro', '18_v50_rights', '19_v51_welcome', '20_owner_lock', '21_v503_bulk', '22_v504_face', '99_grants'].map(n => fs.readFileSync(__dirname + `/../sql/${n}.sql`, 'utf8'));
  ok(norm(got.replace(/\n+/g, '\n')) === norm(fileParts.join('\n').replace(/\n+/g, '\n')), 'الأجزاء الخمسة معاً = ملفات SQL كاملة بالترتيب بلا نقص');
  await p.click('#parts details >> nth=0 >> summary'); await p.waitForTimeout(300);
  ok((await p.locator('#parts textarea').first().inputValue()).includes('create'), 'عرض النص اليدوي يعمل');
  const anon = fs.readFileSync(__dirname + '/.anon', 'utf8').trim(); const pub = process.env.PUBLISHABLE && fs.existsSync(__dirname + '/.pub') ? fs.readFileSync(__dirname + '/.pub', 'utf8').trim() : '';
  const chk = async (u, k) => { await p.fill('#u', u); await p.fill('#k', k); await p.click('#chk'); await p.waitForTimeout(1500); return p.innerText('#res'); };
  let r = await chk('https://abc.example.com', anon); ok(r.includes('رابط المشروع غير صحيح') && r.includes('abc.example.com'), 'رابط خاطئ يُرفض ويُبيَّن ما وصل');
  r = await chk('http://127.0.0.1:54321', 'short'); ok(r.includes('المفتاح غير صحيح'), 'مفتاح قصير يُرفض');
  r = await chk('http://127.0.0.1:54321', 'sb_secret_' + 'a'.repeat(30)); ok(r.includes('مفتاح سرّي'), 'مفتاح secret يُرفض ولا يُرسل');
  const fakeSR = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.' + 'x'.repeat(20);
  r = await chk('http://127.0.0.1:54321', fakeSR); ok(r.includes('مفتاح سرّي'), 'مفتاح service_role يُرفض');
  r = await chk('http://127.0.0.1:54321', 'x'.repeat(40)); ok(r.includes('مرفوض') || r.includes('✗'), 'مفتاح عشوائي يعطي خطأً واضحاً: ' + r.split('\n')[0]);
  r = await chk('http://127.0.0.1:54321', anon); console.log('   نتيجة الفحص بالمفتاح الصحيح:\n   ' + r.split('\n').join('\n   '));
  ok(r.includes('✓ المشروع يعمل') && r.includes('✓ قاعدة البيانات مثبّتة') && r.includes('✅ كل شيء جاهز'), 'فحص ناجح بالمفتاح الصحيح (JWT)');
  ok(!(await p.locator('#cpmsg').isDisabled()), 'زر نسخ الرسالة يُفعَّل');
  await p.click('#cpmsg'); const msg = await p.evaluate(() => navigator.clipboard.readText()); ok(msg.includes('رابط المشروع: http://127.0.0.1:54321') && msg.includes(anon), 'الرسالة المنسوخة تحوي الرابط والمفتاح');
  if (pub) { r = await chk('http://127.0.0.1:54321', pub); ok(r.includes('✅ كل شيء جاهز'), 'فحص ناجح بالمفتاح الجديد (publishable)'); }
  await p.fill('#oc', 'abcde-12345-fghij-67890'); ok((await p.getAttribute('#join', 'href')).endsWith('#/join?code=ABCDE12345FGHIJ67890'), 'رابط الانضمام يحمل الرمز منظّفاً');
  await p.locator('.card[data-step="1"] .tick input').check(); await p.reload(); await p.waitForSelector('#parts .btn', { state: 'attached' });
  ok(await p.locator('.card[data-step="1"].done').count() === 1, 'تذكّر الخطوات المنجزة بعد إعادة التحميل');
  const ov = await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1); ok(ov, 'لا تمدد أفقي على الموبايل');
  await p.screenshot({ path: __dirname + '/shots/setup_phone.png', fullPage: true });
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
