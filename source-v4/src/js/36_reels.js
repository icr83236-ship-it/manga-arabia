// ======================================================================
//  ريلز (4.2): قسمان — «مانجا سريعة» (صفحات تُقلَّب بالسحب) و«فيديوهات» قصيرة.
//  الحدود (عدد الصفحات / مدة الفيديو) تتبع مستوى الحساب وتُضبط من إعدادات الموقع.
//  الفيديو يُضغط داخل المتصفح قبل الرفع ليناسب الحصة المجانية (50 ميغابايت للملف).
//  لا ذكاء اصطناعي هنا: الإشراف بالإبلاغ ثم إخفاء المراجعين.
// ======================================================================
const reelsEnabled = () => !(site && site.reels_enabled === false);
const newUuid = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
const reelUrl = p => publicUrl('reels', p);
const videoUrl = p => publicUrl('reelvideos', p);
const fmtClock = s => { s = Math.max(0, Math.round(+s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(r).padStart(2, '0'); };
function durAr(s) {
  s = Math.max(0, Math.round(+s || 0)); if (s < 60) return s + ' ثانية';
  const m = Math.floor(s / 60), r = s % 60, mw = m === 1 ? 'دقيقة' : m === 2 ? 'دقيقتان' : m <= 10 ? m + ' دقائق' : m + ' دقيقة';
  return mw + (r ? ' و' + r + ' ثانية' : '');
}
const RL_DEF = { pages: 5, video_sec: 180, video_mb: 45, per_day: 5, videos_per_day: 3, used_today: 0, videos_today: 0 };
const RL = () => Object.assign({}, RL_DEF, (me && me.reel_limits) || {});
const reelCard = r => { const vid = r.kind === 'video'; return H`<a class="rcard" href="#/reel/${r.id}"><div class="rthumb">${r.thumb ? H`<img src="${reelUrl(r.thumb)}" alt="" loading="lazy" decoding="async" draggable="false">` : ''}${vid ? H`<span class="rplay">${ic('play')}</span><span class="rpg">${fmtClock(r.seconds)}</span>` : H`<span class="rpg">${r.pages} صفحات</span>`}${r.status === 'hidden' ? H`<span class="rhid">مخفي</span>` : ''}</div>
  <div class="rmeta"><b class="rt">${r.title}</b><div class="row rby">${avatar(r.author)}<span class="grow rn">${r.author.name}</span><span class="rlk" title="إعجابات">${ic('heart')} ${r.likes}</span><span class="rlk" title="تعليقات">${ic('chat')} ${r.comments || 0}</span></div></div></a>`; };

// ---------- القائمة ----------
route('/reels', async ctx => {
  const mine = ctx.q.mine === '1', sort = ctx.q.sort === 'popular' ? 'popular' : 'new', page = Math.max(1, +ctx.q.page || 1), kind = ctx.q.kind === 'video' ? 'video' : 'pages';
  if (mine && !me) return go('#/login?next=' + encodeURIComponent(location.hash));
  ctx.title(mine ? 'ريلاتي' : 'ريلز');
  const d = await load(ctx, 'reel_list', { p_sort: sort, p_page: page, p_mine: mine, p_kind: kind });
  const isV = kind === 'video', lim = me ? RL() : null;
  const chip = (q, t, on) => H`<a class="chip ${on ? 'on' : ''}" href="#/reels${qs(q)}">${t}</a>`;
  ctx.show(H`<div class="page"><div class="wrap"><div class="dash-top"><h1>${mine ? 'ريلاتي' : 'ريلز'}</h1>${d.can_post ? H`<a class="btn primary" href="#/reels/new?kind=${kind}">${ic('plus')} ${isV ? 'فيديو جديد' : 'مانجا سريعة جديدة'}</a>` : ''}</div>
    <div class="rtabs" role="tablist" aria-label="أقسام الريلز"><a role="tab" aria-selected="${!isV}" class="${!isV ? 'on' : ''}" href="#/reels${qs({ kind: 'pages', mine: mine ? 1 : '' })}">${ic('reel')} مانجا سريعة</a><a role="tab" aria-selected="${isV}" class="${isV ? 'on' : ''}" href="#/reels${qs({ kind: 'video', mine: mine ? 1 : '' })}">${ic('play')} فيديوهات</a></div>
    <p class="muted small" style="margin:6px 0 14px">${isV ? 'فيديوهات قصيرة ينشرها الأعضاء. اضغط على أي فيديو لمشاهدته والتعليق عليه.' : 'قصص مصوّرة قصيرة. افتح أي واحدة واسحب يميناً ويساراً للتقليب.'}${d.can_post && lim ? (isV ? ' أقصى مدة لحسابك: ' + durAr(lim.video_sec) + '.' : ' أقصى عدد صفحات لحسابك: ' + lim.pages + '.') : ''}</p>
    <div class="row wrap-r" style="gap:8px;margin-bottom:14px">${chip({ kind, sort: '' }, 'الأحدث', !mine && sort === 'new')}${chip({ kind, sort: 'popular' }, 'الأكثر إعجاباً', !mine && sort === 'popular')}${me ? chip({ kind, mine: 1 }, 'ريلاتي', mine) : ''}</div>
    ${d.enabled === false ? empty('الريلز متوقفة حالياً', 'أوقفتها إدارة الموقع مؤقتاً.')
      : d.items.length ? H`<div class="rgrid">${d.items.map(reelCard)}</div>${pager(page, d.total, 24, 'reelPage')}`
        : empty(mine ? (isV ? 'لم تنشر أي فيديو بعد' : 'لم تنشر أي مانجا سريعة بعد') : (isV ? 'لا توجد فيديوهات بعد' : 'لا توجد مانجا سريعة بعد'), d.can_post ? (isV ? 'انشر أول فيديو لك.' : 'انشر أول مانجا سريعة لك من صفحات مصوّرة.') : 'سيظهر هنا ما ينشره الأعضاء.', d.can_post ? H`<a class="btn primary" href="#/reels/new?kind=${kind}">${isV ? 'انشر فيديو' : 'انشر مانجا سريعة'}</a>` : '')}
  </div></div>`);
});
ACT.reelPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/reels' + qs(q)); };

async function loadHomeReels(ctx) {
  const box = $('#home-reels'); if (!box || !reelsEnabled()) return;
  try {
    const d = await load(ctx, 'reel_list', { p_sort: 'new', p_page: 1 });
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

// ---------- معالجة الفيديو داخل المتصفح ----------
const VID_OK = /^video\/(mp4|webm)$/i;
function canvasBlob(cv, q) {
  return new Promise(res => cv.toBlob(b => { if (b && b.type === 'image/webp') return res({ blob: b, ext: 'webp' }); cv.toBlob(b2 => res(b2 ? { blob: b2, ext: 'jpg' } : null), 'image/jpeg', q); }, 'image/webp', q));
}
// يقرأ مدة الفيديو وأبعاده ويصنع صورة غلاف. الفشل = ملف غير قابل للتشغيل هنا.
function readVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), v = document.createElement('video'); let done = false;
    v.preload = 'auto'; v.muted = true; v.playsInline = true; v.setAttribute('playsinline', '');
    const end = (err, val) => { if (done) return; done = true; clearTimeout(tm); v.removeAttribute('src'); v.load(); if (err) { URL.revokeObjectURL(url); reject(err); } else resolve(val); };
    const bad = () => end(mkErr('تعذّر قراءة هذا الفيديو. جرّب ملفاً بصيغة MP4 أو MOV عادية.', 'BAD_VIDEO'));
    const tm = setTimeout(bad, 20000);
    v.onerror = bad;
    const poster = async () => {
      try {
        const w = v.videoWidth, h = v.videoHeight, dur = v.duration;
        if (!w || !h || !isFinite(dur) || dur <= 0) return bad();
        const t = Math.min(1, dur / 3);
        await new Promise(r => { v.onseeked = r; v.currentTime = t; setTimeout(r, 2500); });
        const sc = Math.min(1, 720 / Math.max(w, h) * (w > h ? 1.6 : 1)), cw = Math.max(2, Math.round(w * sc)), ch = Math.max(2, Math.round(h * sc));
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const cx = cv.getContext('2d');
        cx.fillStyle = '#0d1230'; cx.fillRect(0, 0, cw, ch);
        try { cx.drawImage(v, 0, 0, cw, ch); } catch { }
        const px = cx.getImageData(Math.floor(cw / 2), Math.floor(ch / 2), 1, 1).data; // إن بقيت الصورة فارغة نضع غلافاً بديلاً
        if (!(px[0] + px[1] + px[2]) && !px[3] || (px[0] === 13 && px[1] === 18 && px[2] === 48)) {
          const g = cx.createLinearGradient(0, 0, cw, ch); g.addColorStop(0, '#2a1b6e'); g.addColorStop(1, '#ff4fa3'); cx.fillStyle = g; cx.fillRect(0, 0, cw, ch);
          cx.fillStyle = 'rgba(255,255,255,.9)'; cx.beginPath(); const s = Math.min(cw, ch) / 6; cx.moveTo(cw / 2 - s * .6, ch / 2 - s); cx.lineTo(cw / 2 + s, ch / 2); cx.lineTo(cw / 2 - s * .6, ch / 2 + s); cx.fill();
        }
        const pb = await canvasBlob(cv, .8); cv.width = cv.height = 0;
        if (!pb) return bad();
        end(null, { url, dur, w, h, poster: { blob: pb.blob, ext: pb.ext, w: cw, h: ch, url: URL.createObjectURL(pb.blob) } });
      } catch { bad(); }
    };
    v.onloadedmetadata = () => {
      if (isFinite(v.duration) && v.duration > 0) return poster();
      v.ontimeupdate = () => { v.ontimeupdate = null; v.currentTime = 0; poster(); }; v.currentTime = 1e7; // ملفات بلا مدة معلنة
    };
    v.src = url;
  });
}
function pickRecMime() {
  if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return null;
  for (const t of ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) { try { if (MediaRecorder.isTypeSupported(t)) return t; } catch { } }
  return null;
}
// يعيد ترميز الفيديو بالزمن الحقيقي (تشغيل ثم تسجيل) بمعدل بت يناسب الحجم الأقصى.
// job.cancel() يوقفه. يستدعى من داخل ضغطة المستخدم حتى يسمح المتصفح بالتشغيل.
function transcodeVideo(file, { dur, maxBytes, onProgress, factor = 1, early = true }, job) {
  return new Promise((resolve, reject) => {
    const mime = pickRecMime(); if (!mime) return reject(mkErr('متصفحك لا يدعم ضغط الفيديو. اختر ملفاً أصغر من ' + Math.round(maxBytes / 1e6) + ' ميغابايت بصيغة MP4 أو WebM.', 'NO_REC'));
    const url = URL.createObjectURL(file), v = document.createElement('video'), chunks = [];
    let ac = null, rec = null, raf = 0, wl = null, stalled = null, finished = false, last = 0, lastAt = Date.now(), got = 0;
    v.src = url; v.preload = 'auto'; v.playsInline = true; v.setAttribute('playsinline', ''); v.style.cssText = 'position:fixed;left:-99px;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(v);
    let adst = null; // الصوت عبر WebAudio (لا يُسمع أثناء الضغط). يُنشأ هنا داخل ضغطة المستخدم لأن iOS لا يسمح به لاحقاً
    try { const AC = window.AudioContext || window.webkitAudioContext; if (AC) { ac = new AC(); ac.resume().catch(() => { }); const src = ac.createMediaElementSource(v); adst = ac.createMediaStreamDestination(); src.connect(adst); } } catch { adst = null; }
    try { const pp = v.play(); if (pp && pp.catch) pp.catch(() => { }); } catch { } // تفعيل التشغيل من الضغطة نفسها؛ نعيده للبداية عند جاهزية التسجيل
    const clean = () => { finished = true; clearInterval(stalled); cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', vis); try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { } try { v.pause(); } catch { } v.removeAttribute('src'); try { v.load(); } catch { } v.remove(); URL.revokeObjectURL(url); try { ac && ac.close(); } catch { } try { wl && wl.release(); } catch { } };
    const fail = e => { if (finished) return; clean(); reject(e); };
    job.cancel = () => fail(mkErr('أُلغي ضغط الفيديو.', 'ABORT'));
    v.onerror = () => fail(mkErr('تعذّر تشغيل الفيديو لضغطه. جرّب ملفاً بصيغة MP4 عادية.', 'BAD_VIDEO'));
    const vis = () => { if (finished || !rec) return; if (document.hidden) { try { v.pause(); rec.state === 'recording' && rec.pause(); } catch { } } else { try { rec.state === 'paused' && rec.resume(); v.play().catch(() => { }); } catch { } } };
    v.onloadedmetadata = async () => {
      try {
        const sw = v.videoWidth, sh = v.videoHeight; if (!sw || !sh) throw mkErr('تعذّر قراءة أبعاد الفيديو.', 'BAD_VIDEO');
        const budget = Math.floor(maxBytes * 8 * .88 / Math.max(dur, 1)), abps = 64000, vbps = Math.max(120000, Math.floor(Math.min(2500000, budget - abps) * factor));
        const short = vbps >= 1400000 ? 720 : vbps >= 700000 ? 540 : vbps >= 300000 ? 360 : 240, sc = Math.min(1, short / Math.min(sw, sh)), ev = n => Math.max(2, Math.round(n / 2) * 2);
        const cw = ev(sw * sc), ch = ev(sh * sc), cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const cx = cv.getContext('2d', { alpha: false });
        cx.fillStyle = '#000'; cx.fillRect(0, 0, cw, ch);
        v.pause(); await new Promise(r => { v.onseeked = r; v.currentTime = 0; setTimeout(r, 1500); }); v.onseeked = null; if (finished) return;
        const tracks = cv.captureStream(30).getTracks();
        if (adst) { try { await ac.resume(); } catch { } adst.stream.getAudioTracks().forEach(t => tracks.push(t)); }
        rec = new MediaRecorder(new MediaStream(tracks), { mimeType: mime, videoBitsPerSecond: vbps, audioBitsPerSecond: abps });
        rec.ondataavailable = e => { if (e.data && e.data.size) { chunks.push(e.data); got += e.data.size; } };
        rec.onerror = () => fail(mkErr('تعذّر تسجيل الفيديو المضغوط.', 'REC'));
        rec.onstop = () => {
          if (finished) return; const mp4 = /mp4/.test(mime), blob = new Blob(chunks, { type: mp4 ? 'video/mp4' : 'video/webm' }); clean();
          if (!blob.size) return reject(mkErr('خرج الفيديو المضغوط فارغاً. جرّب ملفاً آخر.', 'REC'));
          resolve({ blob, ext: mp4 ? 'mp4' : 'webm', w: cw, h: ch });
        };
        const draw = () => { if (finished) return; try { cx.drawImage(v, 0, 0, cw, ch); } catch { } if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(draw); else raf = requestAnimationFrame(draw); };
        document.addEventListener('visibilitychange', vis);
        try { if (navigator.wakeLock) wl = await navigator.wakeLock.request('screen'); } catch { }
        v.onended = () => { try { cx.drawImage(v, 0, 0, cw, ch); } catch { } setTimeout(() => { try { rec.state !== 'inactive' && rec.stop(); } catch { } }, 400); };
        v.ontimeupdate = () => {
          const fr = Math.min(1, v.currentTime / Math.max(dur, 1)); if (onProgress) onProgress(fr); if (v.currentTime !== last) { last = v.currentTime; lastAt = Date.now(); }
          // المرمّز تجاوز الميزانية (محتوى معقّد): نكتشف ذلك مبكراً فنعيد بجودة أقل بدل انتظار النهاية
          if (early && fr > .15 && fr < .95 && got / fr > maxBytes * .98 && !finished) { const e = mkErr('تجاوز الحجم المسموح أثناء الضغط.', 'OVERSHOOT'); e.ratio = got / fr / maxBytes; fail(e); }
        };
        stalled = setInterval(() => { if (!document.hidden && !v.paused && Date.now() - lastAt > 25000) fail(mkErr('توقف ضغط الفيديو. أبقِ الصفحة مفتوحة وأعد المحاولة، أو اختر ملفاً أصغر.', 'STALL')); if (Date.now() - lastAt > 120000) fail(mkErr('توقف ضغط الفيديو. أعد المحاولة.', 'STALL')); }, 3000);
        draw(); rec.start(1000);
        await v.play();
      } catch (e) { fail(e && e.code ? e : mkErr('تعذّر بدء ضغط الفيديو. اضغط «نشر» مرة أخرى مباشرة بعد اختيار الملف.', 'PLAY')); }
    };
  });
}

// ---------- نشر ريل جديد ----------
let RN = null; // حالة شاشة النشر
route('/reels/new', async ctx => {
  ctx.title('ريل جديد');
  if (!reelsEnabled()) return ctx.show(H`<div class="page"><div class="wrap">${empty('الريلز متوقفة حالياً', 'أوقفتها إدارة الموقع مؤقتاً.', H`<a class="btn" href="#/">الرئيسية</a>`)}</div></div>`);
  if (!me.can_post_reels) return ctx.show(H`<div class="page"><div class="wrap">${empty('النشر غير متاح لك الآن', 'النشر في الريلز مقتصر حالياً على الناشرين.', me.role === 'user' ? H`<a class="btn primary" href="#/become-publisher">كيف أصبح ناشراً؟</a>` : H`<a class="btn" href="#/reels">رجوع</a>`)}</div></div>`);
  const kind = ctx.q.kind === 'video' ? 'video' : 'pages', L = RL(), isV = kind === 'video';
  RN = { kind, pages: [], work: 0, publishing: false, vid: null, job: null, lim: L };
  leaveGuard = () => RN && !RN.publishing && (RN.pages.length > 0 || !!RN.vid);
  const vLeft = Math.max(0, L.videos_per_day - L.videos_today);
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:760px"><a class="muted small" href="#/reels?kind=${kind}">← الريلز</a><h1 style="margin-top:6px">${isV ? 'فيديو جديد' : 'مانجا سريعة جديدة'}</h1>
    <div class="rtabs" style="margin-top:10px"><a class="${!isV ? 'on' : ''}" href="#/reels/new?kind=pages">${ic('reel')} مانجا سريعة</a><a class="${isV ? 'on' : ''}" href="#/reels/new?kind=video">${ic('play')} فيديو</a></div>
    <form class="panel" data-form="reelPub" autocomplete="off" style="margin-top:12px">
      <div class="field"><label for="rt1">العنوان</label><input id="rt1" name="title" maxlength="80" required placeholder="${isV ? 'عنوان قصير للفيديو' : 'عنوان قصير للمانجا السريعة'}"></div>
      <div class="field"><label for="rc1">وصف (اختياري)</label><textarea id="rc1" name="caption" maxlength="300" rows="2" placeholder="سطر أو سطران"></textarea></div>
      ${isV ? H`<div class="lbl" style="margin:6px 0">الفيديو</div>
        ${vLeft <= 0 ? H`<div class="alert warn small">وصلت للحد اليومي من الفيديوهات (${L.videos_per_day}). حاول بعد 24 ساعة من آخر فيديو نشرته.</div>` : ''}
        <div id="rvbox"></div>
        <input type="file" id="rvf" accept="video/mp4,video/webm,video/quicktime,video/*" style="display:none" data-file="reelvideo">`
    : H`<div class="lbl" style="margin:6px 0">صفحات المانجا السريعة <span class="muted small" id="rcount"></span></div>
      <label class="drop" id="rdrop" for="rpf" style="display:block">اضغط لاختيار الصور أو اسحبها هنا<br><span class="hint">من 4 إلى ${L.pages} صورة (حدّ حسابك). الصفحة الأولى هي الغلاف. يمكنك تغيير الترتيب بالأسهم.</span></label>
      <input type="file" id="rpf" accept="image/*" multiple style="display:none" data-file="reelpages">
      <div class="pgs" id="rpgs"></div>`}
      <div id="rprog" hidden style="margin:10px 0"><div class="row"><div class="bar"><i style="width:0"></i></div><span class="muted small" id="rprogt"></span></div><button type="button" class="btn sm" style="margin-top:8px" data-act="rvidCancel" id="rcancel" hidden>إلغاء</button></div>
      <div class="row wrap-r" style="margin-top:12px">${isV ? '' : H`<button type="button" class="btn" data-act="reelPreview" id="rprev" disabled>${ic('play')} معاينة</button>`}<button class="btn primary" type="submit" id="rsub" disabled>${isV ? 'نشر الفيديو' : 'نشر المانجا السريعة'}</button></div>
      <p class="hint" style="margin-top:10px">${isV ? `أقصى مدة لحسابك ${durAr(L.video_sec)}، والحجم النهائي حتى ${L.video_mb} ميغابايت (يُضغط الفيديو تلقائياً داخل المتصفح قبل الرفع). ` : 'تُصغَّر الصور تلقائياً. '}بالنشر تؤكد أن المحتوى لك ولا يخالف قواعد الموقع. يستطيع أي عضو الإبلاغ عنه ويستطيع المراجعون إخفاءه.</p>
    </form></div></div>`)) return;
  if (isV) paintReelVideo(); else {
    paintReelPages();
    const drop = $('#rdrop');
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => addReelFiles(e.dataTransfer.files));
  }
  onCleanup(() => { const S = RN; RN = null; if (!S) return; S.pages.forEach(p => URL.revokeObjectURL(p.url)); if (S.vid) { URL.revokeObjectURL(S.vid.url); S.vid.poster && URL.revokeObjectURL(S.vid.poster.url); } if (S.job && S.job.cancel) S.job.cancel(); });
}, { auth: true });

document.addEventListener('change', e => {
  let el = e.target.closest('[data-file="reelpages"]'); if (el && el.files.length) { const fl = Array.from(el.files); el.value = ''; return addReelFiles(fl); }
  el = e.target.closest('[data-file="reelvideo"]'); if (el && el.files.length) { const f = el.files[0]; el.value = ''; return pickReelVideo(f); }
});
const rcollator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
async function addReelFiles(files) {
  const S = RN; if (!S || S.publishing || S.kind !== 'pages') return;
  const MAXP = S.lim.pages;
  let fl = Array.from(files).filter(f => /^image\//.test(f.type || '')).sort((a, b) => rcollator.compare(a.name, b.name));
  if (!fl.length) return toast('اختر ملفات صور (JPG أو PNG أو WebP).', 'bad');
  const room = MAXP - S.pages.length - S.work;
  if (room <= 0) return toast(`الحد الأقصى ${MAXP} صورة لحسابك. احذف صورة لتضيف غيرها.`, 'bad');
  if (fl.length > room) { toast(`الحد الأقصى ${MAXP} صورة؛ أُضيف أول ${room} فقط.`, 'bad'); fl = fl.slice(0, room); }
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
  const S = RN, box = $('#rpgs'); if (!S || !box) return; const n = S.pages.length, MAXP = S.lim.pages;
  box.innerHTML = String(H`${S.pages.map((p, i) => H`<div class="pgt" data-key="${p.key}"><div class="img" style="background-image:url('${p.url}')"></div><span class="no">${i + 1}</span>
    <div class="ctl"><button type="button" data-act="rpUp" aria-label="تقديم" ${i === 0 ? 'disabled' : ''}>${ic('chevR')}</button><button type="button" class="x" data-act="rpDel" aria-label="حذف الصورة">${ic('trash')}</button><button type="button" data-act="rpDown" aria-label="تأخير" ${i === n - 1 ? 'disabled' : ''}>${ic('chevL')}</button></div></div>`)}${S.work > 0 ? H`<div class="pgt"><div class="img">جارٍ التجهيز…</div></div>` : ''}`);
  const total = n, okN = total >= 4 && total <= MAXP && S.work === 0;
  const c = $('#rcount'); if (c) c.textContent = `(${total} من ${MAXP})` + (total < 4 ? ' — أضف ' + (4 - total) + ' على الأقل' : '');
  const sub = $('#rsub'), pv = $('#rprev'); if (sub) sub.disabled = !okN || S.publishing; if (pv) pv.disabled = total < 1 || S.work > 0;
}
const rpIdx = el => RN.pages.findIndex(p => p.key === el.closest('.pgt').dataset.key);
ACT.rpUp = el => { const i = rpIdx(el); if (i > 0) { [RN.pages[i - 1], RN.pages[i]] = [RN.pages[i], RN.pages[i - 1]]; paintReelPages(); } };
ACT.rpDown = el => { const i = rpIdx(el); if (i >= 0 && i < RN.pages.length - 1) { [RN.pages[i + 1], RN.pages[i]] = [RN.pages[i], RN.pages[i + 1]]; paintReelPages(); } };
ACT.rpDel = el => { const i = rpIdx(el); if (i < 0) return; URL.revokeObjectURL(RN.pages[i].url); RN.pages.splice(i, 1); paintReelPages(); };
ACT.reelPreview = () => {
  if (!RN || !RN.pages.length) return;
  const pv = reelViewerHtml(RN.pages.map(p => ({ src: p.url })), 'pv');
  modal('معاينة', H`<div class="rv-pv" id="rv-pv">${pv}</div><p class="hint" style="margin-top:8px">هكذا سيراها الأعضاء: اسحب يميناً ويساراً أو اضغط الأسهم.</p>`, [{ label: 'إغلاق', value: undefined }]);
  mountReelViewer($('#rv-pv'), { n: RN.pages.length, inModal: true });
};

// ----- قسم الفيديو في شاشة النشر -----
async function pickReelVideo(f) {
  const S = RN; if (!S || S.publishing || S.kind !== 'video') return;
  const L = S.lim, capB = L.video_mb * 1e6;
  if (!/^video\//i.test(f.type || '') && !/\.(mp4|mov|m4v|webm|3gp)$/i.test(f.name || '')) return toast('اختر ملف فيديو (MP4 أو MOV أو WebM).', 'bad');
  if (f.size > 3e9) return toast('الملف كبير جداً (أكثر من 3 غيغابايت).', 'bad');
  if (S.vid) { URL.revokeObjectURL(S.vid.url); S.vid.poster && URL.revokeObjectURL(S.vid.poster.url); S.vid = null; }
  S.work = 1; paintReelVideo();
  try {
    const m = await readVideo(f); if (RN !== S) { URL.revokeObjectURL(m.url); return; }
    const pass = VID_OK.test(f.type || '') && f.size <= capB;
    const err = m.dur > L.video_sec + 1 ? `مدة الفيديو ${durAr(m.dur)} وأقصى مدة لحسابك ${durAr(L.video_sec)}. قصّه ثم اختره من جديد.` : (!pass && !pickRecMime()) ? `حجم الفيديو ${(f.size / 1e6).toFixed(0)} ميغابايت وأقصى حجم ${L.video_mb}. متصفحك لا يدعم الضغط التلقائي؛ اختر ملفاً أصغر.` : '';
    S.vid = { file: f, url: m.url, dur: m.dur, w: m.w, h: m.h, poster: m.poster, pass, err, ext: /webm/i.test(f.type) ? 'webm' : 'mp4' };
  } catch (e) { toast(e.message || 'تعذّر قراءة الفيديو.', 'bad'); }
  S.work = 0; if (RN === S) paintReelVideo();
}
function paintReelVideo() {
  const S = RN, box = $('#rvbox'); if (!S || !box) return; const V = S.vid, L = S.lim;
  if (S.work) box.innerHTML = String(H`<div class="drop" style="display:block">جارٍ قراءة الفيديو…</div>`);
  else if (!V) box.innerHTML = String(H`<label class="drop" for="rvf" style="display:block">اضغط لاختيار فيديو من جهازك<br><span class="hint">حتى ${durAr(L.video_sec)}. الفيديو الأكبر من ${L.video_mb} ميغابايت يُضغط تلقائياً قبل الرفع.</span></label>`);
  else box.innerHTML = String(H`<div class="vpick"><video src="${V.url}" poster="${V.poster.url}" controls playsinline preload="metadata" muted></video>
    <div class="vinfo"><b>${V.file.name}</b><div class="muted small">المدة ${fmtClock(V.dur)} · الحجم ${(V.file.size / 1e6).toFixed(1)} ميغابايت · ${V.w}×${V.h}</div>
      ${V.err ? H`<div class="alert bad small" style="margin-top:6px">${V.err}</div>` : V.pass ? H`<div class="alert info small" style="margin-top:6px">جاهز للرفع كما هو.</div>`
        : H`<div class="alert warn small" style="margin-top:6px">سيُضغط الفيديو قبل الرفع (يستغرق نحو ${durAr(V.dur)}). أبقِ هذه الصفحة مفتوحة أثناء ذلك ولا تنتقل لتطبيق آخر.</div>`}
      <div class="row wrap-r" style="margin-top:8px"><label class="btn sm" for="rvf">تغيير الفيديو</label><button type="button" class="btn sm ghost" data-act="rvidDel">إزالة</button></div></div></div>`);
  const sub = $('#rsub'); if (sub) sub.disabled = !V || !!V.err || !!S.work || S.publishing || S.lim.videos_today >= S.lim.videos_per_day;
}
ACT.rvidDel = () => { const S = RN; if (!S || !S.vid || S.publishing) return; URL.revokeObjectURL(S.vid.url); URL.revokeObjectURL(S.vid.poster.url); S.vid = null; paintReelVideo(); };
ACT.rvidCancel = () => { const S = RN; if (S && S.job && S.job.cancel) S.job.cancel(); };

FORM.reelPub = async (f, v) => {
  const S = RN; if (!S || S.publishing) return;
  const title = (v.title || '').trim(); if (title.length < 2) throw mkErr('اكتب عنواناً (حرفان على الأقل).', 'BAD_TITLE');
  const id = newUuid(), bar = $('#rprog'), fill = $('#rprog .bar i'), tx = $('#rprogt'), cbtn = $('#rcancel');
  const prog = (t, fr) => { if (tx && t != null) tx.textContent = t; if (fill && fr != null) fill.style.width = Math.max(0, Math.min(100, Math.round(fr * 100))) + '%'; };
  if (S.kind === 'video') {
    const V = S.vid; if (!V || V.err) throw mkErr('اختر فيديو صالحاً أولاً.', 'BAD_VIDEO');
    S.publishing = true; paintReelVideo(); if (bar) bar.hidden = false;
    const upV = [], upI = [];
    try {
      let out, factor = 1; const cap = S.lim.video_mb * 1e6;
      if (V.pass) out = { blob: V.file, ext: V.ext, w: V.w, h: V.h };
      else {
        // حتى 3 محاولات: إن خرج الفيديو أكبر من الحد (يحدث مع المحتوى المعقّد) نعيد الضغط بميزانية أقل تلقائياً
        for (let at = 0; at < 3; at++) {
          const tag = at ? ` — محاولة ${at + 1}` : '';
          S.job = {}; if (cbtn) cbtn.hidden = false; prog(`جارٍ ضغط الفيديو… لا تغلق الصفحة (0%)${tag}`, 0);
          try { out = await transcodeVideo(V.file, { dur: V.dur, maxBytes: cap, factor, early: at < 2, onProgress: fr => prog(`جارٍ ضغط الفيديو… لا تغلق الصفحة (${Math.round(fr * 100)}%)${tag}`, fr * .5) }, S.job); }
          catch (e) { if (e && e.code === 'OVERSHOOT' && at < 2) { factor *= Math.min(.8, .85 / Math.max(e.ratio || 1, 1)); out = null; continue; } throw e; }
          if (out.blob.size <= cap || at === 2) break;
          factor *= Math.min(.8, cap * .85 / out.blob.size); out = null;
        }
        if (cbtn) cbtn.hidden = true; S.job = null;
      }
      if (!out || out.blob.size > cap) throw mkErr(`الفيديو ما زال أكبر من ${S.lim.video_mb} ميغابايت بعد الضغط. اختر فيديو أقصر.`, 'TOO_BIG');
      const vmime = out.ext === 'mp4' ? 'video/mp4' : 'video/webm', vblob = new Blob([out.blob], { type: vmime });
      const ppath = `${me.id}/${id}-poster.${V.poster.ext}`, vpath = `${me.id}/${id}-video.${out.ext}`, base = V.pass ? 0 : .5;
      prog('جارٍ رفع صورة الغلاف…', base);
      await uploadRetry('reels', ppath, V.poster.blob); upI.push(ppath);
      prog('جارٍ رفع الفيديو… (0%)', base);
      await uploadRetry('reelvideos', vpath, vblob, fr => prog(`جارٍ رفع الفيديو… (${Math.round(fr * 100)}%)`, base + fr * (1 - base)), 2); upV.push(vpath);
      prog('جارٍ النشر…', 1);
      await rpc('reel_publish', { p: { id, kind: 'video', title, caption: (v.caption || '').trim(), pages: [{ path: ppath, w: V.poster.w, h: V.poster.h, bytes: V.poster.blob.size }], video: { path: vpath, seconds: Math.round(V.dur), mime: vmime } } });
    } catch (e) {
      S.publishing = false; S.job = null; if (bar) bar.hidden = true; if (cbtn) cbtn.hidden = true; if (RN === S) paintReelVideo();
      storageRemove('reels', upI); storageRemove('reelvideos', upV);
      if (e && e.code === 'ABORT') toast('أُلغي ضغط الفيديو.');
      throw e;
    }
  } else {
    const MAXP = S.lim.pages; if (S.pages.length < 4 || S.pages.length > MAXP) throw mkErr(`المانجا السريعة من 4 إلى ${MAXP} صورة.`, 'BAD_PAGES');
    S.publishing = true; paintReelPages(); const up = []; if (bar) bar.hidden = false;
    try {
      for (let i = 0; i < S.pages.length; i++) {
        const p = S.pages[i], path = `${me.id}/${id}-${i + 1}.${p.ext}`;
        prog(`رفع الصورة ${i + 1} من ${S.pages.length}`);
        await uploadRetry('reels', path, p.blob, fr => prog(null, (i + fr) / S.pages.length));
        up.push({ path, w: p.w, h: p.h, bytes: p.blob.size });
      }
      prog('جارٍ النشر…', 1);
      await rpc('reel_publish', { p: { id, kind: 'pages', title, caption: (v.caption || '').trim(), pages: up } });
    } catch (e) {
      S.publishing = false; if (bar) bar.hidden = true; paintReelPages();
      storageRemove('reels', up.map(x => x.path)); // لا نترك ملفات يتيمة
      throw e;
    }
  }
  leaveGuard = null; toast('تم النشر', 'ok'); go('#/reel/' + id);
};

// ---------- المشاهدة ----------
// اتجاه التقليب (واجهة عربية): التالي على اليسار. السحب لليمين أو الضغط على النصف الأيسر = التالي.
function reelViewerHtml(pages, tag) {
  const N = pages.length;
  return H`<div class="rv-in" data-rv="${tag}"><div class="rv-seg">${pages.map((_, k) => H`<i data-k="${k}"></i>`)}</div>
    <div class="rv-stage" tabindex="0" aria-roledescription="معرض صور" aria-label="صفحات المانجا السريعة">${pages.map((p, k) => H`<div class="rv-sl" data-k="${k}" ${k < 2 ? '' : raw('data-lazy="1"')}><img ${k < 2 ? H`src="${p.src}"` : H`data-src="${p.src}"`} alt="الصفحة ${k + 1} من ${N}" draggable="false"></div>`)}<div class="rv-sl rv-end" data-k="${N}"><div class="rv-endbox" id="rv-endbox-${tag}"></div></div></div>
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
    const pos = $('.rv-pos', rv); if (pos) pos.textContent = c < n ? `صفحة ${c + 1} من ${n}` : 'نهاية المانجا السريعة';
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

let reelCur = null;
const reelAuthor = r => H`<a class="row grow rv-au" href="#/user/${r.author.username}" style="min-width:0">${avatar(r.author)}<div style="min-width:0"><b class="rv-an">${r.author.name}</b><div class="rv-ag">${ago(r.at)}</div></div></a>`;
route('/reel/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const r = await rpc('reel_get', { p_id: ctx.params.id });
  if (!r) return ctx.show(H`<div class="page"><div class="wrap">${empty('غير متاح', 'قد يكون محذوفاً أو مخفياً.', H`<a class="btn primary" href="#/reels">كل الريلز</a>`)}</div></div>`);
  ctx.title(r.title);
  const V = { r, liked: !!r.liked, likes: r.likes, comments: r.comments || 0 };
  const hidden = r.status === 'hidden';
  const tv = setTimeout(() => { if (ctx.live() && !hidden) rpc('reel_view', { p_id: r.id }).catch(() => { }); }, 1500);
  if (r.kind === 'video' && r.video) return videoPage(ctx, r, V, hidden, tv);
  const pages = r.pages_list.map(p => ({ src: reelUrl(p.path) })), n = pages.length;
  document.body.classList.add('reading');
  if (!ctx.show(H`<div class="rv" id="rv-page"><div class="rv-col">${reelViewerHtml(pages, 'pg')}
    <div class="rv-top"><a class="rv-x" href="#/reels" aria-label="إغلاق">${ic('x')}</a>${reelAuthor(r)}<button class="rv-x" data-act="reelMenu" aria-label="خيارات">${ic('more')}</button></div>
    ${hidden ? H`<div class="rv-hid">هذا المحتوى مخفي عن الزوار.${r.hidden_reason ? ' السبب: ' + r.hidden_reason : ''}</div>` : ''}
    <div class="rv-bot"><div class="rv-tt"><b>${r.title}</b>${r.caption ? H`<div class="rv-cp">${r.caption}</div>` : ''}</div>
      <div class="rv-acts"><button class="rv-like ${V.liked ? 'on' : ''}" data-act="reelLike" aria-pressed="${V.liked}" aria-label="إعجاب">${ic('heart')}<span id="rv-lk">${V.likes}</span></button><button class="rv-like" data-act="reelComments" aria-label="التعليقات">${ic('chat')}<span class="js-rcm">${V.comments}</span></button><span class="rv-st" title="المشاهدات">${ic('eye')} <span id="rv-vw">${r.views}</span></span><span class="sp"></span><button class="rv-x" data-act="reelShare" aria-label="مشاركة الرابط">${ic('link')}</button></div></div>
  </div></div>`)) { clearTimeout(tv); return; }
  const root = $('#rv-page'); reelCur = V;
  const paintEnd = () => { const b = $('#rv-endbox-pg'); if (!b || b.dataset.done) return; b.dataset.done = '1'; b.innerHTML = String(H`<b>انتهت المانجا السريعة</b><div class="row wrap-r" style="justify-content:center;margin-top:14px"><button class="btn" data-act="rvAgain">إعادة</button><button class="btn" data-act="reelComments">${ic('chat')} التعليقات</button><a class="btn primary" href="#/reels">المزيد</a></div>`); };
  const api = mountReelViewer(root, { n, onChange: c => { if (c === n) paintEnd(); } });
  ACT.rvAgain = () => api.go(0);
  $('.rv-stage', root).focus({ preventScroll: true });
  const key = e => { if (e.key === 'Escape' && !modalEl) { if ($('#rv-sheet')) reelCmClose(); else go('#/reels'); } };
  document.addEventListener('keydown', key);
  onCleanup(() => { document.removeEventListener('keydown', key); clearTimeout(tv); reelCur = null; reelCmClose(); });
});
function videoPage(ctx, r, V, hidden, tv) {
  const poster = r.pages_list[0] ? reelUrl(r.pages_list[0].path) : '';
  const mime = r.video.mime || 'video/mp4';
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:860px"><a class="muted small" href="#/reels?kind=video">← الفيديوهات</a>
    ${hidden ? H`<div class="alert bad small" style="margin-top:8px">هذا المحتوى مخفي عن الزوار.${r.hidden_reason ? ' السبب: ' + r.hidden_reason : ''}</div>` : ''}
    <div class="vp-box"><video id="vp" controls playsinline preload="metadata" poster="${poster}" controlslist="nodownload"><source src="${videoUrl(r.video.path)}" type="${mime}">متصفحك لا يدعم تشغيل الفيديو.</video></div>
    <h1 class="vp-t">${r.title}</h1>
    <div class="row wrap-r vp-row">${(() => { const a = r.author; return H`<a class="row grow" href="#/user/${a.username}" style="min-width:0;gap:10px">${avatar(a)}<div style="min-width:0"><b>${a.name}</b><div class="muted small">${ago(r.at)} · ${fmtClock(r.seconds)}</div></div></a>`; })()}
      <button class="rv-like vp-btn ${V.liked ? 'on' : ''}" data-act="reelLike" aria-pressed="${V.liked}" aria-label="إعجاب">${ic('heart')}<span id="rv-lk">${V.likes}</span></button><span class="vp-btn static" title="المشاهدات">${ic('eye')} <span id="rv-vw">${r.views}</span></span><button class="vp-btn" data-act="reelShare" aria-label="مشاركة">${ic('link')}</button><button class="vp-btn" data-act="reelMenu" aria-label="خيارات">${ic('more')}</button></div>
    ${r.caption ? H`<p class="vp-cap">${r.caption}</p>` : ''}
    <div class="sechead" style="margin-top:22px"><h2>التعليقات (<span class="js-rcm">${V.comments}</span>)</h2></div><div id="cm-box" data-cbox></div>
  </div></div>`)) { clearTimeout(tv); return; }
  reelCur = V;
  const box = $('#cm-box'); if (box) reelCmInit(box, r.id);
  onCleanup(() => { clearTimeout(tv); reelCur = null; const vp = $('#vp'); if (vp) { try { vp.pause(); } catch { } } });
}

// ----- التعليقات على الريل -----
const reelCmBump = n => { const V = reelCur; if (!V) return; V.comments = Math.max(0, (V.comments || 0) + n); $$('.js-rcm').forEach(e => { e.textContent = V.comments; }); };
function reelCmInit(box, id) { box._cm = { reel: id, page: 1, sort: 'new', onAdd: () => reelCmBump(1) }; return commentsLoad(box); }
let sheetUnbind = null;
function reelCmClose() { const sh = $('#rv-sheet'); if (sh) sh.remove(); if (sheetUnbind) { sheetUnbind(); sheetUnbind = null; } }
ACT.reelComments = () => {
  const V = reelCur; if (!V) return; if ($('#rv-sheet')) return reelCmClose();
  const sh = document.createElement('div'); sh.id = 'rv-sheet'; sh.className = 'rv-sheet';
  sh.innerHTML = String(H`<div class="rv-sh-bg" data-act="reelCmClose"></div><div class="rv-sh-box" role="dialog" aria-label="التعليقات"><div class="rv-sh-h"><b>التعليقات (<span class="js-rcm">${V.comments}</span>)</b><button class="rv-sh-x" data-act="reelCmClose" aria-label="إغلاق">${ic('x')}</button></div><div class="rv-sh-b"><div id="cm-box" data-cbox></div></div></div>`);
  document.body.appendChild(sh); sheetUnbind = bindViewport(sh);
  reelCmInit($('#cm-box', sh), V.r.id);
};
ACT.reelCmClose = () => reelCmClose();

ACT.reelLike = async el => {
  const V = reelCur; if (!V) return; if (!me) return go('#/login?next=' + encodeURIComponent(location.hash));
  if (V.r.status === 'hidden') return toast('هذا المحتوى مخفي، لا يمكن الإعجاب به.', 'bad');
  const want = !V.liked; V.liked = want; V.likes += want ? 1 : -1; paintLike(el);
  try { const x = await rpc('reel_like', { p_id: V.r.id, p_like: want }); if (x && typeof x.likes === 'number') { V.likes = x.likes; V.liked = !!x.liked; paintLike($('.rv-like')); } }
  catch (e) { V.liked = !want; V.likes += want ? -1 : 1; paintLike($('.rv-like')); throw e; }
};
function paintLike(b) { const V = reelCur; if (!V || !b) return; b.classList.toggle('on', V.liked); b.setAttribute('aria-pressed', String(V.liked)); const s = $('#rv-lk'); if (s) s.textContent = V.likes; }
ACT.reelShare = async () => {
  const V = reelCur; if (!V) return; const url = location.href.split('#')[0] + '#/reel/' + V.r.id;
  if (navigator.share) { try { await navigator.share({ title: V.r.title, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('نُسخ الرابط', 'ok'); } catch { toast(url); }
};
ACT.reelMenu = () => {
  const V = reelCur; if (!V) return; const r = V.r, staff = me && (me.role === 'reviewer' || me.role === 'owner'), mine = me && r.mine, byOwner = r.author && r.author.role === 'owner';
  modal('خيارات', H`<div class="col">
    ${!mine && !byOwner ? H`<button class="btn" data-act="reelReport">${ic('flag')} إبلاغ</button>` : ''}
    ${staff && !byOwner ? (r.status === 'hidden' ? H`<button class="btn" data-act="reelUnhide">إظهار</button>` : H`<button class="btn bad" data-act="reelHide">إخفاء</button>`) : ''}
    ${mine || (me && me.role === 'owner') ? H`<button class="btn bad" data-act="reelDelete">${ic('trash')} حذف نهائياً</button>` : ''}
    <button class="btn" data-act="reelShare">${ic('link')} نسخ الرابط</button></div>`, [{ label: 'إغلاق', value: undefined }]);
};
ACT.reelReport = () => { const V = reelCur; if (!V) return; closeModal(); if (!me) return go('#/login?next=' + encodeURIComponent(location.hash)); return reportDlg('reel', V.r.id, V.r.title); };
ACT.reelHide = async () => {
  const V = reelCur; if (!V) return; closeModal();
  const x = await askText('الإخفاء', { label: 'سبب الإخفاء (يصل صاحب المحتوى)', min: 5, ok: 'إخفاء', danger: true }); if (!x) return;
  await rpc('reel_hide', { p_id: V.r.id, p_reason: x.text }); toast('تم الإخفاء', 'ok'); render();
};
ACT.reelUnhide = async () => { const V = reelCur; if (!V) return; closeModal(); await rpc('reel_unhide', { p_id: V.r.id }); toast('أُعيد الإظهار', 'ok'); render(); };
ACT.reelDelete = async () => {
  const V = reelCur; if (!V) return; closeModal();
  if (!await confirmDlg('سيُحذف نهائياً مع ملفاته وتعليقاته ولا يمكن التراجع.', { danger: true, ok: 'حذف', title: 'حذف نهائي' })) return;
  const out = await rpc('reel_delete', { p_id: V.r.id });
  await storageRemove('reels', (out && out.paths) || []);
  if (out && out.video) await storageRemove('reelvideos', [out.video]);
  toast('تم الحذف', 'ok'); go(V.r.mine ? '#/reels?mine=1&kind=' + (V.r.kind === 'video' ? 'video' : 'pages') : '#/reels?kind=' + (V.r.kind === 'video' ? 'video' : 'pages'));
};
