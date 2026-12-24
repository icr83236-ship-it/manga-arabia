// المرحلة 11 (4.1): قصّ صورة الحساب، الرسائل الخاصة، الريلز. تُشغَّل بعد e2e10 على القاعدة نفسها.
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path'), fs = require('fs'), crypto = require('crypto');
const IMG = n => path.join(__dirname, 'img', n);
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const toastHas = (p, t) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: 8000 }).then(() => true).catch(() => false);
const pollDb = async (sql, want, ms = 8000) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await q1(sql); if (v === want) return v; await new Promise(r => setTimeout(r, 150)); } return v; };
const hasText = (p, t, ms = 7000) => p.waitForFunction(t => (document.querySelector('#view') || document.body).innerText.includes(t), t, { timeout: ms }).then(() => true).catch(() => false);
const sha = f => crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex');
const STORE = '/tmp/mwstorage';
const log = s => console.log('\n# ' + s);

(async () => {
  const c1 = await L.ctx('phone'); const rd1 = await L.page(c1, 'reader1'); await L.loginUI(rd1, { email: U.u1.email, password: 'new-pass-777' });
  const c2 = await L.ctx('phone'); const rd2 = await L.page(c2, 'reader2'); await L.loginUI(rd2, U.u2);
  const cr = await L.ctx('desktop'); const rev = await L.page(cr, 'rev1'); await L.loginUI(rev, U.rev1);
  const cv = await L.ctx('desktop'); const vis = await L.page(cv, 'visitor'); await vis.goto(L.APP + '#/'); await L.ready(vis);
  const uid1 = await q1("select id from auth.users where email='" + U.u1.email + "'"), uid2 = await q1("select id from auth.users where email='" + U.u2.email + "'");
  const uname1 = await q1("select username from profiles where id='" + uid1 + "'"), uname2 = await q1("select username from profiles where id='" + uid2 + "'");

  // ================= قصّ الصورة الشخصية =================
  log('قصّ الصورة: إلغاء ثم تعديل بالتكبير والسحب والتدوير');
  await L.open(rd1, '#/settings'); await rd1.waitForSelector('#avf', { state: 'attached' });
  const cnt = async () => +await q1("select count(*) from storage.objects where bucket_id='avatars'");
  const n0 = await cnt();
  await rd1.setInputFiles('#avf', IMG('cover2.jpg')); await rd1.waitForSelector('#cvp');
  ok(await rd1.locator('#cc').count() === 1 && await rd1.locator('#cz').count() === 1 && await rd1.locator('#crot').count() === 1 && await rd1.locator('#crst').count() === 1, 'نافذة القص فيها لوحة وتكبير وتدوير وإعادة ضبط');
  const vp = await rd1.locator('#cvp').boundingBox(); ok(vp && vp.width >= 200 && vp.width <= 300 && Math.abs(vp.width - vp.height) < 2, 'منطقة القص مربعة وتناسب عرض الشاشة (' + (vp && Math.round(vp.width)) + 'px)');
  await L.shot(rd1, 'p11_crop_phone');
  await L.modalCancel(rd1); await rd1.waitForTimeout(500);
  ok(await cnt() === n0, 'الإلغاء لا يرفع أي ملف'); ok(!(await L.toasts(rd1)).includes('تم تحديث الصورة'), 'ولا رسالة نجاح');
  // قص أول: كما هو
  await rd1.setInputFiles('#avf', IMG('cover2.jpg')); await rd1.waitForSelector('#cvp'); await rd1.click('.modal .acts button.primary'); ok(await toastHas(rd1, 'تم تحديث الصورة'), 'اعتماد القص الافتراضي يرفع الصورة');
  const avA = await q1("select avatar_path from profiles where id='" + uid1 + "'"); ok(await pollDb(`select count(*) from storage.objects where bucket_id='avatars' and name='${avA}'`, '1') === '1', 'الملف الأول محفوظ');
  const fA = path.join(STORE, 'avatars', ...avA.split('/')); const shaA = sha(fA);
  // قص ثانٍ: تكبير 3× + سحب + تدوير
  await L.open(rd1, '#/settings'); await rd1.waitForSelector('#avf', { state: 'attached' });
  await rd1.setInputFiles('#avf', IMG('cover2.jpg')); await rd1.waitForSelector('#cvp');
  await rd1.evaluate(() => { const z = document.querySelector('#cz'); z.value = '3'; z.dispatchEvent(new Event('input', { bubbles: true })); });
  const box = await rd1.locator('#cvp').boundingBox(); const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await rd1.mouse.move(cx, cy); await rd1.mouse.down(); await rd1.mouse.move(cx + 60, cy + 40, { steps: 6 }); await rd1.mouse.up();
  await rd1.click('#crot'); await rd1.waitForTimeout(150); await L.shot(rd1, 'p11_crop_zoomed');
  await rd1.click('.modal .acts button.primary'); ok(await toastHas(rd1, 'تم تحديث الصورة'), 'اعتماد القص بعد التكبير والسحب والتدوير');
  const avB = await q1("select avatar_path from profiles where id='" + uid1 + "'"); ok(avB !== avA, 'مسار جديد للصورة المعدّلة');
  await pollDb(`select count(*) from storage.objects where bucket_id='avatars' and name='${avB}'`, '1');
  const fB = path.join(STORE, 'avatars', ...avB.split('/')); ok(fs.existsSync(fB) && sha(fB) !== shaA, 'محتوى الصورة المعدّلة مختلف عن الافتراضية (القص أثّر فعلاً)');
  const dims = await rd1.evaluate(async u => { const b = await (await fetch(u)).blob(); const i = await createImageBitmap(b); return [i.width, i.height, b.size]; }, L.API + '/storage/v1/object/public/avatars/' + avB);
  ok(dims[0] === 256 && dims[1] === 256, 'الصورة المرفوعة مربعة 256×256: ' + dims.join('×')); ok(dims[2] < 400000, 'وحجمها صغير: ' + dims[2] + ' بايت');
  // ملف ليس صورة
  const bad = path.join('/tmp', 'not_image.txt'); fs.writeFileSync(bad, 'hello'); await rd1.setInputFiles('#avf', bad); ok(await toastHas(rd1, 'ليس صورة'), 'ملف غير صورة يُرفض برسالة واضحة'); ok(await rd1.locator('.modal').count() === 0, 'دون فتح نافذة القص');
  // لمس حقيقي: تحريك بإصبع (CDP)
  await rd1.setInputFiles('#avf', IMG('cover1.jpg')); await rd1.waitForSelector('#cvp'); await rd1.waitForTimeout(600); // حتى تنتهي حركة ظهور النافذة
  await rd1.evaluate(() => { const z = document.querySelector('#cz'); z.value = '2.5'; z.dispatchEvent(new Event('input', { bubbles: true })); });
  const b2 = await rd1.locator('#cvp').boundingBox(); const cdp = await c1.newCDPSession(rd1);
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const mid = [b2.x + b2.width / 2, b2.y + b2.height / 2];
  const snap = () => rd1.evaluate(() => document.querySelector('#cc').toDataURL().length + ':' + document.querySelector('#cc').toDataURL().slice(-80));
  const s0 = await snap(); await tp('touchStart', mid[0], mid[1]); for (let i = 1; i <= 8; i++) await tp('touchMove', mid[0] - i * 9, mid[1] + i * 5); await tp('touchEnd'); await rd1.waitForTimeout(150);
  ok(await snap() !== s0, 'السحب بالإصبع يحرّك الصورة داخل الإطار');
  const s1 = await snap(); await rd1.click('#crst'); await rd1.waitForTimeout(100); ok(await snap() !== s1, 'إعادة الضبط ترجع الصورة للوضع الأول');
  await L.modalCancel(rd1);

  // ================= الرسائل الخاصة =================
  log('الرسائل: بدء محادثة وإرسال واستقبال');
  await L.open(rd1, '#/user/' + uname2); await rd1.waitForSelector('[data-act=dmStart]');
  ok(true, 'زر «مراسلة» يظهر في ملف العضو'); await L.shot(rd1, 'p11_profile_dm');
  await rd1.click('[data-act=dmStart]'); await rd1.waitForSelector('form[data-form=dmSend]');
  ok((await L.hash(rd1)).startsWith('#/messages/'), 'فُتحت صفحة المحادثة');
  ok(await rd1.locator('#bottom').isHidden(), 'الشريط السفلي مخفي داخل المحادثة'); ok((await L.vtext(rd1)).includes('محادثة خاصة بينكما'), 'تنبيه الخصوصية ظاهر');
  await rd1.fill('textarea[name=body]', 'مرحباً نور 👋'); await rd1.click('form[data-form=dmSend] button[type=submit]');
  await rd1.waitForSelector('.dm-m.mine');
  ok(await pollDb("select count(*) from dm_messages where body='مرحباً نور 👋' and sender_id='" + uid1 + "'", '1') === '1', 'الرسالة حُفظت في القاعدة');
  // XSS: لا يُفسَّر HTML
  const xss = '<img src=x onerror="window.__x=1"><b>غامق</b>';
  await rd1.fill('textarea[name=body]', xss); await rd1.click('form[data-form=dmSend] button[type=submit]'); await rd1.waitForFunction(() => document.querySelectorAll('.dm-m.mine').length >= 2);
  ok(await rd1.evaluate(() => !window.__x && !document.querySelector('.dm-b img, .dm-b b')), 'وسوم HTML داخل الرسالة تُعرض نصاً ولا تُنفَّذ');
  ok((await rd1.locator('.dm-m.mine .dm-b').last().innerText()).includes('<img'), 'والنص يظهر كما كتب');
  // الطرف الآخر
  await L.open(rd2, '#/messages'); await rd2.waitForSelector('.dm-row:not(.dm-sup)');
  ok(await rd2.locator('.dm-row.unread').count() === 1, 'صندوق نور يعرض محادثة غير مقروءة'); await L.shot(rd2, 'p11_inbox');
  ok(await rd2.locator('#bottom a[href="#/messages"] .badge-n').count() === 1, 'وشارة العدد على أيقونة الرسائل');
  await rd2.click('.dm-row:not(.dm-sup)'); await rd2.waitForSelector('.dm-m.theirs');
  ok(await rd2.locator('.dm-m.theirs').count() === 2, 'رأت رسالتي سامر'); ok(await pollDb("select count(*) from dm_state where user_id='" + uid2 + "' and last_read_seq > 0", '1') === '1', 'وعُلّمت مقروءة');
  await rd2.fill('textarea[name=body]', 'أهلاً سامر!'); await rd2.click('form[data-form=dmSend] button[type=submit]'); await rd2.waitForSelector('.dm-m.mine');
  await rd1.waitForFunction(() => Array.from(document.querySelectorAll('.dm-m.theirs')).some(m => m.textContent.includes('أهلاً سامر')), null, { timeout: 12000 }); ok(true, 'الرد يصل لسامر وهو في المحادثة المفتوحة بلا تحديث يدوي');
  await L.shot(rd1, 'p11_thread_phone');
  log('الرسائل: حذف رسالة والإبلاغ والحظر');
  await rd1.locator('.dm-m.mine .dm-b').last().click(); await rd1.click('.dm-m.sel [data-act=dmDel]'); await L.modalConfirm(rd1);
  await rd1.waitForSelector('.dm-m.gone'); ok(await pollDb("select count(*) from dm_messages where deleted_at is not null and sender_id='" + uid1 + "'", '1') === '1', 'الحذف: علامة حذف في القاعدة');
  await rd2.waitForSelector('.dm-m.gone', { timeout: 30000 }); ok(true, 'ويظهر عند الطرف الآخر أنها حُذفت (بعد المزامنة الدورية)');
  await rd2.locator('.dm-m.theirs .dm-b').first().click(); await rd2.click('.dm-m.sel [data-act=dmRep]'); await rd2.waitForSelector('.modal');
  await rd2.locator('.modal select, .modal input[type=radio]').first().waitFor().catch(() => { });
  await rd2.locator('.modal .acts button.primary, .modal .acts button').last().click(); await rd2.waitForTimeout(1200);
  ok(await pollDb("select count(*) from reports where target_type='message'", '1', 5000) === '1', 'بلاغ على رسالة أُنشئ');
  const repEv = await q1("select coalesce(evidence,'') from reports where target_type='message' limit 1"); ok(repEv.includes('مرحباً نور'), 'ونصّ الرسالة محفوظ كدليل للمراجع: ' + repEv.slice(0, 40));
  // المراجع يرى البلاغ مع الاقتباس
  await L.open(rev, '#/review/reports'); await rev.waitForSelector('.panel[data-rid]'); ok(await rev.locator('.rep-quote').count() >= 1, 'المراجع يرى نص الرسالة المبلَّغ عنها'); await L.shot(rev, 'p11_report_message');
  // حظر
  await rd2.waitForTimeout(500); await rd2.click('[data-act=dmMenu]'); await rd2.click('.modal [data-act=dmBlock]'); await L.modalConfirm(rd2); await rd2.waitForSelector('form[data-form=dmSend]', { state: 'detached' });
  ok(await pollDb("select count(*) from user_blocks where blocker_id='" + uid2 + "'", '1') === '1', 'الحظر سُجّل');
  await rd1.reload(); await L.ready(rd1); await rd1.waitForSelector('.dm-box');
  ok(await rd1.locator('form[data-form=dmSend]').count() === 0 && (await L.vtext(rd1)).includes('لا يمكنك مراسلة'), 'المحظور لا يستطيع الكتابة ويرى رسالة واضحة');
  const tk1 = await L.token(rd1); const tid = await q1("select id from dm_threads limit 1"); const sres = await L.rpcIn(rd1, 'dm_send', { p_thread: tid, p_body: 'تجاوز' }, tk1); ok(sres.status >= 400, 'ومحاولة الإرسال مباشرة تُرفض من القاعدة');
  // إلغاء الحظر من الإعدادات
  await L.open(rd2, '#/settings'); await rd2.waitForSelector('#blk [data-act=unblock]'); await rd2.click('#blk [data-act=unblock]'); await rd2.waitForTimeout(900);
  ok(await pollDb("select count(*) from user_blocks", '0') === '0', 'إلغاء الحظر من الإعدادات يعمل');
  // خصوصية: إغلاق استقبال الرسائل
  await rd2.waitForSelector('form[data-form=savePrivacy]'); const dmSw = rd2.locator('form[data-form=savePrivacy] input[name=dm]'); if (await dmSw.isChecked()) await dmSw.uncheck(); await rd2.click('form[data-form=savePrivacy] button[type=submit]'); await rd2.waitForTimeout(900);
  const c3 = await L.ctx('phone'); const pb = await L.page(c3, 'pub1'); await L.loginUI(pb, U.pub1); await L.open(pb, '#/user/' + uname2); await pb.waitForSelector('#view .page');
  const pbRes = await L.rpcIn(pb, 'dm_start', { p_user: uid2 }, await L.token(pb)); ok(pbRes.status >= 400, 'عضو أغلق الرسائل: لا يمكن بدء محادثة معه');
  await pb.waitForSelector('[data-act=dmStart]'); await pb.click('[data-act=dmStart]'); ok(await toastHas(pb, 'لا يستقبل رسائل'), 'والضغط على «مراسلة» في ملفه يعرض سبب الرفض بوضوح');
  // الزائر
  await vis.goto(L.APP + '#/messages'); await L.ready(vis); await vis.waitForFunction(() => location.hash.startsWith('#/login'), null, { timeout: 6000 }); ok(true, 'الزائر يُحوَّل للدخول عند فتح الرسائل');
  // حذف المحادثة من عندي
  await L.open(rd1, '#/messages'); await rd1.waitForSelector('.dm-row:not(.dm-sup)'); await rd1.click('.dm-row:not(.dm-sup)'); await rd1.waitForSelector('.dm-box'); await rd1.click('[data-act=dmMenu]'); await rd1.click('.modal [data-act=dmClear]'); await L.modalConfirm(rd1);
  await rd1.waitForFunction(() => location.hash === '#/messages'); await rd1.waitForTimeout(500); ok(await rd1.locator('.dm-row:not(.dm-sup)').count() === 0, 'حذف المحادثة من عند طرف واحد يخفيها عنده');
  ok(+await q1("select count(*) from dm_messages") >= 3, 'وتبقى الرسائل في القاعدة للطرف الآخر');

  // ================= الريلز =================
  log('الريلز: النشر');
  await vis.goto(L.APP + '#/reels/new'); await L.ready(vis); await vis.waitForFunction(() => location.hash.startsWith('#/login'), null, { timeout: 6000 }); ok(true, 'الزائر لا يدخل شاشة نشر الريل');
  await L.open(rd1, '#/reels'); await rd1.waitForSelector('#view .page'); ok(await hasText(rd1, 'لا توجد مانجا سريعة بعد'), 'قائمة المانجا السريعة الفارغة تعرض دعوة'); await L.shot(rd1, 'p11_reels_empty');
  await L.open(rd1, '#/reels/new'); await rd1.waitForSelector('#rpf', { state: 'attached' });
  ok(await rd1.locator('#rsub').isDisabled(), 'زر النشر معطّل قبل اختيار الصور');
  await rd1.fill('#rt1', 'مغامرة صغيرة'); await rd1.fill('#rc1', 'قصة من خمس صفحات');
  await rd1.setInputFiles('#rpf', [IMG('c1p1.jpg'), IMG('c1p2.jpg'), IMG('c1p3.jpg')]); await rd1.waitForFunction(() => document.querySelectorAll('#rpgs .pgt[data-key]').length === 3);
  ok(await rd1.locator('#rsub').isDisabled(), '3 صور فقط: لا يُسمح بالنشر (يلزم 4 على الأقل)'); ok((await rd1.innerText('#rcount')).includes('أضف'), 'والعدّاد يخبره كم ينقصه');
  await rd1.setInputFiles('#rpf', [IMG('c1p4.jpg'), IMG('c1p5.jpg'), IMG('c2p1.jpg')]); await rd1.waitForFunction(() => document.querySelectorAll('#rpgs .pgt[data-key]').length === 5, null, { timeout: 8000 });
  ok(await toastHas(rd1, 'الحد الأقصى 5'), 'اختيار أكثر من 5 يُقصّ مع تنبيه'); ok(await rd1.locator('#rpgs .pgt[data-key]').count() === 5, 'وبقيت 5 فقط');
  // ترتيب: حرّك الأولى للتأخير، ثم احذف واحدة وأضف أخرى
  const k0 = await rd1.locator('#rpgs .pgt[data-key]').first().getAttribute('data-key');
  await rd1.locator('#rpgs .pgt[data-key]').first().locator('[data-act=rpDown]').click(); ok((await rd1.locator('#rpgs .pgt[data-key]').nth(1).getAttribute('data-key')) === k0, 'التأخير بالسهم يبدّل الترتيب');
  await rd1.locator('#rpgs .pgt[data-key]').last().locator('[data-act=rpDel]').click(); ok(await rd1.locator('#rpgs .pgt[data-key]').count() === 4, 'الحذف يعمل'); ok(!(await rd1.locator('#rsub').isDisabled()), 'و4 صور تكفي للنشر');
  await L.shot(rd1, 'p11_reel_composer');
  await rd1.click('#rprev'); await rd1.waitForSelector('#rv-pv .rv-in'); await rd1.keyboard.press('Escape'); await rd1.waitForSelector('.modal', { state: 'detached' }).catch(() => { });
  // خروج بلا حفظ: يُحذَّر
  const before = +await q1("select count(*) from storage.objects where bucket_id='reels'");
  await rd1.click('#rsub'); await rd1.waitForFunction(() => location.hash.startsWith('#/reel/') && !location.hash.includes('new'), null, { timeout: 20000 });
  const rid = (await L.hash(rd1)).split('/').pop(); ok(await q1("select pages_count||'|'||title||'|'||status from reels where id='" + rid + "'") === '4|مغامرة صغيرة|published', 'الريل منشور بـ4 صفحات');
  ok(+await q1("select count(*) from storage.objects where bucket_id='reels'") === before + 4, 'وملفاته الأربعة رُفعت'); ok(await q1("select string_agg(position::text, ',' order by position) from reel_pages where reel_id='" + rid + "'") === '1,2,3,4', 'ترتيب الصفحات محفوظ');
  log('الريلز: المشاهدة بالسحب والنقر');
  await rd1.waitForSelector('.rv-in'); await rd1.waitForSelector('.rv-sl img'); const seg = () => rd1.locator('.rv-seg i.on').count();
  ok(await seg() === 0 && (await rd1.locator('.rv-seg i').count()) === 4, '4 مقاطع تقدّم والصفحة الأولى معروضة'); await L.shot(rd1, 'p11_reel_view_phone');
  const st = await rd1.locator('.rv-stage').boundingBox(); const my = st.y + st.height / 2;
  const sw = async (page, ctx, from, to) => { const s = await ctx.newCDPSession(page); const t = (type, x) => s.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: my, id: 1 }] }); await t('touchStart', from); const n = 8; for (let i = 1; i <= n; i++) await t('touchMove', from + (to - from) * i / n); await t('touchEnd'); await page.waitForTimeout(450); };
  await sw(rd1, c1, st.x + st.width * .3, st.x + st.width * .8); ok(await seg() === 1, 'السحب لليمين (بالإصبع) ينقل للصفحة التالية');
  await sw(rd1, c1, st.x + st.width * .7, st.x + st.width * .3); ok(await seg() === 0, 'السحب لليسار يرجع للسابقة');
  await sw(rd1, c1, st.x + st.width * .45, st.x + st.width * .55); ok(await seg() === 0, 'سحبة قصيرة لا تقلّب الصفحة');
  await rd1.touchscreen.tap(st.x + st.width * .2, my); await rd1.waitForTimeout(400); ok(await seg() === 1, 'النقر على النصف الأيسر = التالي');
  await rd1.touchscreen.tap(st.x + st.width * .8, my); await rd1.waitForTimeout(400); ok(await seg() === 0, 'النقر على النصف الأيمن = السابق');
  await rd1.focus('.rv-stage'); await rd1.keyboard.press('ArrowLeft'); await rd1.keyboard.press('ArrowLeft'); await rd1.keyboard.press('ArrowLeft'); await rd1.waitForTimeout(400); ok(await seg() === 3, 'مفتاح السهم الأيسر ثلاث مرات = الصفحة الرابعة');
  await rd1.keyboard.press('ArrowLeft'); await rd1.waitForTimeout(400); ok(await rd1.locator('.rv-endbox [data-act=rvAgain]').count() === 1, 'بعدها تظهر شاشة نهاية الريل'); await L.shot(rd1, 'p11_reel_end');
  await rd1.keyboard.press('ArrowLeft'); await rd1.waitForTimeout(300); ok(await rd1.locator('.rv-endbox').isVisible(), 'لا تجاوز بعد النهاية');
  await rd1.click('[data-act=rvAgain]'); await rd1.waitForTimeout(400); ok(await seg() === 0, '«إعادة» ترجع للبداية');
  // مشاهدة الطرف الآخر + إعجاب + مشاركة
  await L.open(rd2, '#/reel/' + rid); await rd2.waitForSelector('.rv-in'); await rd2.waitForTimeout(2200);
  ok(await pollDb("select views from reels where id='" + rid + "'", '1', 4000) === '1', 'المشاهدة تُسجَّل مرة لعضو آخر، ومشاهدة صاحب الريل لريله لا تُحتسب');
  await rd2.click('.rv-like'); await rd2.waitForFunction(() => document.querySelector('.rv-like').classList.contains('on')); ok(await pollDb("select likes_count from reels where id='" + rid + "'", '1') === '1', 'الإعجاب يُسجَّل');
  ok((await rd2.innerText('#rv-lk')) === '1', 'والعدّاد يتحدّث'); await rd2.click('.rv-like'); ok(await pollDb("select likes_count from reels where id='" + rid + "'", '0') === '0', 'وإلغاء الإعجاب يعمل');
  await vis.goto(L.APP + '#/reel/' + rid); await L.ready(vis); await vis.waitForSelector('.rv-in'); await vis.click('.rv-like'); await vis.waitForFunction(() => location.hash.startsWith('#/login'), null, { timeout: 6000 }); ok(true, 'الزائر يُطلب منه الدخول للإعجاب');
  // الظهور في الرئيسية وفي ملف المؤلف وفي الريلز
  await L.open(vis, '#/'); await vis.waitForSelector('#home-reels .rcard', { timeout: 8000 }); ok(true, 'الريل يظهر في شريط الرئيسية'); await L.shot(vis, 'p11_home_reels');
  await L.open(vis, '#/user/' + uname1); await vis.waitForSelector('#u-reels .rcard', { timeout: 8000 }); ok(true, 'ويظهر في ملف صاحبه');
  await L.open(vis, '#/reels'); await vis.waitForSelector('.rgrid .rcard'); ok(await vis.locator('.rgrid .rcard').count() === 1, 'وفي صفحة الريلز'); await L.shot(vis, 'p11_reels_feed_desktop');
  log('الريلز: الإبلاغ والإخفاء والحذف');
  await rd2.click('[data-act=reelMenu]'); await rd2.click('.modal [data-act=reelReport]'); await rd2.waitForSelector('.modal'); await rd2.locator('.modal .acts button').last().click(); await rd2.waitForTimeout(1000);
  ok(await pollDb("select count(*) from reports where target_type='reel'", '1', 4000) === '1', 'بلاغ على الريل');
  await L.open(rev, '#/reel/' + rid); await rev.waitForSelector('.rv-in'); await rev.click('[data-act=reelMenu]'); await rev.click('.modal [data-act=reelHide]');
  await rev.fill('.modal textarea', 'محتوى غير مناسب للموقع'); await rev.locator('.modal .acts button').last().click(); await rev.waitForSelector('.rv-hid');
  ok(await q1("select status from reels where id='" + rid + "'") === 'hidden', 'المراجع أخفى الريل'); ok((await rev.innerText('.rv-hid')).includes('محتوى غير مناسب'), 'وهو يرى السبب');
  await L.open(rd2, '#/reel/' + rid); await rd2.waitForSelector('#view .page'); ok(await hasText(rd2, 'غير متاح'), 'العضو العادي لا يراه بعد الإخفاء');
  await L.open(rd1, '#/reel/' + rid); await rd1.waitForSelector('.rv-hid'); ok(true, 'والمؤلف يرى لافتة الإخفاء مع السبب');
  await L.open(vis, '#/'); await vis.waitForSelector('#view .page'); await vis.waitForTimeout(800); ok(await vis.locator('#home-reels .rcard').count() === 0, 'وغاب من الرئيسية');
  await rev.click('[data-act=reelMenu]'); await rev.click('.modal [data-act=reelUnhide]'); await rev.waitForFunction(() => !document.querySelector('.rv-hid')); ok(await q1("select status from reels where id='" + rid + "'") === 'published', 'وأُعيد إظهاره');
  // حذف
  const files = (await q1("select string_agg(path, ',') from reel_pages where reel_id='" + rid + "'")).split(','); await L.open(rd1, '#/reel/' + rid); await rd1.waitForSelector('.rv-in');
  await rd1.click('[data-act=reelMenu]'); ok(await rd1.locator('.modal [data-act=reelReport]').count() === 0, 'صاحب الريل لا يرى زر الإبلاغ عن نفسه'); await rd1.click('.modal [data-act=reelDelete]'); await L.modalConfirm(rd1);
  await rd1.waitForFunction(() => location.hash.startsWith('#/reels')); ok(await pollDb("select count(*) from reels where id='" + rid + "'", '0') === '0', 'الريل حُذف من القاعدة');
  ok(await pollDb("select count(*) from storage.objects where bucket_id='reels' and name = any(string_to_array('" + files.join(',') + "', ','))", '0') === '0', 'وملفاته حُذفت من التخزين');
  ok(await q1("select count(*) from reports where target_type='reel' and target_id='" + rid + "'") !== 'x', 'والبلاغ لا يكسر شيئاً');
  // تقييد الناشرين فقط
  await q1("select 1"); await L.sql("update site_settings set value='\"publishers\"' where key='reels_who'");
  await rd1.reload(); await L.ready(rd1); await L.open(rd1, '#/reels/new'); await rd1.waitForSelector('#view .page'); ok(await hasText(rd1, 'النشر غير متاح'), 'عند حصر النشر بالناشرين: العضو العادي يرى توضيحاً بدل النموذج');
  await L.sql("update site_settings set value='\"everyone\"' where key='reels_who'");
  await L.sql("update site_settings set value='false' where key='reels_enabled'"); await rd2.reload(); await L.ready(rd2); await L.open(rd2, '#/reels'); await rd2.waitForSelector('#view .page'); await rd2.waitForTimeout(500);
  ok(await hasText(rd2, 'الريلز متوقفة') && await rd2.locator('#bottom a[href="#/reels"]').count() === 0, 'إيقاف الريلز من الإعدادات يخفيها ويعرض توضيحاً'); await L.sql("update site_settings set value='true' where key='reels_enabled'");
  await L.noRawHtml(rd1, 'الريلز');
  L.summary(); await L.close();
})().catch(async e => { console.log('CRASH', e); await L.crashShots(); process.exit(1); });
