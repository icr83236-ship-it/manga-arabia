// ======================================================================
//  القارئ: عمودي أو صفحة بصفحة، من اليمين لليسار، روابط موقّعة، حفظ المكان
// ======================================================================
let R = null; // حالة القارئ الحالية
const anonProg = { get(id) { const m = store.json('mw_prog', {}); return m[id]; }, set(id, p) { const m = store.json('mw_prog', {}); m[id] = p; const k = Object.keys(m); if (k.length > 200) delete m[k[0]]; store.set('mw_prog', JSON.stringify(m)); } };

route('/read/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  let d, off = false;
  try { d = await takeFresh('get_chapter', { p_id: ctx.params.id }, 120000); }
  catch (e) { if (e.code !== 'NETWORK') throw e; d = await offData(ctx.params.id); if (!d) throw e; off = true; } // بلا إنترنت: الفصل المحفوظ على التلفون
  if (!d) { ctx.title('غير متاح'); return ctx.show(H`<div class="page"><div class="wrap">${empty('هذا الفصل غير متاح', 'قد يكون غير منشور أو أُزيل.', H`<a class="btn primary" href="#/">الرئيسية</a>`)}</div></div>`); }
  if (d.locked && d.pro) { ctx.title('مانجا Pro'); return ctx.show(proLock(d)); }
  if (d.locked) { ctx.title('محتوى مقيّد'); return ctx.show(lockScreen(d.need)); }
  const ch = d.chapter, n = d.pages.length;
  if (!n) { ctx.title('بدون صفحات'); return ctx.show(H`<div class="page"><div class="wrap">${empty('هذا الفصل بلا صفحات', '', H`<a class="btn primary" href="#/manga/${d.manga.id}">العودة للمانجا</a>`)}</div></div>`); }
  let urls = {};
  d.pages.forEach(p => { if (p.url && isExtUrl(p.url)) urls[p.path] = p.url; }); // صفحات المانجا المضافة بالروابط (خادم خارجي): لا تحتاج توقيعاً
  if (off) d.pages.forEach(p => { if (!p.locked) urls[p.path] = offPageUrl(p); });
  else try { Object.assign(urls, await signUrls('pages', d.pages.filter(p => !p.locked && !urls[p.path]).map(p => p.path))); } catch (e) { if (e.code !== 'NETWORK' || !offFind(ch.id)) throw e; d.pages.forEach(p => { if (!p.locked && !urls[p.path]) urls[p.path] = offPageUrl(p); }); }
  if (!ctx.live()) return;
  let start = 0;
  if (ctx.q.p) start = Math.min(n - 1, Math.max(0, (+ctx.q.p || 1) - 1));
  else { const sp = d.progress ? d.progress.page : (me ? null : anonProg.get(ch.id)); if (sp != null && sp > 0 && sp < n - 1) start = sp; }
  R = { d, id: ch.id, mid: d.manga.id, pages: d.pages, n, urls, cur: start, prefs: { mode: 'v', fit: 'w', gap: true, ...store.json('mw_read', {}) }, preview: d.preview, off: [], last: -1, done: false, dirty: false, tok: ctx.tok, ctx };
  window.__R = R;
  ctx.title(d.manga.title + ' — فصل ' + numStr(ch.number));
  paintReader(true);
  if (!d.preview && !off) rpc('track_view', { p_chapter: ch.id }).catch(() => { });
  onCleanup(() => { flushProgress(true); R.off.forEach(f => f()); R.off = []; document.body.classList.remove('reading'); R = null; });
});

function paintReader(first) {
  if (!R) return; R.off.forEach(f => f()); R.off = [];
  const { d, n, prefs } = R; const m = d.manga, ch = d.chapter;
  const sib = d.siblings || []; const idx = sib.findIndex(s => s.id === ch.id); R.prev = sib[idx - 1]; R.next = sib[idx + 1];
  const paged = prefs.mode === 'p';
  const pgs = R.pages.map((p, i) => p.locked
    ? H`<div class="pg lk" data-i="${i}">${lockTile(p, i)}</div>`
    : H`<div class="pg" data-i="${i}" style="${(+p.w && +p.h) ? 'aspect-ratio:' + (+p.w) + '/' + (+p.h) + ';' : 'min-height:420px;'}${prefs.fit === 'o' && +p.w ? 'max-width:' + (+p.w) + 'px' : ''}"><img alt="صفحة ${i + 1}" decoding="async" draggable="false">${wmLayer(isExtUrl(p.url))}</div>`);
  const html = H`
    <div class="rd-bar" id="rdbar"><a class="icon-btn" href="#/manga/${m.id}" aria-label="العودة لصفحة المانجا">${ic('chevR')}</a>
      <div class="ttl"><b>${m.title}</b><span class="small" style="opacity:.75">فصل ${numStr(ch.number)}${ch.title && ch.title !== 'الفصل ' + numStr(ch.number) ? ' — ' + ch.title : ''}${R.preview ? ' · معاينة (' + (STATUS_AR[ch.status] || '') + ')' : ''}</span></div>
      <select id="rdsel" aria-label="اختيار الفصل">${[...sib].reverse().map(s => H`<option value="${s.id}" ${s.id === ch.id ? 'selected' : ''}>فصل ${numStr(s.number)}</option>`)}</select>
      ${R.preview || !offSupported() ? '' : H`<button class="icon-btn" id="rdsave" data-act="rdSave" aria-label="حفظ الفصل للقراءة بلا إنترنت">${ic(offFind(ch.id) ? 'check' : 'download')}</button>`}
      <button class="icon-btn" data-act="rdSettings" aria-label="إعدادات القراءة">${ic('gear')}</button></div>
    ${paged ? H`<div class="rd-p" id="rdp"><div class="rdw" id="rdw"><img id="rdimg" alt="" draggable="false"></div><div class="lkp" id="rdlk" hidden></div><div class="fail" id="rdfail" hidden></div></div>` : H`<div class="rd-v ${prefs.fit === 'w' ? 'fit-w' : 'fit-o'} ${prefs.gap ? 'gap' : ''}" id="rdv">${pgs}</div>`}
    <div class="rd-end" id="rdend" ${paged ? 'hidden' : ''}><h2>${R.next ? 'انتهى الفصل ' + numStr(ch.number) : 'وصلت لآخر فصل منشور'}</h2><p class="muted">${R.next ? '' : 'سنُعلمك عند صدور فصل جديد إن أضفت المانجا لمكتبتك.'}</p>
      <div class="acts">${R.next ? H`<a class="btn primary" href="#/read/${R.next.id}">الفصل التالي ←</a>` : ''}<a class="btn" href="#/manga/${m.id}">صفحة المانجا</a>${R.prev ? H`<a class="btn ghost" href="#/read/${R.prev.id}">الفصل السابق</a>` : ''}</div>
      ${R.preview ? '' : H`<button class="btn ghost sm" data-act="reportTarget" data-type="chapter" data-id="${ch.id}" data-label="${m.title} — فصل ${numStr(ch.number)}">${ic('flag')} إبلاغ عن مشكلة في هذا الفصل</button>`}</div>
    ${R.preview ? '' : H`<div class="rd-cm" id="rdcm" ${paged ? 'hidden' : ''}><h3 style="margin-bottom:8px">تعليقات الفصل</h3><div id="cm-box" data-cbox></div></div>`}
    <div class="rd-foot" id="rdfoot"><button class="btn sm" data-act="rdPrevCh" ${R.prev ? '' : 'disabled'}>السابق</button><input type="range" id="rdrange" min="1" max="${n}" value="${R.cur + 1}" aria-label="رقم الصفحة"><span id="rdcnt" class="small" dir="ltr" style="min-width:58px;text-align:center"></span><button class="btn sm" data-act="rdNextCh" ${R.next ? '' : 'disabled'}>التالي</button></div>`;
  $('#view').innerHTML = html; document.body.classList.add('reading'); if (first) window.scrollTo(0, 0);
  const cmb = $('#cm-box'); if (cmb) { cmb._cm = { manga: m.id, chapter: ch.id, page: 1, sort: 'new' }; if (!paged) { const io = new IntersectionObserver(es => { if (es[0].isIntersecting) { io.disconnect(); commentsLoad(cmb); } }, { rootMargin: '600px' }); io.observe(cmb); R.off.push(() => io.disconnect()); } }
  $('#rdsel').addEventListener('change', e => go('#/read/' + e.target.value));
  const bar = $('#rdbar'), foot = $('#rdfoot');
  const showBars = on => { bar.classList.toggle('off', !on); foot.classList.toggle('off', !on); };
  R.showBars = showBars; R.barsOn = true;
  const range = $('#rdrange');
  range.addEventListener('input', () => gotoPage(+range.value - 1, true));
  const kd = e => {
    if (modalEl || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''))) return;
    if (e.key === 'Escape') return go('#/manga/' + m.id);
    if (R.prefs.mode === 'p') { if (e.key === 'ArrowLeft' || e.key === ' ' || e.key === 'PageDown') { e.preventDefault(); stepPage(1); } else if (e.key === 'ArrowRight' || e.key === 'PageUp') { e.preventDefault(); stepPage(-1); } }
  };
  document.addEventListener('keydown', kd); R.off.push(() => document.removeEventListener('keydown', kd));
  if (paged) initPaged(); else initVertical();
  updateCount();
}
const rdUrl = i => R.urls[R.pages[i].path];
// صفحة مقيّدة بفئة عمرية: لا رابط ولا صورة، فقط بطاقة توضّح السبب
function lockTile(p, i) { const n = +p.need === 2 ? 18 : 16; return H`<div class="lk-in">${ic('lock')}<b>الصفحة ${i + 1} مخصّصة لعمر ${n}+</b><span>${me ? ((me.age_band && me.age_band !== 'unknown') ? 'فئتك العمرية الحالية لا تسمح بعرضها.' : 'لم تُحدَّد فئتك العمرية بعد.') : 'سجّل الدخول وحدّد فئتك العمرية لعرضها.'}</span></div>`; }
// تجهيز الفصل (بياناته وأول صورتين) قبل أن يُفتح
function prefetchChapter(id) {
  const e = memo.get(memoKey('get_chapter', { p_id: id })); if (e && (e.p || (e.json !== null && Date.now() - e.at < 60000))) return;
  fetchMemo('get_chapter', { p_id: id }).then(async j => {
    const d = JSON.parse(j); if (!d || d.locked || (navigator.connection && navigator.connection.saveData)) return;
    const first = (d.pages || []).slice(0, 2).filter(p => !p.locked), ext = first.filter(p => p.url && isExtUrl(p.url));
    const own = await signUrls('pages', first.filter(p => !ext.includes(p)).map(p => p.path));
    [...ext.map(p => p.url), ...Object.values(own)].forEach(src => { const im = new Image(); if (isExtUrl(src)) im.referrerPolicy = 'no-referrer'; im.src = src; });
  }).catch(() => { });
}
function updateCount() { if (R && R.next && !R.preNext && R.cur >= R.n - 3) { R.preNext = true; prefetchChapter(R.next.id); } const c = $('#rdcnt'); if (c && R) { c.textContent = (R.cur >= R.n ? R.n : R.cur + 1) + ' / ' + R.n; const r = $('#rdrange'); if (r) r.value = Math.min(R.cur + 1, R.n); } }
function setImg(img, i, box) {
  if (!img || (R.pages[i] && R.pages[i].locked)) return;
  const url = rdUrl(i); if (!url) return failImg(img, i, box);
  img.onload = () => { const f = box && $('.fail', box); if (f) f.remove(); };
  img.onerror = () => failImg(img, i, box);
  if (isExtUrl(url)) img.referrerPolicy = 'no-referrer'; // لا نكشف رابط الموقع للخادم الخارجي
  if (img.getAttribute('src') !== url) img.src = url;
}
function failImg(img, i, box) {
  if (!box || $('.fail', box)) return; const f = document.createElement('div'); f.className = 'fail';
  f.innerHTML = '<div>تعذّر تحميل الصفحة ' + (i + 1) + '</div><button class="btn sm" data-act="rdRetry" data-i="' + i + '">إعادة المحاولة</button>'; box.appendChild(f);
}
ACT.rdRetry = async el => {
  const i = +el.dataset.i;
  if (!(R.pages[i].url && isExtUrl(R.pages[i].url))) { dropSigned('pages', R.pages[i].path); const u = await signUrls('pages', [R.pages[i].path]); Object.assign(R.urls, u); }
  const box = el.closest('.pg') || $('#rdp'); const img = $('img', box); const f = $('.fail', box); if (f) f.remove(); img.removeAttribute('src'); setImg(img, i, box);
};

function initVertical() {
  const pages = $$('#rdv .pg');
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { const el = e.target; const i = +el.dataset.i; setImg($('img', el), i, el); io.unobserve(el); } }), { rootMargin: '2200px 0px' });
  pages.forEach(p => io.observe(p)); R.off.push(() => io.disconnect());
  // استئناف المكان
  if (R.cur > 0) { requestAnimationFrame(() => { const t = pages[R.cur]; if (t) { setImg($('img', t), R.cur, t); t.scrollIntoView({ block: 'start' }); } }); }
  let lastY = window.scrollY, tick = false;
  const onScroll = () => {
    if (tick) return; tick = true;
    requestAnimationFrame(() => {
      tick = false; const y = window.scrollY; const dy = y - lastY;
      if (Math.abs(dy) > 10) { R.showBars(dy < 0 || y < 80); lastY = y; }
      const mid = innerHeight * 0.4; let i = Math.min(R.cur, R.n - 1);
      const rc = k => pages[k].getBoundingClientRect();
      while (i > 0 && rc(i).top > mid) i--;
      while (i < R.n - 1 && rc(i).bottom < mid) i++;
      const endTop = $('#rdend').getBoundingClientRect().top; const atEnd = endTop < innerHeight * 0.9;
      const cur = atEnd ? R.n - 1 : i;
      if (cur !== R.cur) { R.cur = cur; updateCount(); R.dirty = true; scheduleSave(); }
      if (atEnd && !R.done) { R.done = true; R.dirty = true; scheduleSave(); }
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true }); R.off.push(() => window.removeEventListener('scroll', onScroll));
  $('#rdv').addEventListener('click', e => { if (e.target.closest('button,a')) return; R.barsOn = !R.barsOn; R.showBars(R.barsOn); });
}
function initPaged() {
  const box = $('#rdp'), img = $('#rdimg'), end = $('#rdend'), cm = $('#rdcm');
  box.classList.toggle('fit-w', R.prefs.fit === 'w');
  const show = () => {
    const atEnd = R.cur >= R.n;
    box.hidden = atEnd; end.hidden = !atEnd; if (cm) { cm.hidden = !atEnd; if (atEnd) { const b = $('#cm-box'); if (b && !b.dataset.loaded) { b.dataset.loaded = 1; commentsLoad(b); } } }
    if (!atEnd) {
      const f = $('.fail', box); if (f) f.remove();
      const pg = R.pages[R.cur], lk = !!pg.locked, wrap = $('#rdw'), lkEl = $('#rdlk');
      img.hidden = lk; lkEl.hidden = !lk; $$('.wm', wrap).forEach(w => w.remove());
      if (lk) { img.removeAttribute('src'); lkEl.innerHTML = lockTile(pg, R.cur).s; }
      else { wrap.insertAdjacentHTML('beforeend', String(wmLayer(isExtUrl(pg.url)))); setImg(img, R.cur, box); }
      for (const k of [R.cur + 1, R.cur + 2]) if (k < R.n && !R.pages[k].locked) { const u = rdUrl(k); if (u) { const pi = new Image(); if (isExtUrl(u)) pi.referrerPolicy = 'no-referrer'; pi.src = u; } }
      box.scrollTop = 0;
    }
    window.scrollTo(0, 0); updateCount();
    if (R.cur >= R.n - 1) R.done = true; R.dirty = true; scheduleSave();
  };
  R.showPage = show; show();
  box.addEventListener('click', e => {
    if (e.target.closest('button')) return; const x = e.clientX / innerWidth;
    if (x < 0.3) stepPage(1); else if (x > 0.7) stepPage(-1); else { R.barsOn = !R.barsOn; R.showBars(R.barsOn); }
  });
  let sx = null, sy = null;
  box.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  box.addEventListener('touchend', e => { if (sx == null) return; const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null; if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { e.preventDefault(); stepPage(dx > 0 ? 1 : -1); } });
}
function stepPage(dir) { gotoPage(R.cur + dir, true); }
function gotoPage(i, fromUi) {
  if (!R) return; i = Math.max(0, i);
  if (R.prefs.mode === 'p') {
    if (i > R.n) i = R.n; if (i === R.cur && fromUi) return;
    R.cur = i; R.showPage();
  } else {
    i = Math.min(i, R.n - 1); const t = $$('#rdv .pg')[i]; if (t) { setImg($('img', t), i, t); t.scrollIntoView({ block: 'start' }); R.cur = i; updateCount(); }
  }
}
let saveT = null;
function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(() => flushProgress(false), 1500); }
function flushProgress(leaving) {
  clearTimeout(saveT); if (!R || !R.dirty || R.preview) return;
  const page = Math.min(R.cur, R.n - 1);
  if (!me) { anonProg.set(R.id, page); R.dirty = false; return; }
  R.dirty = false;
  const args = { p_manga: R.mid, p_chapter: R.id, p_page: page, p_done: !!R.done };
  rpc('progress_save', args).catch(() => { if (R) R.dirty = true; });
}
ACT.rdSave = async el => {
  if (!R || R.saving) return; const d = R.d, id = R.id;
  if (offFind(id)) { if (await confirmDlg('هذا الفصل محفوظ على التلفون. تريد تحذفه؟', { ok: 'حذف', title: 'محفوظ' })) { await offRemove(id); el.innerHTML = String(ic('download')); toast('حُذف من التلفون', 'ok'); } return; }
  if (navigator.onLine === false) throw mkErr('تحتاج إنترنت لتنزيل الفصل.', 'OFF');
  R.saving = true; const urls = R.urls;
  try {
    const mg = await rpc('get_manga', { p_id: d.manga.id }).catch(() => null);
    if (mg && mg.manga && mg.manga.pro) throw mkErr('فصول Pro تنقرأ بالإنترنت فقط.', 'OFF');
    toast('دا ينزّل الفصل…', 'ok');
    await offSave(d, urls, (n, total) => { el.innerHTML = '<small dir="ltr">' + n + '/' + total + '</small>'; });
    el.innerHTML = String(ic('check')); toast('انحفظ الفصل. تقدر تقراه بلا إنترنت.', 'ok');
  } catch (e) { el.innerHTML = String(ic('download')); throw e; } finally { if (R) R.saving = false; }
};
ACT.rdPrevCh = () => { if (R && R.prev) go('#/read/' + R.prev.id); };
ACT.rdNextCh = () => { if (R && R.next) go('#/read/' + R.next.id); };
ACT.rdSettings = async () => {
  const p = R.prefs;
  const r = await modal('إعدادات القراءة', H`<div class="field"><div class="lbl">طريقة القراءة</div>
    <label class="check"><input type="radio" name="mode" value="v" ${p.mode === 'v' ? 'checked' : ''}> تمرير عمودي (مناسب للهاتف)</label>
    <label class="check"><input type="radio" name="mode" value="p" ${p.mode === 'p' ? 'checked' : ''}> صفحة بصفحة (من اليمين لليسار)</label></div>
    <div class="field"><div class="lbl">حجم الصفحة</div>
    <label class="check"><input type="radio" name="fit" value="w" ${p.fit === 'w' ? 'checked' : ''}> ملء عرض الشاشة</label>
    <label class="check"><input type="radio" name="fit" value="o" ${p.fit === 'o' ? 'checked' : ''}> الحجم الأصلي</label></div>
    <label class="check"><input type="checkbox" name="gap" ${p.gap ? 'checked' : ''}> مسافة صغيرة بين الصفحات</label>
    <p class="hint" style="margin-top:10px">في وضع «صفحة بصفحة»: اضغط الجهة اليسرى أو اسحب بإصبعك لليمين للصفحة التالية.</p>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'حفظ', cls: 'primary', collect: bg => ({ mode: $('input[name=mode]:checked', bg).value, fit: $('input[name=fit]:checked', bg).value, gap: $('input[name=gap]', bg).checked }) }]);
  if (!r) return;
  R.prefs = r; store.set('mw_read', JSON.stringify(r));
  const keep = R.cur; flushProgress(false); paintReader(false); gotoPage(keep, false);
};
