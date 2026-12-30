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
    const mapUrl = (w, h, r) => {
      const c = document.createElement('canvas'), cw = Math.ceil(w / 2), ch = Math.ceil(h / 2); c.width = cw; c.height = ch;
      const g = c.getContext('2d'), img = g.createImageData(cw, ch), band = Math.max(10, Math.min(26, r, Math.min(w, h) * .4));
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const px = (x + .5) * w / cw, py = (y + .5) * h / ch;
        const cx = Math.min(Math.max(px, r), w - r), cy = Math.min(Math.max(py, r), h - r);
        const dx = px - cx, dy = py - cy, d = Math.hypot(dx, dy);
        const t = Math.max(0, 1 - Math.max(0, r - d) / band), k = d ? t * t / d : 0, i = (y * cw + x) * 4;
        img.data[i] = 128 - dx * k * 127; img.data[i + 1] = 128 - dy * k * 127; img.data[i + 2] = 128; img.data[i + 3] = 255;
      }
      g.putImageData(img, 0, 0); return c.toDataURL();
    };
    const filterFor = (w, h, rad) => {
      const r = rad == null ? Math.min(w, h) / 2 : Math.min(Math.max(14, Math.round(rad)), Math.floor(Math.min(w, h) / 2));
      const id = 'lg-' + w + 'x' + h + 'r' + Math.round(r); if (made.has(id)) return id;
      if (!svg) { svg = document.createElementNS(NS, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute'; document.body.appendChild(svg); }
      const f = document.createElementNS(NS, 'filter');
      for (const [k, v] of Object.entries({ id, x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' })) f.setAttribute(k, v);
      f.innerHTML = `<feImage href="${mapUrl(w, h, Math.min(r, w / 2, h / 2))}" x="0" y="0" width="${w}" height="${h}" result="m" preserveAspectRatio="none"/><feDisplacementMap in="SourceGraphic" in2="m" scale="${Math.max(20, Math.min(44, Math.round(r * 1.3)))}" xChannelSelector="R" yChannelSelector="G"/>`;
      svg.appendChild(f); made.set(id, 1);
      if (made.size > 90) for (const old of made.keys()) { if (made.size <= 90) break; if (old !== id && !document.querySelector(`[style*="#${old})"]`)) { made.delete(old); const n = document.getElementById(old); if (n) n.remove(); } }
      return id;
    };
    const SEL = '#bottom .cap,#bottom .b-search,#top .icon-btn,#top .logo';
    // كل زر وحقل وبطاقة صغيرة: عدسة خاصة به، تُركَّب فقط وهو ظاهر على الشاشة (حتى لا يثقل الهاتف)
    const GLASS = '#view .btn,#view .chip,#view .tabs,#view .rtabs,#view .rtabs a,#view .q-item,#view .cont a,#view .ch-list,#view .panel,#view .stat,#view .wcard,#view .slide,#view .mcard,#view .dm-row,#view .empty,#view .cm,#view .alert,#view .vp-btn,#view select,#view textarea,#view input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]),#view .rd-bar,#view .rd-foot,.rd-fabs button,.modal,.modal .btn,.toast';
    const MAXW = 900, MAXH = 560, MAXN = 48, seen = new Set(), watched = new WeakSet();
    const lensOff = el => el.style.removeProperty('--lens');
    const lensOn = el => {
      const w = el.offsetWidth, h = el.offsetHeight;
      if (w < 24 || h < 20 || w > MAXW || h > MAXH) return lensOff(el);
      const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      el.style.setProperty('--lens', `url(#${filterFor(w, h, Math.min(rad, w / 2, h / 2))})`);
    };
    const io = window.IntersectionObserver ? new IntersectionObserver(es => es.forEach(e => {
      const el = e.target;
      if (e.isIntersecting && root.dataset.os === 'ios' && (seen.has(el) || seen.size < MAXN)) { seen.add(el); lensOn(el); } else { seen.delete(el); lensOff(el); }
    })) : null;
    const lenses = on => {
      if (!io) return;
      for (const el of seen) if (!el.isConnected) seen.delete(el);
      document.querySelectorAll(GLASS).forEach(el => {
        if (!on) { if (watched.has(el)) { io.unobserve(el); watched.delete(el); } seen.delete(el); return lensOff(el); }
        if (!watched.has(el)) { watched.add(el); io.observe(el); } else if (seen.has(el)) lensOn(el);
      });
    };
    let t = null;
    const apply = () => {
      const on = root.dataset.os === 'ios'; root.classList.toggle('lg-real', on);
      document.querySelectorAll(SEL).forEach(el => {
        const w = el.offsetWidth, h = el.offsetHeight;
        if (on && w > 20 && h > 20 && w < 1000) el.style.setProperty('--gf', `url(#${filterFor(w, h)})`);
        else el.style.removeProperty('--gf');
      });
      lenses(on);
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
  // ---------- السحب على الشريط السفلي: اضغط واسحب، والزجاج يتبع الإصبع، ويُفتح ما ترفع إصبعك عنده ----------
  // للأشكال ذات الشريط الزجاجي العائم فقط (ليس بكسل ولا التصميم الأصلي)
  if (bot) {
    const SCRUB = ['ios', 'samsung', 'xiaomi', 'oppo', 'realme', 'oneplus', 'vivo', 'huawei', 'honor', 'infinix', 'tecno', 'motorola', 'nothing', 'nokia', 'sony', 'rog', 'lenovo'];
    let s = null, swallow = 0;
    const can = () => SCRUB.includes(root.dataset.os) && innerWidth < 860;
    const links = () => Array.from(bot.querySelectorAll('a[href]')).filter(a => a.offsetWidth);
    const apart = a => root.dataset.os === 'ios' && a.classList.contains('b-search'); // زر البحث المنفصل في آيفون
    const nearest = x => { let best = null, d = Infinity; for (const a of links()) { const r = a.getBoundingClientRect(), dd = x < r.left ? r.left - x : x > r.right ? x - r.right : 0; if (dd < d) { d = dd; best = a; } } return best; };
    const lensTo = (a, x, stretch) => {
      const lens = bot.querySelector('.lens'); if (!lens || !lens.offsetParent) return;
      if (apart(a)) { lens.style.opacity = '0'; return; }
      const host = lens.offsetParent, h = host.getBoundingClientRect(), k = h.width / (host.offsetWidth || h.width || 1), r = a.getBoundingClientRect();
      const tabs = links().filter(n => !apart(n)).map(n => n.getBoundingClientRect());
      const lo = Math.min(...tabs.map(n => n.left)), hi = Math.max(...tabs.map(n => n.right));
      const cx = x == null ? r.left + r.width / 2 : Math.min(hi - r.width / 2, Math.max(lo + r.width / 2, x));
      lens.style.opacity = '1'; lens.style.width = (r.width / k - 4) + 'px';
      // التكبير داخل transform بعد الإزاحة، حتى لا يضرب المسافة فتتأخر الزجاجة عن الإصبع
      const at = `translateX(${(cx - r.width / 2 - h.left) / k - host.clientLeft + 2}px)`;
      lens.style.transform = x == null ? at : `${at} scale(${1.06 + stretch}, ${1.14 - stretch / 3})`;
    };
    const move = x => {
      const hot = nearest(x); if (!hot) return;
      if (hot !== s.hot) { if (s.hot) { s.hot.classList.remove('hot'); try { if (navigator.vibrate) navigator.vibrate(6); } catch { } } hot.classList.add('hot'); s.hot = hot; }
      const stretch = Math.min(.24, Math.abs(x - s.px) / 60); s.px = x; lensTo(hot, x, stretch);
      clearTimeout(s.rest); s.rest = setTimeout(() => { if (s && s.on) lensTo(s.hot, s.x, 0); }, 90); // ترجع لشكلها لما يوقف الإصبع
    };
    const start = () => { if (!s || s.on) return; clearTimeout(s.timer); s.on = true; bot.classList.add('scrub'); try { bot.setPointerCapture(s.id); } catch { } move(s.x); };
    const end = go => {
      if (!s) return; const { on, hot, timer, rest } = s; clearTimeout(timer); clearTimeout(rest); s = null; if (!on) return;
      const lens = bot.querySelector('.lens');
      if (go && hot) lensTo(hot, null);
      if (hot) hot.classList.remove('hot');
      bot.classList.remove('scrub');
      if (go && hot) hot.click(); else placeLens();
      swallow = performance.now() + 400; // النقرة التي يولّدها المتصفح بعد الرفع لا تُحسب مرتين
    };
    bot.addEventListener('pointerdown', e => { if (!can() || e.button > 0 || s) return; s = { id: e.pointerId, x0: e.clientX, x: e.clientX, px: e.clientX, on: false, hot: null, timer: setTimeout(start, 230) }; }, { passive: true });
    window.addEventListener('pointermove', e => { if (!s || e.pointerId !== s.id) return; s.x = e.clientX; if (!s.on && Math.abs(e.clientX - s.x0) > 8) start(); else if (s.on) move(e.clientX); }, { passive: true });
    window.addEventListener('pointerup', e => { if (!s || e.pointerId !== s.id) return; end(e.clientY > bot.getBoundingClientRect().top - 60); }, { passive: true });
    window.addEventListener('pointercancel', e => { if (s && e.pointerId === s.id) end(false); }, { passive: true });
    document.addEventListener('click', e => { if (swallow && performance.now() < swallow) { swallow = 0; e.preventDefault(); e.stopPropagation(); } }, true);
    bot.addEventListener('contextmenu', e => { if (can()) e.preventDefault(); });
    bot.addEventListener('dragstart', e => e.preventDefault());
  }
  // ---------- تموّج من مكان اللمس (أندرويد وسامسونج وشاومي وأوبو) ----------
  document.addEventListener('pointerdown', e => {
    if (!['material', 'samsung', 'xiaomi', 'oppo', 'realme', 'honor', 'motorola', 'tecno', 'nokia'].includes(root.dataset.os)) return;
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
