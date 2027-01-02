// ======================================================================
//  الهيكل العام (الشريط العلوي والسفلي)، المظهر، شاشات الإعداد والأخطاء، الإقلاع
// ======================================================================

// ---------- المظهر ----------
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  themeBar();
}
ACT.theme = () => { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; store.set('mw_theme', t); applyTheme(t); };
ACT.skip = () => { const v = $('#view'); if (v) { v.focus(); v.scrollIntoView(); } };

// ---------- التنقل ----------
let curPath = '/', shownUid;
const navOn = (path, list) => list.some(p => p === '/' ? path === '/' : (path === p || path.startsWith(p + '/')));
function navMark(path) {
  if (path) { curPath = path; document.body.classList.remove('nav-min'); }
  $$('[data-m]').forEach(a => { if (navOn(curPath, a.dataset.m.split(','))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  placeLens();
}
// العدسة المنزلقة تحت العنصر المختار في الشريط السفلي (تظهر في الأشكال التي تستعملها)
function placeLens() {
  const bot = $('#bottom'), lens = bot && $('.lens', bot); if (!lens || (bot.classList && bot.classList.contains('scrub'))) return;
  const a = $('a[aria-current]', bot), host = lens.offsetParent;
  if (!a || !host || (document.documentElement.dataset.os === 'ios' && a.classList.contains('b-search'))) { lens.style.opacity = '0'; return; }
  const h = host.getBoundingClientRect(), r = a.getBoundingClientRect(); if (!r.width) return;
  // قياس غير متأثر بتصغير الشريط
  const k = h.width / (host.offsetWidth || h.width || 1);
  const first = !lens.dataset.set; if (first) lens.style.transition = 'none';
  lens.style.opacity = '1'; lens.style.width = (r.width / k - 4) + 'px'; lens.style.transform = `translateX(${(r.left - h.left) / k - host.clientLeft + 2}px)`;
  if (first) { lens.dataset.set = '1'; void lens.offsetWidth; lens.style.transition = ''; }
}
window.addEventListener('resize', () => { const l = $('#bottom .lens'); if (l) delete l.dataset.set; placeLens(); });
// الشريط يصغر عند النزول (آيفون)، والضوء يتبع موضع اللمس
let lastNavY = 0;
window.addEventListener('scroll', () => { const y = window.scrollY; if (Math.abs(y - lastNavY) < 14) return; document.body.classList.toggle('nav-min', y > lastNavY && y > 140); lastNavY = y; }, { passive: true });
document.addEventListener('pointerdown', e => {
  const el = e.target.closest && e.target.closest('.btn,.chip,#bottom'); if (!el) return;
  const r = el.getBoundingClientRect(); el.style.setProperty('--tx', (e.clientX - r.left) + 'px'); el.style.setProperty('--ty', (e.clientY - r.top) + 'px');
  el.classList.add('lit'); setTimeout(() => el.classList.remove('lit'), 450);
}, { passive: true });
function chrome() {
  const top = $('#top'), bot = $('#bottom'); if (!top || !bot) return;
  const name = (site && site.name) || 'عالم المانجا';
  const role = me && me.role;
  const link = (href, label, m, extra, icon) => H`<a href="${href}" data-m="${m}">${icon ? ic(icon) : ''}${label}${extra || ''}</a>`;
  const reelsOn = !(site && site.reels_enabled === false);
  syncSkin();
  const nav = [
    link('#/', 'الرئيسية', '/', '', 'home'), link('#/browse', 'تصفح', '/browse,/manga', '', 'search'), reelsOn ? link('#/reels', 'ريلز', '/reels,/reel', '', 'reel') : '', me ? link('#/library', 'مكتبتي', '/library', '', 'bookmark') : '',
    me ? link('#/messages', 'الرسائل', '/messages', me.unread_dm ? H` <span class="badge-n" style="position:static;display:inline-grid;vertical-align:middle">${me.unread_dm}</span>` : '', 'chat') : '',
    role === 'publisher' || role === 'owner' ? link('#/dash', 'لوحة الناشر', '/dash', '', 'upload') : '',
    role === 'reviewer' || role === 'owner' ? link('#/review', 'المراجعة', '/review', (me.pending_reviews || 0) + (me.ai_notes || 0) ? H` <span class="badge-n" style="position:static;display:inline-grid;vertical-align:middle">${(me.pending_reviews || 0) + (me.ai_notes || 0)}</span>` : '', 'shield') : '',
    role === 'owner' ? link('#/admin', 'الإدارة', '/admin', '', 'gear') : ''
  ];
  top.innerHTML = String(H`<div class="wrap">
    <a class="logo" href="#/" aria-label="${name}"><i></i>${name}</a>
    <nav aria-label="التنقل الرئيسي">${nav}</nav>
    <form class="search-top" data-form="topsearch" role="search"><input type="search" name="q" placeholder="ابحث عن مانجا" aria-label="بحث" maxlength="80"></form>
    <span class="sp"></span>
    <div class="tools">${skinAllowed() ? H`<button class="icon-btn" data-act="skinOpen" aria-label="شكل الواجهة" title="شكل الواجهة">${ic('phone')}</button>` : ''}
    <button class="icon-btn" data-act="theme" aria-label="تبديل المظهر (فاتح / داكن)">${ic('moon')}</button>
    ${me ? H`<a class="icon-btn" href="#/notifications" aria-label="الإشعارات${me.unread ? ' (' + me.unread + ' جديد)' : ''}" data-m="/notifications">${ic('bell')}${me.unread ? H`<span class="badge-n">${me.unread > 99 ? '99+' : me.unread}</span>` : ''}</a>
      <a class="icon-btn" href="#/me" aria-label="حسابي" data-m="/me,/settings,/become-publisher">${avatar(me)}</a>`
      : H`${site && site.open_signup ? H`<a class="btn sm join-top" href="#/join">حساب جديد</a>` : ''}<a class="btn sm primary" href="#/login">دخول</a>`}</div>
  </div>`);
  const b = (href, icon, label, m, n) => H`<a class="b-${icon}" href="${href}" data-m="${m}">${ic(icon)}<span>${label}</span>${n ? H`<span class="badge-n">${n > 99 ? '99+' : n}</span>` : ''}</a>`;
  const items = me
    ? [b('#/', 'home', 'الرئيسية', '/'), b('#/browse', 'search', 'تصفح', '/browse,/manga'), reelsOn ? b('#/reels', 'reel', 'ريلز', '/reels,/reel') : '', b('#/library', 'bookmark', 'مكتبتي', '/library'), b('#/messages', 'chat', 'الرسائل', '/messages', me.unread_dm || 0),
      b('#/me', 'user', 'حسابي', '/me,/settings,/become-publisher,/dash,/review,/admin,/notifications', (me.pending_reviews || 0) + (me.ai_notes || 0) + (me.unread || 0))]
    : [b('#/', 'home', 'الرئيسية', '/'), b('#/browse', 'search', 'تصفح', '/browse,/manga'), reelsOn ? b('#/reels', 'reel', 'ريلز', '/reels,/reel') : '', b('#/login', 'user', 'دخول', '/login,/join,/me')];
  const shown = items.filter(x => String(x));
  bot.style.gridTemplateColumns = `repeat(${shown.length},1fr)`;
  bot.style.setProperty('--n', shown.length);
  bot.innerHTML = '<div class="cap"><i class="lens" aria-hidden="true"></i>' + shown.map(String).join('') + '</div>';
  const bn = $('#banner');
  if (bn) bn.innerHTML = me && me.suspended ? String(H`<div class="wrap"><div class="alert bad" role="alert" style="margin-top:12px">حسابك موقوف ${suspUntilTxt(me.suspended_until)}. لا يمكنك التعليق أو النشر حالياً. السبب: ${me.suspend_reason || '—'}</div></div>`) : '';
  navMark();
}
FORM.topsearch = (f, v) => { go('#/browse' + qs({ q: v.q })); const i = $('input', f); if (i) i.blur(); };

// تغيّر حالة الدخول (دخول/خروج/انتهاء جلسة/تبويب آخر)
function authChanged(reason) {
  const uid = me ? me.id : null, changed = uid !== shownUid; shownUid = uid; if (changed || reason !== 'ext') memoDrop(); chrome(); warmSoon(900);
  if (reason === 'login') setTimeout(() => checkGifts(true), 700);
  if (reason === 'expired') { toast('انتهت الجلسة. سجّل الدخول من جديد.', 'bad'); render(); }
  else if (reason === 'ext' && changed) render();
}
let lastMeAt = Date.now();
async function refreshMe() {
  if (!session || document.hidden || !CONFIGURED) return;
  lastMeAt = Date.now();
  try { const m = await rpc('my_profile'); if (m && me) { if (m.role !== me.role || m.age_band !== me.age_band) memoDrop(); me = m; chrome(); } } catch { }
  aiResume();
  checkGifts();
  if (!booted && appOld()) toast('يوجد تحديث للتطبيق، تلقاه في صفحة «حسابي».', 'ok');
}

// ---------- الاتصال ----------
function netState() { const n = $('#netbar'); if (n) { n.hidden = navigator.onLine !== false; } }
// إعدادات الموقع (الاسم، التصنيفات، إيقاف التعليقات...) تتحدّث عند التنقّل بعد 45 ثانية على الأقل، فلا يحتاج أحد لإعادة فتح الموقع
let lastSiteAt = Date.now();
async function refreshSite() {
  if (document.hidden || !CONFIGURED) return; lastSiteAt = Date.now();
  try { const s = await rpcAnon('site_info'); if (s) { const nameChanged = !site || s.name !== site.name; site = s; if (syncSkin() || nameChanged) chrome(); } } catch { }
}
window.addEventListener('hashchange', () => { if (me && Date.now() - lastMeAt > 20000) refreshMe(); if (Date.now() - lastSiteAt > 45000) refreshSite(); });
window.addEventListener('offline', netState);
window.addEventListener('online', () => { netState(); toast('عاد الاتصال', 'ok'); refreshMe(); });
window.addEventListener('unhandledrejection', e => { const r = e.reason; if (r && r.code && r.code !== 'ABORT') { console.error(r); toast(r.message || 'حدث خطأ', 'bad'); } else console.error(r); });

// ---------- شاشات الإعداد والأخطاء ----------
const SETUP_SQL_HELP = `لم يتم تثبيت قاعدة البيانات بعد: افتح مشروع Supabase ← SQL Editor ← New query، والصق ملف schema.sql كاملاً ثم اضغط Run.`;
function showScreen(html) { $('#view').innerHTML = String(html); document.body.classList.remove('reading'); window.scrollTo(0, 0); }
function bootFail(e) {
  const code = e && e.code;
  if (!CONFIGURED) {
    return showScreen(H`<div class="page"><div class="wrap"><div class="panel setup"><h1>الموقع غير مربوط بقاعدة بيانات</h1><p class="muted" style="margin-top:8px">هذه النسخة لا تحتوي عنوان مشروع Supabase ولا المفتاح العام (anon public). أنشئ النسخة من جديد مع القيمتين ثم أعد رفع الملف.</p></div></div></div>`);
  }
  if (code === 'NO_FUNC') {
    return showScreen(H`<div class="page"><div class="wrap"><div class="panel setup"><h1>قاعدة البيانات غير جاهزة</h1><p style="margin-top:8px">${SETUP_SQL_HELP}</p><p class="muted small" style="margin-top:8px">بعد التشغيل الناجح أعد تحميل هذه الصفحة.</p><button class="btn primary" data-act="retryBoot" style="margin-top:14px">أعد المحاولة</button></div></div></div>`);
  }
  if (e && (e.status === 401 || e.status === 403) && code !== 'FORBIDDEN') {
    return showScreen(H`<div class="page"><div class="wrap"><div class="panel setup"><h1>مفتاح الربط غير صحيح</h1><p style="margin-top:8px">رفض Supabase المفتاح المضمَّن في الموقع. تأكد أنك نسخت المفتاح المسمّى <span class="kbd">anon public</span> كاملاً من Project Settings ← API، وليس مفتاحاً آخر.</p></div></div></div>`);
  }
  showScreen(H`<div class="page"><div class="wrap"><div class="panel setup"><h1>${code === 'NETWORK' ? 'لا يوجد اتصال' : 'تعذّر تشغيل الموقع'}</h1><p class="muted" style="margin-top:8px">${(e && e.message) || 'حدث خطأ غير متوقع.'}</p><button class="btn primary" data-act="retryBoot" style="margin-top:14px">أعد المحاولة</button></div></div></div>`);
}
ACT.retryBoot = () => boot();

// ---------- التحميل المسبق ----------
function prefetchHref(h) {
  const m = /^#\/(manga|read)\/([0-9a-f-]{36})/i.exec(h);
  if (m) return m[1] === 'manga' ? prefetch('get_manga', { p_id: m[2] }) : prefetchChapter(m[2]);
  if (h === '#/') { prefetch('home_data'); if (me) prefetch('continue_reading', { p_limit: 10 }); }
  else if (h === '#/browse') prefetch('search_manga', browseArgs({}));
  else if (h === '#/library' && me) prefetch('lib_list', { p_shelf: 'all', p_page: 1 });
  else if (h === '#/messages' && me) prefetch('dm_list', { p_page: 1, p_filter: 'all' });
  else if (h === '#/notifications' && me) prefetch('notif_list', { p_page: 1 });
  else if (h === '#/reels') prefetch('reel_list', { p_sort: 'new', p_page: 1, p_mine: false, p_kind: 'pages' });
}
// بعد ظهور الرئيسية: نجهّز بهدوء الصفحات الأرجح فتحها (إلا إذا كان الجهاز بوضع توفير البيانات)
let warmTimer = null, warmWorks = [], detailTimer = null;
function warmUp(works) {
  warmWorks = works.slice(0, 4).map(m => m.id);
  const c = navigator.connection; if (c && (c.saveData || /2g|3g/.test(c.effectiveType || ''))) return; // شبكة بطيئة: لا نزاحمها
  clearTimeout(detailTimer);
  detailTimer = setTimeout(() => { if (!document.hidden) warmWorks.forEach(id => prefetch('get_manga', { p_id: id }, true)); }, 2500);
}
// نجهّز كل الصفحات مسبقاً حتى يكون التنقل بلا انتظار
function warmSoon(ms = 300) {
  if (typeof setTimeout !== 'function') return;
  clearTimeout(warmTimer);
  warmTimer = setTimeout(() => {
    if (document.hidden || !site || (navigator.connection && navigator.connection.saveData)) return;
    const get = (fn, args) => prefetch(fn, args, true);
    get('home_data');
    get('search_manga', browseArgs({}));
    if (reelsEnabled()) get('reel_list', { p_sort: 'new', p_page: 1, p_mine: false, p_kind: 'pages' });
    if (me) {
      get('continue_reading', { p_limit: 10 });
      get('lib_list', { p_shelf: 'all', p_page: 1 });
      get('dm_list', { p_page: 1, p_filter: 'all' });
      get('notif_list', { p_page: 1 });
    }
    setTimeout(memoSave, 3000);
  }, ms);
}
window.addEventListener('pagehide', () => memoSave());
document.addEventListener('visibilitychange', () => { if (document.hidden) memoSave(); });

// ---------- الإقلاع ----------
let booted = false;
// آخر إعدادات وملف شخصي محفوظان على الجهاز: يفتح الموقع فوراً ثم يتأكد من الخادم بالخلفية (الصلاحيات الحقيقية يفرضها الخادم دائماً)
const BOOT_STORE = 'mw_boot1';
function bootSave() { if (site) store.set(BOOT_STORE, JSON.stringify({ uid: (session && session.uid) || null, site, me: me || null })); }
function bootRestore() {
  const c = store.json(BOOT_STORE, null);
  if (!c || !c.site || c.site.has_owner === false || c.uid !== ((session && session.uid) || null) || (session && !c.me)) return false;
  site = c.site; me = session ? c.me : null; return true;
}
const accessKey = m => m ? [m.id, m.role, m.age_band, m.suspended].join('|') : '';
// ما يؤثر على محتوى الصفحة: كل الحساب ما عدا العدّادات المتغيرة
const pageKey = m => { if (!m) return ''; const { unread, unread_dm, pending_reviews, open_reports, ai_notes, ...rest } = m; return JSON.stringify(rest); };
async function revalidate(pSite, pMe) {
  const siteWas = JSON.stringify(site), meWas = JSON.stringify(me), accessWas = accessKey(me), pageWas = pageKey(me);
  try { const s = await pSite; if (s) site = s; } catch { if (pMe) await pMe; return; } // بلا إنترنت: نبقى على المحفوظ
  if (pMe) { const e = await pMe; if (e && e.code !== 'NETWORK') { setSession(null); me = null; } }
  shownUid = me ? me.id : null;
  const access = accessKey(me) !== accessWas, changed = JSON.stringify(site) !== siteWas;
  if (access) memoDrop();
  if (access || changed || JSON.stringify(me) !== meWas) chrome();
  bootSave();
  if (access || changed || pageKey(me) !== pageWas) softRender(navTok);
}
function bootDone() {
  aiResume();
  if (!booted && appOld()) toast('يوجد تحديث للتطبيق، تلقاه في صفحة «حسابي».', 'ok');
  if (!booted) {
    booted = true;
    setInterval(refreshMe, 90000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshMe(); else bootSave(); });
    window.addEventListener('pagehide', bootSave);
  }
  warmSoon(600);
  setTimeout(checkGifts, 1200);
  window.__mwBooted = true;
}
async function boot() {
  chrome(); netState();
  if (!CONFIGURED) return bootFail();
  const cached = !booted && bootRestore();
  if (!cached) showScreen(skeleton(parseHash().path));
  // كل طلبات الإقلاع معاً (رحلة واحدة للخادم بدل ثلاث متتالية)
  const pSite = rpcAnon('site_info');
  const pMe = session ? loadMe().then(() => null, e => e) : null;
  if (parseHash().path === '/') prefetch('home_data');
  if (cached) {
    shownUid = me ? me.id : null; chrome(); setTitle('');
    bootPending = revalidate(pSite, pMe).catch(e => console.error(e)).finally(() => { bootPending = null; });
    await render(); return bootDone();
  }
  try { site = await pSite; } catch (e) { return bootFail(e); }
  if (pMe) {
    const e = await pMe;
    if (e) {
      if (e.code === 'NETWORK') return bootFail(e);
      setSession(null); me = null; memoDrop();
    }
  }
  shownUid = me ? me.id : null; chrome();
  // لا يوجد مالك بعد: وجّه صاحب الموقع لإنشاء حسابه
  if (site && site.has_owner === false && !location.hash.slice(1)) location.hash = '#/join';
  setTitle(''); bootSave();
  await render();
  bootDone();
}

// ---------- عامل الخدمة: فتح فوري من الجهاز، وتحديث يتفعّل وحده ----------
function swStart() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const sw = navigator.serviceWorker, had = !!sw.controller;
  let touched = false, pending = false;
  const touch = () => { touched = true; };
  addEventListener('pointerdown', touch, { once: true, passive: true }); addEventListener('keydown', touch, { once: true });
  const apply = () => { let last = 0; try { last = +sessionStorage.getItem('mw_upd') || 0; } catch { } if (Date.now() - last < 60000) return; try { sessionStorage.setItem('mw_upd', Date.now()); } catch { } location.reload(); };
  sw.addEventListener('controllerchange', () => {
    if (!had) return; // أول تثبيت وليس تحديثاً
    if (!touched && performance.now() < 15000) return apply(); // لسّه بأول ثواني الفتح: نحدّث فوراً
    pending = true; // وإلا ننتظر أول تنقّل حتى لا نقطع القراءة أو الكتابة
    toast('نزل تحديث جديد، يتفعّل مع أول تنقّل', 'ok');
  });
  addEventListener('hashchange', () => { if (pending && !leaveGuard) apply(); });
  const start = () => sw.register('sw.js').then(reg => { document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => { }); }); }).catch(() => { });
  if (document.readyState === 'complete') setTimeout(start, 1200); else addEventListener('load', () => setTimeout(start, 1200));
}

(function init() {
  let t = store.get('mw_theme'); if (t !== 'light' && t !== 'dark') t = 'dark'; // الهوية الأساسية داكنة؛ الاختيار يُحفظ
  applyTheme(t);
  // لمس الرابط يبدأ التحميل قبل أن يرفع المستخدم إصبعه
  document.addEventListener('pointerdown', e => { const a = e.target.closest && e.target.closest('a[href^="#/"]'); if (a && site) prefetchHref(a.getAttribute('href')); }, { passive: true });
  try { const l = document.createElement('link'); l.rel = 'stylesheet'; l.crossOrigin = 'anonymous'; l.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Lalezar&display=swap'; document.head.appendChild(l); } catch { }
  boot();
  swStart();
})();
