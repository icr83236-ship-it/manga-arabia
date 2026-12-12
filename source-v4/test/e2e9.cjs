// المرحلة 9: انتهاء الجلسة وتجديدها (يُشغَّل مع JWT_TTL=30)
const L = require('./lib.cjs'); const { ok, U } = L;
const sess = p => p.evaluate(() => JSON.parse(localStorage.getItem('mw_session') || 'null'));
const loggedIn = p => p.evaluate(() => !!document.querySelector('#top [data-act=logout], #top a[href="#/me"], #bottom a[href="#/me"], nav a[href="#/me"]'));
(async () => {
  const c = await L.ctx('phone'); const p = await L.page(c, 'x'); await L.loginUI(p, U.u2);
  const s1 = await sess(p); ok(s1 && s1.access_token && s1.expires_at - Math.floor(Date.now() / 1000) <= 31, 'الجلسة قصيرة (TTL=30) للاختبار');
  log('أ) تجديد تلقائي أثناء الاستخدام');
  await p.waitForTimeout(13000);
  await L.open(p, '#/library'); await p.waitForFunction(t => { const s = JSON.parse(localStorage.getItem('mw_session') || 'null'); return s && s.access_token !== t; }, s1.access_token, { timeout: 8000 }).catch(() => { });
  await p.waitForSelector('#view .page'); await p.waitForTimeout(800);
  const s2 = await sess(p); ok(s2 && s2.access_token !== s1.access_token && s2.expires_at > s1.expires_at, 'جُدِّد رمز الدخول تلقائياً قبل انتهائه');
  ok(await loggedIn(p), 'والمستخدم ما زال مسجلاً'); ok(!(await L.vtext(p)).includes('سجّل الدخول'), 'ومكتبته تُعرض بلا طلب دخول');
  const lib = await L.rpcIn(p, 'lib_list', {}, s2.access_token); ok(lib.status === 200, 'والرمز الجديد مقبول من الخادم');
  const old = await L.rpcIn(p, 'my_profile', {}, s1.access_token); console.log('   (الرمز القديم بعد انتهائه → ' + old.status + ')');

  log('ب) رمز منتهٍ فعلياً بينما المتصفح يظنه صالحاً');
  const c2 = await L.ctx('phone'); const q = await L.page(c2, 'y'); await L.loginUI(q, U.u2);
  const t1 = await sess(q); await q.waitForTimeout(32000);
  await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('mw_session')); s.expires_at = Math.floor(Date.now() / 1000) + 3600; localStorage.setItem('mw_session', JSON.stringify(s)); });
  const direct = await L.rpcIn(q, 'my_profile', {}, t1.access_token); ok(direct.status === 401, 'الخادم يرفض الرمز المنتهي (401)');
  await q.reload(); await L.ready(q); await q.waitForTimeout(1500);
  ok(await loggedIn(q), 'التطبيق جدّد الجلسة وأعاد المحاولة وبقي المستخدم مسجلاً');
  const t2 = await sess(q); ok(t2 && t2.access_token !== t1.access_token, 'وأُخذ رمز جديد');
  await L.open(q, '#/notifications'); await q.waitForSelector('#view .page'); ok(!(await L.vtext(q)).includes('سجّل الدخول'), 'والإشعارات تعمل');

  log('ج) رمز التجديد تالف');
  await q.evaluate(() => { const s = JSON.parse(localStorage.getItem('mw_session')); s.refresh_token = 'bad-token'; s.expires_at = 0; localStorage.setItem('mw_session', JSON.stringify(s)); });
  await q.reload(); await L.ready(q); await q.waitForTimeout(1500);
  ok(!(await loggedIn(q)), 'الجلسة التالفة تُنهى بهدوء ويظهر الموقع كزائر');
  ok(await q.evaluate(() => !localStorage.getItem('mw_session')), 'وتُمسح من المتصفح');
  await L.open(q, '#/library'); await q.waitForFunction(() => location.hash.startsWith('#/login'), null, { timeout: 8000 }); ok(true, 'فتح صفحة تحتاج دخولاً يحوّل إلى صفحة الدخول');
  await L.loginUI(q, U.u2); ok(await loggedIn(q), 'ويمكن الدخول من جديد بشكل طبيعي');

  log('د) تبويبان');
  const c3 = await L.ctx('phone'); const a = await L.page(c3, 'a'); await L.loginUI(a, U.u2);
  const b = await c3.newPage(); await b.goto(L.APP + '#/library'); await L.ready(b); await b.waitForSelector('#view .page');
  await a.waitForTimeout(13000);
  await Promise.all([L.open(a, '#/notifications'), L.open(b, '#/library')]);
  await a.waitForSelector('#view .page'); await b.waitForSelector('#view .page'); await a.waitForTimeout(1200);
  ok(await loggedIn(a) && await loggedIn(b), 'تبويبان يجدّدان معاً بدون أن يُسقط أحدهما الآخر');
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
function log(s) { console.log('# ' + s); }
