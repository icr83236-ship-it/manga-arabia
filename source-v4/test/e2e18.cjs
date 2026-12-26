// 4.7: اشتراك Pro الشهري من المتصفح (المالك، عضو، زائر)
const L = require('./lib.cjs'); const { U, ok, wait } = L;
(async () => {
  const oc = await L.ctx('phone'), uc = await L.ctx('phone'), gc = await L.ctx('phone');
  const o = await L.page(oc, 'owner'), u = await L.page(uc, 'user'), g = await L.page(gc, 'guest');
  // أحدث مانجا منشورة، وعضو خاص بهذا الفحص (لا يتأثر بما غيّرته الفحوص السابقة)
  const mid = (await L.sql("select m.id from public.mangas m where m.status='approved' and m.age_rating=0 and exists(select 1 from public.chapters c where c.manga_id=m.id and c.status='published' and not exists(select 1 from public.chapter_pages p where p.chapter_id=c.id and (p.url is not null or p.age_rating>0))) order by m.last_chapter_at desc limit 1")).out;
  const cid = (await L.sql(`select c.id from public.chapters c where c.manga_id='${mid}' and c.status='published' and not exists(select 1 from public.chapter_pages p where p.chapter_id=c.id and (p.url is not null or p.age_rating>0)) order by c.number limit 1`)).out;
  const me1 = { email: 'pro1@mw.test', password: 'pass-pro1-1', name: 'مشترك الفحص', username: 'prouser1' };
  await L.sql("insert into public.site_settings(key,value) values('open_signup','true') on conflict(key) do update set value='true'");
  await L.loginUI(o, U.owner);
  // عضو جديد (يسجّل بنفسه إن لم يكن موجوداً)
  if (String((await L.sql("select count(*) from auth.users where email='pro1@mw.test'")).out).trim() === '0') { await L.joinUI(u, '', me1); await u.waitForFunction(() => !location.hash.startsWith('#/join'), null, { timeout: 10000 }); } else await L.loginUI(u, me1);
  const over = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);

  // الاشتراك متوقف: لا رابط ولا شارة
  await L.open(u, '#/me'); await u.waitForSelector('#view h1');
  ok(!(await u.$('#view a[href="#/pro"]')), 'متوقف: لا رابط اشتراك');

  // المالك يضبط الإعدادات
  await L.open(o, '#/admin?tab=pro'); await o.waitForSelector('form[data-form=proSettings]');
  await o.check('form[data-form=proSettings] [name=on]'); await o.fill('#proprice', '5,000 دينار'); await o.fill('#prohowto', 'حوّل على زين كاش\nللرقم 0770 000 0000');
  await o.click('form[data-form=proSettings] button[type=submit]'); await wait(1500);
  await o.waitForSelector(`[data-pro-manga="${mid}"]`);
  ok(await o.isChecked('form[data-form=proSettings] [name=on]'), 'الإعدادات محفوظة');
  await o.check(`[data-pro-manga="${mid}"]`); await wait(900);
  ok((await L.sql(`select is_pro from public.mangas where id='${mid}'`)).out === 't', 'المانجا صارت Pro');
  ok(await over(o) <= 0, 'لوحة الاشتراكات بلا تمرير جانبي'); await L.shot(o, 'pro_admin', true);

  // زائر
  await L.open(g, '#/'); await g.waitForSelector('.probadge'); ok(true, 'الشارة على البطاقة'); await L.shot(g, 'pro_home');
  await L.open(g, '#/manga/' + mid); await g.waitForSelector('.ch-list');
  ok((await L.vtext(g)).includes('اشترك لقراءتها'), 'زر الاشتراك بدل القراءة'); await L.shot(g, 'pro_manga_guest');
  await L.open(g, '#/read/' + cid); await g.waitForSelector('.lockbox');
  ok((await L.vtext(g)).includes('مانجا Pro') && !(await g.$('.pg img')), 'الزائر: الفصل مقفل بلا صور');
  await L.open(g, '#/pro'); await g.waitForSelector('.prohead');
  const gt = await L.vtext(g); ok(gt.includes('5,000') && !gt.includes('0770'), 'الزائر يرى السعر دون رقم الدفع');

  // عضو: يقفل ثم يرسل طلب دفع
  await L.open(u, '#/read/' + cid); await u.waitForSelector('.lockbox'); await L.shot(u, 'pro_lock');
  await u.click('.lockbox a[href="#/pro"]'); await u.waitForSelector('form[data-form=proRequest]');
  ok((await L.vtext(u)).includes('0770'), 'المسجّل يرى طريقة الدفع');
  ok(await over(u) <= 0, 'صفحة الاشتراك بلا تمرير جانبي'); await L.shot(u, 'pro_page', true);
  await u.fill('#pref', 'TX-445566'); await u.click('form[data-form=proRequest] button[type=submit]');
  await u.waitForSelector('#propending'); ok(true, 'الطلب قيد المراجعة');

  // المالك يقبل
  await L.open(o, '#/admin?tab=pro'); await o.waitForSelector('[data-act=proApprove]');
  ok((await L.vtext(o)).includes('TX-445566'), 'الطلب ظاهر للمالك');
  await o.click('[data-act=proApprove]'); await L.modalConfirm(o); await wait(1200);
  await L.open(u, '#/pro'); await u.waitForSelector('#prostat'); ok((await u.innerText('#prostat')).includes('فعّال'), 'العضو صار مشتركاً');
  await L.open(u, '#/read/' + cid); await u.waitForSelector('#rdv .pg img[src]'); ok(true, 'المشترك يقرأ الفصل');

  // المالك يوقف الاشتراك ثم يولّد كوداً
  await L.open(o, '#/admin?tab=pro'); await o.waitForSelector('[data-act=proStop]');
  await o.click('[data-act=proStop]'); await L.modalConfirm(o); await wait(1200);
  await o.fill('#pcnote', 'لسامر'); await o.click('form[data-form=proCodes] button[type=submit]');
  await o.waitForSelector('#newcodes'); const code = (await o.inputValue('#newcodes')).trim(); ok(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(code), 'كود جديد'); await L.shot(o, 'pro_code');
  await L.modalCancel(o);
  await L.open(u, '#/read/' + cid); await u.waitForSelector('.lockbox', { timeout: 8000 }); ok(true, 'بعد الإيقاف يُقفل');
  await L.open(u, '#/pro'); await u.waitForSelector('#pcode'); await u.fill('#pcode', code.toLowerCase()); await u.click('form[data-form=proRedeem] button[type=submit]');
  await u.waitForFunction(() => (document.querySelector('#prostat') || {}).textContent?.includes('فعّال'), null, { timeout: 8000 }); ok(true, 'التفعيل بالكود');
  await L.open(u, '#/read/' + cid); await u.waitForSelector('#rdv .pg img[src]'); ok(true, 'ويقرأ');
  await L.open(u, '#/me'); ok(!!(await u.waitForSelector('#view a[href="#/pro"]')), 'رابط الاشتراك في حسابي'); await L.noRawHtml(u, 'me');

  // المالك من صفحة المانجا نفسها، ثم إعادة كل شيء كما كان
  await L.open(o, '#/manga/' + mid); await o.waitForSelector(`#view [data-pro-manga="${mid}"]`); await L.shot(o, 'pro_manga_owner');
  await o.uncheck(`#view [data-pro-manga="${mid}"]`); await wait(900);
  ok((await L.sql(`select is_pro from public.mangas where id='${mid}'`)).out === 'f', 'إلغاء Pro من صفحة المانجا');
  await L.open(o, '#/admin?tab=pro'); await o.waitForSelector('form[data-form=proSettings]'); await o.uncheck('form[data-form=proSettings] [name=on]'); await o.click('form[data-form=proSettings] button[type=submit]'); await wait(1500);
  ok((await L.sql("select value::text from public.site_settings where key='pro_on'")).out === 'false', 'إيقاف الاشتراك');
  await L.close(); process.exit(L.summary());
})().catch(async e => { console.error(e.stack); await L.crashShots(); process.exit(1); });
