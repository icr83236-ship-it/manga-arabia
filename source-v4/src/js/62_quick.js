// ======================================================================
//  الرفع السريع (4.4، للمالك): من ملفات الهاتف إلى موقع منشور
//  ZIP / CBZ أو PDF أو صور → يُرتَّب تلقائياً (عمل ← فصل ← صفحات) → يُضغط ويُرفع ويُنشر دفعة واحدة.
//  قابل للإكمال: إن انقطع، أعد اختيار نفس الملفات وسيُكمل ما لم يُنشر.
// ======================================================================

// ---------- قراءة ملفات ZIP داخل المتصفح (بلا مكتبات) ----------
const QK_IMG = /\.(jpe?g|png|webp|gif|bmp)$/i;
const qkMime = n => ({ png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' })[n.split('.').pop().toLowerCase()] || 'image/jpeg';
const qkHidden = parts => parts.some(p => p.startsWith('.') || p === '__MACOSX');
function qkDecodeName(bytes, utf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { if (utf) return new TextDecoder().decode(bytes); }
  try { return new TextDecoder('windows-1256').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}
async function qkZipList(file) {
  const bad = () => mkErr(`«${file.name}» ليس ملف ZIP/CBZ سليماً.`, 'BAD_ZIP');
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  let e = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw bad();
  const count = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), off = tail.getUint32(e + 16, true);
  if (count === 0xffff || size === 0xffffffff || off === 0xffffffff) throw mkErr(`«${file.name}» أكبر من المدعوم. قسّمه إلى ملفات أصغر.`, 'ZIP64');
  const buf = await file.slice(off, off + size).arrayBuffer(), v = new DataView(buf), out = [];
  let p = 0;
  for (let k = 0; k < count; k++) {
    if (p + 46 > v.byteLength || v.getUint32(p, true) !== 0x02014b50) throw bad();
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), usize = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
    const name = qkDecodeName(new Uint8Array(buf, p + 46, nl), flags & 0x800);
    p += 46 + nl + xl + cl;
    const parts = name.split('/').filter(Boolean);
    if (name.endsWith('/') || !parts.length || qkHidden(parts) || !QK_IMG.test(name)) continue;
    if (flags & 1) throw mkErr(`«${file.name}» محمي بكلمة مرور. فك الحماية ثم أعد المحاولة.`, 'ZIP_LOCKED');
    if (method !== 0 && method !== 8) throw mkErr(`«${file.name}» مضغوط بطريقة غير مدعومة. أعد ضغطه بصيغة ZIP العادية.`, 'ZIP_METHOD');
    out.push({
      parts, size: usize,
      get: async () => {
        const h = new DataView(await file.slice(lo, lo + 30).arrayBuffer());
        const start = lo + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        let data = file.slice(start, start + csize);
        if (method === 8) {
          if (typeof DecompressionStream !== 'function') throw mkErr('متصفحك قديم ولا يفك ZIP. حدّث الهاتف أو اختر الصور مباشرة.', 'NO_UNZIP');
          data = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        }
        const n = parts[parts.length - 1];
        return new File([data], n, { type: qkMime(n) });
      }
    });
  }
  return out;
}

// ---------- فهم أسماء الملفات والمجلدات ----------
const qkClean = s => String(s).replace(/\[[^\]]*\]|\([^)]*\)|\{[^}]*\}/g, ' ').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—.:،#]+|[\s\-–—.:،#]+$/g, '').trim();
// «One Title - Chapter 05» → { title: 'One Title', num: 5 } ، «ch 3» → { title: '', num: 3 }
function qkParseName(seg) {
  const s = qkClean(arDigits(seg));
  let m = s.match(/^(.*?)[\s\-–—.#]*(?:chapter|chap|ch|episode|ep|الفصل|فصل|الحلقة|حلقة|vol|v|c|#)[\s\-–—.#]*(\d{1,4}(?:\.\d{1,2})?)$/i);
  // الكلمة المختصرة (c, v, ch…) لا تُحتسب إن كانت جزءاً من كلمة أطول
  if (m && m[1] && /[A-Za-z]$/.test(s.slice(0, m[1].length)) && /^[A-Za-z]/.test(s.slice(m[1].length))) m = null;
  if (!m) m = s.match(/^(.*?)[\s\-–—.#]*(\d{1,4}(?:\.\d{1,2})?)$/);
  if (!m) return { title: s, num: null };
  return { title: qkClean(m[1]), num: +m[2] };
}
// dirs: أسماء الأرشيف ثم المجلدات من الأعلى للأسفل
function qkClassify(dirs) {
  const d = dirs.filter((x, i) => i === 0 || qkClean(x) !== qkClean(dirs[i - 1]));
  if (!d.length) return { title: '', num: 1 };
  const last = qkParseName(d[d.length - 1]);
  if (last.num == null) return { title: last.title, num: 1 };
  if (last.title) return { title: last.title, num: last.num };
  // اسم المجلد رقم فقط: اسم العمل من المجلد الأعلى
  const up = d.length > 1 ? qkParseName(d[d.length - 2]) : null;
  return { title: up ? (up.num != null && up.title ? up.title : qkClean(arDigits(d[d.length - 2]))) : '', num: last.num };
}
const qkCollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const qkKey = t => qkClean(t).toLowerCase();
// items: [{ parts: [...مجلدات, اسم الملف], size, get }]
function qkGroup(items) {
  const map = new Map();
  const grp = title => { const k = qkKey(title); if (!map.has(k)) map.set(k, { key: rid(), title, chapters: new Map(), cover: null }); return map.get(k); };
  const sorted = [...items].sort((a, b) => qkCollator.compare(a.parts.join('/'), b.parts.join('/')));
  for (const it of sorted) {
    const name = it.parts[it.parts.length - 1], dirs = it.parts.slice(0, -1);
    const isCover = /^(cover|غلاف|الغلاف)\b/i.test(name.replace(/\.[^.]+$/, ''));
    if (isCover) { const p = dirs.length ? qkParseName(dirs[dirs.length - 1]) : { title: '' }; grp(p.title).cover = it; continue; }
    const c = qkClassify(dirs), g = grp(c.title);
    if (!g.chapters.has(c.num)) g.chapters.set(c.num, []);
    g.chapters.get(c.num).push(it);
  }
  return [...map.values()].filter(g => g.chapters.size).map(g => ({ ...g, chapters: [...g.chapters.entries()].sort((a, b) => a[0] - b[0]).map(([number, pages]) => ({ key: rid(), number, pages })) }));
}

// ---------- الواجهة ----------
let QK = null;
const qkFmtMB = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' م.ب';
route('/quick', async ctx => {
  ctx.title('رفع سريع');
  QK = { items: [], groups: [], urls: [], docs: [], running: false, stop: false, log: [] };
  leaveGuard = () => !!QK && QK.running;
  onCleanup(() => { if (QK) { QK.stop = true; QK.urls.forEach(u => URL.revokeObjectURL(u)); QK.docs.forEach(pdfClose); QK = null; } });
  const genres = (site && site.genres) || [];
  ctx.show(H`<div class="page"><div class="wrap qk" style="max-width:820px">
    <a class="muted small" href="#/admin">← لوحة الإدارة</a>
    <h1>رفع سريع</h1>
    <p class="muted">اختر ملفات ZIP أو CBZ أو PDF أو صوراً من هاتفك. يرتّب الموقع الأعمال والفصول والصفحات، ثم يرفعها وينشرها دفعة واحدة. تقدر تختار عشرات الملفات مرة واحدة.</p>
    <div class="panel" style="margin-top:12px"><label class="btn primary" for="qkf" id="qkpick" style="width:100%">${ic('upload')} اختيار الملفات</label><input type="file" id="qkf" multiple class="sr">
      <details class="small muted" style="margin-top:10px"><summary>كيف أسمّي الملفات حتى يرتّبها صح؟</summary>
        <div style="margin-top:8px">كل ملف مضغوط باسم العمل ورقم الفصل، مثل:<br><span class="kbd">اسم العمل - 1.zip</span> <span class="kbd">اسم العمل - 2.zip</span><br>أو ملف واحد فيه مجلد لكل عمل، وداخله مجلد لكل فصل:<br><span class="kbd">اسم العمل/1/001.jpg</span><br>وملف PDF باسم العمل ورقم الفصل: <span class="kbd">اسم العمل - 3.pdf</span><br>صورة باسم <span class="kbd">cover</span> تصير الغلاف. إن لم توجد، تصير أول صفحة هي الغلاف.</div></details></div>
    <div id="qklist" style="margin-top:14px"></div>
    <form class="panel" data-form="quickGo" id="qkform" hidden style="margin-top:14px">
      <h2>إعدادات الدفعة</h2>
      <div class="field"><label>التصنيفات (للأعمال الجديدة)</label><div class="row wrap-r" style="gap:8px">${genres.map(g => H`<label class="chip"><input type="checkbox" data-qg="${g}" style="margin-inline-end:4px">${g}</label>`)}</div></div>
      <div class="split"><div class="field"><label for="qk_age">الفئة العمرية</label><select id="qk_age" name="age_rating"><option value="0">للجميع (نظيف تماماً)</option><option value="1">من 16 فما فوق</option><option value="2">من 18 فما فوق</option></select></div>
        <div class="field"><label for="qk_ws">حالة الأعمال</label><select id="qk_ws" name="work_status"><option value="ongoing">مستمرة</option><option value="completed">مكتملة</option><option value="hiatus">متوقفة</option></select></div></div>
      <div class="split"><div class="field"><label for="qk_credit">تُنشر باسم</label><select id="qk_credit" name="credit"><option value="owner">اسمي أنا (المالك)</option><option value="team">${(site && site.owner_team_name) || 'فريق المالك'}</option></select></div>
        <div class="field"><label for="qk_src">المصدر (اختياري، يظهر للقرّاء)</label><input id="qk_src" name="source" maxlength="200" placeholder="رابط أو اسم الموقع الأصلي"></div></div>
      ${rightsFields('qk', {}, { source: false })}
      <div class="row wrap-r" style="gap:8px"><button class="btn primary" type="submit" style="flex:1">ارفع وانشر</button><button class="btn ghost" type="button" data-act="qkClear">مسح الاختيار</button></div>
    </form>
    <div class="panel" id="qkprog" hidden style="margin-top:14px"><div class="row"><b class="grow" id="qkstat">…</b><button class="btn sm bad" type="button" data-act="qkStop" id="qkstop">إيقاف</button></div>
      <div class="bar" style="margin:10px 0"><i id="qkbar" style="width:0"></i></div><div class="small muted">اترك هذه الصفحة مفتوحة والشاشة شغّالة حتى يكتمل الرفع.</div><div id="qklog" class="hist" style="margin-top:10px"></div></div>
  </div></div>`);
  $('#qkf').addEventListener('change', e => { const fl = Array.from(e.target.files || []); e.target.value = ''; qkAdd(fl); });
}, OWNER);

async function qkAdd(files) {
  if (!QK || QK.running || !files.length) return;
  const mine = QK, errors = [];
  for (const f of files) {
    try {
      if (/\.(zip|cbz)$/i.test(f.name) || /zip|comicbook/i.test(f.type)) {
        const base = f.name.replace(/\.(zip|cbz)$/i, '');
        const list = await qkZipList(f);
        if (!list.length) errors.push(`«${f.name}»: لا توجد صور بداخله.`);
        list.forEach(it => mine.items.push({ ...it, parts: [base, ...it.parts] }));
      } else if (isPdfFile(f)) {
        const base = f.name.replace(/\.pdf$/i, '');
        toast('جارٍ قراءة ملف PDF…');
        const doc = await pdfOpen(f); mine.docs.push(doc);
        const pcs = await pdfPieces(doc, () => QK === mine);
        if (QK !== mine) return;
        pcs.forEach((pc, i) => mine.items.push({ parts: [base, String(i + 1).padStart(4, '0') + '.jpg'], size: Math.round(f.size / pcs.length), get: () => pdfPieceFile(doc, pc, `${i + 1}.jpg`) }));
      } else if (QK_IMG.test(f.name) || /^image\//.test(f.type)) mine.items.push({ parts: [f.name], size: f.size, get: async () => (f.type ? f : new File([f], f.name, { type: qkMime(f.name) })) });
      else errors.push(`«${f.name}»: صيغة غير مدعومة (استعمل ZIP أو CBZ أو PDF أو صوراً؛ ملفات RAR/CBR لا تُقرأ).`);
    } catch (e) { errors.push(e.message); }
  }
  if (QK !== mine) return;
  // نحافظ على الأسماء التي عدّلها المالك
  const old = new Map(mine.groups.map(g => [g.auto, g.title]));
  mine.groups = qkGroup(mine.items).map(g => ({ ...g, auto: qkKey(g.title), title: old.has(qkKey(g.title)) ? old.get(qkKey(g.title)) : g.title }));
  qkPaint();
  if (errors.length) toast(errors.slice(0, 3).join(' — '), 'bad');
}
function qkPaint() {
  const box = $('#qklist'), form = $('#qkform'); if (!box || !QK) return;
  QK.urls.forEach(u => URL.revokeObjectURL(u)); QK.urls = [];
  const gs = QK.groups, pages = gs.reduce((a, g) => a + g.chapters.reduce((b, c) => b + c.pages.length, 0), 0), bytes = QK.items.reduce((a, i) => a + i.size, 0);
  form.hidden = !gs.length;
  box.innerHTML = gs.length ? String(H`<div class="small muted" style="margin-bottom:8px">${gs.length} عمل · ${gs.reduce((a, g) => a + g.chapters.length, 0)} فصل · ${pages} صفحة · ${qkFmtMB(bytes)} قبل الضغط</div>
    ${gs.map(g => H`<div class="panel qk-g" data-g="${g.key}" style="margin-bottom:10px"><div class="row" style="align-items:flex-start;gap:12px">
      <img class="qk-cov" alt="" data-cov="${g.key}">
      <div class="grow"><div class="field" style="margin:0 0 8px"><label>اسم العمل</label><input data-qt="${g.key}" value="${g.title}" maxlength="120" placeholder="اكتب اسم العمل"></div>
      <div class="qk-chs">${g.chapters.map(c => H`<div class="qk-ch" data-c="${c.key}"><span>الفصل</span><input type="number" step="any" min="0" inputmode="decimal" data-qn="${c.key}" value="${c.number}" aria-label="رقم الفصل"><span class="muted small grow">${c.pages.length} صفحة</span><button type="button" class="icon-btn" data-act="qkDrop" aria-label="إزالة الفصل">×</button></div>`)}</div></div></div></div>`)}`) : '';
  gs.forEach(async g => {
    const it = g.cover || (g.chapters[0] && g.chapters[0].pages[0]); if (!it) return;
    try { const f = await it.get(); const img = $(`[data-cov="${g.key}"]`); if (!QK || !img) return; const u = URL.createObjectURL(f); QK.urls.push(u); img.src = u; } catch { }
  });
}
document.addEventListener('input', e => {
  if (!QK || !e.target.dataset) return;
  const t = e.target.dataset.qt, n = e.target.dataset.qn;
  if (t) { const g = QK.groups.find(x => x.key === t); if (g) g.title = e.target.value; }
  if (n) for (const g of QK.groups) { const c = g.chapters.find(x => x.key === n); if (c) c.number = e.target.value === '' ? NaN : +e.target.value; }
});
ACT.qkDrop = el => {
  const key = el.closest('[data-c]').dataset.c;
  for (const g of QK.groups) g.chapters = g.chapters.filter(c => { if (c.key !== key) return true; const gone = new Set(c.pages); QK.items = QK.items.filter(i => !gone.has(i)); return false; });
  QK.groups = QK.groups.filter(g => g.chapters.length); qkPaint();
};
ACT.qkClear = () => { if (!QK || QK.running) return; QK.items = []; QK.groups = []; QK.docs.forEach(pdfClose); QK.docs = []; qkPaint(); };
ACT.qkStop = () => { if (QK) { QK.stop = true; const b = $('#qkstop'); if (b) b.disabled = true; } };

function qkCheck(groups, maxPages) {
  const titles = new Set();
  for (const g of groups) {
    const t = g.title.trim();
    if (t.length < 2) throw mkErr('اكتب اسماً لكل عمل (حرفان على الأقل).', 'BAD_TITLE');
    if (titles.has(qkKey(t))) throw mkErr(`الاسم «${t}» مكرر. وحّدهما أو غيّر أحدهما.`, 'DUP_TITLE');
    titles.add(qkKey(t));
    const nums = new Set();
    for (const c of g.chapters) {
      if (!(c.number >= 0 && c.number <= 99999)) throw mkErr(`«${t}»: رقم فصل غير صالح.`, 'BAD_NUMBER');
      if (nums.has(c.number)) throw mkErr(`«${t}»: رقم الفصل ${numStr(c.number)} مكرر.`, 'DUP_NUMBER');
      nums.add(c.number);
      if (c.pages.length > maxPages) throw mkErr(`«${t}» الفصل ${numStr(c.number)}: فيه ${c.pages.length} صفحة والحد ${maxPages}. قسّمه إلى فصلين، أو إن كان ملف PDF فيه فصول كثيرة استعمل «ملف PDF كامل» في صفحة المانجا.`, 'TOO_MANY');
    }
  }
}

FORM.quickGo = async (f, v) => {
  if (!QK || QK.running) return;
  if (v.rights === 'waiting') throw mkErr('لا يمكن رفع أعمال قبل أن يصلك الإذن.', 'RIGHTS');
  QK.lic = { rights: v.rights || 'unset', license: v.license, rights_note: v.rights_note, source: v.source };
  const genres = $$('[data-qg]', f).filter(x => x.checked).map(x => x.dataset.qg);
  if (!genres.length) throw mkErr('اختر تصنيفاً واحداً على الأقل.', 'NO_GENRE');
  if (genres.length > 6) throw mkErr('ستة تصنيفات كحد أقصى.', 'BAD_GENRE');
  qkCheck(QK.groups, (site && +site.max_pages) || 250);
  const base = { genres, age_rating: +v.age_rating || 0, work_status: v.work_status, credit: v.credit, source: v.source || '', language: 'ar' };
  await qkRun(base);
};

async function qkRun(base) {
  const mine = QK; mine.running = true; mine.stop = false;
  const form = $('#qkform'), prog = $('#qkprog'), log = $('#qklog');
  form.hidden = true; $('#qklist').hidden = true; $('#qkpick').hidden = true; prog.hidden = false; log.innerHTML = ''; $('#qkstop').disabled = false;
  let lock = null; const keepAwake = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch { } };
  const onVis = () => { if (!document.hidden) keepAwake(); };
  await keepAwake(); document.addEventListener('visibilitychange', onVis);
  const total = mine.groups.reduce((a, g) => a + g.chapters.reduce((b, c) => b + c.pages.length, 0), 0);
  let done = 0, okWorks = 0, okCh = 0, failed = 0, used = 0;
  const say = t => { const s = $('#qkstat'); if (s) s.textContent = t; };
  const bar = () => { const b = $('#qkbar'); if (b) b.style.width = Math.round(done / Math.max(1, total) * 100) + '%'; };
  const note = (cls, t, href) => { log.insertAdjacentHTML('beforeend', String(H`<div class="h ${cls}">${t}${href ? H` <a href="${href}"><u>فتح</u></a>` : ''}</div>`)); };
  try {
    for (const g of mine.groups) {
      if (mine.stop || QK !== mine) break;
      const title = g.title.trim();
      try {
        say(`${title}: تجهيز…`);
        const st = await rpc('owner_quick_start', { p: { ...base, title, chapters: g.chapters.map(c => ({ number: c.number })) } });
        used = +st.used_bytes || used;
        const cur = await rpc('manga_rights', { p_manga: st.manga_id });
        const have = (cur && cur.rights) || 'unset';
        if (!rightsDeclared(have) && (mine.lic.rights !== 'unset' || (have === 'unset' && mine.lic.source))) await saveRights(st.manga_id, mine.lic);
        const byNum = new Map(st.chapters.map(c => [+c.number, c]));
        const ready = [];
        for (const c of g.chapters) {
          if (mine.stop || QK !== mine) break;
          const sv = byNum.get(+c.number);
          if (!sv || sv.state !== 'new') { done += c.pages.length; bar(); note('changes_requested', `${title} — الفصل ${numStr(c.number)} منشور سابقاً، تُرك كما هو.`); continue; }
          try {
            const r = await qkUploadChapter(mine, sv.id, c, () => { done++; bar(); say(`${title} — الفصل ${numStr(c.number)} · ${done} / ${total} صفحة`); });
            if (mine.stop) break;
            await rpc('pub_set_pages', { p_chapter: sv.id, p_pages: r.pages });
            ready.push(sv.id);
            if (r.skipped) note('changes_requested', `${title} — الفصل ${numStr(c.number)}: تُركت ${r.skipped} صورة (تالفة أو مكررة).`);
          } catch (e) { failed++; note('rejected', `${title} — الفصل ${numStr(c.number)}: ${e.message || 'فشل'}`); }
        }
        let cover = null;
        if (!st.has_cover && ready.length) cover = await qkCover(st.manga_id, g).catch(() => null);
        if (ready.length) {
          const fin = await rpc('owner_quick_finish', { p_manga: st.manga_id, p_chapters: ready, p_cover: cover });
          okWorks++; okCh += fin.published; note('approved', `${title}: نُشر ${fin.published} فصل ✓`, '#/manga/' + st.manga_id);
        }
      } catch (e) { failed++; note('rejected', `${title}: ${e.message || 'فشل'}`); }
    }
  } finally {
    document.removeEventListener('visibilitychange', onVis);
    try { if (lock) lock.release(); } catch { }
    mine.running = false;
    if (QK === mine) {
      const stopped = mine.stop;
      say((stopped ? 'أُوقف الرفع. ' : 'اكتمل. ') + `نُشر ${okCh} فصل في ${okWorks} عمل` + (failed ? ` · تعذّر ${failed}` : '') + (used ? ` · المساحة المستعملة قبل هذه الدفعة ${qkFmtMB(used)} من 1024` : ''));
      $('#qkstop').hidden = true;
      $('#qkprog').insertAdjacentHTML('beforeend', String(H`<div class="row wrap-r" style="gap:8px;margin-top:12px"><a class="btn primary" href="#/browse">عرض الأعمال</a><button class="btn" type="button" data-act="qkAgain">${failed || stopped ? 'إعادة المحاولة' : 'رفع دفعة أخرى'}</button></div>`));
      mine.failed = failed || stopped;
    }
  }
}
ACT.qkAgain = () => {
  if (!QK || QK.running) return;
  if (!QK.failed) { render(); return; }
  // نفس الملفات ما زالت مختارة: الفصول المنشورة تُتخطّى تلقائياً
  $('#qkprog').hidden = true; $('#qkform').hidden = false; $('#qklist').hidden = false; $('#qkpick').hidden = false; $('#qkstop').hidden = false;
  const extra = $('#qkprog > .row:last-child'); if (extra) extra.remove();
};

async function qkUploadChapter(st, chapterId, c, tick) {
  const out = new Array(c.pages.length), seen = new Set(); let next = 0, skipped = 0, fatal = null;
  const worker = async () => {
    while (next < c.pages.length && !fatal && !st.stop) {
      const i = next++;
      let img;
      try { img = await processImage(await c.pages[i].get(), { maxW: 1600, quality: .84, maxBytes: 1.4e6 }); }
      catch (e) { if (e.code === 'NO_UNZIP') { fatal = e; return; } skipped++; tick(); continue; }
      try {
        const hash = await sha256(img.blob);
        if (seen.has(hash)) { skipped++; tick(); continue; }
        seen.add(hash);
        const path = `${chapterId}/${rid()}.${img.ext}`;
        await uploadRetry('pages', path, img.blob, null, 4);
        out[i] = { path, w: img.w, h: img.h, bytes: img.blob.size, hash, age: 0 };
        tick();
      } catch (e) { fatal = e; }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (fatal) throw fatal;
  const pages = out.filter(Boolean);
  if (!pages.length && !st.stop) throw mkErr('لا توجد صور صالحة في هذا الفصل.', 'EMPTY');
  return { pages, skipped };
}
async function qkCover(mangaId, g) {
  const it = g.cover || g.chapters[0].pages[0];
  const img = await processImage(await it.get(), { maxW: 600, quality: .86, cropRatio: 2 / 3, maxBytes: 4e5 });
  const path = `${mangaId}/${rid()}.${img.ext}`;
  await uploadRetry('covers', path, img.blob, null, 3);
  return path;
}
