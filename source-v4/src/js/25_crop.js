// ======================================================================
//  قصّ الصور في المتصفح (صورة الحساب): تحريك + تكبير + تدوير قبل الرفع
//  يعيد { blob, w, h, ext } أو null إن أُلغي. لا يرفع شيئاً بنفسه.
// ======================================================================
async function cropImage(file, { size = 256, maxBytes = 400000, title = 'اضبط صورتك' } = {}) {
  if (!/^image\/(jpeg|png|webp|gif|bmp)$/i.test(file.type || '')) throw mkErr(`«${file.name}» ليس صورة مدعومة (JPG, PNG, WebP).`, 'BAD_TYPE');
  if (file.size > 40e6) throw mkErr(`«${file.name}» كبير جداً (أكثر من 40 ميغابايت).`, 'TOO_BIG');
  const bmp = await loadBitmap(file);
  if (!bmp.width || !bmp.height) throw mkErr(`«${file.name}» صورة تالفة.`, 'BAD_IMG');

  // نسخة عمل بحد أقصى 2048 بكسل تُدوَّر عند الحاجة (تحفظ الذاكرة وتبقي الرسم سريعاً)
  const k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
  const rotated = rot => {
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k)), swap = rot % 180 !== 0;
    const c = document.createElement('canvas'); c.width = swap ? h : w; c.height = swap ? w : h;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 180); x.drawImage(bmp, -w / 2, -h / 2, w, h);
    return c;
  };

  const st = { rot: 0, zoom: 1, cx: 0, cy: 0, src: rotated(0), V: 280 };
  const ZMIN = 1, ZMAX = 4;
  const scale = () => Math.max(st.V / st.src.width, st.V / st.src.height) * st.zoom;
  const clampC = () => {
    const s = scale(), hw = st.V / (2 * s), hh = st.V / (2 * s);
    st.cx = Math.min(st.src.width - hw, Math.max(hw, st.cx)); st.cy = Math.min(st.src.height - hh, Math.max(hh, st.cy));
  };
  const reset = () => { st.zoom = 1; st.cx = st.src.width / 2; st.cy = st.src.height / 2; clampC(); };
  reset();

  const body = H`<p class="muted small">اسحب الصورة لتحريكها. كبّر بالشريط أو بإصبعين. الدائرة هي ما سيظهر للآخرين.</p>
    <div class="crop-wrap"><div class="crop-vp" id="cvp" tabindex="0" autofocus role="img" aria-label="منطقة القصّ. الأسهم للتحريك، زر الزائد والناقص للتكبير"><canvas id="cc"></canvas><span class="crop-mask"></span></div></div>
    <div class="crop-ctl"><button type="button" class="btn sm" id="czm" aria-label="تصغير">−</button><input id="cz" type="range" min="${ZMIN}" max="${ZMAX}" step="0.01" value="1" dir="ltr" aria-label="التكبير"><button type="button" class="btn sm" id="czp" aria-label="تكبير">+</button></div>
    <div class="row wrap-r" style="justify-content:center;margin-top:10px"><button type="button" class="btn sm" id="crot">${ic('refresh')} تدوير</button><button type="button" class="btn sm ghost" id="crst">إعادة الضبط</button></div>`;
  const done = modal(title, body, [{ label: 'إلغاء', value: false }, { label: 'اعتماد الصورة', cls: 'primary', value: true }]);
  const root = modalEl; if (!root) { if (bmp.close) bmp.close(); return null; }
  const vp = $('#cvp', root), cv = $('#cc', root), zr = $('#cz', root);
  st.V = Math.max(200, Math.min(280, Math.floor($('.crop-wrap', root).clientWidth) || 280));
  vp.style.width = vp.style.height = st.V + 'px';
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(st.V * dpr);
  reset();
  const ctx2 = cv.getContext('2d');
  const draw = () => {
    clampC(); const s = scale();
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0); ctx2.fillStyle = '#fff'; ctx2.fillRect(0, 0, st.V, st.V);
    ctx2.drawImage(st.src, st.V / 2 - st.cx * s, st.V / 2 - st.cy * s, st.src.width * s, st.src.height * s);
    zr.value = String(st.zoom);
  };
  // تكبير حول نقطة (mx,my) داخل النافذة: تبقى نقطة الصورة تحت الإصبع في مكانها
  const zoomAt = (z, mx = st.V / 2, my = st.V / 2) => {
    z = Math.min(ZMAX, Math.max(ZMIN, z)); const s0 = scale();
    const px = st.cx + (mx - st.V / 2) / s0, py = st.cy + (my - st.V / 2) / s0;
    st.zoom = z; const s1 = scale(); st.cx = px - (mx - st.V / 2) / s1; st.cy = py - (my - st.V / 2) / s1; draw();
  };
  const local = e => { const r = vp.getBoundingClientRect(); return { x: (e.clientX - r.left) * st.V / r.width, y: (e.clientY - r.top) * st.V / r.height }; };
  const ptrs = new Map(); let pinch = 0;
  vp.addEventListener('pointerdown', e => { vp.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, local(e)); if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } e.preventDefault(); });
  vp.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId), now = local(e); ptrs.set(e.pointerId, now);
    if (ptrs.size === 1) { const s = scale(); st.cx -= (now.x - prev.x) / s; st.cy -= (now.y - prev.y) / s; draw(); }
    else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch > 0 && d > 0) zoomAt(st.zoom * d / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = d;
    }
  });
  const up = e => { ptrs.delete(e.pointerId); pinch = 0; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); } };
  vp.addEventListener('pointerup', up); vp.addEventListener('pointercancel', up); vp.addEventListener('lostpointercapture', up);
  vp.addEventListener('wheel', e => { e.preventDefault(); const p = local(e); zoomAt(st.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1), p.x, p.y); }, { passive: false });
  vp.addEventListener('keydown', e => {
    const s = scale(), step = 12 / s; let h = true;
    if (e.key === 'ArrowLeft') st.cx -= step; else if (e.key === 'ArrowRight') st.cx += step; else if (e.key === 'ArrowUp') st.cy -= step; else if (e.key === 'ArrowDown') st.cy += step;
    else if (e.key === '+' || e.key === '=') return void (e.preventDefault(), zoomAt(st.zoom * 1.15)); else if (e.key === '-') return void (e.preventDefault(), zoomAt(st.zoom / 1.15)); else h = false;
    if (h) { e.preventDefault(); draw(); }
  });
  zr.addEventListener('input', () => zoomAt(+zr.value));
  $('#czm', root).addEventListener('click', () => zoomAt(st.zoom / 1.2)); $('#czp', root).addEventListener('click', () => zoomAt(st.zoom * 1.2));
  $('#crst', root).addEventListener('click', () => { st.rot = 0; st.src = rotated(0); reset(); draw(); });
  $('#crot', root).addEventListener('click', () => { st.rot = (st.rot + 90) % 360; st.src = rotated(st.rot); reset(); draw(); });
  draw();

  const ok = await done;
  if (ok !== true) { if (bmp.close) bmp.close(); return null; }
  // الإخراج النهائي: مربع size×size من نفس المنطقة المعروضة
  const out = document.createElement('canvas'); out.width = out.height = size;
  const ox = out.getContext('2d'), f = size / st.V, s = scale();
  ox.fillStyle = '#fff'; ox.fillRect(0, 0, size, size);
  ox.imageSmoothingQuality = 'high';
  ox.drawImage(st.src, (st.V / 2 - st.cx * s) * f, (st.V / 2 - st.cy * s) * f, st.src.width * s * f, st.src.height * s * f);
  let blob = null;
  for (let q = .88; q > .3; q -= .14) {
    blob = await new Promise(r => out.toBlob(r, 'image/webp', q));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => out.toBlob(r, 'image/jpeg', q));
    if (blob && blob.size <= maxBytes) break;
  }
  if (bmp.close) bmp.close();
  if (!blob) throw mkErr('تعذّر معالجة الصورة.', 'BAD_IMG');
  if (blob.size > maxBytes) throw mkErr('الصورة ما زالت كبيرة بعد الضغط. جرّب صورة أبسط.', 'TOO_BIG');
  return { blob, w: size, h: size, ext: blob.type === 'image/webp' ? 'webp' : 'jpg' };
}
