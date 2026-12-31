// 5.0.2: المصدر والترخيص اختياريان — المنع الوحيد «بانتظار الإذن»، وPro للمُعلَن ترخيصه
const L = require('./lib.cjs'), A = require('./api.cjs'); const { U, ok, wait } = L;
const code = r => (r && (r.hint || r.code || r.message)) || JSON.stringify(r);
const rpc = async (t, fn, a) => { try { return await A.rpc(t, fn, a); } catch (e) { return { hint: e.hint, message: e.message }; } };
(async () => {
  await L.sql("alter table public.mangas alter column rights set default 'unset'");
  await L.sql("delete from public.rate_limits").catch(() => { });
  const owner = await A.login(U.owner.email, U.owner.password), pub = await A.login('pub1@mw.test', 'pass-pub1-1');
  const g = (await L.sql('select name from public.genres order by sort limit 1')).out.trim();
  const stamp = Date.now() % 100000;

  // رفع سريع بلا ترخيص: مسموح
  const st = await rpc(owner.access_token, 'owner_quick_start', { p: { title: 'بلا ترخيص ' + stamp, genres: [g], chapters: [{ number: 1 }] } });
  ok(st.manga_id, 'أُنشئت مسودة للاختبار');
  const cid = st.chapters[0].id;
  const up = await A.upload(owner.access_token, 'pages', cid + '/a.jpg', __dirname + '/img/c1p1.jpg');
  ok(up, 'رُفعت صورة الاختبار');
  let r = await rpc(owner.access_token, 'pub_set_pages', { p_chapter: cid, p_pages: [{ path: cid + '/a.jpg', w: 800, h: 1200, hash: 'a'.repeat(64) }] });
  ok(!/NO_LICENSE/.test(JSON.stringify(r)), 'الترخيص اختياري: تُقبل الصفحات بلا تحديده — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_pro', { p_manga: st.manga_id, p_on: true });
  ok(/PRO_NEEDS_RIGHTS/.test(JSON.stringify(r)), 'بلا ترخيص مُعلَن لا يصير Pro — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'waiting' });
  r = await rpc(owner.access_token, 'pub_set_pages', { p_chapter: cid, p_pages: [{ path: cid + '/a.jpg', w: 800, h: 1200, hash: 'a'.repeat(64) }] });
  ok(/NO_LICENSE/.test(JSON.stringify(r)), 'المنع: بانتظار الإذن');
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'open', p_license: '' });
  ok(r.rights === 'open', 'اسم الرخصة اختياري — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'permission', p_note: '' });
  ok(r.rights === 'permission', 'بيان الإذن اختياري — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: '' });
  ok(r.rights === 'unset', 'يمكن الرجوع إلى «لا أحدد»');
  ok((await L.sql(`select coalesce(extra->>'rights','-') from mangas where id='${st.manga_id}'`)).out.trim() === '-', 'ولا تبقى علامة قديمة للقرّاء');
  r = await rpc(pub.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'own' });
  ok(/NOT_FOUND/.test(JSON.stringify(r)), 'ناشر آخر لا يغيّر ترخيص غيره');
  r = await rpc(pub.access_token, 'rights_list', {});
  ok(/FORBIDDEN|UNAUTH/.test(JSON.stringify(r)), 'سجل التراخيص للمالك فقط');
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'own' });
  ok(r.rights === 'own', 'حُفظ عملي الخاص');
  r = await rpc(owner.access_token, 'pub_set_pages', { p_chapter: cid, p_pages: [{ path: cid + '/a.jpg', w: 800, h: 1200, hash: 'a'.repeat(64) }] });
  ok(!/NO_LICENSE/.test(JSON.stringify(r)), 'بعد الترخيص تُقبل الصفحات — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_pro', { p_manga: st.manga_id, p_on: true });
  ok(!/PRO_NEEDS/.test(JSON.stringify(r)), 'عملي الخاص يقبل Pro — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'unset' });
  ok((await L.sql(`select is_pro from mangas where id='${st.manga_id}'`)).out.trim() === 'f', 'إزالة الترخيص ترفع Pro تلقائياً');
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'own' });
  r = await rpc(owner.access_token, 'owner_quick_finish', { p_manga: st.manga_id, p_chapters: [cid] });
  ok((await L.sql(`select status from mangas where id='${st.manga_id}'`)).out.trim() === 'approved', 'نُشر بعد الترخيص — ' + code(r));
  r = await rpc(owner.access_token, 'manga_set_rights', { p_manga: st.manga_id, p_rights: 'waiting' });
  ok(/PUBLISHED_WAITING/.test(JSON.stringify(r)), 'المنشور لا يُحوَّل لانتظار الإذن');

  // الإضافة بالروابط
  const base = { title: 'بالروابط ' + stamp, description: 'وصف تجريبي للعمل', genres: [g], chapters: [{ number: 1, pages: ['https://cdn.example.org/a/1.jpg'] }] };
  r = await rpc(owner.access_token, 'owner_import_licensed', { p: { ...base, title: 'روابط حرة ' + stamp, rights: '', license: '' } });
  ok(r.manga_id, 'الإضافة بالروابط بلا ترخيص مقبولة — ' + code(r));
  ok((await L.sql(`select rights||'|'||status from mangas where id='${r.manga_id}'`)).out.trim() === 'unset|approved', 'ونُشرت بحالة «لا أحدد»');
  r = await rpc(owner.access_token, 'owner_import_licensed', { p: { ...base, rights: 'open', license: 'CC BY-NC-SA 3.0', source: 'example.org' } });
  ok(r.manga_id, 'أُضيف بالروابط مع رخصة — ' + code(r));
  const mid = r.manga_id;
  r = await rpc(owner.access_token, 'get_manga', { p_id: mid });
  ok(r.manga.extra.license === 'CC BY-NC-SA 3.0' && r.manga.extra.source === 'example.org' && !JSON.stringify(r).includes('rights_note'), 'الرخصة والمصدر يظهران للقارئ');
  r = await rpc(owner.access_token, 'manga_set_pro', { p_manga: mid, p_on: true });
  ok(/NC_LICENSE/.test(JSON.stringify(r)), 'رخصة NC لا تصير Pro');

  // الشاشات: سجل التراخيص للمالك
  const oc = await L.ctx('phone'); const o = await L.page(oc, 'owner');
  await L.loginUI(o, U.owner);
  await L.open(o, '#/admin?tab=rights'); await o.waitForSelector('[data-act=rightsEdit]');
  ok((await L.vtext(o)).includes('CC BY-NC-SA 3.0'), 'السجل يعرض الرخص');
  ok(await o.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'بلا تمرير جانبي'); await L.shot(o, 'rights_admin', true);
  await o.locator('.q-item', { hasText: 'بلا ترخيص ' + stamp }).locator('[data-act=rightsEdit]').click();
  await o.waitForSelector('.modal [name=rights]'); await o.selectOption('.modal [name=rights]', 'permission');
  ok(await o.isVisible('.modal [name=rights_note]') && !(await o.isVisible('.modal [name=license]')), 'الحقول تتبع الاختيار');
  await o.fill('.modal [name=rights_note]', 'إذن من الرسام برسالة'); await o.click('.modal .btn.primary'); await wait(900);
  ok((await L.sql(`select rights||'|'||rights_note from mangas where id='${st.manga_id}'`)).out.trim() === 'permission|إذن من الرسام برسالة', 'التعديل من السجل يُحفظ');
  await L.open(o, '#/manga/' + mid); await o.waitForSelector('.ch-list');
  ok((await L.vtext(o)).includes('CC BY-NC-SA 3.0'), 'صفحة المانجا تذكر الرخصة'); await L.shot(o, 'rights_manga');

  // الناشر: الترخيص في المحرر اختياري
  const pc = await L.ctx('phone'); const p = await L.page(pc, 'pub');
  await L.loginUI(p, { email: 'pub1@mw.test', password: 'pass-pub1-1' });
  await L.open(p, '#/dash/manga/new'); await p.waitForSelector('form#mform [name=rights]');
  const title = 'من المحرر ' + stamp;
  await p.fill('#mt1', title); await p.fill('#mt3', 'وصف طويل بما يكفي لهذا الاختبار');
  await p.click('#mform button[type=submit]'); await p.waitForFunction(() => /#\/dash\/manga\/[0-9a-f-]{36}/.test(location.hash), null, { timeout: 10000 });
  ok((await L.sql(`select rights from mangas where title='${title}'`)).out.trim() === 'unset', 'يُحفظ بلا اختيار الترخيص');
  await p.waitForSelector('#mform [name=rights]'); await wait(500);
  await p.selectOption('#mform [name=rights]', 'waiting'); await p.click('#mform button[type=submit]'); await wait(900);
  ok((await L.vtext(p)).includes('ما عندي إذن بعد)'), 'قائمة الإرسال تذكر انتظار الإذن');
  await p.selectOption('#mform [name=rights]', 'open'); await p.fill('#mform [name=license]', 'CC BY 4.0'); await p.fill('#mform [name=source]', 'peppercarrot.com');
  await p.click('#mform button[type=submit]'); await wait(900);
  await p.waitForSelector('#mform [name=license]');
  ok((await L.sql(`select rights||'|'||license||'|'||(extra->>'source') from mangas where title='${title}'`)).out.trim() === 'open|CC BY 4.0|peppercarrot.com', 'المحرر يحفظ المصدر والرخصة');
  ok(await p.inputValue('#mform [name=license]') === 'CC BY 4.0', 'ويعرضها عند الرجوع');
  await L.shot(p, 'rights_editor', true);

  // الرفع السريع يعرض اختيار الترخيص
  await L.open(o, '#/quick'); await o.waitForSelector('#qkform', { state: 'attached' });
  ok(!!(await o.$('#qkform select[name=rights]')), 'الرفع السريع يعرض الترخيص (اختياري)');
  ok(await o.$eval('#qkform select[name=rights]', s => s.value) === 'unset', 'وافتراضه «لا أحدد»');

  await L.sql("alter table public.mangas alter column rights set default 'own'");
  await L.close(); process.exit(L.summary() ? 1 : 0);
})().catch(async e => { console.error(e); await L.sql("alter table public.mangas alter column rights set default 'own'"); await L.crashShots(); process.exit(1); });
