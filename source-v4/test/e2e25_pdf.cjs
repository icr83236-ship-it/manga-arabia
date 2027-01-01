// 5.0.3: رفع ملفات PDF — ملف كامل بفهرس، صفحة طويلة تُقصّ بين الرسومات، صفحات الفصل، والرفع السريع
// تُشغَّل بعد bash test/up.sh reset && node test/seed.cjs (أو في آخر السلسلة).
const L = require('./lib.cjs'), A = require('./api.cjs'); const { U, ok, wait } = L;
const fs = require('fs'), path = require('path'), cp = require('child_process');
const TMP = '/tmp/e25'; fs.rmSync(TMP, { recursive: true, force: true });
cp.execSync(`python3 ${path.join(__dirname, 'e2e25_pdf.py')}`);
const q1 = async s => String((await L.sql(s)).out ?? '').trim();
const file = (f, name) => ({ name: name || f, mimeType: 'application/pdf', buffer: fs.readFileSync(`${TMP}/${f}`) });
const has = (p, t, ms = 30000) => p.waitForFunction(t => (document.querySelector('#view') || document.body).innerText.includes(t), t, { timeout: ms }).then(() => true).catch(() => false);
// أغمق نقطة في أول وآخر 3 صفوف (255 = أبيض: القص وقع في فراغ)
const edges = f => cp.execSync(`python3 -c "from PIL import Image; im=Image.open('${f}').convert('L'); w,h=im.size; print(min(im.crop((0,0,w,3)).getextrema()), min(im.crop((0,h-3,w,h)).getextrema()))"`).toString().trim().split(' ').map(Number);

(async () => {
  await L.sql('delete from public.rate_events').catch(() => { });
  const owner = await A.login(U.owner.email, U.owner.password);
  const g = await q1('select name from public.genres order by sort limit 1');
  const stamp = Date.now() % 100000;
  const mk = async title => (await A.rpc(owner.access_token, 'pub_save_manga', { p: { title, genres: [g], description: 'اختبار' } })).id;
  const c = await L.ctx('phone'); const p = await L.page(c, 'owner'); await L.loginUI(p, U.owner);

  console.log('# ملف بفهرس');
  const m1 = await mk('كامل بفهرس ' + stamp);
  await L.open(p, '#/dash/manga/' + m1);
  await p.click(`a[href="#/dash/manga/${m1}/pdf"]`);
  await p.waitForSelector('#pff', { state: 'attached' });
  await p.setInputFiles('#pff', file('story.pdf', 'story.pdf'));
  await p.waitForSelector('#pfform', { state: 'visible', timeout: 30000 });
  ok(/صفحات الملف: 6 · عدد الصور: 6/.test(await p.innerText('#pfinfo')), 'قرأ 6 صفحات: ' + await p.innerText('#pfinfo'));
  ok((await p.innerText('#pfsplit')).includes('فهرساً'), 'وجد الفهرس');
  const starts = () => p.$$eval('.pf-th.start', els => els.map(e => +e.dataset.i).join(','));
  ok(await starts() === '0,3', 'بداية الفصول من الفهرس: ' + await starts());
  await p.waitForSelector('.pf-th canvas', { timeout: 15000 });
  ok(true, 'المصغّرات تُرسم');
  await p.click('.pf-th[data-i="4"]'); ok(await starts() === '0,3,4', 'الضغط يبدأ فصلاً جديداً');
  await p.click('.pf-th[data-i="4"]'); ok(await starts() === '0,3', 'والضغط ثانية يدمجه');
  await p.click('#pfform button[type=submit]'); await L.modalConfirm(p);
  ok(await has(p, 'اكتمل ✓', 90000), 'اكتمل الرفع: ' + (await p.innerText('#qklog').catch(() => '')));
  ok(await q1(`select string_agg(number::float8||':'||title||':'||pages_count||':'||status, ' | ' order by number) from chapters where manga_id='${m1}'`) === '1:الفصل الأول: البداية:3:published | 2:الفصل الثاني: العاصفة:3:published', 'فصلان مرتّبان ومنشوران: ' + await q1(`select string_agg(number::float8||':'||title||':'||pages_count||':'||status, ' | ' order by number) from chapters where manga_id='${m1}'`));
  ok(await q1(`select status||','||(cover_path is not null)::text from mangas where id='${m1}'`) === 'approved,true', 'المانجا منشورة ولها غلاف');
  const ch1 = await q1(`select id from chapters where manga_id='${m1}' and number=1`);
  await L.open(p, '#/read/' + ch1);
  ok(await p.waitForFunction(() => [...document.querySelectorAll('#view img')].some(i => i.naturalWidth > 500), null, { timeout: 15000 }).then(() => true).catch(() => false), 'القارئ يعرض صفحات PDF');

  console.log('# صفحة طويلة بلا فهرس');
  const m2 = await mk('طويل ' + stamp);
  await L.open(p, `#/dash/manga/${m2}/pdf`);
  await p.waitForSelector('#pff', { state: 'attached' });
  await p.setInputFiles('#pff', file('long.pdf'));
  await p.waitForSelector('#pfform', { state: 'visible', timeout: 30000 });
  const info = await p.innerText('#pfinfo'); const n = +((info.match(/عدد الصور: (\d+)/) || [])[1] || 0);
  ok(/صفحات الملف: 1 /.test(info) && n >= 6 && n <= 9, 'الصفحة الطويلة قُصّت إلى ' + n);
  await p.fill('#pfevery', '3');
  ok(await starts() === [...Array(Math.ceil(n / 3)).keys()].map(k => k * 3).join(','), 'كل 3 صور فصل: ' + await starts());
  await p.uncheck('#pfauto'); ok(await starts() === '0', 'بلا تقسيم: فصل واحد');
  await p.check('#pfauto'); await p.fill('#pfnum', '5'); await p.dispatchEvent('#pfnum', 'input');
  ok((await p.innerText('.pf-th[data-i="0"] .ch')).includes('5'), 'رقم أول فصل يظهر على الصور');
  await p.click('#pfform button[type=submit]'); await L.modalConfirm(p);
  ok(await has(p, 'اكتمل ✓', 90000), 'اكتمل رفع الطويل: ' + (await p.innerText('#qklog').catch(() => '')));
  const chs = await q1(`select string_agg(number::float8||':'||pages_count, ' ' order by number) from chapters where manga_id='${m2}'`);
  ok(chs.startsWith('5:3 6:'), 'فصول تبدأ من 5: ' + chs);
  const paths = (await q1(`select string_agg(cp.path, ',' order by ch.number, cp.position) from chapter_pages cp join chapters ch on ch.id=cp.chapter_id where ch.manga_id='${m2}'`)).split(',');
  ok(paths.length === n, 'كل القطع رُفعت: ' + paths.length + '/' + n);
  // أعلى الصورة الأولى هو أول الرسمة، فلا يُفحص
  const lows = paths.flatMap((f, i) => { const [t, b] = edges('/tmp/mwstorage/pages/' + f); return [...(i ? [t] : []), ...(i < paths.length - 1 ? [b] : [])]; });
  ok(lows.every(v => v > 225), 'القص داخل الفراغات البيضاء: ' + lows.join(' '));

  console.log('# صفحات PDF داخل فصل واحد');
  const m3 = await mk('فصل من pdf ' + stamp);
  const ch = (await A.rpc(owner.access_token, 'pub_save_chapter', { p: { manga_id: m3, number: 1 } })).id;
  await L.open(p, '#/dash/chapter/' + ch);
  await p.setInputFiles('#pgf', file('plain.pdf'));
  ok(await p.waitForFunction(() => document.querySelectorAll('.pgt .ctl').length === 10 && !document.querySelector('.pgt .prog'), null, { timeout: 60000 }).then(() => true).catch(() => false), '10 صفحات من الملف');
  await p.click('[data-act=savePages]'); await wait(1500);
  ok(await q1(`select pages_count from chapters where id='${ch}'`) === '10', 'حُفظت');

  console.log('# الرفع السريع بملف PDF');
  await L.open(p, '#/quick'); await p.waitForSelector('#qkf', { state: 'attached' });
  await p.setInputFiles('#qkf', file('story.pdf', `رحلة ${stamp} - 7.pdf`));
  ok(await p.waitForSelector('#qkform', { state: 'visible', timeout: 30000 }).then(() => true).catch(() => false), 'قرأ الملف');
  ok((await L.vtext(p)).includes('6'), 'ست صفحات');
  await p.locator('#qkform [data-qg]').first().check();
  await p.click('#qkform button[type=submit]');
  ok(await has(p, 'اكتمل', 60000), 'اكتمل الرفع السريع');
  ok(await q1(`select c.number::float8||':'||c.pages_count||':'||c.status from chapters c join mangas m on m.id=c.manga_id where m.title='رحلة ${stamp}'`) === '7:6:published', 'رقم الفصل من اسم الملف');

  console.log('# حماية دفعة الفصول');
  const pub = await A.login('pub1@mw.test', 'pass-pub1-1');
  const r = await A.rpc(pub.access_token, 'pub_add_chapters', { p_manga: m1, p_chapters: [{ number: 99 }] }).catch(e => e);
  ok(/FORBIDDEN|NOT_FOUND/.test(JSON.stringify([r.hint, r.code, r.message])), 'ناشر آخر لا يضيف فصولاً لعمل غيره');
  const again = await A.rpc(owner.access_token, 'pub_add_chapters', { p_manga: m1, p_chapters: [{ number: 1 }, { number: 3 }] });
  ok(again[0].state === 'exists' && again[1].state === 'new', 'الموجود لا يُمسّ');

  await c.close();
  const code = L.summary(); await L.close(); process.exit(code ? 1 : 0);
})().catch(async e => { console.log(e); await L.crashShots(); process.exit(1); });
