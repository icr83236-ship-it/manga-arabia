// المرحلة 17 (4.3 + 4.4): الرفع السريع (ZIP/CBZ وصور)، العلامة المائية، الفئات العمرية، تغطية الشتائم، أشكال الأجهزة.
// تُشغَّل بعد e2e1 (أو في آخر السلسلة). تحتاج أداة zip.
const L = require('./lib.cjs'); const { ok, U } = L; const path = require('path'), fs = require('fs'), cp = require('child_process');
const IMG = n => path.join(__dirname, 'img', n);
const q1 = async s => { const r = await L.sql(s); return String((r && r.out != null ? r.out : r) || '').trim(); };
const log = s => console.log('\n# ' + s);
const hasText = (p, t, ms = 8000) => p.waitForFunction(t => (document.querySelector('#view') || document.body).innerText.includes(t), t, { timeout: ms }).then(() => true).catch(() => false);
const toastHas = (p, t, ms = 9000) => p.waitForFunction(t => Array.from(document.querySelectorAll('.toast')).some(x => x.textContent.includes(t)), t, { timeout: ms }).then(() => true).catch(() => false);
const noOverflow = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const TMP = '/tmp/e17'; fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
// صور مختلفة المحتوى (حتى لا تُحسب مكررة)
const mkImg = (f, color, n) => cp.execSync(`ffmpeg -v error -y -f lavfi -i "color=c=${color}:s=600x900,drawbox=x=${20 + n * 37}:y=${30 + n * 53}:w=200:h=200:color=black:t=fill" -frames:v 1 "${f}"`);
const zipDir = (dir, out, extra = '') => cp.execSync(`cd "${dir}" && zip -q -r ${extra} "${out}" .`);
const tree = (name, files) => { const d = `${TMP}/${name}`; for (const [f, c, n] of files) { fs.mkdirSync(path.dirname(`${d}/${f}`), { recursive: true }); mkImg(`${d}/${f}`, c, n); } return d; };
zipDir(tree('z1', [['001.jpg', 'red', 1], ['002.jpg', 'green', 2], ['010.jpg', 'blue', 3]]), `${TMP}/قصة البحر - 1.cbz`);
zipDir(tree('z2', [['001.jpg', 'yellow', 4], ['002.jpg', 'purple', 5]]), `${TMP}/قصة البحر - 2.zip`, '-0');
zipDir(tree('z3', [['عمل ثاني/1/a.jpg', 'orange', 6], ['عمل ثاني/1/b.jpg', 'cyan', 7], ['عمل ثاني/cover.jpg', 'gray', 8]]), `${TMP}/batch.zip`);
zipDir(tree('z4', [['1.jpg', 'white', 9]]), `${TMP}/locked.zip`, '-P secret');
fs.writeFileSync(`${TMP}/broken.zip`, 'this is not a zip');
// Playwright لا يمرّر المسارات العربية من القرص، فنمرّر المحتوى مع الاسم العربي من الذاكرة
const FILES = [`${TMP}/قصة البحر - 1.cbz`, `${TMP}/قصة البحر - 2.zip`, `${TMP}/batch.zip`].map(f => ({ name: path.basename(f), mimeType: 'application/zip', buffer: fs.readFileSync(f) }));
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const UA_REDMI = 'Mozilla/5.0 (Linux; Android 11; Redmi Note 8 Build/RKQ1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0 Mobile Safari/537.36';

(async () => {
  const PH = { viewport: { width: 375, height: 812 }, screen: { width: 375, height: 812 } };
  const co = await L.ctx('phone', PH); const own = await L.page(co, 'owner'); await L.loginUI(own, U.owner);
  const cg = await L.ctx('phone', PH); const g = await L.page(cg, 'guest');

  log('الرفع السريع: قراءة الملفات وترتيبها');
  await L.open(own, '#/me');
  ok(await own.locator('a[href="#/quick"]').count() > 0, 'رابط الرفع السريع في حسابي');
  await own.locator('a[href="#/quick"]').first().click();
  await own.waitForSelector('#qkf', { state: 'attached' });
  await own.setInputFiles('#qkf', `${TMP}/broken.zip`);
  ok(await toastHas(own, 'ليس ملف ZIP'), 'ملف تالف: رسالة واضحة');
  await own.setInputFiles('#qkf', `${TMP}/locked.zip`);
  ok(await toastHas(own, 'محمي بكلمة مرور'), 'ملف محمي: رسالة واضحة');
  await own.setInputFiles('#qkf', FILES);
  await own.waitForFunction(() => document.querySelectorAll('.qk-g').length === 2, null, { timeout: 10000 }).catch(() => { });
  const prev = await own.$$eval('.qk-g', gs => gs.map(g => [g.querySelector('[data-qt]').value, [...g.querySelectorAll('.qk-ch')].map(c => c.querySelector('input').value + ':' + c.querySelector('.muted').textContent)]));
  prev.sort((a, b) => a[0].localeCompare(b[0]));
  ok(JSON.stringify(prev) === JSON.stringify([['عمل ثاني', ['1:2 صفحة']], ['قصة البحر', ['1:3 صفحة', '2:2 صفحة']]].sort((a, b) => a[0].localeCompare(b[0]))), 'المعاينة: عملان وثلاثة فصول ' + JSON.stringify(prev));
  await own.waitForFunction(() => [...document.querySelectorAll('.qk-cov')].every(i => i.naturalWidth > 0), null, { timeout: 8000 }).catch(() => { });
  ok(await own.$$eval('.qk-cov', a => a.every(i => i.naturalWidth > 0)), 'معاينة الأغلفة تظهر');
  ok(await noOverflow(own), 'لا تمرير أفقي في المعاينة');
  await L.shot(own, 'q1_preview', true);

  log('الرفع والنشر');
  await own.click('#qkform button[type=submit]');
  ok(await toastHas(own, 'حالة الترخيص'), 'بلا تأكيد الحق: لا يُرفع');
  await own.selectOption('#qkform select[name=rights]', 'own');
  await own.click('#qkform button[type=submit]');
  ok(await toastHas(own, 'تصنيفاً'), 'بلا تصنيف: لا يُرفع');
  await own.locator('#qkform [data-qg]').first().check();
  await own.click('#qkform button[type=submit]');
  ok(await hasText(own, 'اكتمل', 60000), 'اكتمل الرفع');
  ok(await hasText(own, 'نُشر 3 فصل في 2 عمل'), 'ثلاثة فصول في عملين');
  await L.shot(own, 'q2_done', true);
  ok(await q1(`select count(*) from public.mangas where title in ('قصة البحر','عمل ثاني') and status='approved' and cover_path is not null`) === '2', 'العملان منشوران بغلاف');
  ok(await q1(`select string_agg(c.number::int||':'||c.pages_count||':'||c.status, ',' order by c.number) from public.chapters c join public.mangas m on m.id=c.manga_id where m.title='قصة البحر'`) === '1:3:published,2:2:published', 'فصلان بالعدد الصحيح');
  const mid = await q1(`select id from public.mangas where title='قصة البحر'`);
  const ch1 = await q1(`select id from public.chapters where manga_id='${mid}' and number=1`);

  log('إعادة نفس الملفات لا تكرّر');
  await own.click('[data-act=qkAgain]');
  await own.waitForSelector('#qkf', { state: 'attached' });
  await own.setInputFiles('#qkf', FILES);
  await own.waitForSelector('.qk-g');
  await own.locator('#qkform [data-qg]').first().check();
  await own.selectOption('#qkform select[name=rights]', 'own');
  await own.click('#qkform button[type=submit]');
  ok(await hasText(own, 'منشور سابقاً', 30000), 'الفصول المنشورة تُتخطّى');
  ok(await q1(`select count(*) from public.chapters c join public.mangas m on m.id=c.manga_id where m.title in ('قصة البحر','عمل ثاني')`) === '3', 'لا فصول مكررة');

  log('الزائر يقرأ، والعلامة المائية طبقة فوق الصفحات');
  await L.open(g, '#/manga/' + mid); ok(await hasText(g, 'قصة البحر'), 'صفحة العمل للزائر');
  await L.open(g, '#/read/' + ch1); await g.waitForSelector('.rd-v .pg img');
  await g.waitForFunction(() => document.querySelector('.rd-v .pg img').naturalWidth > 0, null, { timeout: 10000 }).catch(() => { });
  ok(await g.locator('.rd-v .pg').count() === 3, 'ثلاث صفحات');
  ok(await g.locator('.rd-v .pg .wm').count() === 3, 'علامة على كل صفحة');
  ok((await g.locator('.rd-v .pg .wm').first().innerText()).includes('المانجا'), 'النص الافتراضي اسم الموقع');
  ok(await g.locator('.wm').first().evaluate(e => getComputedStyle(e).pointerEvents) === 'none', 'العلامة لا تعترض اللمس');
  await L.shot(g, 'w1_reader');

  log('تغيير العلامة من الإعدادات (معاينة مباشرة)');
  await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('#wmprev .wm');
  await own.fill('#s_wm_text', 'علامة التجربة');
  ok(await own.locator('#wmprev .wm').innerText().then(t => t.includes('علامة التجربة')), 'المعاينة تتغير أثناء الكتابة');
  await own.selectOption('#s_wm_pos', 'tile');
  ok(await own.locator('#wmprev .wm-tile').count() === 1, 'معاينة التكرار');
  await own.locator('form[data-form=saveSettings] button[type=submit]').click();
  ok(await toastHas(own, 'حُفظت'), 'حُفظت الإعدادات');
  ok(await q1(`select value #>> '{}' from public.site_settings where key='wm_text'`) === 'علامة التجربة', 'في القاعدة');
  ok(await q1(`select jsonb_array_length(value) > 30 from public.site_settings where key='profanity_words'`) === 't', 'قائمة الكلمات لم تتلف بالحفظ');
  await g.reload(); await L.open(g, '#/read/' + ch1); await g.waitForSelector('.rd-v .pg .wm-tile', { timeout: 10000 }).catch(() => { });
  ok(await g.locator('.rd-v .pg .wm-tile').count() === 3, 'التكرار على كل الصفحات');
  await L.shot(g, 'w2_tile');
  await L.sql(`update public.site_settings set value='false'::jsonb where key='wm_on'`);
  await g.reload(); await L.open(g, '#/read/' + ch1); await g.waitForSelector('.rd-v .pg img');
  ok(await g.locator('.wm').count() === 0, 'إيقافها يخفيها');
  await L.sql(`update public.site_settings set value='true'::jsonb where key='wm_on'; update public.site_settings set value='"br"'::jsonb where key='wm_pos'; update public.site_settings set value='""'::jsonb where key='wm_text'`);

  log('قفل صفحة واحدة');
  await L.sql(`update public.chapter_pages set age_rating=2 where chapter_id='${ch1}' and position=2`);
  await g.reload(); await L.open(g, '#/read/' + ch1); await g.waitForSelector('.rd-v .pg.lk');
  ok(await g.locator('.rd-v .pg.lk').count() === 1 && await g.locator('.rd-v .pg img').count() === 2, 'صفحة مقفلة وصفحتان ظاهرتان');
  ok((await g.locator('.pg.lk').innerText()).includes('18+'), 'سبب القفل ظاهر');
  await L.shot(g, 'a1_locked_page');
  // وضع الصفحة الواحدة
  await g.evaluate(() => localStorage.setItem('mw_read', JSON.stringify({ mode: 'p', fit: 'w', gap: true }))); await g.reload(); await g.waitForSelector('#rdp');
  await g.waitForFunction(() => document.querySelector('#rdimg').naturalWidth > 0, null, { timeout: 10000 }).catch(() => { });
  ok(await g.locator('#rdw .wm').count() === 1, 'العلامة في وضع الصفحة الواحدة');
  await g.keyboard.press('ArrowLeft'); await g.waitForSelector('#rdlk:not([hidden]) .lk-in', { timeout: 5000 }).catch(() => { });
  ok(await g.locator('#rdlk .lk-in').count() === 1 && await g.locator('#rdimg').isHidden(), 'الصفحة المقفلة في وضع الصفحة الواحدة');
  await g.keyboard.press('ArrowLeft'); await g.waitForFunction(() => !document.querySelector('#rdimg').hidden && document.querySelector('#rdimg').naturalWidth > 0, null, { timeout: 8000 }).catch(() => { });
  ok(await g.locator('#rdimg').isVisible() && await g.locator('#rdlk').isHidden(), 'وبعدها تعود الصور');
  await g.evaluate(() => localStorage.removeItem('mw_read'));
  await L.sql(`update public.chapter_pages set age_rating=0 where chapter_id='${ch1}'`);

  log('قفل العمل كله من صفحة المانجا');
  await L.open(own, '#/manga/' + mid); await own.waitForSelector('#mrate');
  await own.selectOption('#mrate', '2'); ok(await toastHas(own, 'حُدّثت الفئة'), 'حُفظت الفئة');
  await g.reload(); await L.open(g, '#/manga/' + mid);
  ok(await hasText(g, 'مخصّص لعمر 18+'), 'شاشة القفل للعمل');
  await L.open(g, '#/read/' + ch1); ok(await hasText(g, 'مخصّص لعمر 18+'), 'شاشة القفل للفصل');
  await L.open(g, '#/browse'); await g.waitForSelector('.mcard, .empty');
  await g.waitForFunction(id => !document.querySelector('.mcard[href="#/manga/' + id + '"]'), mid, { timeout: 8000 }).catch(() => { }); // النسخة المحفوظة تتحدّث بالخلفية
  ok(await g.locator(`.mcard[href="#/manga/${mid}"]`).count() === 0, 'لا يظهر في التصفح');
  await L.shot(g, 'a2_browse');

  log('الفئة العمرية للعضو من الإدارة');
  const uid = await q1(`select id from public.profiles where role<>'owner' order by created_at limit 1`);
  if (uid) {
    await L.open(own, '#/admin?tab=users'); await own.waitForSelector(`tr[data-uid="${uid}"] [data-act=admAge]`);
    await own.click(`tr[data-uid="${uid}"] [data-act=admAge]`); await own.selectOption('#ag', 'adult'); await own.evaluate(() => document.querySelectorAll('.toast').forEach(t => t.remove())); await own.locator('.modal .acts button').last().click();
    ok(await toastHas(own, 'حُدّثت الفئة العمرية'), 'حُفظت فئة العضو');
    ok(await q1(`select age_band from public.profiles where id='${uid}'`) === 'adult', 'في القاعدة');
  }
  await L.open(g, '#/me'); ok(await g.locator('#skinsel').count() === 0 && await g.locator('[data-act=skinOpen]').count() === 0, 'الزائر لا يرى تبديل الشكل');
  ok(await own.locator('#top [data-act=skinOpen]').isVisible(), 'المالك يرى زر الشكل أعلى الصفحة');
  await own.locator('#top [data-act=skinOpen]').click(); await own.locator('.skinlist [data-k=samsung]').click();
  ok(await own.evaluate(() => document.documentElement.dataset.os) === 'samsung', 'التبديل من الزر يظهر فوراً');
  ok(await own.locator('.skinlist [data-k=samsung][aria-pressed=true]').count() === 1, 'الشكل المختار مؤشَّر');
  await own.locator('.skinlist [data-k=auto]').click(); await own.locator('.modal .acts button').click(); await own.waitForSelector('.modal', { state: 'detached' });
  await L.sql(`update public.site_settings set value='true'::jsonb where key='skin_picker_all'`);
  await g.reload(); await L.open(g, '#/me'); await g.waitForSelector('#skinsel', { timeout: 6000 }).catch(() => { }); ok(await g.locator('#skinsel').count() === 1 && await g.locator('[data-act=skinOpen]').count() === 1, 'بعد فتحه: الزائر يرى التبديل');
  await g.selectOption('#skinsel', 'ios'); ok(await g.evaluate(() => document.documentElement.dataset.os) === 'ios', 'اختيار الزائر يعمل');
  ok(await noOverflow(g), 'أعلى الصفحة بلا تمرير أفقي للزائر');
  await L.sql(`update public.site_settings set value='false'::jsonb where key='skin_picker_all'`);
  await g.reload(); await L.open(g, '#/me'); await g.waitForFunction(() => !document.querySelector('#skinsel') && document.documentElement.dataset.brand !== 'ios', null, { timeout: 6000 }).catch(() => { }); ok(await g.locator('#skinsel').count() === 0 && await g.evaluate(() => document.documentElement.dataset.brand) !== 'ios', 'بعد إغلاقه: يرجع تلقائياً');
  ok(await g.locator('#fambox').count() === 0, 'جهاز بلا عائلة: لا يظهر صندوق التبديل');

  log('الرئيسية: قائمة المانجا، وكل عمل مرة واحدة، والعنوان الطويل لا يخرج من الشاشة');
  const rawAge = await L.sql(`select age_rating from public.mangas where id='${mid}'`); const oldAge = +String(rawAge && rawAge.out != null ? rawAge.out : rawAge).trim() || 0;
  await L.sql(`update public.mangas set title='Pepper&CarrotSuperLongTitle (بيبر وكاروت)', featured=true, age_rating=0 where id='${mid}'`);
  const cn = await L.ctx('phone', { viewport: { width: 340, height: 740 } }); const n = await L.page(cn, 'narrow');
  await L.open(n, '#/'); await n.waitForSelector('#home-works .mcard'); await L.wait(600);
  const ids = await n.$$eval('#home-works .mcard', a => a.map(x => x.getAttribute('href')));
  const chR = await L.sql(`select count(*) from public.chapters where manga_id='${mid}' and status='published'`); const chN = +String(chR && chR.out != null ? chR.out : chR).trim();
  ok(ids.length >= 1 && new Set(ids).size === ids.length && chN >= 2, 'كل عمل يظهر مرة واحدة (' + ids.length + ' عمل، ' + chN + ' فصل)');
  ok(await n.locator('.upd').count() === 0, 'لا قائمة فصول مكررة');
  const cut = await n.evaluate(() => [...document.querySelectorAll('h1,h3')].filter(h => { const r = h.getBoundingClientRect(); const off = !h.closest('.rail,.slider') && (r.left < -1 || r.right > innerWidth + 1); return r.width && (off || h.scrollWidth > h.clientWidth + 1); }).map(h => h.textContent.slice(0, 30)));
  ok(cut.length === 0, 'لا عنوان مقصوص من الجانب ' + JSON.stringify(cut));
  ok((await n.locator('.feat h1').first().innerText()).includes('SuperLong') && ids.includes('#/manga/' + mid), 'العمل المميَّز ذو العنوان الطويل ظاهر فعلاً');
  await L.shot(n, 'h_featured');
  await L.sql(`update public.mangas set title='Pepper&Carrot (بيبر وكاروت)' where id='${mid}'`);
  await n.reload(); await L.open(n, '#/'); await n.waitForSelector('.feat h1', { state: 'attached' }); await L.wait(500);
  const lines = await n.evaluate(() => { const t = document.querySelector('.feat h1').firstChild, r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 13); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; });
  ok(lines === 1, 'اسم Pepper&Carrot لا ينكسر من نصفه على شاشة ضيقة'); await L.shot(n, 'h_pepper'); await n.screenshot({ path: 'test/shots/h_full.png', fullPage: true });
  await L.sql(`update public.mangas set featured=false where id='${mid}'`);
  await n.reload(); await L.open(n, '#/'); await n.waitForSelector('#home-works .mcard'); await L.wait(500);
  ok(await n.locator('.hero').count() === 0, 'بلا عمل مميَّز: لا لافتة كبيرة'); ok((await n.locator('.slide').count()) === 0 || ids.length >= 2, 'السلايدر بلا تمييز يظهر فقط مع عملين فأكثر'); ok(await noOverflow(n), 'الرئيسية بلا تمرير أفقي');
  await L.shot(n, 'h_plain');
  await L.sql(`update public.mangas set title='قصة البحر', age_rating=${oldAge} where id='${mid}'`);
  await L.sql(`update public.mangas set age_rating=0 where id='${mid}'`);

  log('أشكال الأجهزة');
  const check = async (p, name) => { await L.open(p, '#/'); await p.waitForSelector('.bottom a'); ok(await noOverflow(p), name + ': لا تمرير أفقي'); ok(await p.locator('.bottom a').count() >= 3, name + ': الشريط السفلي'); };
  const logoInk = p => p.evaluate(() => { const c = getComputedStyle(document.querySelector('#top .logo i')); return c.backgroundColor + c.boxShadow; });
  for (const [ua, want] of [[UA_IOS, 'ios'], [UA_REDMI, 'redmi']]) {
    const c = await L.ctx('phone', { ...PH, userAgent: ua }); await c.addInitScript(() => Object.defineProperty(navigator, 'userAgentData', { value: undefined }));
    const p = await L.page(c, want); await L.open(p, '#/');
    ok(await p.evaluate(() => document.documentElement.dataset.brand) === want, 'كشف ' + want);
    if (want === 'redmi') {
      // صاحب ريدمي (بدون حساب) يبدّل داخل عائلة شاومي فقط، واختياره يبقى
      await L.open(p, '#/me'); await p.waitForSelector('#fambox');
      const keys = await p.$$eval('#fambox [data-k]', a => a.map(x => x.dataset.k));
      ok(['xiaomi', 'redmi', 'poco'].every(k => keys.includes(k)) && !keys.some(k => ['oppo', 'ios', 'samsung', 'oneplus', 'realme'].includes(k)), 'خيارات عائلة شاومي فقط ' + JSON.stringify(keys));
      await p.locator('#fambox [data-k=poco]').click();
      ok(await p.evaluate(() => document.documentElement.dataset.brand + '/' + document.documentElement.dataset.os) === 'poco/xiaomi', 'بوكو بتصميم شاومي');
      await p.reload(); await L.open(p, '#/me'); await p.waitForSelector('#fambox');
      ok(await p.evaluate(() => document.documentElement.dataset.brand) === 'poco', 'اختيار العائلة يبقى');
      await check(p, 'poco'); await L.shot(p, 'family_poco');
    }
    await c.close();
  }
  const skins = ['ios', 'samsung', 'xiaomi', 'poco', 'oppo', 'oneplus', 'vivo', 'huawei', 'nothing', 'material', 'classic'];
  const ink = await logoInk(own);
  for (const s of skins) {
    await L.open(own, '#/me'); await own.selectOption('#skinsel', s);
    ok(await own.evaluate(() => document.documentElement.dataset.brand) === s, 'اختيار ' + s);
    ok(await logoInk(own) === ink, s + ': لون اللوجو ثابت');
    await L.shot(own, 'skin_' + s + '_me');
    await check(own, s); await L.shot(own, 'skin_' + s + '_home');
    await L.open(own, '#/admin?tab=settings'); await own.waitForSelector('#wmprev'); ok(await noOverflow(own), s + ': الإعدادات بلا تمرير أفقي');
    await L.shot(own, 'skin_' + s + '_settings');
    // نافذة منبثقة: أزرارها داخل الشاشة
    await L.open(own, '#/admin?tab=users'); if (uid) { await own.click(`tr[data-uid="${uid}"] [data-act=admAge]`); await own.waitForSelector('.modal'); await L.wait(350);
      const box = await own.locator('.modal .acts button').last().boundingBox(); ok(box && box.y + box.height <= 812 && box.x >= 0 && box.x + box.width <= 376, s + ': أزرار النافذة داخل الشاشة');
      await L.shot(own, 'skin_' + s + '_modal'); await own.locator('.modal .acts button').first().click(); await own.waitForSelector('.modal', { state: 'detached' }); }
  }
  await own.reload(); await L.open(own, '#/me');
  ok(await own.evaluate(() => document.documentElement.dataset.brand) === 'classic', 'الاختيار يبقى بعد إعادة التحميل');
  await own.selectOption('#skinsel', 'auto');
  // الوضع الفاتح على آيفون
  await own.selectOption('#skinsel', 'ios'); await own.locator('#view [data-act=theme]').click(); await L.open(own, '#/'); await L.shot(own, 'skin_ios_light'); await L.open(own, '#/me'); await own.locator('#view [data-act=theme]').click(); await own.selectOption('#skinsel', 'auto');

  L.summary(); await L.close();
})().catch(async e => { console.error(e); await L.crashShots(); process.exit(1); });
