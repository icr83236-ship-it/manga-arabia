// اختبار الترقية: قاعدة 4.0 فيها بيانات حقيقية + المثبّت 4.1 + الواجهة الجديدة. يتأكد أن كل شيء قديم يعمل كما كان.
const L = require('./lib.cjs'); const { ok, U } = L; const log = t => console.log('\n# ' + t);
const OLD = !!process.env.OLD;
(async () => {
  const MID = process.env.MID, CID = process.env.CID;
  async function tryLogin(c, name, users) { const p = await L.page(c, name); for (const u of users) { await L.loginUI(p, u, true).catch(() => { }); await p.waitForTimeout(1500); if (!(await L.hash(p)).startsWith('#/login')) return p; } return p; }
  const overflow = async (p, t) => { const w = await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth]); ok(w[0] <= w[1] + 1, 'لا تمرير أفقي: ' + t + ' (' + w.join('/') + ')'); };
  const c = await L.ctx('phone');
  log('زائر: الرئيسية والمانجا والقارئ بعد الترقية');
  const v = await L.page(c, 'visitor'); await v.goto(L.APP + '#/'); await L.ready(v); await v.waitForSelector('#view .page'); await v.waitForTimeout(1500);
  const t = await L.vtext(v); ok(t.includes('سيف الفجر'), 'المانجا القديمة ما زالت ظاهرة في الرئيسية'); await overflow(v, 'الرئيسية'); await L.shot(v, 'pu_home');
  await L.open(v, '#/manga/' + MID); await v.waitForSelector('#view .page'); await v.waitForTimeout(1200); ok((await L.vtext(v)).includes('سيف الفجر'), 'صفحة المانجا القديمة تعمل'); await overflow(v, 'صفحة المانجا');
  if (!OLD) { await L.open(v, '#/reels'); await v.waitForSelector('#view .page'); await v.waitForTimeout(800); ok((await L.vtext(v)).includes('ريلز'), 'صفحة الريلز تعمل بقاعدة مرقّاة (فارغة)');
  await L.open(v, '#/messages'); await v.waitForTimeout(800); ok((await L.hash(v)).startsWith('#/login'), 'الرسائل للزائر تحوّل لتسجيل الدخول'); }

  log('الأعضاء القدامى يدخلون بكلمات مرورهم القديمة');
  const own = await tryLogin(c, 'owner', [U.owner]); ok(!(await L.hash(own)).startsWith('#/login'), 'المالك القديم يدخل');
  const u2 = await tryLogin(await L.ctx('phone'), 'u2', [U.u2]); ok(!(await L.hash(u2)).startsWith('#/login'), 'عضو قديم يدخل');
  const pub = await tryLogin(await L.ctx('phone'), 'pub1', [U.pub1]); ok(!(await L.hash(pub)).startsWith('#/login'), 'ناشر قديم يدخل');
  const rev = await tryLogin(await L.ctx('phone'), 'rev1', [U.rev1]); ok(!(await L.hash(rev)).startsWith('#/login'), 'مراجع قديم يدخل');

  log('لوحات القديم والجديد');
  for (const [p, h, txt, nm] of [[own, '#/admin', 'الإعدادات', 'لوحة المالك'], [pub, '#/dash', 'لوحة', 'لوحة الناشر'], [rev, '#/review', 'مراجعة', 'طابور المراجعة'], [u2, '#/library', 'مكتبت', 'المكتبة'], ...(OLD ? [] : [[u2, '#/messages', 'الرسائل', 'الرسائل'], [u2, '#/reels', 'ريلز', 'الريلز'], [rev, '#/review/notes', 'ملاحظات', 'ملاحظات الذكاء']])]) {
    await L.open(p, h); await p.waitForSelector('#view .page'); await p.waitForTimeout(1300); ok((await L.vtext(p)).includes(txt), nm + ' تعمل'); await overflow(p, nm);
  }
  await L.shot(own, 'pu_admin'); 
  await L.open(u2, '#/read/' + CID).catch(() => { }); await u2.waitForTimeout(2500); ok(!(await L.vtext(u2)).includes('حدث خطأ'), 'قارئ الفصل القديم يفتح بلا خطأ'); await L.shot(u2, 'pu_reader');
  await L.open(own, '#/admin').catch(() => { }); await own.waitForTimeout(1500);
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
