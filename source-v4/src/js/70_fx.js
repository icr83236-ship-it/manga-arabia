// ======================================================================
//  4.8: زجاج سائل بانكسار، تموّج اللمس، وإضافات القارئ
// ======================================================================
(function fx() {
  if (typeof window === 'undefined' || !window.addEventListener || !document.body || !document.documentElement.classList) return;
  const root = document.documentElement, ua = (navigator.userAgent || '');
  // ---------- الانكسار: خريطة إزاحة على حواف كل قطعة زجاج (كروم فقط، سفاري لا يدعمه) ----------
  if (/Chrome\//.test(ua) && !/iPhone|iPad|iPod/.test(ua)) {
    const NS = 'http://www.w3.org/2000/svg', made = new Map();
    let svg = null;
    const mapUrl = (w, h) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'), img = g.createImageData(w, h), r = Math.min(w, h) / 2, band = Math.min(18, r * .6);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const cx = Math.min(Math.max(x + .5, r), w - r), cy = Math.min(Math.max(y + .5, r), h - r);
        const dx = x + .5 - cx, dy = y + .5 - cy, d = Math.hypot(dx, dy);
        const t = Math.max(0, 1 - Math.max(0, r - d) / band), k = d ? t * t / d : 0, i = (y * w + x) * 4;
        img.data[i] = 128 - dx * k * 127; img.data[i + 1] = 128 - dy * k * 127; img.data[i + 2] = 128; img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0); return c.toDataURL();
    };
    const filterFor = (w, h) => {
      const id = 'lg-' + w + 'x' + h; if (made.has(id)) return id;
      const r = Math.min(w, h) / 2;
      if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute'; document.body.appendChild(svg); }
      const f = document.createElementNS(NS, 'filter');
      for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
      f.innerHTML = `<feImage href="${mapUrl(w, h)}" x="0" y="0" width="${w}" height="${h}" result="m" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${Math.min(40, Math.round(r * 1.2))}" xChannelSelector="R" yChannelSelector="G"/>`;
      svg.appendChild(f); made.set(id, 1); if (made.size > 40) { const old = made.keys().next().value; made.delete(old); const n = document.getElementById(old); if (n) n.remove(); }
      return id;
    };
    const SEL = '#bottom .cap,#bottom .b-search,#top .icon-btn,#top .logo';
    let t = null;
    const apply = () => {
      const on = root.dataset.os === 'ios' && !document.body.classList.contains('reading'); root.classList.toggle('lg-real', on);
      document.querySelectorAll(SEL).forEach(el => {
        const w = el.offsetWidth, h = el.offsetHeight;
        if (on && w > 20 && h > 20 && w < 1000) el.style.setProperty('--gf', `url(#${filterFor(w, h)})`);
        else el.style.removeProperty('--gf');
      });
    };
    const soon = () => { clearTimeout(t); t = setTimeout(apply, 120); };
    new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(soon).observe(root, { attributes: true, attributeFilter: ['data-os'] });
    window.addEventListener('resize', soon); soon();
  }
  // العدسة تبقى فوق التبويب المختار حتى لو تغيّر عرض الشريط بعد رسمه
  const bot = document.getElementById('bottom');
  if (bot && window.ResizeObserver) {
    const ro = new ResizeObserver(() => { const l = bot.querySelector('.lens'); if (l) delete l.dataset.set; placeLens(); });
    const watch = () => { ro.disconnect(); const c = bot.querySelector('.cap'); if (c) ro.observe(c); };
    new MutationObserver(watch).observe(bot, { childList: true }); watch();
  }
  // ---------- تموّج من مكان اللمس (أندرويد وسامسونج وشاومي وأوبو) ----------
  document.addEventListener('pointerdown', e => {
    if (!['material', 'samsung', 'xiaomi', 'oppo'].includes(root.dataset.os)) return;
    const el = e.target.closest && e.target.closest('.btn,.chip,.q-item,.dm-row,.ch-list a'); if (!el) return;
    const r = el.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2, i = document.createElement('i');
    const prev = el.style.cssText; if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.overflow = 'hidden'; i.className = 'ripple';
    i.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    el.appendChild(i); setTimeout(() => { i.remove(); if (!el.querySelector('.ripple')) el.style.cssText = prev; }, 600);
  }, { passive: true });

  // ---------- القارئ: شريط التقدم، تمرير تلقائي، مشاركة، ونقرتان للمفضلة ----------
  let auto = 0;
  const stopAuto = () => { cancelAnimationFrame(auto); auto = 0; const b = document.getElementById('rdauto'); if (b) { b.classList.remove('on'); b.textContent = '▶'; } };
  const startAuto = () => {
    let last = performance.now(), acc = 0;
    const step = now => { acc += (now - last) * .07; last = now; const px = Math.floor(acc); if (px) { window.scrollBy(0, px); acc -= px; } if (innerHeight + scrollY >= root.scrollHeight - 2 || !R) return stopAuto(); auto = requestAnimationFrame(step); };
    auto = requestAnimationFrame(step); const b = document.getElementById('rdauto'); b.classList.add('on'); b.textContent = '❚❚';
  };
  const onScroll = () => {
    const p = document.getElementById('rdprog'); if (!p) return;
    const end = document.getElementById('rdend'), max = (end && !end.hidden ? end.offsetTop : root.scrollHeight) - innerHeight;
    p.style.transform = 'scaleX(' + Math.min(1, Math.max(0, max > 0 ? scrollY / max : 1)) + ')';
    const cm = document.getElementById('rdcm'), fabs = document.getElementById('rdfabs'), atCm = cm && !cm.hidden && cm.getBoundingClientRect().top < innerHeight * .8;
    if (fabs) fabs.classList.toggle('off', !!atCm);
    if (atCm) { const f = document.getElementById('rdfoot'); if (f) f.classList.add('off'); }
  };
  window.addEventListener('scroll', () => requestAnimationFrame(onScroll), { passive: true });
  new MutationObserver(() => {
    const bar = document.getElementById('rdbar');
    if (!bar) { if (auto) stopAuto(); document.querySelectorAll('.rd-prog,.rd-fabs').forEach(x => x.remove()); return; }
    if (document.getElementById('rdfabs')) return;
    stopAuto(); document.querySelectorAll('.rd-prog').forEach(x => x.remove());
    const view = document.getElementById('view');
    const autoBtn = document.getElementById('rdv') ? H`<button type="button" id="rdauto" aria-label="تمرير تلقائي">▶</button>` : '';
    view.insertAdjacentHTML('beforeend', String(H`<div class="rd-prog" id="rdprog"></div><div class="rd-fabs" id="rdfabs">${autoBtn}<button type="button" id="rdshare" aria-label="مشاركة">⤴</button></div>`));
  }).observe(document.getElementById('view'), { childList: true });
  document.addEventListener('click', async e => {
    if (e.target.closest('#rdauto')) return auto ? stopAuto() : startAuto();
    if (e.target.closest('#rdshare')) {
      try { if (navigator.share) await navigator.share({ title: document.title, url: location.href }); else { await navigator.clipboard.writeText(location.href); toast('نُسخ الرابط', 'ok'); } } catch { }
    }
  });
  ['touchstart', 'wheel'].forEach(ev => window.addEventListener(ev, e => { if (auto && !(e.target.closest && e.target.closest('#rdfabs'))) stopAuto(); }, { passive: true }));
  let lastTap = 0;
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('#rdv .pg') || e.target.closest('button,a')) return;
    const now = Date.now(); if (now - lastTap > 350) { lastTap = now; return; } lastTap = 0;
    const h = document.createElement('div'); h.className = 'burst'; h.textContent = '♥'; h.style.left = e.clientX + 'px'; h.style.top = e.clientY + 'px'; document.body.appendChild(h); setTimeout(() => h.remove(), 950);
    if (me && R && !R.preview) rpc('lib_set', { p_manga: R.mid, p_patch: { favorite: true } }).then(() => toast('أُضيفت إلى المفضلة', 'ok')).catch(() => { });
  });
})();
