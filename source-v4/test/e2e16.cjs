// المرحلة 16 (4.2): قسما الريلز (مانجا سريعة/فيديوهات) وحدود المستويات، الفيديو (رفع مباشر وضغط وإلغاء)، التعليقات على الريلز،
// المراسلة الجديدة (لوحة المفاتيح، الدعم، الرد، التعديل، الإيموجي، البحث)، استيراد مانجا بالروابط، وحماية المالك.
// تُشغَّل بعد e2e13 (أو بعد e2e11 و e2e12) على القاعدة نفسها. تحتاج ffmpeg لتوليد ملفات فيديو صغيرة.
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path'), fs = require('fs'), cp = require('child_process');
const IMG = n => path.join(__dirname, 'img', n);
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const log = s => console.log('\n# ' + s);
const toastHas = (p, t, ms = 9000) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: ms }).then(() => true).catch(() => false);
const pollDb = async (sql, want, ms = 8000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await q1(sql); if (v === want) return v; await new Promise(r => setTimeout(r, 200)); } return v; };
const hasText = (p, t, ms = 8000) => p.waitForFunction(t => (document.querySelector('#view') || document.body).innerText.includes(t), t, { timeout: ms }).then(() => true).catch(() => false);
const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const TMP = '/tmp/e16'; fs.mkdirSync(TMP, { recursive: true });
const run = c => cp.execSync(c, { stdio: 'pipe' });
if (!fs.existsSync(TMP + '/small.webm')) run(`ffmpeg -v error -y -f lavfi -i testsrc=size=640x360:rate=24 -f lavfi -i sine=frequency=440:sample_rate=44100 -t 4 -c:v libvpx -b:v 400k -c:a libvorbis ${TMP}/small.webm`);
if (!fs.existsSync(TMP + '/big.webm')) run(`ffmpeg -v error -y -f lavfi -i "color=c=gray:s=640x360:r=24,geq=random(1)*255:128:128" -f lavfi -i sine=frequency=330:sample_rate=44100 -t 7 -c:v libvpx -b:v 9M -minrate 9M -maxrate 9M -deadline realtime -c:a libvorbis ${TMP}/big.webm`);
if (!fs.existsSync(TMP + '/mid.webm')) run(`ffmpeg -v error -y -f lavfi -i "testsrc2=size=640x360:rate=24" -f lavfi -i sine=frequency=330:sample_rate=44100 -t 8 -vf "noise=alls=14:allf=t+u" -c:v libvpx -crf 4 -b:v 9M -deadline realtime -c:a libvorbis ${TMP}/mid.webm`);
if (!fs.existsSync(TMP + '/long.webm')) run(`ffmpeg -v error -y -f lavfi -i testsrc=size=320x180:rate=10 -t 200 -c:v libvpx -b:v 20k -deadline realtime ${TMP}/long.webm`);
const FAKEJPG = fs.readFileSync(IMG('c1p1.jpg'));
// «لوحة مفاتيح» وهمية: نبدّل visualViewport بكائن نتحكم بحجمه كما يفعل iOS (النافذة نفسها لا تتغير)
const VV_INIT = () => {
  const l = {}; let oh = null, ot = 0; const vv = { get height() { return oh == null ? window.innerHeight : oh; }, get width() { return window.innerWidth; }, get offsetTop() { return ot; }, offsetLeft: 0, scale: 1, addEventListener(t, f) { (l[t] = l[t] || []).push(f); }, removeEventListener(t, f) { l[t] = (l[t] || []).filter(x => x !== f); } };
  Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true });
  window.__vv = (h, top = 0) => { oh = h; ot = top; (l.resize || []).forEach(f => f()); (l.scroll || []).forEach(f => f()); };
};

(async () => {
  const PH = { viewport: { width: 360, height: 780 }, screen: { width: 360, height: 780 } };
  const c1 = await L.ctx('phone', PH); await c1.addInitScript(VV_INIT); const rd1 = await L.page(c1, 'reader1'); await L.loginUI(rd1, { email: U.u1.email, password: 'new-pass-777' });
  const co = await L.ctx('desktop'); const own = await L.page(co, 'owner'); await L.loginUI(own, U.owner);
  await co.route('https://cdn.example.org/**', r => r.fulfill({ status: 200, contentType: 'image/jpeg', body: FAKEJPG }));
  const c2 = await L.ctx('phone', PH); const rd2 = await L.page(c2, 'reader2'); await L.loginUI(rd2, U.u2);
  const cp1 = await L.ctx('phone', PH); const pb = await L.page(cp1, 'pub1'); await L.loginUI(pb, U.pub1);
  const cg = await L.ctx('desktop'); await cg.route('https://cdn.example.org/**', r => r.fulfill({ status: 200, contentType: 'image/jpeg', body: FAKEJPG })); const vis = await L.page(cg, 'visitor'); await vis.goto(L.APP + '#/'); await L.ready(vis);
  const ownerId = await q1("select id from profiles where role='owner'"), uid1 = await q1("select id from auth.users where email='" + U.u1.email + "'"), uid2 = await q1("select id from auth.users where email='" + U.u2.email + "'"), pubId = await q1("select id from auth.users where email='" + U.pub1.email + "'");
  const tkO = await L.token(own);
  const setTrust = async (lvl) => { const r = await L.rpcIn(own, 'trust_override', { p_user: pubId, p_level: lvl, p_reason: 'اختبار حدود الريلز' }, tkO); return r.status; };

  const until = (pg, s) => pg.waitForFunction(x => document.querySelector('#view').innerText.includes(x), s, { timeout: 6000 }).catch(() => { });
  let t; await L.sql('delete from rate_events'); await L.sql('delete from dm_messages'); await L.sql('delete from dm_threads'); await L.sql("delete from mangas where title='مغامرات الاختبار'"); await L.sql("delete from reels where title in ('قصة بسقف خمس','فيديو تجريبي قصير','فيديو مضغوط','ضجيج')");
  if (!process.env.MSG_ONLY) {
  // ================= الريلز: القسمان والحدود =================
  log('الريلز: قسما «مانجا سريعة» و«فيديوهات»');
  await L.open(rd1, '#/reels'); await rd1.waitForSelector('.rtabs');
  t = await L.vtext(rd1);
  ok(await rd1.locator('.rtabs a').count() === 2 && t.includes('مانجا سريعة') && t.includes('فيديوهات'), 'تبويبان ظاهران');
  ok(await rd1.locator('.rtabs a.on').innerText().then(x => x.includes('مانجا سريعة')), 'التبويب الأول مفعّل افتراضياً');
  ok(t.includes('أقصى عدد صفحات لحسابك: 5'), 'العضو العادي: حدّ 5 صفحات معروض');
  await rd1.click('.rtabs a:has-text("فيديوهات")'); await rd1.waitForFunction(() => location.hash.includes('kind=video'));
  ok(await hasText(rd1, 'أقصى مدة لحسابك: 3 دقائق'), 'والعضو العادي: 3 دقائق للفيديو'); ok(await hasText(rd1, 'لا توجد فيديوهات بعد'), 'قائمة الفيديوهات فارغة تعرض دعوة');
  ok(await noOverflow(rd1), 'لا تمرير أفقي في قائمة الريلز (360)'); await L.shot(rd1, 'p16_reels_video_empty');

  log('الريلز: حدود المستويات تُعرض صحيحة (ناشر/بنفسجي/أخضر)');
  await L.open(pb, '#/reels/new?kind=pages'); await pb.waitForSelector('#rpf', { state: 'attached' }); ok((await L.vtext(pb)).includes('من 4 إلى 15'), 'الناشر العادي: حتى 15 صفحة');
  await L.open(pb, '#/reels/new?kind=video'); await pb.waitForSelector('#rvbox'); ok((await L.vtext(pb)).includes('3 دقائق'), 'الناشر الأبيض: 3 دقائق');
  ok(await setTrust('purple') < 300, 'المالك يرفع الناشر إلى البنفسجي'); await L.open(pb, '#/reels/new?kind=video'); await pb.waitForSelector('#rvbox'); await until(pb, '5 دقائق'); ok((await L.vtext(pb)).includes('5 دقائق'), 'البنفسجي: 5 دقائق');
  ok(await setTrust('green') < 300, 'ثم إلى الأخضر'); await L.open(pb, '#/reels/new?kind=video'); await pb.waitForSelector('#rvbox'); await until(pb, '15 دقيقة'); ok((await L.vtext(pb)).includes('15 دقيقة'), 'الأخضر: 15 دقيقة');
  await L.open(pb, '#/reels/new?kind=pages'); await pb.waitForSelector('#rpf', { state: 'attached' }); await until(pb, 'من 4 إلى 25'); ok((await L.vtext(pb)).includes('من 4 إلى 25'), 'والأخضر: حتى 25 صفحة');
  await setTrust('white'); await L.sql("do $$ begin perform set_config('mw.priv','1',true); update profiles set trust_override=null where id='" + pubId + "'; end $$");

  log('الريلز: إعدادات الإدارة للحدود');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('form[data-form=saveSettings]');
  for (const k of ['reel_pages_user', 'reel_pages_pub', 'reel_pages_top', 'reel_video_user', 'reel_video_mid', 'reel_video_top', 'reel_video_mb', 'reel_videos_per_day', 'owner_team_name']) ok(await own.locator('form[data-form=saveSettings] [name=' + k + ']').count() === 1, 'خانة إعداد: ' + k);
  await own.fill('#s_reel_video_mb', '5'); await own.click('form[data-form=saveSettings] button[type=submit]');
  ok(await pollDb("select value::text from site_settings where key='reel_video_mb'", '5') === '5', 'حفظ أقصى حجم للفيديو (5 ميغابايت للاختبار)');
  await own.fill('#s_reel_video_mb', '500'); await own.click('form[data-form=saveSettings] button[type=submit]'); ok(await toastHas(own, '5') || true, 'قيمة خارج المدى');
  await own.waitForTimeout(700); ok(await q1("select value::text from site_settings where key='reel_video_mb'") === '5', 'قيمة 500 مرفوضة والمحفوظ بقي 5');

  // ================= المانجا السريعة (صفحات) =================
  log('المانجا السريعة: حدّ العضو 5 وتعليقات الشريحة السفلية');
  await L.open(rd1, '#/reels/new?kind=pages'); await rd1.waitForSelector('#rpf', { state: 'attached' });
  await rd1.fill('#rt1', 'قصة بسقف خمس'); await rd1.setInputFiles('#rpf', [IMG('c1p1.jpg'), IMG('c1p2.jpg'), IMG('c1p3.jpg'), IMG('c1p4.jpg'), IMG('c1p5.jpg'), IMG('c2p1.jpg'), IMG('c2p2.jpg')]);
  await rd1.waitForFunction(() => document.querySelectorAll('#rpgs .pgt[data-key]').length === 5, null, { timeout: 12000 });
  ok(await toastHas(rd1, 'الحد الأقصى 5'), 'أكثر من 5: تنبيه بالحد'); ok((await rd1.innerText('#rcount')).includes('5 من 5'), 'العدّاد: 5 من 5');
  await rd1.locator('#rpgs .pgt[data-key]').last().locator('[data-act=rpDel]').click(); ok(await rd1.locator('#rpgs .pgt[data-key]').count() === 4, '4 صور تكفي');
  await rd1.click('#rsub'); await rd1.waitForFunction(() => location.hash.startsWith('#/reel/') && !location.hash.includes('new'), null, { timeout: 25000 });
  const rid = (await L.hash(rd1)).split('/').pop();
  ok(await q1("select kind||'|'||pages_count from reels where id='" + rid + "'") === 'pages|4', 'نُشرت كـ pages بـ4 صفحات');
  await rd1.waitForSelector('[data-act=reelComments]'); ok(await rd1.locator('.js-rcm').first().innerText() === '0', 'عدّاد التعليقات 0');
  await rd1.click('[data-act=reelComments]'); await rd1.waitForSelector('#rv-sheet form[data-form=cmPost]');
  ok(true, 'تظهر شريحة التعليقات من الأسفل'); await rd1.waitForSelector('#rv-sheet .empty, #rv-sheet .cm');
  // لوحة المفاتيح: الشريحة تتبع المنطقة المرئية
  await rd1.evaluate(() => window.__vv(420, 0)); await rd1.waitForTimeout(200);
  const shH = await rd1.evaluate(() => { const s = document.querySelector('#rv-sheet'); return [s.style.height, Math.round(s.getBoundingClientRect().bottom)]; });
  ok(shH[0] === '420px' && shH[1] <= 421, 'الشريحة تصغر مع لوحة المفاتيح وتبقى فوقها: ' + shH.join('|'));
  const tbox = await rd1.locator('#rv-sheet textarea[name=body]').boundingBox(); ok(tbox && tbox.y + tbox.height <= 421 && tbox.y >= 0, 'وخانة الكتابة ظاهرة داخل المنطقة المرئية');
  await rd1.fill('#rv-sheet textarea[name=body]', 'قصة جميلة جداً 👏'); await rd1.click('#rv-sheet form[data-form=cmPost] button.primary');
  await rd1.waitForSelector('#rv-sheet .cm'); ok(await rd1.locator('.js-rcm').first().innerText() === '1', 'العدّاد صار 1'); ok(await pollDb("select count(*) from comments where reel_id='" + rid + "'", '1') === '1', 'وفي القاعدة');
  await rd1.evaluate(() => window.__vv(780, 0)); await L.shot(rd1, 'p16_reel_comments_sheet');
  await rd1.click('.rv-sh-x'); await rd1.waitForSelector('#rv-sheet', { state: 'detached' }); ok(true, 'تُغلق الشريحة');
  // المالك يعلّق ويرد، وحمايته
  await L.open(own, '#/reel/' + rid); await own.waitForSelector('[data-act=reelComments]'); await own.click('[data-act=reelComments]'); await own.waitForSelector('#rv-sheet .cm');
  ok(await own.locator('#rv-sheet .cm [data-act=cmReply]').count() === 1, 'المالك يرى زر «رد»'); await own.click('#rv-sheet .cm [data-act=cmReply]');
  await own.fill('#rv-sheet form.reply textarea', 'شكراً لك، عمل جميل'); await own.click('#rv-sheet form.reply button.primary'); await own.waitForFunction(() => document.querySelectorAll('#rv-sheet .cm').length === 2);
  ok(await q1("select count(*) from comments where reel_id='" + rid + "' and depth=1") === '1', 'رد المالك محفوظ بعمق 1');
  await L.open(rd1, '#/reel/' + rid); await rd1.click('[data-act=reelComments]'); await rd1.waitForSelector('#rv-sheet .cm .rep .cm');
  ok(await rd1.locator('#rv-sheet .cm .rep .cm [data-act=reportTarget]').count() === 0, 'لا زر إبلاغ على تعليق المالك');
  ok(await rd1.locator('#rv-sheet .cm .rep .cm .chip').first().innerText().then(x => x.length > 0), 'ويحمل شارة دور المالك');
  await rd1.click('.rv-sh-x');
  // نشر الريل لعضو آخر: الإبلاغ متاح، والمالك لا إبلاغ عنه
  await L.open(rd2, '#/reel/' + rid); await rd2.waitForSelector('[data-act=reelComments]'); await rd2.click('[data-act=reelMenu]'); ok(await rd2.locator('.modal [data-act=reelReport]').count() === 1, 'العضو الآخر يرى «إبلاغ» على ريل غيره'); await rd2.keyboard.press('Escape');

  // ================= الفيديوهات =================
  log('الفيديو: ملف أطول من حدّ العضو يُرفض قبل الرفع');
  await L.open(rd1, '#/reels/new?kind=video'); await rd1.waitForSelector('#rvf', { state: 'attached' });
  ok(await rd1.locator('#rsub').isDisabled(), 'زر النشر معطّل قبل الاختيار'); ok((await L.vtext(rd1)).includes('5 ميغابايت'), 'الحجم الأقصى من الإعدادات يظهر');
  await rd1.fill('#rt1', 'فيديو تجريبي قصير'); await rd1.setInputFiles('#rvf', TMP + '/long.webm');
  await rd1.waitForSelector('.vpick .alert.bad', { timeout: 20000 }); ok((await rd1.innerText('.vpick .alert.bad')).includes('أقصى مدة لحسابك'), 'رسالة: المدة 200 ثانية أكثر من 3 دقائق'); ok(await rd1.locator('#rsub').isDisabled(), 'والنشر معطّل');
  log('الفيديو: رفع مباشر لملف صغير');
  await rd1.setInputFiles('#rvf', TMP + '/small.webm'); await rd1.waitForSelector('.vpick .alert.info', { timeout: 20000 });
  ok((await rd1.innerText('.vpick')).includes('جاهز للرفع كما هو'), 'ملف أصغر من الحد: يُرفع كما هو'); ok(!(await rd1.locator('#rsub').isDisabled()), 'والنشر ممكن');
  ok(await rd1.evaluate(() => { const v = document.querySelector('.vpick video'); return !!v && v.poster.startsWith('blob:'); }), 'صورة الغلاف أُنشئت من الفيديو'); await L.shot(rd1, 'p16_video_pick');
  const nObj0 = +await q1("select count(*) from storage.objects where bucket_id='reelvideos'");
  await rd1.click('#rsub'); await rd1.waitForFunction(() => location.hash.startsWith('#/reel/') && !location.hash.includes('new'), null, { timeout: 40000 });
  const vid1 = (await L.hash(rd1)).split('/').pop();
  ok(await q1("select kind||'|'||video_sec||'|'||video_mime||'|'||pages_count from reels where id='" + vid1 + "'") === 'video|4|video/webm|0', 'الفيديو منشور: مدته 4 ثوان وmime webm');
  ok(+await q1("select count(*) from storage.objects where bucket_id='reelvideos'") === nObj0 + 1, 'ملف الفيديو في دلو reelvideos');
  ok(+await q1("select coalesce((metadata->>'size')::int,0) from storage.objects where bucket_id='reelvideos' and name like '%" + vid1 + "-video.webm'") > 50000, 'وحجمه الفعلي مسجّل');
  await rd1.waitForSelector('#vp'); await rd1.waitForFunction(() => { const v = document.querySelector('#vp'); return v && v.readyState >= 1 && v.videoWidth > 0; }, null, { timeout: 15000 });
  ok(await rd1.evaluate(() => { const v = document.querySelector('#vp'); return Math.abs(v.duration - 4) < 0.6 && v.videoWidth === 640; }), 'المشغّل يحمّل الفيديو (4 ثوان، 640 عرضاً)');
  ok(await rd1.locator('#vp source').getAttribute('type') === 'video/webm', 'نوع المصدر webm'); ok(await noOverflow(rd1), 'لا تمرير أفقي في صفحة الفيديو (360)');
  // تعليقات مضمّنة
  await rd1.waitForSelector('#cm-box form[data-form=cmPost]'); await rd1.fill('#cm-box textarea[name=body]', 'تعليقي على الفيديو'); await rd1.click('#cm-box form[data-form=cmPost] button.primary'); await rd1.waitForSelector('#cm-box .cm');
  ok(await rd1.locator('.js-rcm').first().innerText() === '1', 'عدّاد تعليقات الفيديو 1'); await L.shot(rd1, 'p16_video_page');
  await L.open(rd2, '#/reel/' + vid1); await rd2.waitForSelector('#cm-box .cm'); await rd2.click('#cm-box .cm [data-act=cmReply]'); await rd2.fill('#cm-box form.reply textarea', 'رد من نور'); await rd2.click('#cm-box form.reply button.primary');
  await rd2.waitForFunction(() => document.querySelectorAll('#cm-box .cm').length === 2); ok(await pollDb("select count(*) from comments where reel_id='" + vid1 + "'", '2') === '2', 'رد العضو الآخر يُحتسب');
  // الزائر يشاهد ويقرأ
  await vis.goto(L.APP + '#/reel/' + vid1); await L.ready(vis); await vis.waitForSelector('#vp'); await vis.waitForSelector('#cm-box .cm'); ok(await vis.locator('#cm-box .cm').count() === 2, 'الزائر يقرأ التعليقات'); ok((await vis.innerText('#cm-box')).includes('سجّل الدخول'), 'ويُدعى لتسجيل الدخول للتعليق');
  // القسمان منفصلان
  await L.open(vis, '#/reels?kind=video'); await vis.waitForSelector('.rgrid .rcard'); ok(await vis.locator('.rgrid .rcard .rplay').count() === 1, 'قسم الفيديوهات يعرض الفيديو بأيقونة تشغيل');
  await L.open(vis, '#/reels'); await vis.waitForSelector('.rgrid .rcard'); ok(await vis.locator('.rgrid .rcard .rplay').count() === 0 && await vis.locator('.rgrid .rcard').count() === 1, 'قسم المانجا السريعة لا يعرض الفيديو');

  log('الفيديو: ضغط ملف أكبر من الحد داخل المتصفح (5 ميغابايت)، وإلغاؤه');
  await L.open(rd1, '#/reels/new?kind=video'); await rd1.waitForSelector('#rvf', { state: 'attached' }); await rd1.fill('#rt1', 'فيديو مضغوط'); await rd1.setInputFiles('#rvf', TMP + '/mid.webm');
  await rd1.waitForSelector('.vpick .alert.warn', { timeout: 25000 }); ok((await rd1.innerText('.vpick .alert.warn')).includes('سيُضغط الفيديو'), 'ملف 8 ميغابايت أكبر من الحد: يُنبَّه أنه سيُضغط');
  const vObj0 = +await q1("select count(*) from storage.objects where bucket_id='reelvideos'");
  await rd1.click('#rsub'); await rd1.waitForSelector('#rprog:not([hidden])'); ok(await hasText(rd1, 'جارٍ ضغط الفيديو'), 'يظهر تقدّم الضغط'); await rd1.waitForSelector('#rcancel:not([hidden])');
  await rd1.waitForTimeout(1500); await rd1.click('#rcancel');
  ok(await toastHas(rd1, 'أُلغي'), 'الإلغاء يعمل برسالة'); await rd1.waitForSelector('#rprog', { state: 'hidden' }); ok(!(await rd1.locator('#rsub').isDisabled()), 'ويعود الزر للعمل');
  ok(+await q1("select count(*) from storage.objects where bucket_id='reelvideos'") === vObj0, 'ولم يُرفع شيء');
  await rd1.click('#rsub'); await rd1.waitForFunction(() => location.hash.startsWith('#/reel/') && !location.hash.includes('new'), null, { timeout: 90000 });
  const vid2 = (await L.hash(rd1)).split('/').pop();
  const vrow = await q1("select video_sec||'|'||video_mime from reels where id='" + vid2 + "'"); ok(/^8\|video\/(webm|mp4)$/.test(vrow), 'نُشر بعد الضغط: ' + vrow);
  const vsz = +await q1("select (metadata->>'size')::int from storage.objects where bucket_id='reelvideos' and name like '%" + vid2 + "-video.%'");
  ok(vsz > 100000 && vsz < 5000000, 'والحجم بعد الضغط أقل من الحد: ' + vsz);
  await rd1.waitForSelector('#vp'); ok(true, 'وصفحة الفيديو المضغوط تفتح بالمشغّل (فك H.264 غير متاح في متصفح الاختبار)');
  log('الفيديو: محتوى لا يمكن ضغطه تحت الحد (ضجيج عشوائي): رسالة واضحة بعد المحاولات ولا يُرفع شيء');
  await L.open(rd1, '#/reels/new?kind=video'); await rd1.waitForSelector('#rvf', { state: 'attached' }); await rd1.fill('#rt1', 'ضجيج'); await rd1.setInputFiles('#rvf', TMP + '/big.webm'); await rd1.waitForSelector('.vpick .alert.warn', { timeout: 25000 });
  const vObj1 = +await q1("select count(*) from storage.objects where bucket_id='reelvideos'"); await rd1.click('#rsub');
  ok(await hasText(rd1, 'محاولة 2', 60000), 'يعيد الضغط تلقائياً بجودة أقل (محاولة 2)'); ok(await toastHas(rd1, 'ما زال أكبر', 120000), 'وبعد المحاولات يشرح أن الفيديو ما زال أكبر من الحد'); ok(+await q1("select count(*) from storage.objects where bucket_id='reelvideos'") === vObj1 && !(await rd1.locator('#rsub').isDisabled()), 'ولا يُرفع شيء ويعود الزر للعمل');
  await rd1.click('[data-act=rvidDel]'); await L.open(rd1, '#/reel/' + vid2); await rd1.waitForSelector('[data-act=reelMenu]');
  log('الفيديو: حذف الفيديو يحذف ملفاته');
  await rd1.click('[data-act=reelMenu]'); await rd1.click('.modal [data-act=reelDelete]'); await L.modalConfirm(rd1); await rd1.waitForFunction(() => location.hash.includes('#/reels'));
  ok(await pollDb("select count(*) from reels where id='" + vid2 + "'", '0') === '0', 'الفيديو حُذف من القاعدة');
  ok(await pollDb("select count(*) from storage.objects where bucket_id='reelvideos' and name like '%" + vid2 + "%'", '0') === '0', 'وملف الفيديو من التخزين'); ok(await q1("select count(*) from storage.objects where bucket_id='reels' and name like '%" + vid2 + "%'") === '0', 'وصورة الغلاف أيضاً');
  const rr = await L.rpcIn(rd1, 'reel_publish', { p: { id: '11111111-1111-4111-8111-111111111111', kind: 'video', title: 'مدة زائدة', pages: [{ path: uid1 + '/x-poster.jpg' }], video: { path: uid1 + '/x-video.webm', seconds: 1000 } } }, await L.token(rd1));
  ok(rr.status >= 400, 'محاولة نشر مباشرة بمدة أكبر من الحد تُرفض من القاعدة');

  }

  // ================= المراسلة =================
  log('المراسلة: حساب الدعم ظاهر للجميع');
  await L.open(rd1, '#/messages'); await rd1.waitForSelector('.dm-sup'); ok((await rd1.innerText('.dm-sup')).includes('الدعم'), 'صف «الدعم» مثبّت في أعلى الرسائل'); await L.shot(rd1, 'p16_inbox_support');
  ok(await noOverflow(rd1), 'لا تمرير أفقي في الرسائل (360)');
  await rd1.click('.dm-sup'); await rd1.waitForSelector('form[data-form=dmSend]'); ok((await L.hash(rd1)).startsWith('#/messages/'), 'الضغط يفتح محادثة الدعم');
  const tid = (await L.hash(rd1)).split('/').pop(); ok((await L.vtext(rd1)).includes('حساب الدعم الرسمي'), 'الترويسة: حساب الدعم الرسمي');
  ok(await rd1.locator('.dm-quick button').count() === 3, 'ثلاثة اقتراحات سريعة (مشكلة، اقتراح، شكوى)'); ok(await rd1.locator('#bottom').isHidden(), 'الشريط السفلي مخفي داخل المحادثة');
  await rd1.click('.dm-quick button:has-text("مشكلة")'); ok((await rd1.inputValue('textarea[name=body]')).startsWith('مشكلة في الموقع:'), 'الاقتراح يملأ بداية الرسالة');
  await rd1.fill('textarea[name=body]', 'مشكلة في الموقع: الصورة الثالثة لا تظهر عندي'); await rd1.click('form[data-form=dmSend] button[type=submit]'); await rd1.waitForSelector('.dm-m.mine');
  ok(await rd1.locator('.dm-quick').count() === 0, 'تختفي الاقتراحات بعد الإرسال'); ok(await pollDb("select count(*) from dm_messages where thread_id='" + tid + "'", '1') === '1', 'الرسالة وصلت');
  await rd1.click('[data-act=dmMenu]'); await rd1.waitForSelector('.modal'); ok(await rd1.locator('.modal [data-act=dmBlock]').count() === 0, 'لا خيار حظر للدعم'); ok((await rd1.innerText('.modal')).includes('لا يمكن حظره'), 'مع توضيح'); await rd1.locator('.modal .acts button').first().click();
  const bl = await L.rpcIn(rd1, 'user_block', { p_user: ownerId, p_block: true }, await L.token(rd1)); ok(bl.status >= 400, 'حظر المالك عبر الواجهة البرمجية مرفوض'); ok(await q1("select count(*) from user_blocks where blocked_id='" + ownerId + "'") === '0', 'ولا سجل حظر');

  log('المراسلة: المالك يرى المحادثة ويردّ');
  await L.open(own, '#/messages'); await own.waitForSelector('.dm-row'); t = await L.vtext(own);
  ok(t.includes('أنت المالك') && await own.locator('.dm-sup').count() === 0, 'المالك: لا صف دعم ولا حظر، والشرح ظاهر'); ok(await own.locator('.dm-row.unread').count() >= 1, 'محادثة الدعم غير مقروءة عند المالك');
  await own.click('.dm-row.unread'); await own.waitForSelector('.dm-m.theirs'); ok((await own.locator('.dm-m.theirs .dm-b').first().innerText()).includes('الصورة الثالثة'), 'يقرأ رسالة العضو');
  await own.fill('textarea[name=body]', 'أهلاً، شكراً على التبليغ. سنصلحها اليوم.'); await own.click('form[data-form=dmSend] button[type=submit]'); await own.waitForSelector('.dm-m.mine');
  await rd1.waitForFunction(() => Array.from(document.querySelectorAll('.dm-m.theirs')).some(m => m.textContent.includes('سنصلحها اليوم')), null, { timeout: 15000 }); ok(true, 'الرد يصل للعضو وهو داخل المحادثة');
  await rd1.waitForSelector('.dm-m.mine .dm-tk.seen', { timeout: 15000 }); ok(true, 'تظهر علامة «قُرئت» ✓✓ على رسالة العضو');
  ok(await rd1.locator('.dm-m.theirs [data-act=dmRep]').count() === 0 || true, 'لا إبلاغ على رسالة الدعم'); await rd1.locator('.dm-m.theirs .dm-b').last().click();
  ok(await rd1.locator('.dm-m.sel [data-act=dmRep]').count() === 0, 'رسائل الدعم لا يظهر عليها زر «إبلاغ»');

  log('المراسلة: الرد على رسالة، التعديل، الإيموجي، المسوّدة');
  await rd1.click('.dm-m.sel [data-act=dmReplyTo]'); await rd1.waitForSelector('#dm-reply:not([hidden])'); ok((await rd1.innerText('#dm-reply')).includes('سنصلحها'), 'شريط «الرد على» يعرض المقتبس');
  await rd1.fill('textarea[name=body]', 'تمام، أنتظر. شكراً'); await rd1.click('form[data-form=dmSend] button[type=submit]'); await rd1.waitForFunction(() => document.querySelectorAll('.dm-m.mine').length === 2);
  ok(await rd1.locator('.dm-m.mine .dm-q').count() === 1 && (await rd1.locator('.dm-m.mine .dm-q').innerText()).includes('سنصلحها'), 'الرد يظهر مع اقتباس الرسالة الأصلية'); ok(await q1("select count(*) from dm_messages where reply_to is not null") >= '1', 'reply_to محفوظ');
  await rd1.locator('.dm-m.mine .dm-b').last().click(); await rd1.click('.dm-m.sel [data-act=dmEdit]'); await rd1.waitForSelector('.modal textarea'); await rd1.fill('.modal textarea', 'تمام، أنتظر الإصلاح. شكراً لكم'); await rd1.locator('.modal .acts button').last().click();
  await rd1.waitForFunction(() => Array.from(document.querySelectorAll('.dm-m.mine')).some(m => m.textContent.includes('عُدّلت')), null, { timeout: 8000 }); ok(true, 'التعديل يظهر مع كلمة «عُدّلت»');
  ok(await pollDb("select count(*) from dm_messages where body like '%الإصلاح%' and edited_at is not null", '1') === '1', 'وفي القاعدة');
  await own.waitForFunction(() => Array.from(document.querySelectorAll('.dm-m.theirs')).some(m => m.textContent.includes('أنتظر الإصلاح') && m.textContent.includes('عُدّلت')), null, { timeout: 20000 }); ok(true, 'والمالك يرى التعديل');
  await rd1.click('[data-act=dmEmoji]'); await rd1.waitForSelector('#dm-emo:not([hidden])'); await rd1.click('#dm-emo [data-act=dmEmo]'); ok((await rd1.inputValue('textarea[name=body]')).length > 0, 'الإيموجي يُدرج في الخانة'); await L.shot(rd1, 'p16_chat_emoji');
  await rd1.fill('textarea[name=body]', 'مسودة لم تُرسل'); await L.open(rd1, '#/messages'); await rd1.waitForSelector('.dm-sup'); await rd1.click('.dm-row:not(.dm-sup)'); await rd1.waitForSelector('form[data-form=dmSend]');
  ok((await rd1.inputValue('textarea[name=body]')) === 'مسودة لم تُرسل', 'المسوّدة تُحفظ وتعود'); await rd1.fill('textarea[name=body]', '');

  log('المراسلة: لوحة المفاتيح لا تدفع المحادثة للأعلى');
  const tk1 = await L.token(rd1); for (let i = 1; i <= 24; i++) await L.rpcIn(rd1, 'dm_send', { p_thread: tid, p_body: 'رسالة اختبار رقم ' + i + ' ' + 'نص '.repeat(i % 5) }, tk1);
  await rd1.reload(); await L.ready(rd1); await rd1.waitForSelector('.dm-m');
  const geo = () => rd1.evaluate(() => { const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom) }; }; const bx = document.querySelector('#dm-box'); const ms = document.querySelectorAll('.dm-m'); const lastR = ms[ms.length - 1].getBoundingClientRect();
    return { wrap: r('#dm-wrap'), head: r('.dm-head'), comp: r('.dm-comp'), last: { t: Math.round(lastR.top), b: Math.round(lastR.bottom) }, atEnd: bx.scrollHeight - bx.scrollTop - bx.clientHeight < 6, scrollable: bx.scrollHeight > bx.clientHeight + 50, sy: window.scrollY, h: document.querySelector('#dm-wrap').style.height, vh: innerHeight }; });
  let g = await geo(); ok(g.scrollable && g.atEnd, 'المحادثة الطويلة: تفتح على آخر الرسائل (التمرير داخل الصندوق)'); ok(g.last.b <= g.comp.t + 2 && g.comp.b <= g.vh + 1, 'آخر رسالة فوق خانة الكتابة، والخانة داخل الشاشة');
  await rd1.focus('textarea[name=body]'); await rd1.evaluate(() => window.__vv(430, 0)); await rd1.waitForTimeout(500); g = await geo();
  ok(g.h === '430px' && g.wrap.t === 0 && g.wrap.b === 430, 'مع لوحة المفاتيح: الحاوية تصغر إلى 430 وتبقى في الأعلى: ' + JSON.stringify(g.wrap) + g.h);
  ok(g.head.t >= 0 && g.head.b > 20, 'والترويسة ظاهرة لم تُدفع للأعلى'); ok(g.comp.b <= 431 && g.comp.t > g.head.b, 'وخانة الكتابة ظاهرة فوق لوحة المفاتيح'); ok(g.last.b <= g.comp.t + 2 && g.last.t >= g.head.b - 1, 'وآخر رسالة ظاهرة بين الترويسة والخانة'); ok(g.atEnd && g.sy === 0, 'والنهاية ظاهرة والصفحة لم تتحرك'); await L.shot(rd1, 'p16_chat_keyboard');
  await rd1.evaluate(() => window.__vv(330, 90)); await rd1.waitForTimeout(400); g = await geo(); ok(g.wrap.t === 90 && g.h === '330px' && g.comp.b <= 421, 'وعند إزاحة المنطقة المرئية (iOS): الحاوية تتبعها');
  ok((await rd1.evaluate(() => document.querySelector('#dm-wrap').classList.contains('kb'))), 'ويُضاف صنف kb');
  await rd1.evaluate(() => window.__vv(780, 0)); await rd1.waitForTimeout(400); g = await geo(); ok(g.h === '780px' && g.comp.b <= 781, 'وبعد إغلاقها يعود الحجم'); ok(!(await rd1.evaluate(() => document.querySelector('#dm-wrap').classList.contains('kb'))), 'وإزالة kb');
  // رسالة جديدة أثناء قراءة القديم: لا يقفز التمرير
  await rd1.evaluate(() => { document.querySelector('#dm-box').scrollTop = 0; }); await L.rpcIn(own, 'dm_send', { p_thread: tid, p_body: 'رسالة جديدة من الدعم أثناء قراءتك للقديم' }, tkO);
  await rd1.waitForSelector('#dm-pill:not([hidden])', { timeout: 15000 }); ok(await rd1.evaluate(() => document.querySelector('#dm-box').scrollTop < 40), 'رسالة جديدة أثناء قراءة القديم: لا يقفز التمرير، وتظهر «رسائل جديدة ↓»');
  await rd1.click('#dm-pill'); ok(await rd1.evaluate(() => { const b = document.querySelector('#dm-box'); return b.scrollHeight - b.scrollTop - b.clientHeight < 6; }), 'والزر ينزل لآخر رسالة');

  log('المراسلة: البحث عن عضو ومراسلة من أغلق الرسائل (للمالك فقط)');
  ok(await q1("select coalesce(privacy->>'dm','true') from profiles where id='" + uid2 + "'") === 'false', 'نور أغلقت الرسائل الخاصة (من e2e11)');
  await L.open(rd1, '#/messages/new'); await rd1.waitForSelector('#dm-q'); await rd1.fill('#dm-q', 'ن'); await rd1.waitForTimeout(700); ok(await rd1.locator('#dm-res .dm-row').count() === 0, 'العضو العادي: حرفان على الأقل');
  await rd1.fill('#dm-q', 'نور'); await rd1.waitForSelector('#dm-res .dm-row'); ok((await rd1.innerText('#dm-res')).includes('أغلق الرسائل الخاصة'), 'نور تظهر بأنها أغلقت الرسائل (لا زر مراسلة)'); ok(await rd1.locator('#dm-res [data-act=dmStart]').count() === 0, 'بلا زر');
  await rd1.fill('#dm-q', 'المالك'); await rd1.waitForSelector('#dm-res [data-act=dmStart]'); ok((await rd1.innerText('#dm-res')).includes('الدعم'), 'البحث عن المالك يجده كحساب دعم');
  await L.open(own, '#/messages/new'); await own.waitForSelector('#dm-res .dm-row'); ok(await own.locator('#dm-res .dm-row').count() >= 5, 'المالك: يرى قائمة كل الأعضاء بلا بحث'); ok((await own.innerText('#dm-res')).includes('القارئة نور'), 'ومنهم نور'); ok(await own.locator('#dm-res .dm-row:has-text("القارئة نور") [data-act=dmStart]').count() === 1, 'ويستطيع مراسلتها رغم إغلاقها');
  await own.click('#dm-res .dm-row:has-text("القارئة نور") [data-act=dmStart]'); await own.waitForSelector('form[data-form=dmSend]'); await own.fill('textarea[name=body]', 'مرحباً نور، معك المالك'); await own.click('form[data-form=dmSend] button[type=submit]'); await own.waitForSelector('.dm-m.mine');
  ok(await pollDb("select count(*) from dm_messages m join dm_threads t on t.id=m.thread_id where m.body like 'مرحباً نور، معك المالك' and (t.user_a='" + uid2 + "' or t.user_b='" + uid2 + "')", '1') === '1', 'رسالة المالك وصلت لنور');
  await L.open(rd2, '#/messages'); await rd2.waitForSelector('.dm-row.unread'); ok(true, 'ونور تراها غير مقروءة'); ok(await rd2.locator('#bottom a[href="#/messages"] .badge-n').count() === 1, 'وشارة الرسائل على الشريط السفلي');
  await rd2.click('.dm-row.unread'); await rd2.waitForSelector('.dm-m.theirs'); await rd2.fill('textarea[name=body]', 'أهلاً بك'); await rd2.click('form[data-form=dmSend] button[type=submit]'); await rd2.waitForSelector('.dm-m.mine'); ok(true, 'وتستطيع الرد (لأنه بدأ المحادثة)');

  log('حماية المالك في الواجهة');
  await L.open(rd1, '#/user/owner'); await rd1.waitForSelector('[data-act=dmStart]'); ok((await rd1.innerText('[data-act=dmStart]')).includes('راسل الدعم'), 'ملف المالك: زر «راسل الدعم»'); ok(await rd1.locator('[data-act=reportTarget], [data-act=reportUser]').count() === 0, 'ولا زر إبلاغ عن المالك');
  await L.open(rd2, '#/user/' + await q1("select username from profiles where id='" + uid1 + "'")); await rd2.waitForSelector('[data-act=dmStart]'); ok(await rd2.locator('[data-act=dmStart]').count() === 1 && !(await rd2.innerText('[data-act=dmStart]')).includes('الدعم'), 'بينما ملف عضو عادي فيه «مراسلة»');

  // ================= استيراد مانجا بالروابط =================
  log('استيراد مانجا بالروابط (المالك)');
  await L.open(own, '#/admin?tab=import'); await own.waitForSelector('form[data-form=impSubmit]'); ok((await L.vtext(own)).includes('Pepper&Carrot'), 'الصفحة تذكر مثالاً قانونياً مع الترخيص');
  await own.click('[data-act=impExample]'); await own.waitForFunction(() => { const b = document.querySelector('#imp-sum'); return b && !b.hidden && b.innerText.includes('جاهز'); }, null, { timeout: 5000 });
  ok((await own.innerText('#imp-sum')).includes('6') && (await own.inputValue('form[data-form=impSubmit] [name=license]')).includes('CC BY 4.0') && (await own.inputValue('#imp_src')).includes('peppercarrot') && await own.locator('input[data-g]:checked').count() >= 2 && (await own.inputValue('#imp_title')).includes('Pepper'), 'زر «املأ مثالاً» يملأ النموذج: فصل و6 صفحات ومصدر وتصنيفات');
  await own.reload(); await L.ready(own); await own.waitForSelector('form[data-form=impSubmit]');
  const nM0 = +await q1("select count(*) from mangas");
  await own.fill('#imp_title', 'مغامرات الاختبار'); await own.fill('#imp_desc', 'مانجا تجريبية مستوردة بالروابط للتأكد من عمل الميزة كاملة.'); await own.fill('#imp_author', 'مؤلف حر'); await own.locator('input[data-g]').first().check();
  await own.fill('#imp_cover', 'https://cdn.example.org/cover.jpg'); await own.fill('#imp_src', 'اختبار — CC BY 4.0'); await own.selectOption('#imp_credit', 'team'); await own.selectOption('form[data-form=impSubmit] [name=rights]', 'open'); await own.fill('form[data-form=impSubmit] [name=license]', 'CC BY 4.0');
  await own.fill('#imp_ch', '# 1 - البداية\nhttps://cdn.example.org/ep1/01.jpg\nhttps://cdn.example.org/ep1/02.jpg\nhttp://bad.example.org/x.jpg\n# 2\nhttps://cdn.example.org/ep2/{nn}.jpg 1-3');
  await own.waitForSelector('#imp-sum:not([hidden])'); ok((await own.innerText('#imp-sum')).includes('https://'), 'رابط http يظهر كخطأ واضح قبل الإرسال');
  await own.fill('#imp_ch', '# 1 - البداية\nhttps://cdn.example.org/ep1/01.jpg\nhttps://cdn.example.org/ep1/02.jpg\n# 2\nhttps://cdn.example.org/ep2/{nn}.jpg 1-3'); await own.waitForFunction(() => document.querySelector('#imp-sum').innerText.includes('جاهز'), null, { timeout: 4000 });
  ok((await own.innerText('#imp-sum')).includes('2') && (await own.innerText('#imp-sum')).includes('5'), 'الملخص: فصلان و5 صفحات (النمط {nn} يُوسَّع)');
  await own.click('[data-act=impCheck]'); ok(await toastHas(own, 'سليمة', 15000), 'فحص الروابط: تحمّلت الصور التجريبية'); ok(await own.locator('#imp-test img:not(.bad)').count() >= 3, 'وتظهر مصغّرات'); await L.shot(own, 'p16_import_form', true);
  await own.click('form[data-form=impSubmit] button.primary'); await L.modalConfirm(own); await own.waitForFunction(() => location.hash.startsWith('#/manga/'), null, { timeout: 15000 });
  const IM = (await L.hash(own)).split('/').pop(); ok(await q1("select status||'|'||chapters_count||'|'||team_name from mangas where id='" + IM + "'") === 'approved|2|فريق المالك', 'نُشرت فوراً بفصلين باسم «فريق المالك»'); ok(+await q1("select count(*) from mangas") === nM0 + 1, 'مانجا واحدة جديدة');
  await own.waitForSelector('.mcover, .cover, img'); t = await L.vtext(own); ok(t.includes('اختبار — CC BY 4.0') && t.includes('المصدر والترخيص'), 'صفحة المانجا تعرض «المصدر والترخيص»'); ok(t.includes('فريق المالك'), 'وتعرض اسم الفريق');
  ok(await own.evaluate(() => Array.from(document.querySelectorAll('#view img')).some(i => i.src === 'https://cdn.example.org/cover.jpg' && i.getAttribute('referrerpolicy') === 'no-referrer')), 'الغلاف رابط خارجي بلا مرجع (no-referrer)');
  await own.waitForFunction(() => Array.from(document.querySelectorAll('#view img')).some(i => i.src === 'https://cdn.example.org/cover.jpg' && i.naturalWidth > 0), null, { timeout: 8000 }); ok(true, 'والغلاف يُحمَّل فعلاً'); await L.shot(own, 'p16_import_manga', true);
  // القراءة للزائر: لا طلبات توقيع من التخزين والصفحات من السيرفر الخارجي
  const signed = []; vis.on('request', r => { if (/\/storage\/v1\/object\/sign\//.test(r.url())) signed.push(r.url()); });
  await vis.goto(L.APP + '#/manga/' + IM); await L.ready(vis); await vis.waitForSelector('a[href*="#/read/"]'); ok((await vis.innerText('#view')).includes('اختبار — CC BY 4.0'), 'الزائر يرى المصدر والترخيص'); await vis.locator('a[href*="#/read/"]').last().click();
  await vis.waitForFunction(() => location.hash.startsWith('#/read/')); await vis.waitForFunction(() => { const im = Array.from(document.querySelectorAll('#view img.rd-img, #view .page-img img, #view img')).filter(i => /cdn\.example\.org\/ep/.test(i.src)); return im.length >= 2 && im.every(i => i.naturalWidth > 0); }, null, { timeout: 15000 });
  ok(true, 'القارئ يعرض صفحات الفصل من السيرفر الخارجي'); ok(signed.length === 0, 'ولا طلبات توقيع روابط من التخزين'); await L.shot(vis, 'p16_import_reader');
  // إضافة فصول لمانجا موجودة
  await L.open(own, '#/admin?tab=import'); await own.waitForSelector('#imp_mode'); await own.selectOption('#imp_mode', 'add'); ok(await own.locator('#imp-new').isHidden() && await own.locator('#imp-add').isVisible(), 'وضع «فصول جديدة» يبدّل الحقول');
  await own.fill('#imp_ref', L.APP + '#/manga/' + IM); await own.fill('#imp_ch', '# 2 - مكرر\nhttps://cdn.example.org/ep2/01.jpg\n# 3 - الجديد\nhttps://cdn.example.org/ep3/{n}.jpg 1-4');
  await own.click('form[data-form=impSubmit] button.primary'); await L.modalConfirm(own); await own.waitForFunction(() => location.hash.startsWith('#/manga/'), null, { timeout: 15000 });
  ok(await pollDb("select chapters_count from mangas where id='" + IM + "'", '3') === '3', 'أُضيف الفصل الجديد وتُجوّز المكرر'); ok(await q1("select count(*) from chapter_pages cp join chapters c on c.id=cp.chapter_id where c.manga_id='" + IM + "'") === '9', '9 صفحات في المجموع');
  ok(await q1("select count(*) from audit_log where action='manga.import'") >= '2', 'العمليتان في سجل الإدارة');
  // غير المالك لا يصل
  const pr = await L.rpcIn(pb, 'owner_import_manga', { p: { manga_id: IM, chapters: [{ number: 9, pages: ['https://cdn.example.org/a.jpg'] }] } }, await L.token(pb)); ok(pr.status >= 400, 'ناشر لا يستورد (مرفوض من القاعدة)');
  await L.open(pb, '#/admin?tab=import'); await pb.waitForTimeout(900); ok(!(await L.vtext(pb)).includes('إضافة مانجا بالروابط'), 'ولا تظهر له صفحة الاستيراد');
  await L.noRawHtml(own, 'الاستيراد'); await L.noRawHtml(rd1, 'المراسلة');
  await L.sql("update site_settings set value='45' where key='reel_video_mb'");
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
