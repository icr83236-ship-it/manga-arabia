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
  if (path) curPath = path;
  $$('[data-m]').forEach(a => { if (navOn(curPath, a.dataset.m.split(','))) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
}
function chrome() {
  const top = $('#top'), bot = $('#bottom'); if (!top || !bot) return;
  const name = (site && site.name) || 'عالم المانجا';
  const role = me && me.role;
  const link = (href, label, m, extra) => H`<a href="${href}" data-m="${m}">${label}${extra || ''}</a>`;
  const reelsOn = !(site && site.reels_enabled === false);
  syncSkin();
  const nav = [
    link('#/', 'الرئيسية', '/'), link('#/browse', 'تصفح', '/browse,/manga'), reelsOn ? link('#/reels', 'ريلز', '/reels,/reel') : '', me ? link('#/library', 'مكتبتي', '/library') : '',
    me ? link('#/messages', 'الرسائل', '/messages', me.unread_dm ? H` <span class="badge-n" style="position:static;display:inline-grid;vertical-align:middle">${me.unread_dm}</span>` : '') : '',
    role === 'publisher' || role === 'owner' ? link('#/dash', 'لوحة الناشر', '/dash') : '',
    role === 'reviewer' || role === 'owner' ? link('#/review', 'المراجعة', '/review', (me.pending_reviews || 0) + (me.ai_notes || 0) ? H` <span class="badge-n" style="position:static;display:inline-grid;vertical-align:middle">${(me.pending_reviews || 0) + (me.ai_notes || 0)}</span>` : '') : '',
    role === 'owner' ? link('#/admin', 'الإدارة', '/admin') : ''
  ];
  top.innerHTML = String(H`<div class="wrap">
    <a class="logo" href="#/" aria-label="${name}"><i></i>${name}</a>
    <nav aria-label="التنقل الرئيسي">${nav}</nav>
    <form class="search-top" data-form="topsearch" role="search"><input type="search" name="q" placeholder="ابحث عن مانجا" aria-label="بحث" maxlength="80"></form>
    <span class="sp"></span>
    ${skinAllowed() ? H`<button class="icon-btn" data-act="skinOpen" aria-label="شكل الواجهة" title="شكل الواجهة">${ic('phone')}</button>` : ''}
    <button class="icon-btn" data-act="theme" aria-label="تبديل المظهر (فاتح / داكن)">${ic('moon')}</button>
    ${me ? H`<a class="icon-btn" href="#/notifications" aria-label="الإشعارات${me.unread ? ' (' + me.unread + ' جديد)' : ''}" data-m="/notifications">${ic('bell')}${me.unread ? H`<span class="badge-n">${me.unread > 99 ? '99+' : me.unread}</span>` : ''}</a>
      <a class="icon-btn" href="#/me" aria-label="حسابي" data-m="/me,/settings,/become-publisher">${avatar(me)}</a>`
      : H`${site && site.open_signup ? H`<a class="btn sm join-top" href="#/join">حساب جديد</a>` : ''}<a class="btn sm primary" href="#/login">دخول</a>`}
  </div>`);
  const b = (href, icon, label, m, n) => H`<a href="${href}" data-m="${m}">${ic(icon)}<span>${label}</span>${n ? H`<span class="badge-n">${n > 99 ? '99+' : n}</span>` : ''}</a>`;
  const items = me
    ? [b('#/', 'home', 'الرئيسية', '/'), b('#/browse', 'search', 'تصفح', '/browse,/manga'), reelsOn ? b('#/reels', 'reel', 'ريلز', '/reels,/reel') : '', b('#/library', 'bookmark', 'مكتبتي', '/library'), b('#/messages', 'chat', 'الرسائل', '/messages', me.unread_dm || 0),
      b('#/me', 'user', 'حسابي', '/me,/settings,/become-publisher,/dash,/review,/admin,/notifications', (me.pending_reviews || 0) + (me.ai_notes || 0) + (me.unread || 0))]
    : [b('#/', 'home', 'الرئيسية', '/'), b('#/browse', 'search', 'تصفح', '/browse,/manga'), reelsOn ? b('#/reels', 'reel', 'ريلز', '/reels,/reel') : '', b('#/login', 'user', 'دخول', '/login,/join,/me')];
  const shown = items.filter(x => String(x));
  bot.style.gridTemplateColumns = `repeat(${shown.length},1fr)`;
  bot.innerHTML = shown.map(String).join('');
  const bn = $('#banner');
  if (bn) bn.innerHTML = me && me.suspended ? String(H`<div class="wrap"><div class="alert bad" role="alert" style="margin-top:12px">حسابك موقوف ${suspUntilTxt(me.suspended_until)}. لا يمكنك التعليق أو النشر حالياً. السبب: ${me.suspend_reason || '—'}</div></div>`) : '';
  navMark();
}
FORM.topsearch = (f, v) => { go('#/browse' + qs({ q: v.q })); const i = $('input', f); if (i) i.blur(); };

// تغيّر حالة الدخول (دخول/خروج/انتهاء جلسة/تبويب آخر)
function authChanged(reason) {
  const uid = me ? me.id : null, changed = uid !== shownUid; shownUid = uid; chrome();
  if (reason === 'expired') { toast('انتهت الجلسة. سجّل الدخول من جديد.', 'bad'); render(); }
  else if (reason === 'ext' && changed) render();
}
let lastMeAt = Date.now();
async function refreshMe() {
  if (!session || document.hidden || !CONFIGURED) return;
  lastMeAt = Date.now();
  try { const m = await rpc('my_profile'); if (m && me) { me = m; chrome(); } } catch { }
  aiResume();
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

// ---------- الإقلاع ----------
let booted = false;
async function boot() {
  chrome(); netState();
  if (!CONFIGURED) return bootFail();
  showScreen(H`<div class="page"><div class="wrap">${spinner()}</div></div>`);
  try { site = await rpcAnon('site_info'); } catch (e) { return bootFail(e); }
  if (session) {
    try { await loadMe(); } catch (e) {
      if (e && e.code === 'NETWORK') return bootFail(e);
      setSession(null); me = null;
    }
  }
  shownUid = me ? me.id : null; chrome();
  // لا يوجد مالك بعد: وجّه صاحب الموقع لإنشاء حسابه
  if (site && site.has_owner === false && !location.hash.slice(1)) location.hash = '#/join';
  setTitle('');
  await render();
  aiResume();
  if (!booted) {
    booted = true;
    setInterval(refreshMe, 90000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshMe(); });
  }
  window.__mwBooted = true;
}

(function init() {
  let t = store.get('mw_theme'); if (t !== 'light' && t !== 'dark') t = 'dark'; // الهوية الأساسية داكنة؛ الاختيار يُحفظ
  applyTheme(t);
  try { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Lalezar&display=swap'; document.head.appendChild(l); } catch { }
  boot();
})();
