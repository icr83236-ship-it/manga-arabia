// ======================================================================
//  ملفات PDF (5.0.3): تُقرأ داخل المتصفح وتتحول صفحاتها إلى صور عادية، ولا يُرفع الملف نفسه.
//  الصفحة الطويلة جداً (فصول مجمّعة عمودياً) تُقصّ عند الفراغات بين الرسومات.
// ======================================================================
const PDF_DIR = 'pdfjs-6.5.438/';
const PDF_TALL = 2.2, PDF_CUT = 1.5; // أطول من 2.2 (ارتفاع ÷ عرض) تُقصّ إلى قطع طولها نحو 1.5
let pdfLibP = null, pdfTail = Promise.resolve();
const isPdfFile = f => /\.pdf$/i.test(f.name || '') || f.type === 'application/pdf';
function pdfLib() {
  if (!pdfLibP) {
    const base = new URL(PDF_DIR, document.baseURI).href;
    pdfLibP = import(base + 'pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; return { m, base }; })
      .catch(() => { pdfLibP = null; throw mkErr('تعذّر تحميل قارئ PDF. تأكد من الإنترنت ثم أعد المحاولة.', 'PDF_LIB'); });
  }
  return pdfLibP;
}
// رسم واحد في كل مرة: يحفظ ذاكرة الهاتف
const pdfClose = doc => { try { if (doc) doc.loadingTask.destroy().catch(() => { }); } catch { } };
const pdfOneAtATime = fn => { const r = pdfTail.then(fn); pdfTail = r.catch(() => { }); return r; };
async function pdfOpen(file) {
  const { m, base } = await pdfLib();
  const data = new Uint8Array(await file.arrayBuffer());
  try {
    return await m.getDocument({ data, cMapUrl: base + 'cmaps/', cMapPacked: true, standardFontDataUrl: base + 'standard_fonts/', wasmUrl: base + 'wasm/', useSystemFonts: false }).promise;
  } catch (e) {
    if (e && e.name === 'PasswordException') throw mkErr(`«${file.name}» محمي بكلمة سر. أزل الحماية ثم أعد المحاولة.`, 'PDF_LOCKED');
    throw mkErr(`«${file.name}» ليس ملف PDF سليماً.`, 'BAD_PDF');
  }
}
// يرسم من الصفحة شريطاً ارتفاعه h يبدأ من y0، بعرض w
async function pdfDraw(page, w, y0, h) {
  const viewport = page.getViewport({ scale: w / page.getViewport({ scale: 1 }).width });
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  await page.render({ canvas, viewport, transform: [1, 0, 0, 1, 0, -y0], background: '#ffffff' }).promise;
  return canvas;
}
// لكل صف: 2 أبيض فارغ، 1 لون واحد (فاصل)، 0 فيه رسم
function pdfRows(canvas, out, at) {
  const w = canvas.width, h = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  for (let r = 0; r < h; r++) {
    let lo = 255, hi = 0;
    for (let x = 0, i = r * w * 4; x < w; x += 2, i += 8) { const l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10; if (l < lo) lo = l; if (l > hi) hi = l; }
    out[at + r] = hi - lo < 20 ? (lo > 235 ? 2 : 1) : 0;
  }
}
// منتصفات الأشرطة الفارغة (min=2: البيضاء فقط، min=1: أي لون واحد)
function pdfGaps(rows, min) {
  const out = [];
  for (let y = 0; y < rows.length;) {
    if (rows[y] < min) { y++; continue; }
    let z = y; while (z < rows.length && rows[z] >= min) z++;
    if (z - y >= 4) out.push((y + z) >> 1);
    y = z;
  }
  return out;
}
// قطع الصفحة [[من، إلى]] كنسب من ارتفاعها؛ القطع البيضاء تماماً تُترك
async function pdfCuts(page) {
  const v = page.getViewport({ scale: 1 }), ratio = v.height / v.width;
  if (ratio <= PDF_TALL) return [[0, 1]];
  const W = 200, H = Math.round(W * ratio), rows = new Uint8Array(H);
  for (let y = 0; y < H; y += 3000) {
    const c = await pdfDraw(page, W, y, Math.min(3000, H - y));
    pdfRows(c, rows, y); c.width = c.height = 0;
  }
  const white = pdfGaps(rows, 2), any = pdfGaps(rows, 1);
  // أقرب فراغ للطول المستهدف؛ نقبل قطعة أطول (حتى 3 أضعاف العرض) بدل قص رسمة من وسطها
  const pick = (list, a) => {
    let best = 0, score = Infinity;
    for (const g of list) {
      if (g <= a + W * .8 || g > a + W * 3 || g > H - W * .4) continue;
      const s = Math.abs(g - a - W * PDF_CUT); if (s < score) { score = s; best = g; }
    }
    return best;
  };
  const cuts = []; let a = 0;
  while (H - a > W * PDF_TALL) { const c = pick(white, a) || pick(any, a) || Math.round(a + W * PDF_CUT); cuts.push([a, c]); a = c; }
  cuts.push([a, H]);
  const full = cuts.filter(([p, q]) => rows.subarray(p, q).some(x => x !== 2));
  return (full.length ? full : cuts).map(([p, q]) => [p / H, q / H]);
}
// كل القطع التي ستصير صوراً: { p: رقم الصفحة, y0, y1, w: عرض الصورة }
async function pdfPieces(doc, onStep) {
  const pieces = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), v = page.getViewport({ scale: 1 });
    const w = Math.round(Math.min(1400, Math.max(900, v.width * 2)));
    for (const [y0, y1] of await pdfOneAtATime(() => pdfCuts(page))) pieces.push({ p: n, y0, y1, w });
    page.cleanup();
    if (onStep && onStep(n, doc.numPages) === false) break;
  }
  return pieces;
}
function pdfPieceCanvas(doc, pc, w) {
  return pdfOneAtATime(async () => {
    const page = await doc.getPage(pc.p), v = page.getViewport({ scale: 1 });
    const H = Math.round(w * v.height / v.width), y0 = Math.round(pc.y0 * H);
    return pdfDraw(page, w, y0, Math.max(1, Math.round(pc.y1 * H) - y0));
  });
}
async function pdfPieceFile(doc, pc, name) {
  const c = await pdfPieceCanvas(doc, pc, pc.w);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .93));
  c.width = c.height = 0;
  if (!blob) throw mkErr('تعذّر تحويل صفحة من ملف PDF.', 'BAD_PDF');
  return new File([blob], name, { type: 'image/jpeg' });
}
// فهرس الملف (Bookmarks): [{ piece, title }] أو null
async function pdfOutline(doc, pieces) {
  let items = await doc.getOutline().catch(() => null);
  while (items && items.length === 1 && items[0].items && items[0].items.length > 1) items = items[0].items;
  if (!items || items.length < 2) return null;
  const out = [];
  for (const it of items.slice(0, 1000)) {
    try {
      const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
      if (!Array.isArray(dest)) continue;
      const n = (dest[0] && typeof dest[0] === 'object' ? await doc.getPageIndex(dest[0]) : +dest[0]) + 1;
      let at = 0;
      if (dest[1] && dest[1].name === 'XYZ' && typeof dest[3] === 'number') { const page = await doc.getPage(n), v = page.getViewport({ scale: 1 }); at = v.convertToViewportPoint(dest[2] || 0, dest[3])[1] / v.height; }
      let k = pieces.findIndex(pc => pc.p === n && pc.y1 > at + .002);
      if (k < 0) k = pieces.findIndex(pc => pc.p >= n);
      if (k >= 0 && !out.some(o => o.piece === k)) out.push({ piece: k, title: String(it.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) });
    } catch { }
  }
  out.sort((a, b) => a.piece - b.piece);
  if (out.length < 2) return null;
  out[0].piece = 0; // الغلاف والمقدمة قبل أول عنوان تذهب مع الفصل الأول
  return out;
}

// ---------- صفحة «ملف PDF كامل» داخل المانجا ----------
let PF = null;
route('/dash/manga/:id/pdf', async ctx => {
  const mid = ctx.params.id; if (!UUID_RE.test(mid)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const md = await rpc('pub_manga_detail', { p_id: mid });
  if (!md) throw mkErr('المانجا غير موجودة.', 'NF');
  if (!ctx.live()) return;
  const next = Math.floor(Math.max(0, ...md.chapters.map(c => +c.number))) + 1;
  const mine = PF = { mid, manga: md.manga, doc: null, pieces: [], starts: new Map(), outline: null, running: false, stop: false };
  leaveGuard = () => !!PF && PF.running;
  onCleanup(() => { mine.stop = true; if (mine.seen) mine.seen.disconnect(); pdfClose(mine.doc); if (PF === mine) PF = null; });
  ctx.title('ملف PDF كامل');
  const owner = me && me.role === 'owner';
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:820px">
    <a class="muted small" href="#/dash/manga/${mid}">← ${md.manga.title}</a>
    <h1 style="margin-top:6px">ملف PDF كامل</h1>
    <p class="muted">ملف واحد فيه كل الفصول، حتى لو كانت صفحاته طويلة. يتحول إلى صور على جهازك، وتُرفع الصور فقط.</p>
    <div class="panel"><label class="btn primary" for="pff" id="pfpick" style="width:100%">${ic('upload')} اختر ملف PDF</label><input type="file" id="pff" accept="application/pdf,.pdf" class="sr"><p class="small muted" id="pfread" style="margin-top:8px"></p></div>
    <form class="panel" data-form="pfGo" id="pfform" hidden style="margin-top:14px">
      <p class="small" id="pfinfo" style="margin-bottom:10px"></p>
      <label class="row small" style="gap:8px;margin-bottom:10px"><input type="checkbox" name="auto" id="pfauto" checked> قسّمه فصولاً تلقائياً</label>
      <div id="pfsplit"></div>
      <div class="field" style="max-width:180px"><label for="pfnum">رقم أول فصل</label><input id="pfnum" name="first" type="number" step="1" min="0" value="${next}" dir="ltr" required></div>
      ${owner ? H`<label class="row small" style="gap:8px;margin-bottom:12px"><input type="checkbox" name="publish" checked> انشر الفصول فور اكتمال الرفع</label>` : ''}
      <button class="btn primary" type="submit" style="width:100%">ارفع الفصول</button>
      <p class="hint" style="margin-top:8px">اضغط على أي صورة أدناه لتبدأ منها فصلاً جديداً، أو لتدمجها مع ما قبلها.</p>
    </form>
    <div class="panel" id="qkprog" hidden style="margin-top:14px"><div class="row"><b class="grow" id="qkstat">…</b><button class="btn sm bad" type="button" data-act="pfStop" id="qkstop">إيقاف</button></div>
      <div class="bar" style="margin:10px 0"><i id="qkbar" style="width:0"></i></div><div class="small muted">اترك هذه الصفحة مفتوحة والشاشة شغّالة حتى يكتمل الرفع.</div><div id="qklog" class="hist" style="margin-top:10px"></div></div>
    <div class="pf-grid" id="pfgrid"></div>
  </div></div>`);
  $('#pff').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) pfLoad(f); });
  $('#pfauto').addEventListener('change', () => { pfPlan(); });
}, PUB);

async function pfLoad(file) {
  const mine = PF; if (!mine || mine.running) return;
  if (!isPdfFile(file)) return toast('اختر ملف PDF.', 'bad');
  const say = t => { const s = $('#pfread'); if (s && PF === mine) s.textContent = t; };
  $('#pfform').hidden = true; $('#pfgrid').innerHTML = ''; say('جارٍ فتح الملف…');
  try {
    if (mine.doc) { pdfClose(mine.doc); mine.doc = null; }
    const doc = await pdfOpen(file); if (PF !== mine) return pdfClose(doc);
    mine.doc = doc;
    const pieces = await pdfPieces(doc, (n, t) => { say(`جارٍ قراءة الصفحات ${n} من ${t}…`); return PF === mine && mine.doc === doc; });
    if (PF !== mine || mine.doc !== doc) return;
    mine.pieces = pieces; mine.name = file.name; mine.outline = await pdfOutline(doc, pieces);
    say('');
    $('#pfinfo').innerHTML = String(H`<bdi>${file.name}</bdi><br>عدد صفحات الملف: ${numStr(doc.numPages)} · عدد الصور: ${numStr(pieces.length)}`);
    $('#pfform').hidden = false;
    pfGrid(); pfPlan();
  } catch (e) { say(''); toast(e.message || 'تعذّر فتح الملف.', 'bad'); }
}
const pfAuto = () => { const a = $('#pfauto'); return a ? a.checked : true; };
// يقترح بدايات الفصول: من فهرس الملف، وإلا كل عدد من الصور
function pfPlan(every) {
  const mine = PF; if (!mine || !mine.pieces.length) return;
  const box = $('#pfsplit'), auto = pfAuto(), max = (site && +site.max_pages) || 250;
  if (!every) every = Math.min(max, mine.every || 30);
  mine.every = every;
  if (!auto) { mine.starts = new Map([[0, '']]); for (let k = max; k < mine.pieces.length; k += max) mine.starts.set(k, ''); box.innerHTML = String(H`<p class="small muted" style="margin-bottom:10px">سيُرفع كله فصلاً واحداً${mine.pieces.length > max ? ` (مقسّماً كل ${max} صورة لأن هذا حد الفصل)` : ''}.</p>`); }
  else if (mine.outline) { mine.starts = new Map(mine.outline.map(o => [o.piece, o.title])); box.innerHTML = String(H`<p class="small" style="margin-bottom:10px;color:var(--ok)">وجدنا فهرساً داخل الملف. عدد الفصول: ${numStr(mine.outline.length)}</p>`); }
  else {
    mine.starts = new Map(); for (let k = 0; k < mine.pieces.length; k += every) mine.starts.set(k, '');
    if (!$('#pfevery')) {
      box.innerHTML = String(H`<div class="field" style="max-width:220px"><label for="pfevery">كل كم صورة فصل؟</label><input id="pfevery" type="number" min="1" max="${max}" value="${every}" dir="ltr"></div>`);
      $('#pfevery').addEventListener('input', e => { const n = Math.round(+e.target.value); if (n >= 1) pfPlan(Math.min(max, n)); });
    }
  }
  pfMarks();
}
function pfChapters() {
  const s = [...PF.starts.keys()].sort((a, b) => a - b), first = +($('#pfnum') || {}).value || 0;
  return s.map((from, i) => ({ number: first + i, title: PF.starts.get(from) || '', from, to: i + 1 < s.length ? s[i + 1] : PF.pieces.length }));
}
function pfGrid() {
  const mine = PF, g = $('#pfgrid');
  g.innerHTML = mine.pieces.map((p, i) => `<button type="button" class="pf-th" data-act="pfMark" data-i="${i}" aria-label="صورة ${i + 1}"><span class="n">${i + 1}</span></button>`).join('');
  if (mine.seen) mine.seen.disconnect();
  // المصغّرات تُرسم عندما تقترب من الشاشة فقط
  mine.seen = new IntersectionObserver(list => list.forEach(async en => {
    if (!en.isIntersecting) return;
    const el = en.target; mine.seen.unobserve(el);
    try { const c = await pdfPieceCanvas(mine.doc, mine.pieces[+el.dataset.i], 120); if (PF === mine) el.prepend(c); } catch { }
  }), { rootMargin: '300px' });
  $$('.pf-th', g).forEach(el => mine.seen.observe(el));
}
function pfMarks() {
  if (!PF) return;
  const chs = pfChapters();
  $$('.pf-th').forEach(el => { const b = el.querySelector('.ch'); if (b) b.remove(); el.classList.remove('start'); });
  chs.forEach(c => { const el = $(`.pf-th[data-i="${c.from}"]`); if (!el) return; el.classList.add('start'); el.insertAdjacentHTML('beforeend', String(H`<span class="ch">فصل ${numStr(c.number)}</span>`)); });
}
ACT.pfMark = el => {
  if (!PF || PF.running) return; const i = +el.dataset.i; if (i === 0) return;
  if (PF.starts.has(i)) PF.starts.delete(i); else PF.starts.set(i, '');
  pfMarks();
};
ACT.pfStop = () => { if (PF) { PF.stop = true; const b = $('#qkstop'); if (b) b.disabled = true; } };
document.addEventListener('input', e => { if (PF && e.target && e.target.id === 'pfnum') pfMarks(); });

FORM.pfGo = async (f, v) => {
  const mine = PF; if (!mine || mine.running || !mine.doc) return;
  const first = +v.first; if (!(first >= 0 && first <= 99000)) throw mkErr('رقم أول فصل غير صالح.', 'BAD_NUMBER');
  const max = (site && +site.max_pages) || 250, chs = pfChapters();
  const big = chs.find(c => c.to - c.from > max);
  if (big) throw mkErr(`الفصل ${numStr(big.number)} فيه ${big.to - big.from} صورة، والحد ${max}. اضغط على صورة في وسطه لتقسيمه.`, 'TOO_MANY');
  if (mine.manga.rights === 'waiting') throw mkErr('هذا العمل محدد «بانتظار الإذن»، فلا تُرفع صفحاته.', 'NO_LICENSE');
  if (!await confirmDlg(`سيُرفع ${numStr(chs.length)} فصل (${numStr(mine.pieces.length)} صورة). متابعة؟`, { ok: 'ارفع', title: 'تأكيد' })) return;
  await pfRun(chs, !!v.publish);
};
async function pfRun(chs, publish) {
  const mine = PF; mine.running = true; mine.stop = false;
  $('#pfform').hidden = true; $('#pfgrid').hidden = true; $('#pfpick').hidden = true; $('#qkprog').hidden = false; $('#qklog').innerHTML = ''; $('#qkstop').hidden = false; $('#qkstop').disabled = false;
  let lock = null; const keepAwake = async () => { try { lock = await navigator.wakeLock.request('screen'); } catch { } };
  const onVis = () => { if (!document.hidden) keepAwake(); };
  await keepAwake(); document.addEventListener('visibilitychange', onVis);
  const total = mine.pieces.length, done = [], doc = mine.doc; let n = 0, failed = 0;
  const say = t => { const s = $('#qkstat'); if (s) s.textContent = t; };
  const bar = () => { const b = $('#qkbar'); if (b) b.style.width = Math.round(n / Math.max(1, total) * 100) + '%'; };
  const note = (cls, t) => { const l = $('#qklog'); if (l) l.insertAdjacentHTML('beforeend', String(H`<div class="h ${cls}">${t}</div>`)); };
  try {
    say('تجهيز الفصول…');
    const rows = [];
    for (let i = 0; i < chs.length; i += 200) rows.push(...await rpc('pub_add_chapters', { p_manga: mine.mid, p_chapters: chs.slice(i, i + 200).map(c => ({ number: c.number, title: c.title })) }));
    const byNum = new Map(rows.map(r => [+r.number, r]));
    for (const c of chs) {
      if (mine.stop || PF !== mine) break;
      const row = byNum.get(+c.number), pcs = mine.pieces.slice(c.from, c.to);
      if (!row || row.state !== 'new') { n += pcs.length; bar(); note('changes_requested', `الفصل ${numStr(c.number)} موجود سابقاً، تُرك كما هو.`); continue; }
      try {
        const pages = pcs.map((pc, i) => ({ get: () => pdfPieceFile(doc, pc, `${c.number}-${i + 1}.jpg`) }));
        const r = await qkUploadChapter(mine, row.id, { pages }, () => { n++; bar(); say(`الفصل ${numStr(c.number)} · ${n} من ${total} صورة`); });
        if (mine.stop) break;
        await rpc('pub_set_pages', { p_chapter: row.id, p_pages: r.pages });
        done.push(row.id); note('approved', `الفصل ${numStr(c.number)}: ${numStr(r.pages.length)} صورة ✓`);
      } catch (e) { failed++; note('rejected', `الفصل ${numStr(c.number)}: ${e.message || 'فشل'}`); if (e && (e.code === 'NO_LICENSE' || e.code === 'PDF_LIB')) break; }
    }
    if (publish && done.length && !mine.stop && PF === mine) {
      say('جارٍ النشر…');
      try {
        let cover = null;
        if (!mine.manga.cover) cover = await qkCover(mine.mid, { chapters: [{ pages: [{ get: () => pdfPieceFile(doc, mine.pieces[0], 'cover.jpg') }] }] }).catch(() => null);
        const fin = await rpc('owner_quick_finish', { p_manga: mine.mid, p_chapters: done, p_cover: cover });
        note('approved', `نُشر ${numStr(fin.published)} فصل ✓`); done.length = 0;
      } catch (e) { note('rejected', 'تعذّر النشر: ' + (e.message || '') + ' — انشرها من صفحة المانجا.'); }
    }
  } catch (e) { failed++; note('rejected', e.message || 'فشل'); }
  finally {
    document.removeEventListener('visibilitychange', onVis);
    try { if (lock) lock.release(); } catch { }
    mine.running = false;
    if (PF === mine) {
      say((mine.stop ? 'أُوقف الرفع.' : failed ? 'انتهى مع أخطاء.' : 'اكتمل ✓') + (failed ? ` تعذّر ${numStr(failed)}.` : ''));
      $('#qkstop').hidden = true;
      // فصول بقيت مسودات: الناشر يرسلها للمراجعة
      mine.drafts = done;
      $('#qkprog').insertAdjacentHTML('beforeend', String(H`<div class="row wrap-r" style="gap:8px;margin-top:12px">${done.length && mine.manga.status === 'approved' ? H`<button class="btn primary" type="button" data-act="pfSubmit">أرسل الفصول للمراجعة</button>` : ''}<a class="btn ${done.length && mine.manga.status === 'approved' ? '' : 'primary'}" href="#/dash/manga/${mine.mid}">صفحة المانجا</a></div>`));
    }
  }
}
ACT.pfSubmit = async el => {
  const mine = PF; if (!mine || !mine.drafts) return;
  let ok = 0;
  while (mine.drafts.length) {
    const r = await rpc('pub_submit_chapter', { p_id: mine.drafts[0] }); mine.drafts.shift(); ok++; aiAfterSubmit(r);
  }
  el.remove(); toast(`أُرسل ${numStr(ok)} فصل للمراجعة`, 'ok');
};
