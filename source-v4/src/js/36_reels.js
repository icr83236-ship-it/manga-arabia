// ======================================================================
//  ريلز (4.1): قصص مصوّرة من 4 إلى 5 صفحات ينشرها الأعضاء بأنفسهم.
//  تُقلَّب بالسحب يميناً ويساراً (على طريقة المانجا: السحب لليمين = التالي).
//  لا ذكاء اصطناعي هنا: الإشراف بالإبلاغ ثم إخفاء المراجعين.
// ======================================================================
const reelsEnabled = () => !(site && site.reels_enabled === false);
const newUuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const reelUrl = p => publicUrl('reels', p);
const reelCard = r => H`<a class="rcard" href="#/reel/${r.id}"><div class="rthumb">${r.thumb ? H`<img src="${reelUrl(r.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}<span class="rpg">${r.pages} صفحات</span>${r.status === 'hidden' ? H`<span class="rhid">مخفي</span>` : ''}</div>
  <div class="rmeta"><b class="rt">${r.title}</b><div class="row rby">${avatar(r.author)}<span class="grow rn">${r.author.name}</span><span class="rlk">${ic('heart')} ${r.likes}</span></div></div></a>`;

// ---------- القائمة ----------
route('/reels', async ctx => {
  const mine = ctx.q.mine === '1', sort = ctx.q.sort === 'popular' ? 'popular' : 'new', page = Math.max(1, +ctx.q.page || 1);
  if (mine && !me) return go('#/login?next=' + encodeURIComponent(location.hash));
  ctx.title(mine ? 'ريلاتي' : 'ريلز');
  const d = await rpc('reel_list', { p_sort: sort, p_page: page, p_mine: mine });
  const tab = (href, t, on) => H`<a class="chip ${on ? 'on' : ''}" href="${href}">${t}</a>`;
  ctx.show(H`<div class="page"><div class="wrap"><div class="dash-top"><h1>${mine ? 'ريلاتي' : 'ريلز'}</h1>${d.can_post ? H`<a class="btn primary" href="#/reels/new">${ic('plus')} ريل جديد</a>` : ''}</div>
    <p class="muted small" style="margin:6px 0 14px">قصص مصوّرة قصيرة من 4 إلى 5 صفحات. افتح أي ريل واسحب يميناً ويساراً للتقليب.</p>
    <div class="row wrap-r" style="gap:8px;margin-bottom:14px">${tab('#/reels', 'الأحدث', !mine && sort === 'new')}${tab('#/reels?sort=popular', 'الأكثر إعجاباً', !mine && sort === 'popular')}${me ? tab('#/reels?mine=1', 'ريلاتي', mine) : ''}</div>
    ${d.enabled === false ? empty('الريلز متوقفة حالياً', 'أوقفتها إدارة الموقع مؤقتاً.')
      : d.items.length ? H`<div class="rgrid">${d.items.map(reelCard)}</div>${pager(page, d.total, 24, 'reelPage')}`
        : empty(mine ? 'لم تنشر أي ريل بعد' : 'لا توجد ريلز بعد', mine || d.can_post ? 'انشر أول ريل لك من 4 إلى 5 صور.' : 'سيظهر هنا ما ينشره الأعضاء.', d.can_post ? H`<a class="btn primary" href="#/reels/new">انشر ريلاً</a>` : '')}
  </div></div>`);
});
ACT.reelPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/reels' + qs(q)); };

async function loadHomeReels(ctx) {
  const box = $('#home-reels'); if (!box || !reelsEnabled()) return;
  try {
    const d = await rpc('reel_list', { p_sort: 'new', p_page: 1 });
    if (!ctx.live() || d.enabled === false || !d.items.length) return;
    box.innerHTML = String(H`<div class="sechead"><h2>ريلز</h2><a href="#/reels">عرض الكل</a></div><div class="rail rrail">${d.items.slice(0, 10).map(reelCard)}</div>`);
  } catch { }
}
async function loadProfileReels(ctx, uid) {
  const box = $('#u-reels'); if (!box || !reelsEnabled()) return;
  try {
    const d = await rpc('reel_list', { p_sort: 'new', p_author: uid, p_page: 1 });
    if (!ctx.live() || d.enabled === false || !d.items.length) return;
    box.innerHTML = String(H`<div class="sechead"><h2>ريلز (${d.total})</h2></div><div class="rail rrail">${d.items.slice(0, 12).map(reelCard)}</div>`);
  } catch { }
}

// ---------- نشر ريل جديد ----------
let RN = null; // حالة شاشة النشر
route('/reels/new', async ctx => {
  ctx.title('ريل جديد');
  if (!reelsEnabled()) return ctx.show(H`<div class="page"><div class="wrap">${empty('الريلز متوقفة حالياً', 'أوقفتها إدارة الموقع مؤقتاً.', H`<a class="btn" href="#/">الرئيسية</a>`)}</div></div>`);
  if (!me.can_post_reels) return ctx.show(H`<div class="page"><div class="wrap">${empty('النشر غير متاح لك الآن', 'النشر في الريلز مقتصر حالياً على الناشرين.', me.role === 'user' ? H`<a class="btn primary" href="#/become-publisher">كيف أصبح ناشراً؟</a>` : H`<a class="btn" href="#/reels">رجوع</a>`)}</div></div>`);
  RN = { pages: [], work: 0, publishing: false };
  leaveGuard = () => RN && !RN.publishing && RN.pages.length > 0;
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:760px"><a class="muted small" href="#/reels">← الريلز</a><h1 style="margin-top:6px">ريل جديد</h1>
    <form class="panel" data-form="reelPub" autocomplete="off" style="margin-top:12px">
      <div class="field"><label for="rt1">العنوان</label><input id="rt1" name="title" maxlength="80" required placeholder="عنوان قصير للريل"></div>
      <div class="field"><label for="rc1">وصف (اختياري)</label><textarea id="rc1" name="caption" maxlength="300" rows="2" placeholder="سطر أو سطران عن الريل"></textarea></div>
      <div class="lbl" style="margin:6px 0">صفحات الريل <span class="muted small" id="rcount"></span></div>
      <label class="drop" id="rdrop" for="rpf" style="display:block">اضغط لاختيار الصور أو اسحبها هنا<br><span class="hint">من 4 إلى 5 صور. الصفحة الأولى هي الغلاف. يمكنك تغيير الترتيب بالأسهم.</span></label>
      <input type="file" id="rpf" accept="image/*" multiple style="display:none" data-file="reelpages">
      <div class="pgs" id="rpgs"></div>
      <div id="rprog" hidden style="margin:10px 0"><div class="row"><div class="bar"><i style="width:0"></i></div><span class="muted small" id="rprogt"></span></div></div>
      <div class="row wrap-r" style="margin-top:12px"><button type="button" class="btn" data-act="reelPreview" id="rprev" disabled>${ic('play')} معاينة</button><button class="btn primary" type="submit" id="rsub" disabled>نشر الريل</button></div>
      <p class="hint" style="margin-top:10px">تُصغَّر الصور تلقائياً. بالنشر تؤكد أن المحتوى لك ولا يخالف قواعد الموقع. يستطيع أي عضو الإبلاغ عن الريل ويستطيع المراجعون إخفاءه.</p>
    </form></div></div>`)) return;
  paintReelPages();
  const drop = $('#rdrop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addReelFiles(e.dataTransfer.files));
  onCleanup(() => { if (RN) RN.pages.forEach(p => URL.revokeObjectURL(p.url)); RN = null; });
}, { auth: true });

document.addEventListener('change', e => { const el = e.target.closest('[data-file="reelpages"]'); if (!el || !el.files.length) return; const fl = Array.from(el.files); el.value = ''; addReelFiles(fl); });
const rcollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
async function addReelFiles(files) {
  const S = RN; if (!S || S.publishing) return;
  let fl = Array.from(files).filter(f => /^image\//.test(f.type || '')).sort((a, b) => rcollator.compare(a.name, b.name));
  if (!fl.length) return toast('اختر ملفات صور (JPG أو PNG أو WebP).', 'bad');
  const room = 5 - S.pages.length - S.work;
  if (room <= 0) return toast('الحد الأقصى 5 صور. احذف صورة لتضيف غيرها.', 'bad');
  if (fl.length > room) { toast(`الحد الأقصى 5 صور؛ أُضيف أول ${room} فقط.`, 'bad'); fl = fl.slice(0, room); }
  S.work += fl.length; paintReelPages();
  for (const f of fl) {
    try {
      const img = await processImage(f, { maxW: 1080, quality: .84, maxBytes: 900000 });
      if (RN !== S) return;
      S.pages.push({ key: rid(), blob: img.blob, w: img.w, h: img.h, ext: img.ext, url: URL.createObjectURL(img.blob) });
    } catch (e) { toast(e.message || 'تعذّرت معالجة الصورة.', 'bad'); }
    S.work--; if (RN === S) paintReelPages();
  }
}
function paintReelPages() {
  const S = RN, box = $('#rpgs'); if (!S || !box) return; const n = S.pages.length;
  box.innerHTML = String(H`${S.pages.map((p, i) => H`<div class="pgt" data-key="${p.key}"><div class="img" style="background-image:url('${p.url}')"></div><span class="no">${i + 1}</span>
    <div class="ctl"><button type="button" data-act="rpUp" aria-label="تقديم" ${i === 0 ? 'disabled' : ''}>${ic('chevR')}</button><button type="button" class="x" data-act="rpDel" aria-label="حذف الصورة">${ic('trash')}</button><button type="button" data-act="rpDown" aria-label="تأخير" ${i === n - 1 ? 'disabled' : ''}>${ic('chevL')}</button></div></div>`)}${S.work > 0 ? H`<div class="pgt"><div class="img">جارٍ التجهيز…</div></div>` : ''}`);
  const total = n, okN = total >= 4 && total <= 5 && S.work === 0;
  const c = $('#rcount'); if (c) c.textContent = `(${total} من 5)` + (total < 4 ? ' — أضف ' + (4 - total) + ' على الأقل' : '');
  const sub = $('#rsub'), pv = $('#rprev'); if (sub) sub.disabled = !okN || S.publishing; if (pv) pv.disabled = total < 1 || S.work > 0;
}
const rpIdx = el => RN.pages.findIndex(p => p.key === el.closest('.pgt').dataset.key);
ACT.rpUp = el => { const i = rpIdx(el); if (i > 0) { [RN.pages[i - 1], RN.pages[i]] = [RN.pages[i], RN.pages[i - 1]]; paintReelPages(); } };
ACT.rpDown = el => { const i = rpIdx(el); if (i >= 0 && i < RN.pages.length - 1) { [RN.pages[i + 1], RN.pages[i]] = [RN.pages[i], RN.pages[i + 1]]; paintReelPages(); } };
ACT.rpDel = el => { const i = rpIdx(el); if (i < 0) return; URL.revokeObjectURL(RN.pages[i].url); RN.pages.splice(i, 1); paintReelPages(); };
ACT.reelPreview = () => {
  if (!RN || !RN.pages.length) return;
  const pv = reelViewerHtml(RN.pages.map(p => ({ src: p.url })), 'pv');
  modal('معاينة الريل', H`<div class="rv-pv" id="rv-pv">${pv}</div><p class="hint" style="margin-top:8px">هكذا سيراه الأعضاء: اسحب يميناً ويساراً أو اضغط الأسهم.</p>`, [{ label: 'إغلاق', value: undefined }]);
  mountReelViewer($('#rv-pv'), { n: RN.pages.length, inModal: true });
};
FORM.reelPub = async (f, v) => {
  const S = RN; if (!S || S.publishing) return;
  const title = (v.title || '').trim(); if (title.length < 2) throw mkErr('اكتب عنواناً للريل (حرفان على الأقل).', 'BAD_TITLE');
  if (S.pages.length < 4 || S.pages.length > 5) throw mkErr('الريل يتكوّن من 4 إلى 5 صور.', 'BAD_PAGES');
  S.publishing = true; paintReelPages();
  const id = newUuid(), up = [], bar = $('#rprog'), fill = $('#rprog .bar i'), tx = $('#rprogt'); if (bar) bar.hidden = false;
  try {
    for (let i = 0; i < S.pages.length; i++) {
      const p = S.pages[i], path = `${me.id}/${id}-${i + 1}.${p.ext}`;
      if (tx) tx.textContent = `رفع الصورة ${i + 1} من ${S.pages.length}`;
      await uploadRetry('reels', path, p.blob, fr => { if (fill) fill.style.width = Math.round(((i + fr) / S.pages.length) * 100) + '%'; });
      up.push({ path, w: p.w, h: p.h, bytes: p.blob.size });
    }
    if (fill) fill.style.width = '100%'; if (tx) tx.textContent = 'جارٍ النشر…';
    await rpc('reel_publish', { p: { id, title, caption: (v.caption || '').trim(), pages: up } });
  } catch (e) {
    S.publishing = false; if (bar) bar.hidden = true; paintReelPages();
    storageRemove('reels', up.map(x => x.path)); // لا نترك ملفات يتيمة
    throw e;
  }
  leaveGuard = null; toast('نُشر الريل', 'ok'); go('#/reel/' + id);
};

// ---------- المشاهدة ----------
// اتجاه التقليب (واجهة عربية): التالي على اليسار. السحب لليمين أو الضغط على النصف الأيسر = التالي.
function reelViewerHtml(pages, tag) {
  const N = pages.length;
  return H`<div class="rv-in" data-rv="${tag}"><div class="rv-seg">${pages.map((_, k) => H`<i data-k="${k}"></i>`)}</div>
    <div class="rv-stage" tabindex="0" aria-roledescription="معرض صور" aria-label="صفحات الريل">${pages.map((p, k) => H`<div class="rv-sl" data-k="${k}" ${k < 2 ? '' : raw('data-lazy="1"')}><img ${k < 2 ? H`src="${p.src}"` : H`data-src="${p.src}"`} alt="الصفحة ${k + 1} من ${N}" draggable="false"></div>`)}<div class="rv-sl rv-end" data-k="${N}"><div class="rv-endbox" id="rv-endbox-${tag}"></div></div></div>
    <button type="button" class="rv-nav prev" data-act="rvPrev" aria-label="الصفحة السابقة">${ic('chevR')}</button><button type="button" class="rv-nav next" data-act="rvNext" aria-label="الصفحة التالية">${ic('chevL')}</button>
    <div class="rv-pos" aria-live="polite"></div></div>`;
}
// يربط السحب والضغط والأسهم بمكوّن العرض. يعيد كائناً فيه go/get/destroy
function mountReelViewer(root, { n, onChange, inModal }) {
  const rv = $('.rv-in', root), stage = $('.rv-stage', rv), sl = $$('.rv-sl', rv), segs = $$('.rv-seg i', rv), N = n + 1; // الشريحة الأخيرة = شاشة النهاية
  let c = 0, sx = 0, sy = 0, st = 0, dx = 0, down = false, drag = false, pid = null;
  rv._api = { go: k => go2(k), get: () => c, N };
  const place = d => sl.forEach((el, k) => { el.style.transform = `translateX(calc(${-(k - c) * 100}% + ${d}px))`; el.setAttribute('aria-hidden', k === c ? 'false' : 'true'); });
  const load = k => { const el = sl[k]; if (!el) return; const im = $('img[data-src]', el); if (im) { im.src = im.dataset.src; im.removeAttribute('data-src'); } };
  const ui = () => {
    segs.forEach((s, k) => s.classList.toggle('on', c > k || c === n));
    $('.rv-nav.prev', rv).disabled = c <= 0; $('.rv-nav.next', rv).disabled = c >= N - 1;
    const pos = $('.rv-pos', rv); if (pos) pos.textContent = c < n ? `صفحة ${c + 1} من ${n}` : 'نهاية الريل';
    [c - 1, c, c + 1, c + 2].forEach(load);
    if (onChange) onChange(c, N);
  };
  function go2(k) { c = Math.max(0, Math.min(N - 1, k)); place(0); ui(); }
  const next = () => go2(c + 1), prev = () => go2(c - 1);
  rv._next = next; rv._prev = prev;
  stage.addEventListener('pointerdown', e => { if (e.target.closest('button,a,input,textarea')) return; if (e.pointerType === 'mouse' && e.button !== 0) return; down = true; drag = false; sx = e.clientX; sy = e.clientY; st = performance.now(); dx = 0; pid = e.pointerId; });
  stage.addEventListener('pointermove', e => {
    if (!down || e.pointerId !== pid) return; const mx = e.clientX - sx, my = e.clientY - sy;
    if (!drag) { if (Math.abs(mx) > 10 && Math.abs(mx) > Math.abs(my)) { drag = true; try { stage.setPointerCapture(pid); } catch { } rv.classList.add('drag'); } else return; }
    dx = mx; if ((dx > 0 && c >= N - 1) || (dx < 0 && c <= 0)) dx *= .25; // مقاومة عند الطرفين
    place(dx);
  });
  const end = e => {
    if (!down || (e && e.pointerId !== pid)) return; down = false; rv.classList.remove('drag');
    const dt = performance.now() - st, ex = e && e.clientX != null ? e.clientX : sx, ey = e && e.clientY != null ? e.clientY : sy;
    if (drag) {
      drag = false; const w = stage.clientWidth || 300, v = Math.abs(dx) / Math.max(dt, 1);
      if (e && e.type !== 'pointercancel' && (Math.abs(dx) > w * .18 || (v > .45 && Math.abs(dx) > 24))) go2(dx > 0 ? c + 1 : c - 1); else place(0);
      dx = 0; return;
    }
    if (e && e.type === 'pointerup' && Math.abs(ex - sx) < 10 && Math.abs(ey - sy) < 10 && dt < 600) {
      const r = stage.getBoundingClientRect(); ((ex - r.left) < r.width / 2) ? next() : prev();
    }
  };
  stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
  stage.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); next(); } else if (e.key === 'ArrowRight') { e.preventDefault(); prev(); }
    else if (e.key === 'Home') { e.preventDefault(); go2(0); } else if (e.key === 'End') { e.preventDefault(); go2(N - 1); }
  });
  go2(0);
  return rv._api;
}
const rvOf = el => { const r = el.closest('.rv-in'); return r; };
ACT.rvNext = el => { const r = rvOf(el); if (r && r._next) r._next(); };
ACT.rvPrev = el => { const r = rvOf(el); if (r && r._prev) r._prev(); };

route('/reel/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const r = await rpc('reel_get', { p_id: ctx.params.id });
  if (!r) return ctx.show(H`<div class="page"><div class="wrap">${empty('الريل غير متاح', 'قد يكون محذوفاً أو مخفياً.', H`<a class="btn primary" href="#/reels">كل الريلز</a>`)}</div></div>`);
  ctx.title(r.title);
  const pages = r.pages_list.map(p => ({ src: reelUrl(p.path) })), n = pages.length;
  const V = { r, liked: !!r.liked, likes: r.likes };
  document.body.classList.add('reading');
  const hidden = r.status === 'hidden';
  if (!ctx.show(H`<div class="rv" id="rv-page"><div class="rv-col">${reelViewerHtml(pages, 'pg')}
    <div class="rv-top"><a class="rv-x" href="#/reels" aria-label="إغلاق">${ic('x')}</a><a class="row grow rv-au" href="#/user/${r.author.username}" style="min-width:0">${avatar(r.author)}<div style="min-width:0"><b class="rv-an">${r.author.name}</b><div class="rv-ag">${ago(r.at)}</div></div></a><button class="rv-x" data-act="reelMenu" aria-label="خيارات الريل">${ic('more')}</button></div>
    ${hidden ? H`<div class="rv-hid">هذا الريل مخفي عن الزوار.${r.hidden_reason ? ' السبب: ' + r.hidden_reason : ''}</div>` : ''}
    <div class="rv-bot"><div class="rv-tt"><b>${r.title}</b>${r.caption ? H`<div class="rv-cp">${r.caption}</div>` : ''}</div>
      <div class="rv-acts"><button class="rv-like ${V.liked ? 'on' : ''}" data-act="reelLike" aria-pressed="${V.liked}" aria-label="إعجاب">${ic('heart')}<span id="rv-lk">${V.likes}</span></button><span class="rv-st" title="المشاهدات">${ic('eye')} <span id="rv-vw">${r.views}</span></span><span class="sp"></span><button class="rv-x" data-act="reelShare" aria-label="مشاركة الرابط">${ic('link')}</button></div></div>
  </div></div>`)) return;
  const root = $('#rv-page'); reelCur = V;
  const paintEnd = () => { const b = $('#rv-endbox-pg'); if (!b || b.dataset.done) return; b.dataset.done = '1'; b.innerHTML = String(H`<b>انتهى الريل</b><div class="row wrap-r" style="justify-content:center;margin-top:14px"><button class="btn" data-act="rvAgain">إعادة</button><a class="btn primary" href="#/reels">ريلز أخرى</a></div>`); };
  const api = mountReelViewer(root, { n, onChange: c => { if (c === n) paintEnd(); } });
  ACT.rvAgain = () => api.go(0);
  $('.rv-stage', root).focus({ preventScroll: true });
  const key = e => { if (e.key === 'Escape' && !modalEl) go('#/reels'); };
  document.addEventListener('keydown', key);
  const tv = setTimeout(() => { if (ctx.live() && !hidden) rpc('reel_view', { p_id: r.id }).catch(() => { }); }, 1500);
  onCleanup(() => { document.removeEventListener('keydown', key); clearTimeout(tv); reelCur = null; });
});
let reelCur = null;
ACT.reelLike = async el => {
  const V = reelCur; if (!V) return; if (!me) return go('#/login?next=' + encodeURIComponent(location.hash));
  if (V.r.status === 'hidden') return toast('الريل مخفي، لا يمكن الإعجاب به.', 'bad');
  const want = !V.liked; V.liked = want; V.likes += want ? 1 : -1; paintLike(el);
  try { const x = await rpc('reel_like', { p_id: V.r.id, p_like: want }); if (x && typeof x.likes === 'number') { V.likes = x.likes; V.liked = !!x.liked; paintLike($('.rv-like')); } }
  catch (e) { V.liked = !want; V.likes += want ? -1 : 1; paintLike($('.rv-like')); throw e; }
};
function paintLike(b) { const V = reelCur; if (!V || !b) return; b.classList.toggle('on', V.liked); b.setAttribute('aria-pressed', String(V.liked)); const s = $('#rv-lk'); if (s) s.textContent = V.likes; }
ACT.reelShare = async () => {
  const V = reelCur; if (!V) return; const url = location.href.split('#')[0] + '#/reel/' + V.r.id;
  if (navigator.share) { try { await navigator.share({ title: V.r.title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('نُسخ رابط الريل', 'ok'); } catch { toast(url); }
};
ACT.reelMenu = () => {
  const V = reelCur; if (!V) return; const r = V.r, staff = me && (me.role === 'reviewer' || me.role === 'owner'), mine = me && r.mine;
  modal('خيارات الريل', H`<div class="col">
    ${!mine ? H`<button class="btn" data-act="reelReport">${ic('flag')} إبلاغ عن الريل</button>` : ''}
    ${staff ? (r.status === 'hidden' ? H`<button class="btn" data-act="reelUnhide">إظهار الريل</button>` : H`<button class="btn bad" data-act="reelHide">إخفاء الريل</button>`) : ''}
    ${mine || (me && me.role === 'owner') ? H`<button class="btn bad" data-act="reelDelete">${ic('trash')} حذف الريل نهائياً</button>` : ''}
    <button class="btn" data-act="reelShare">${ic('link')} نسخ الرابط</button></div>`, [{ label: 'إغلاق', value: undefined }]);
};
ACT.reelReport = () => { const V = reelCur; if (!V) return; closeModal(); if (!me) return go('#/login?next=' + encodeURIComponent(location.hash)); return reportDlg('reel', V.r.id, V.r.title); };
ACT.reelHide = async () => {
  const V = reelCur; if (!V) return; closeModal();
  const x = await askText('إخفاء الريل', { label: 'سبب الإخفاء (يصل صاحب الريل)', min: 5, ok: 'إخفاء', danger: true }); if (!x) return;
  await rpc('reel_hide', { p_id: V.r.id, p_reason: x.text }); toast('أُخفي الريل', 'ok'); render();
};
ACT.reelUnhide = async () => { const V = reelCur; if (!V) return; closeModal(); await rpc('reel_unhide', { p_id: V.r.id }); toast('أُعيد إظهار الريل', 'ok'); render(); };
ACT.reelDelete = async () => {
  const V = reelCur; if (!V) return; closeModal();
  if (!await confirmDlg('سيُحذف الريل وصوره نهائياً ولا يمكن التراجع.', { danger: true, ok: 'حذف الريل', title: 'حذف الريل' })) return;
  const out = await rpc('reel_delete', { p_id: V.r.id });
  await storageRemove('reels', (out && out.paths) || []);
  toast('حُذف الريل', 'ok'); go(V.r.mine ? '#/reels?mine=1' : '#/reels');
};
