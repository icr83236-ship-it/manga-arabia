// ======================================================================
//  عالم المانجا 4.0 — النواة: أدوات، عميل Supabase، مسار الصفحات، نوافذ
// ======================================================================
const CFG = window.MW_CONFIG || {};
const CONFIGURED = !!(CFG.url && CFG.key);
const BASE = String(CFG.url || '').replace(/\/+$/, '');
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

// ---------- هروب HTML آلي: كل قيمة تُهرَّب إلا إذا كانت Safe ----------
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = s => new Safe(String(s));
const val = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join('') : (v === false || v == null) ? '' : esc(v);
const H = (st, ...v) => new Safe(st.reduce((a, s, i) => a + s + (i < v.length ? val(v[i]) : ''), ''));

// ---------- تخزين محلي آمن ----------
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } },
  json(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } }
};

// ---------- أدوات عامة ----------
const nowS = () => Math.floor(Date.now() / 1000);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fmtN(n) { n = +n || 0; if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + ' مليون'; if (n >= 1e4) return Math.round(n / 1e3) + ' ألف'; if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + ' ألف'; return String(n); }
const dtf = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });
const dtt = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const fmtDate = t => t ? dtf.format(new Date(t)) : '—';
const fmtDT = t => t ? dtt.format(new Date(t)) : '—';
function ago(t) {
  if (!t) return '';
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (s < 60) return 'الآن';
  if (s < 3600) return 'قبل ' + Math.floor(s / 60) + ' د';
  if (s < 86400) return 'قبل ' + Math.floor(s / 3600) + ' س';
  if (s < 86400 * 30) return 'قبل ' + Math.floor(s / 86400) + ' يوم';
  return fmtDate(t);
}
const numStr = n => { n = +n; return Number.isInteger(n) ? String(n) : String(+n.toFixed(2)); };
const LANGS = { ar: 'العربية', en: 'الإنجليزية', ja: 'اليابانية', ko: 'الكورية', zh: 'الصينية', fa: 'الفارسية', tr: 'التركية', fr: 'الفرنسية', es: 'الإسبانية', id: 'الإندونيسية' };
const WORK = { ongoing: 'مستمرة', completed: 'مكتملة', hiatus: 'متوقفة مؤقتاً' };
const STATUS_AR = { draft: 'مسودة', pending: 'قيد المراجعة', changes_requested: 'مطلوب تعديل', approved: 'منشورة', published: 'منشور', rejected: 'مرفوض', archived: 'مؤرشف' };
const ROLE_AR = { owner: 'مالك', reviewer: 'مراجع', publisher: 'ناشر', user: 'عضو' };
const TRUST_AR = { white: 'ناشر جديد', purple: 'ناشر نشط', green: 'ناشر موثوق', red: 'غير موثوق' };
const CAT_AR = { quality: 'جودة', violation: 'مخالفة', incomplete: 'ناقص', other: 'أخرى' };
const EV_AR = { submitted: 'أُرسل للمراجعة', resubmitted: 'أُعيد إرساله بعد التعديل', deleted: 'حذفه الناشر (أرشيف)', approved: 'قُبل', auto_approved: 'قُبل تلقائياً (ناشر موثوق)', rejected: 'رُفض', changes_requested: 'طُلب تعديل', archived: 'أُرشف', restored: 'استُعيد', vote: 'تصويت' };
const REP_REASON = { missing_pages: 'صفحات ناقصة', duplicate_pages: 'صفحات مكررة', bad_translation: 'ترجمة سيئة', violation: 'محتوى مخالف', abusive_comment: 'تعليق مسيء', other: 'سبب آخر' };
const REP_STATUS = { new: 'جديد', reviewing: 'قيد الفحص', confirmed: 'مؤكد', unconfirmed: 'غير مؤكد', closed: 'مغلق' };
const REP_TYPE = { publisher: 'ناشر', manga: 'مانجا', chapter: 'فصل', comment: 'تعليق', message: 'رسالة', reel: 'ريل' };
const repReasonLabel = (reason, type) => (type === 'message' && reason === 'abusive_comment') ? 'رسالة مسيئة' : (type === 'reel' && reason === 'abusive_comment') ? 'ريل مسيء' : (REP_REASON[reason] || reason);

// ---------- أيقونات ----------
const ICONS = {
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  phone: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zM11 18h2',
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5', book: 'M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19V5M9 7h6',
  bell: 'M6 9a6 6 0 1112 0c0 6 2 7 2 7H4s2-1 2-7zM10 20a2 2 0 004 0', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0', plus: 'M12 5v14M5 12h14',
  check: 'M5 13l4 4L19 7', x: 'M6 6l12 12M18 6L6 18', star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z', heart: 'M12 20s-7-4.4-9-9a5 5 0 019-3 5 5 0 019 3c-2 4.600-9 9-9 9z',
  chevL: 'M15 5l-7 7 7 7', chevR: 'M9 5l7 7-7 7', chevD: 'M5 9l7 7 7-7', up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M5 12l7 7 7-7', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z', flag: 'M5 21V4M5 4h11l-2 4 2 4H5', sun: 'M12 16a4 4 0 100-8 4 4 0 000 8zM12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.500 17.500L19 19M5 19l1.500-1.500M17.500 6.500L19 5',
  moon: 'M21 13a9 9 0 11-10-10 7 7 0 0010 10z', upload: 'M12 16V4M7 9l5-5 5 5M4 20h16', image: 'M3 5h18v14H3zM3 16l5-5 4 4 3-3 6 6M9 9.500a1 1 0 100-2 1 1 0 000 2z',
  crown: 'M3 8l4.5 3.5L12 5l4.5 6.5L21 8l-2 10H5z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  gift: 'M4 12v9h16v-9M3 8h18v4H3zM12 8v13M12 8C9 8 7 7 7 5.5S8 3 9.5 3C11.5 3 12 8 12 8zM12 8c3 0 5-1 5-2.5S16 3 14.500 3C12.500 3 12 8 12 8z',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 018 0v3', gear: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2-1-1-3-2 .5-1.500-1.500.5-2-3-1-1 2h-2l-1-2-3 1 .5 2L6 8.500 4 8l-1 3 2 1v2l-2 1 1 3 2-.5L7.500 19l-.5 2 3 1 1-2h2l1 2 3-1-.5-2 1.500-1.500 2 .5 1-3-2-1z',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z', list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  chat: 'M4 5h16v11H9l-5 4z', reply: 'M10 8L4 13l6 5M4 13h10a6 6 0 016 6', bookmark: 'M6 3h12v18l-6-4-6 4z', logout: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
  menu: 'M4 6h16M4 12h16M4 18h16', alert: 'M12 3l10 18H2zM12 10v5M12 18h.01', clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2', fit: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', cols: 'M12 3v18M3 5h18v14H3z',
  verified: 'M5 12l5 5L20 7', refresh: 'M20 12a8 8 0 10-3 6.200M20 5v7h-7', copy: 'M9 9h11v11H9zM5 15V4h11', key: 'M14 10a4 4 0 11-3 6.500L4 20v-3l7-7M16 8h.01', users: 'M9 11a3 3 0 100-6 3 3 0 000 6zM2 20a7 7 0 0114 0M16 6a3 3 0 010 6M18 20a6 6 0 00-3-5', archive: 'M3 4h18v4H3zM5 8v12h14V8M10 13h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01', reel: 'M4 4h16v16H4zM4 9h16M9 4v5M15 4v5M10 13l5 3-5 3z', mail: 'M3 6h18v12H3zM3 7l9 6 9-6', play: 'M8 5l11 7-11 7z', ai: 'M12 3l1.8 4.6L18 9l-4.200 1.400L12 15l-1.800-4.600L6 9l4.200-1.400zM18 15l.8 2.200L21 18l-2.200.8L18 21l-.8-2.200L15 18l2.200-.8z', link: 'M10 14a4 4 0 005.700 0l3-3a4 4 0 00-5.700-5.700l-1 1M14 10a4 4 0 00-5.700 0l-3 3a4 4 0 005.700 5.700l1-1'
};
const ic = (n, cls = '') => raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n] || ''}"/></svg>`);
const starSvg = f => `<svg viewBox="0 0 24 24" class="${f ? 'f' : ''}"><path d="${ICONS.star}"/></svg>`;
function stars(r, big) { const n = Math.round(+r || 0); let s = ''; for (let i = 1; i <= 5; i++) s += starSvg(i <= n); return raw(`<span class="stars ${big ? 'big' : ''}" role="img" aria-label="التقييم ${numStr(+r || 0)} من 5">${s}</span>`); }

// ---------- حالة عامة ----------
let session = store.json('mw_session', null);
let me = null, site = null;
let navTok = 0;
const ACT = {}, FORM = {};

// ---------- أخطاء الشبكة والخادم ----------
const GOTRUE_AR = {
  invalid_credentials: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', user_already_exists: 'هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.', email_exists: 'هذا البريد مسجّل مسبقاً. جرّب تسجيل الدخول.',
  weak_password: 'كلمة المرور ضعيفة. استخدم 8 أحرف على الأقل.', validation_failed: 'تحقق من البريد الإلكتروني أو كلمة المرور.', email_not_confirmed: 'الحساب يحتاج تأكيد البريد. على المالك تعطيل «Confirm email» في إعدادات Supabase.',
  over_request_rate_limit: 'محاولات كثيرة. انتظر دقيقة ثم أعد المحاولة.', over_email_send_rate_limit: 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.', signup_disabled: 'التسجيل معطّل من إعدادات الخادم.',
  unexpected_failure: 'تعذّر إنشاء الحساب. تأكد أن رمز الدعوة صحيح وغير مستعمل ولم تنتهِ مدته، أو أن التسجيل مفتوح.', refresh_token_not_found: 'انتهت الجلسة. سجّل الدخول من جديد.', session_not_found: 'انتهت الجلسة. سجّل الدخول من جديد.',
  same_password: 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.', user_banned: 'هذا الحساب موقوف.', no_authorization: 'سجّل الدخول أولاً.'
};
function mkErr(msg, code, status) { const e = new Error(msg); e.code = code; e.status = status; return e; }
function toErr(r) {
  const b = (r && r.body) || {}; const st = r ? r.status : 0;
  if (typeof b === 'object' && b.code === 'P0001' && b.message) return mkErr(b.message, b.hint || 'ERR', st);
  const gc = b.error_code || (typeof b.code === 'string' ? b.code : '');
  if (GOTRUE_AR[gc]) return mkErr(GOTRUE_AR[gc], gc, st);
  if (st === 429) return mkErr(GOTRUE_AR.over_request_rate_limit, 'RATE', st);
  if (b.code === 'PGRST202' || (st === 404 && /function/i.test(b.message || ''))) return mkErr('قاعدة البيانات غير مكتملة: تأكد من تشغيل ملف schema.sql كاملاً في Supabase.', 'NO_FUNC', st);
  if (b.code === '42501' || st === 403) return mkErr('ليس لديك صلاحية لهذا الإجراء.', 'FORBIDDEN', st);
  if (st === 401) return mkErr('انتهت الجلسة. سجّل الدخول من جديد.', 'UNAUTH', st);
  if (st === 413) return mkErr('حجم الملف أكبر من المسموح.', 'TOO_BIG', st);
  if (st === 415) return mkErr('نوع الملف غير مدعوم.', 'BAD_TYPE', st);
  return mkErr('حدث خطأ غير متوقع. حاول مرة أخرى.', 'UNKNOWN', st);
}
const netErr = () => mkErr('تعذّر الاتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.', 'NETWORK', 0);

// المفتاح القديم (anon) هو JWT فيُرسل كـ Bearer؛ المفتاح الجديد (sb_publishable_...) ليس JWT ويُرسل في apikey فقط
const KEY_IS_JWT = /^eyJ/.test(String(CFG.key || ''));
const authValue = tok => tok ? 'Bearer ' + tok : (KEY_IS_JWT ? 'Bearer ' + CFG.key : null);
async function rawFetch(method, path, { body, token, noAuth, headers = {}, rawBody, timeout = 30000 } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(BASE + path, {
      // لا نضع cache:'no-store' على POST: كان يجبر المتصفح على طلب فحص (OPTIONS) قبل كل طلب فيتضاعف البطء
      method, signal: ctl.signal, ...(method === 'GET' ? { cache: 'no-store' } : {}),
      headers: { apikey: CFG.key, ...(authValue(noAuth ? null : token) ? { authorization: authValue(noAuth ? null : token) } : {}), ...(rawBody ? {} : { 'content-type': 'application/json' }), ...headers },
      body: rawBody !== undefined ? rawBody : (body === undefined ? undefined : JSON.stringify(body))
    });
    const txt = await res.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch { j = txt; }
    return { ok: res.ok, status: res.status, body: j };
  } catch (e) { throw netErr(); } finally { clearTimeout(t); }
}

// ---------- الجلسة ----------
function setSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || (nowS() + (s.expires_in || 3600)), uid: s.user && s.user.id } : null;
  if (session) store.set('mw_session', JSON.stringify(session)); else { store.del('mw_session'); devLocked = false; }
}
let refreshing = null;
function refreshSession() {
  if (refreshing) return refreshing;
  const job = async () => {
    const st = store.json('mw_session', null);
    // تبويب آخر جدّد الجلسة: نأخذ رمزه الأحدث، ولا نجدّد ثانيةً إذا كان ما زال صالحاً
    if (st && session && st.refresh_token !== session.refresh_token) { session = st; if (st.expires_at - 20 > nowS()) return session; }
    if (!session) return null;
    const sent = session.refresh_token;
    const r = await rawFetch('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: sent }, noAuth: true });
    if (r.ok) { setSession(r.body); return session; }
    if (r.status >= 400 && r.status < 500) {
      // قبل تسجيل الخروج: ربما سبقنا تبويب آخر بلحظة وحفظ رمزاً جديداً
      await new Promise(done => setTimeout(done, 700));
      const other = store.json('mw_session', null);
      if (other && other.refresh_token !== sent) { session = other; return session; }
      setSession(null); me = null; authChanged('expired'); return null;
    }
    throw toErr(r);
  };
  // قفل مشترك بين التبويبات حتى لا يجدّد اثنان بنفس الرمز معاً
  refreshing = (navigator.locks ? navigator.locks.request('mw_refresh', job) : job()).finally(() => { refreshing = null; });
  return refreshing;
}
async function authToken() {
  if (!session) return null;
  if (session.expires_at - 20 < nowS()) { const s = await refreshSession(); return s ? s.access_token : null; }
  return session.access_token;
}
async function rpc(fn, args = {}, opt = {}) {
  const write = !READ_RE.test(fn) && !IGNORE_RE.test(fn);
  if (write) onWrite(fn);
  // «تعليم كمقروء» لا يمسح كل المحفوظ، بل قائمة الإشعارات فقط حتى لا تظهر النسخة القديمة
  const dropNotifs = () => { if (fn === 'notif_read') memo.forEach((e, k) => { if (k.includes('|notif_list|')) memo.delete(k); }); };
  dropNotifs();
  try { return await rpcSend(fn, args, opt); } finally { if (write) onWrite(fn); dropNotifs(); }
}
async function rpcSend(fn, args, opt) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const token = opt.anon ? null : await authToken();
    const r = await rawFetch('POST', '/rest/v1/rpc/' + fn, { body: args, token });
    if (r.ok) return r.body;
    if (r.status === 401 && token && attempt === 0 && /JWT|expired/i.test((r.body && r.body.message) || '')) { session.expires_at = 0; await refreshSession(); continue; }
    const err = toErr(r);
    // حساب المالك: الخادم يطلب جهازاً معتمداً. نؤكد الجهاز بمفتاحه ونعيد الطلب، وإلا نعرض شاشة الاعتماد
    if (err.code === 'DEVICE' && token && !fn.startsWith('device_')) {
      if (!devLocked && !opt.devRetried && await devVerify()) { opt = { ...opt, devRetried: true }; continue; }
      devGate();
    }
    throw err;
  }
}
const DEV_KEY = 'mw_dkey';
function devKey(make) {
  let k = store.get(DEV_KEY);
  if (!/^[0-9a-f]{64}$/.test(k || '')) { if (!make) return null; k = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join(''); store.set(DEV_KEY, k); }
  return k;
}
let devLocked = false, devVerifying = null;
function devVerify() {
  if (devVerifying) return devVerifying;
  const k = devKey(false);
  devVerifying = (k ? rpcSend('device_verify', { p_key: k }, {}).then(r => !!(r && r.ok)) : Promise.resolve(false)).catch(() => false).finally(() => { devVerifying = null; });
  return devVerifying;
}
function devGate() { devLocked = true; if (parseHash().path !== '/device') go('#/device'); }
const rpcAnon = (fn, args) => rpc(fn, args, { anon: true });

// ---------- ذاكرة القراءة السريعة (4.6) ----------
// الصفحة التي سبق تحميلها تُعرض فوراً، ثم تُقرأ من جديد بالخلفية ويعاد رسمها فقط إذا تغيّر شيء.
// الذاكرة داخل الصفحة فقط (لا تُحفظ على الجهاز)، مفتاحها يشمل العضو، وأي تعديل يمسحها.
const READ_RE = /^(get_|home_data$|continue_reading$|search_manga$|site_info$|my_profile$|lib_list$|reel_list$|reel_get$|reel_comments$|list_comments$|notif_list$|ai_status$|ai_todo$|ai_note_list$|ai_key_status$|settings_get$|signup_status$|dm_list$|dm_messages$|dm_search$|block_list$|comment_mod_list$|invite_list$|report_list$|rev_queue$|rev_detail$|rev_history$|pubreq_list$|pub_dashboard$|pub_manga_detail$|pub_get_chapter$|admin_health$|admin_stats$|admin_users$|admin_publishers$|admin_manga_list$|archive_list$|audit_list$|pro_info$|pro_admin$|manga_rights$|rights_list$|gift_mine$|gift_admin$)/;
const IGNORE_RE = /^(track_view|reel_view|notif_read|gift_seen)$/;
const FRESH_MS = 8000, KEEP_MS = 30 * 60000, MEMO_MAX = 80;
const memo = new Map(); let memoGen = 0;
const memoKey = (fn, args) => ((session && session.uid) || '-') + '|' + fn + '|' + JSON.stringify(args || {});
function memoDrop() { memoGen++; memo.clear(); try { localStorage.removeItem(MEMO_STORE); } catch { } }
// نحفظ آخر نسخة من الصفحات على الجهاز، فتظهر فوراً عند فتح الموقع من جديد ثم تتحدّث بالخلفية
const MEMO_STORE = 'mw_memo1', MEMO_KEEP_RE = /\|(home_data|continue_reading|search_manga|get_manga|lib_list|reel_list|dm_list|notif_list)\|/;
function memoSave() {
  try {
    const out = []; let size = 0;
    memo.forEach((e, k) => { if (e.json !== null && MEMO_KEEP_RE.test(k) && size + e.json.length < 700000) { size += e.json.length; out.push([k, e.json]); } });
    if (out.length) localStorage.setItem(MEMO_STORE, JSON.stringify({ at: Date.now(), out }));
  } catch { }
}
function memoRestore() {
  try {
    const s = JSON.parse(localStorage.getItem(MEMO_STORE));
    if (s && Date.now() - s.at < 86400000) s.out.forEach(([k, json]) => memo.set(k, { at: Date.now() - FRESH_MS, json, p: null, seen: true }));
  } catch { }
}
function onWrite(fn) {
  if (fn !== 'progress_save') { memoDrop(); if (typeof warmSoon === 'function') warmSoon(1500); return; }
  // حفظ موضع القراءة يتكرر أثناء القراءة: لا نمسح، بل نعتبر صفحات التقدّم قديمة فتُقرأ من جديد
  memo.forEach((e, k) => { if (/\|(continue_reading|get_manga|lib_list)\|/.test(k)) e.at = Math.min(e.at, Date.now() - FRESH_MS); });
}
function fetchMemo(fn, args) {
  const k = memoKey(fn, args); let e = memo.get(k);
  if (e && e.p) return e.p;
  if (!e) { e = { at: 0, json: null, p: null }; memo.set(k, e); if (memo.size > MEMO_MAX) memo.delete(memo.keys().next().value); }
  const gen = memoGen;
  e.p = rpc(fn, args).then(d => { e.p = null; const json = JSON.stringify(d === undefined ? null : d); if (gen === memoGen) { e.json = json; e.at = Date.now(); e.seen = false; } return json; },
    err => { e.p = null; if (e.json === null && memo.get(k) === e) memo.delete(k); throw err; });
  return e.p;
}
// تحميل مسبق عند لمس الرابط (قبل أن يكتمل الضغط)
function prefetch(fn, args = {}, warm) {
  const k = memoKey(fn, args), e = memo.get(k); if (e && e.json !== null && Date.now() - e.at < FRESH_MS) return;
  // التحميل الهادئ المسبق: يُعرض فوراً عند الفتح لكن يُراجَع دائماً مع الخادم
  fetchMemo(fn, args).then(() => { const x = memo.get(k); if (warm && x) x.seen = true; }).catch(() => { });
}
const sameData = (a, b) => a.replace(/"views":\d+,?/g, '') === b.replace(/"views":\d+,?/g, '');
// قراءة خاصة بصفحة معروضة
async function load(ctx, fn, args = {}) {
  const e = memo.get(memoKey(fn, args));
  if (e && e.json !== null) {
    const age = Date.now() - e.at, old = e.json;
    // نسخة وصلت للتو ولم تُعرض بعد (تحميل مسبق أو تحديث بالخلفية): تُعرض كما هي
    if (!e.seen && age < FRESH_MS) { e.seen = true; return JSON.parse(old); }
    if (age < KEEP_MS) { fetchMemo(fn, args).then(json => { if (!sameData(json, old)) softRender(ctx.tok); }).catch(() => { }); return JSON.parse(old); }
  }
  const json = await fetchMemo(fn, args); const got = memo.get(memoKey(fn, args)); if (got) got.seen = true;
  return JSON.parse(json);
}
// للقارئ: يستعمل النسخة المحمّلة مسبقاً فقط إذا كانت قبل ثوانٍ (حتى لا يرجع لموضع قراءة قديم)
function takeFresh(fn, args, ms = 20000) {
  const k = memoKey(fn, args), e = memo.get(k);
  if (e && e.p) return e.p.then(j => { memo.delete(k); return JSON.parse(j); });
  if (e && e.json !== null && Date.now() - e.at < ms) { memo.delete(k); return Promise.resolve(JSON.parse(e.json)); }
  return rpc(fn, args);
}

memoRestore();

async function loadMe() {
  if (!session) { me = null; return null; }
  if (!(await authToken())) { me = null; return null; } // فشل التجديد: الجلسة انتهت، لا داعي لطلب بلا صلاحية
  try { me = await rpc('my_profile'); } catch (e) { if (e && e.code === 'DEVICE') { me = null; return null; } throw e; }
  if (!me) { setSession(null); } else devLocked = false;
  return me;
}
// ---------- قفل محاولات الدخول من جهة المتصفح (حماية إضافية؛ الحماية الحقيقية من حدود Supabase) ----------
function loginLock() { const f = store.json('mw_fail', { n: 0, until: 0 }); return f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0; }
function loginFailed() { const f = store.json('mw_fail', { n: 0, until: 0 }); f.n++; if (f.n >= 5) { f.until = Date.now() + Math.min(900, 30 * Math.pow(2, f.n - 5)) * 1000; } store.set('mw_fail', JSON.stringify(f)); }
function loginOk() { store.del('mw_fail'); }
async function doLogin(email, password) {
  const w = loginLock(); if (w) throw mkErr(`محاولات كثيرة خاطئة. انتظر ${w} ثانية ثم حاول.`, 'LOCK', 0);
  const r = await rawFetch('POST', '/auth/v1/token?grant_type=password', { body: { email: String(email).trim().toLowerCase(), password }, noAuth: true });
  if (!r.ok) { if (r.status === 400 || r.status === 422) loginFailed(); throw toErr(r); }
  loginOk(); setSession(r.body);
  await loadMe(); authChanged('login');
}
// التسجيل يمر أولاً بدالة السيرفر «signup» (تنشئ الحساب مؤكَّد البريد فلا يتوقف على إعداد Confirm email ولا على رسائل البريد).
// إن لم تكن الدالة منشورة أو لم تصل نرجع للتسجيل المباشر عبر Supabase Auth كما كان.
async function doSignup(email, password, data) {
  const em = String(email).trim().toLowerCase(); const d = data || {};
  let viaFn = false;
  try {
    const r = await rawFetch('POST', '/functions/v1/signup', { body: { email: em, password, name: d.name, username: d.username, code: d.invite_code }, noAuth: true, timeout: 25000 });
    if (r.ok && r.body && r.body.ok) viaFn = true;
    else if (r.status >= 400 && r.status < 500 && r.status !== 404 && r.body && r.body.message) throw mkErr(r.body.message, r.body.error || 'ERR', r.status);
  } catch (e) { if (e && e.code && e.code !== 'NETWORK') throw e; }
  if (viaFn) { await doLogin(em, password); return; }
  const r = await rawFetch('POST', '/auth/v1/signup', { body: { email: em, password, data }, noAuth: true });
  if (!r.ok) throw toErr(r);
  if (!r.body || !r.body.access_token) throw mkErr('أُنشئ الحساب لكنه يحتاج تأكيد البريد. على المالك تعطيل «Confirm email» من إعدادات Supabase (Authentication ← Providers ← Email).', 'CONFIRM_EMAIL', 0);
  setSession(r.body); await loadMe(); authChanged('login');
}
async function doLogout() {
  const tok = session && session.access_token;
  setSession(null); me = null; store.del('mw_boot1'); authChanged('logout'); go('#/');
  if (tok) { try { await rawFetch('POST', '/auth/v1/logout', { token: tok, timeout: 5000 }); } catch { } }
}
async function setPassword(pw) {
  const t = await authToken(); if (!t) throw mkErr('سجّل الدخول أولاً.', 'UNAUTH', 401);
  const r = await rawFetch('PUT', '/auth/v1/user', { body: { password: pw }, token: t }); if (!r.ok) throw toErr(r);
}
window.addEventListener('storage', e => { if (e.key === 'mw_session') { session = store.json('mw_session', null); if (!session) me = null; authChanged('ext'); if (session) loadMe().then(() => authChanged('ext')).catch(() => { }); } });

// ---------- التخزين (Storage) ----------
const publicUrl = (bucket, p) => `${BASE}/storage/v1/object/public/${bucket}/${String(p).split('/').map(encodeURIComponent).join('/')}`;
const signCache = new Map(); // "bucket/path" -> {url, exp}
async function signUrls(bucket, paths) {
  const out = {}; const need = [];
  for (const p of paths) { const c = signCache.get(bucket + '/' + p); if (c && c.exp > Date.now() + 120000) out[p] = c.url; else need.push(p); }
  for (let i = 0; i < need.length; i += 100) {
    const chunk = need.slice(i, i + 100);
    const t = await authToken();
    const r = await rawFetch('POST', `/storage/v1/object/sign/${bucket}`, { body: { expiresIn: 3600, paths: chunk }, token: t });
    if (!r.ok) throw toErr(r);
    for (const it of r.body || []) {
      if (it.signedURL) { const u = BASE + '/storage/v1' + it.signedURL; out[it.path] = u; signCache.set(bucket + '/' + it.path, { url: u, exp: Date.now() + 3500 * 1000 }); }
    }
  }
  return out;
}
function dropSigned(bucket, p) { signCache.delete(bucket + '/' + p); }
async function storageRemove(bucket, paths) {
  if (!paths || !paths.length) return;
  const t = await authToken();
  try { await rawFetch('DELETE', `/storage/v1/object/${bucket}`, { body: { prefixes: paths }, token: t }); } catch { }
}
function storageUpload(bucket, path, blob, onProgress) {
  return new Promise(async (resolve, reject) => {
    let token; try { token = await authToken(); } catch (e) { return reject(e); }
    if (!token) return reject(mkErr('سجّل الدخول أولاً.', 'UNAUTH', 401));
    const x = new XMLHttpRequest();
    x.open('POST', `${BASE}/storage/v1/object/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
    x.setRequestHeader('apikey', CFG.key); x.setRequestHeader('authorization', 'Bearer ' + token);
    x.setRequestHeader('content-type', blob.type || 'application/octet-stream'); x.setRequestHeader('x-upsert', 'true'); x.setRequestHeader('cache-control', 'max-age=31536000');
    x.timeout = Math.max(120000, Math.min(1800000, Math.round(blob.size / 40000) * 1000)); // الملفات الكبيرة (فيديو) تحتاج وقتاً أطول على الشبكات البطيئة
    if (onProgress) x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let j = null; try { j = JSON.parse(x.responseText); } catch { }
      if (x.status >= 200 && x.status < 300) return resolve(true);
      const st = x.status;
      if (st === 413 || (j && String(j.statusCode) === '413')) return reject(mkErr('حجم الملف أكبر من المسموح.', 'TOO_BIG', st));
      if (st === 415 || (j && String(j.statusCode) === '415')) return reject(mkErr('نوع الملف غير مدعوم.', 'BAD_TYPE', st));
      if (j && (String(j.statusCode) === '403' || /row-level|policy|Unauthorized/i.test(j.message || ''))) return reject(mkErr('لا تملك صلاحية الرفع هنا. قد تكون الحالة الحالية لا تسمح بالتعديل.', 'FORBIDDEN', st));
      reject(mkErr('فشل رفع الملف.', 'UPLOAD', st));
    };
    x.onerror = () => reject(netErr()); x.ontimeout = () => reject(mkErr('انتهت مهلة الرفع. حاول مجدداً.', 'TIMEOUT', 0));
    x.send(blob);
  });
}
async function uploadRetry(bucket, path, blob, onProgress, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try { return await storageUpload(bucket, path, blob, onProgress); }
    catch (e) { last = e; if (!['NETWORK', 'TIMEOUT', 'UPLOAD'].includes(e.code)) throw e; await sleep(700 * (i + 1)); }
  }
  throw last;
}

// ---------- لوحة المفاتيح على الهاتف ----------
// يثبّت عنصراً (position:fixed) على المنطقة المرئية فعلاً من الشاشة: عند ظهور لوحة المفاتيح يصغر ارتفاعه ويبقى فوقها،
// فلا تُدفع المحادثة للأعلى ويبقى مربع الكتابة ظاهراً. يرجع دالة لإلغاء الربط.
function bindViewport(el, onChange) {
  const vv = window.visualViewport; if (!vv || !el) return () => { };
  const f = () => { el.style.top = Math.round(vv.offsetTop) + 'px'; el.style.height = Math.round(vv.height) + 'px'; document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px'); if (onChange) onChange(vv); };
  vv.addEventListener('resize', f); vv.addEventListener('scroll', f); f();
  return () => { vv.removeEventListener('resize', f); vv.removeEventListener('scroll', f); document.documentElement.style.removeProperty('--vvh'); };
}

// ---------- معالجة الصور في المتصفح ----------
async function loadBitmap(file) {
  if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch { } }
  return await new Promise((res, rej) => { const u = URL.createObjectURL(file); const im = new Image(); im.onload = () => { res(im); }; im.onerror = () => rej(mkErr('تعذّر قراءة الصورة.', 'BAD_IMG')); im.src = u; });
}
const MAX_AREA = 14e6;
async function processImage(file, { maxW = 1600, quality = 0.86, cropRatio = 0, maxBytes = 2.8e6 } = {}) {
  if (!/^image\/(jpeg|png|webp|gif|bmp)$/i.test(file.type || '')) throw mkErr(`«${file.name}» ليس صورة مدعومة (JPG, PNG, WebP).`, 'BAD_TYPE');
  if (file.size > 40e6) throw mkErr(`«${file.name}» كبير جداً (أكثر من 40 ميغابايت).`, 'TOO_BIG');
  const bmp = await loadBitmap(file);
  let sw = bmp.width, sh = bmp.height, sx = 0, sy = 0;
  if (!sw || !sh) throw mkErr(`«${file.name}» صورة تالفة.`, 'BAD_IMG');
  if (cropRatio) { const want = cropRatio; const have = sw / sh; if (have > want) { const nw = Math.round(sh * want); sx = Math.round((sw - nw) / 2); sw = nw; } else { const nh = Math.round(sw / want); sy = Math.round((sh - nh) / 2); sh = nh; } }
  let scale = Math.min(1, maxW / sw); if (sw * sh * scale * scale > MAX_AREA) scale = Math.sqrt(MAX_AREA / (sw * sh));
  let tw = Math.max(1, Math.round(sw * scale)), th = Math.max(1, Math.round(sh * scale));
  let blob = null;
  for (let q = quality, k = 0; k < 4; k++, q -= 0.14) {
    const cv = document.createElement('canvas'); cv.width = tw; cv.height = th;
    const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, tw, th); cx.drawImage(bmp, sx, sy, sw, sh, 0, 0, tw, th);
    blob = await new Promise(r => cv.toBlob(r, 'image/webp', Math.max(.4, q)));
    if (!blob || blob.type !== 'image/webp') blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', Math.max(.4, q)));
    cv.width = cv.height = 0;
    if (blob && blob.size <= maxBytes) break;
    tw = Math.round(tw * .85); th = Math.round(th * .85);
  }
  if (bmp.close) bmp.close();
  if (!blob) throw mkErr('تعذّر معالجة الصورة.', 'BAD_IMG');
  if (blob.size > maxBytes) throw mkErr(`«${file.name}» ما زالت كبيرة بعد الضغط. صغّر أبعادها.`, 'TOO_BIG');
  return { blob, w: tw, h: th, ext: blob.type === 'image/webp' ? 'webp' : 'jpg' };
}
async function sha256(blob) {
  if (!(window.crypto && crypto.subtle)) throw mkErr('المتصفح لا يدعم الرفع الآمن هنا. افتح الموقع عبر رابط https.', 'NO_CRYPTO');
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(d)).map(b => b.toString(16).padStart(2, '0')).join('');
}
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(6))).map(b => b.toString(16).padStart(2, '0')).join('');

// ---------- الأغلفة ----------
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const PALETTES = [['#ff4fa3', '#2a1b6e'], ['#ffd23f', '#3a1a5c'], ['#4d7cff', '#12113a'], ['#35d39a', '#10305a'], ['#ff8a4f', '#3a1450'], ['#a06bff', '#13174a']];
function fallbackCover(title) {
  const h = hashStr(title || '?'); const [a, b] = PALETTES[h % PALETTES.length];
  const words = String(title || '').trim().split(/\s+/).slice(0, 3); const longest = Math.max(...words.map(w => w.length), 1);
  const fs = Math.max(18, Math.min(34, 190 / longest));
  const lines = words.map((w, i) => `<text x="100" y="${140 + i * (fs + 6) - (words.length - 1) * (fs + 6) / 2}" font-size="${fs}" text-anchor="middle" fill="#fff" font-family="Lalezar,Tahoma,sans-serif">${esc(w)}</text>`).join('');
  return `<svg viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><pattern id="d${h}" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4.500" cy="4.500" r="1.600" fill="#fff" opacity=".13"/></pattern></defs><rect width="200" height="300" fill="${b}"/><circle cx="${40 + h % 120}" cy="${60 + h % 60}" r="${70 + h % 30}" fill="${a}" opacity=".9"/><rect width="200" height="300" fill="url(#d${h})"/>${lines}</svg>`;
}
const isExtUrl = p => /^https:\/\//i.test(String(p || ''));
const coverSrc = p => isExtUrl(p) ? String(p) : publicUrl('covers', p);
function cover(m, { print = true, lazy = true } = {}) {
  const inner = m && m.cover ? `<img src="${esc(coverSrc(m.cover))}" alt="" ${lazy ? 'loading="lazy"' : ''} decoding="async" data-fbt="${esc(m.title || '')}"${isExtUrl(m.cover) ? ' referrerpolicy="no-referrer"' : ''}>` : fallbackCover(m && m.title);
  return raw(print ? `<div class="cover print"><div class="in">${inner}</div></div>` : `<div class="cover"><div class="in" style="position:absolute;inset:0">${inner}</div></div>`);
}
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.dataset.fbt !== undefined && !t.dataset.fb) { t.dataset.fb = 1; const w = document.createElement('div'); w.innerHTML = fallbackCover(t.dataset.fbt); t.replaceWith(w.firstChild); } }, true);

// ---------- بطاقات ----------
function verifiedBadge() { return raw(`<span class="verified" title="ناشر موثوق" aria-label="ناشر موثوق"><svg viewBox="0 0 24 24"><path d="${ICONS.verified}"/></svg></span>`); }
const AGE_TXT = { 1: '16+', 2: '18+' };
const AGE_BAND_AR = { unknown: 'غير محدّدة', under16: 'تحت 16', teen: '16 – 17', adult: '18 فما فوق' };
const ageBadge = a => (+a === 1 || +a === 2) ? raw(`<span class="agebadge a${+a}" title="مناسب لعمر ${AGE_TXT[+a]} فما فوق">${AGE_TXT[+a]}</span>`) : '';
function mcard(m) {
  return H`<a class="mcard" href="#/manga/${m.id}">${ageBadge(m.age)}${m.pro ? proBadge() : ''}${cover(m)}<h3>${m.title}</h3><div class="sub">${+m.rating > 0 ? raw(`<span class="r">${starSvg(1)}${numStr(+m.rating)}</span>`) : ''}<span>${m.chapters || 0} فصل</span></div></a>`;
}
// ---------- طبقة العلامة المائية (4.3) ----------
// عنصر منفصل فوق الصورة لا يُدمج في بكسلاتها: يتحكم به إعداد واحد في الموقع (site.wm)، فتغيير الشعار/النص/المكان يسري على كل الفصول فوراً.
function wmCfg(w0) {
  const w = w0 || (site && site.wm) || {};
  const num = (v, d, a, b) => { v = +v; return isFinite(v) && v >= a && v <= b ? v : d; };
  const pos = ['br', 'bl', 'tr', 'tl', 'c', 'tile'].includes(w.pos) ? w.pos : 'br';
  const text = String(w.text || '').trim() || String((site && site.name) || 'عالم المانجا');
  return { on: w.on !== false, scope: w.scope === 'external' ? 'external' : 'all', text, image: isExtUrl(w.image) ? String(w.image) : '', pos, opacity: num(w.opacity, 0.35, 0.05, 1), size: num(w.size, 20, 5, 60) };
}
function wmTileBg(c) {
  if (c.image) return `url("${c.image.replace(/["'\\\s<>]/g, ch => encodeURIComponent(ch))}")`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><text x="160" y="100" transform="rotate(-24 160 100)" text-anchor="middle" font-size="26" font-family="Tahoma,Arial,sans-serif" font-weight="700" fill="#fff" stroke="#000" stroke-width="1.200" paint-order="stroke">${esc(c.text)}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
// ext: هل الصفحة من خادم خارجي (رابط مباشر)؟ تُستعمل مع النطاق wm_scope=external
function wmLayer(ext, w0) {
  const c = wmCfg(w0); if (!c.on || (c.scope === 'external' && !ext)) return '';
  const st = `--wm-o:${c.opacity};--wm-s:${c.size}`;
  if (c.pos === 'tile') return raw(`<div class="wm wm-tile" aria-hidden="true" style="${st};background-image:${esc(wmTileBg(c))};background-size:${c.image ? Math.max(8, c.size * 1.600) + '%' : '320px 200px'}"></div>`);
  const inner = c.image ? `<img src="${esc(c.image)}" alt="" referrerpolicy="no-referrer" draggable="false">` : `<span>${esc(c.text)}</span>`;
  return raw(`<div class="wm wm-${c.pos} ${c.image ? 'wm-img' : 'wm-txt'}" aria-hidden="true" style="${st}">${inner}</div>`);
}
// شاشة القفل: محتوى فوق فئة القارئ العمرية
function lockInfo(need) {
  const n = +need === 2 ? 18 : 16;
  if (!me) return { title: 'هذا العمل مخصّص لعمر ' + n + '+', text: 'تُعرض للزوّار والحسابات غير المؤكَّدة الأعمال المناسبة للجميع فقط. سجّل الدخول وحدّد فئتك العمرية لعرض المزيد.' };
  return { title: 'هذا العمل مخصّص لعمر ' + n + '+', text: (me.age_band && me.age_band !== 'unknown') ? 'فئتك العمرية الحالية لا تسمح بعرضه.' : 'لم تُحدَّد فئتك العمرية بعد. افحص عمرك بالكاميرا حتى تظهر لك.' };
}
function lockScreen(need, back) {
  const i = lockInfo(need);
  return H`<div class="page"><div class="wrap"><div class="empty lockbox"><div class="lk-ic">${ic('lock')}</div><b>${i.title}</b><p>${i.text}</p><div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">${ageUnknown() ? H`<a class="btn primary" href="#/age">${ic('camera')} فحص العمر</a>` : me ? H`<a class="btn" href="#/me">حسابي</a>` : H`<a class="btn primary" href="#/login?next=${encodeURIComponent(location.hash)}">تسجيل الدخول</a>`}<a class="btn ghost" href="${back || '#/'}">${back ? 'رجوع' : 'الرئيسية'}</a></div></div></div></div>`;
}

function avatar(u, big) {
  const name = (u && (u.name || u.display_name)) || '?';
  return raw(`<span class="av ${big ? 'lg' : ''}">${u && u.avatar ? `<img src="${esc(publicUrl('avatars', u.avatar))}" alt="" loading="lazy" data-fbt="">` : esc(name.trim().charAt(0) || '?')}</span>`);
}
const stChip = s => H`<span class="st ${s}">${STATUS_AR[s] || s}</span>`;
const trustChip = t => H`<span class="trust ${t}"><i></i>${TRUST_AR[t] || t}</span>`;
const empty = (title, text, btn) => H`<div class="empty"><b>${title}</b>${text ? H`<p>${text}</p>` : ''}${btn || ''}</div>`;
const spinner = () => raw('<div class="spin" role="status" aria-label="جارٍ التحميل"></div>');
const pager = (page, total, per, act) => { const pages = Math.ceil(total / per); if (pages <= 1) return ''; return H`<div class="pager"><button class="btn sm" data-act="${act}" data-page="${page - 1}" ${page <= 1 ? raw('disabled') : ''}>السابق</button><span class="muted small">${page} / ${pages}</span><button class="btn sm" data-act="${act}" data-page="${page + 1}" ${page >= pages ? raw('disabled') : ''}>التالي</button></div>`; };

// ---------- إشعارات سريعة ونوافذ ----------
const suspUntilTxt = t => (new Date(t).getTime() - Date.now() > 3.15e11) ? 'إيقافاً دائماً' : 'حتى ' + fmtDT(t);
function toast(msg, kind = '') {
  const box = $('#toasts'); if (!box) return;
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
  while (box.children.length >= 3) box.firstChild.remove();
  t.addEventListener('click', () => t.remove()); box.appendChild(t); setTimeout(() => t.remove(), kind === 'bad' ? 6000 : 3200);
}
let modalEl = null, modalPrev = null;
function closeModal(v) { if (!modalEl) return; const r = modalEl._res; modalEl.remove(); modalEl = null; document.removeEventListener('keydown', modalKey, true); if (modalPrev && modalPrev.focus) try { modalPrev.focus(); } catch { } r && r(v); }
function modalKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeModal(undefined); } }
function modal(title, body, actions) { // يرجع وعداً بقيمة الزر المضغوط (undefined عند الإغلاق)
  if (modalEl) closeModal(undefined);
  modalPrev = document.activeElement;
  return new Promise(res => {
    const bg = document.createElement('div'); bg.className = 'modal-bg'; bg._res = res; modalEl = bg;
    bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h2>${esc(title)}</h2><div class="mbody">${val(body)}</div><div class="acts">${(actions || []).map((a, i) => `<button class="btn ${a.cls || ''}" data-mi="${i}" ${a.submit ? 'data-submit="1"' : ''}>${esc(a.label)}</button>`).join('')}</div></div>`;
    bg.addEventListener('mousedown', e => { if (e.target === bg) closeModal(undefined); });
    bg.addEventListener('click', e => {
      const b = e.target.closest('button[data-mi]'); if (!b) return;
      const a = actions[+b.dataset.mi]; if (a.collect) { const v = a.collect(bg); if (v === false) return; closeModal(v); } else closeModal(a.value);
    });
    document.body.appendChild(bg); document.addEventListener('keydown', modalKey, true);
    const f = bg.querySelector('[autofocus],textarea,input,select,button[data-mi]'); if (f) setTimeout(() => f.focus(), 30);
  });
}
const confirmDlg = (msg, { danger, ok = 'تأكيد', title = 'تأكيد' } = {}) => modal(title, H`<p>${msg}</p>`, [{ label: 'إلغاء', value: false }, { label: ok, cls: danger ? 'bad' : 'primary', value: true }]).then(v => v === true);
function askText(title, { label, hint, min = 0, max = 1000, ok = 'متابعة', danger, extra, value } = {}) {
  return modal(title, H`<div class="field"><label for="mt">${label || ''}</label><textarea id="mt" maxlength="${max}" autofocus>${value || ''}</textarea>${hint ? H`<div class="hint">${hint}</div>` : ''}</div>${extra || ''}<div class="alert bad" id="merr" hidden></div>`,
    [{ label: 'إلغاء', value: undefined }, {
      label: ok, cls: danger ? 'bad' : 'primary', collect(bg) {
        const t = $('#mt', bg).value.trim();
        if (t.length < min) { const e = $('#merr', bg); e.hidden = false; e.textContent = `اكتب ${min} أحرف على الأقل.`; return false; }
        return { text: t, extra: $$('[data-extra]', bg).reduce((o, el) => (o[el.dataset.extra] = el.type === 'checkbox' ? el.checked : el.value, o), {}) };
      }
    }]);
}
async function busy(btn, fn) {
  if (btn && btn.dataset.busy) return; if (btn) { btn.dataset.busy = 1; btn.setAttribute('aria-busy', 'true'); if ('disabled' in btn) btn.disabled = true; }
  try { return await fn(); } catch (e) { if (e && e.code !== 'ABORT') toast(e.message || 'حدث خطأ', 'bad'); } finally { if (btn) { delete btn.dataset.busy; btn.removeAttribute('aria-busy'); if ('disabled' in btn) btn.disabled = false; } }
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  if (el.tagName === 'A' || el.tagName === 'BUTTON') e.preventDefault();
  busy(el, () => fn(el, e));
});
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]'); if (!f) return; e.preventDefault();
  const fn = FORM[f.dataset.form]; if (!fn) return;
  const btn = f.querySelector('button[type=submit],button:not([type])');
  busy(btn, () => fn(f, formVals(f)));
});
function formVals(f) { const o = {}; for (const el of f.elements) { if (!el.name || el.disabled) continue; if (el.type === 'checkbox') { o[el.name] = el.checked; } else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else if (el.type !== 'file' && el.type !== 'submit') o[el.name] = typeof el.value === 'string' ? el.value.trim() : el.value; } return o; }

// ---------- التوجيه ----------
const routes = [];
function route(pattern, fn, opts = {}) { const keys = []; const re = new RegExp('^' + pattern.replace(/:([a-z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$'); routes.push({ re, keys, fn, opts }); }
function go(h) { if (location.hash === h) render(); else location.hash = h; }
function parseHash() { const h = location.hash.slice(1) || '/'; const i = h.indexOf('?'); const p = i < 0 ? h : h.slice(0, i); const q = {}; if (i >= 0) new URLSearchParams(h.slice(i + 1)).forEach((v, k) => q[k] = v); return { path: p, q }; }
const qs = o => { const p = new URLSearchParams(); for (const k in o) if (o[k] !== '' && o[k] != null && !(Array.isArray(o[k]) && !o[k].length)) p.set(k, Array.isArray(o[k]) ? o[k].join(',') : o[k]); const s = p.toString(); return s ? '?' + s : ''; };
let leaveGuard = null; // دالة ترجع true إن كان هناك تغييرات غير محفوظة
let bootPending = null; // تحقق الإقلاع من الخادم (عندما يفتح الموقع من المحفوظ)
let lastHash = location.hash;
async function render(soft) {
  soft = soft === true;
  const { path, q } = parseHash(); if (devLocked && session && path !== '/device') return go('#/device'); const tok = ++navTok; const view = $('#view');
  busyBar(false);
  document.body.classList.remove('reading'); cleanupView();
  for (const r of routes) {
    const m = r.re.exec(path); if (!m) continue;
    const params = {}; r.keys.forEach((k, i) => { try { params[k] = decodeURIComponent(m[i + 1]); } catch { params[k] = m[i + 1]; } });
    if ((r.opts.auth || r.opts.role) && !me) { if (session) { try { await loadMe(); } catch { } } if (!me) return devLocked ? go('#/device') : go('#/login?next=' + encodeURIComponent(location.hash)); }
    if (r.opts.role && !r.opts.role.includes(me.role) && bootPending) { await bootPending; if (tok !== navTok) return; if (!me) return go('#/login'); }
    if (r.opts.role && !r.opts.role.includes(me.role)) { setTitle('غير مسموح'); view.innerHTML = H`<div class="page"><div class="wrap">${empty('هذه الصفحة غير متاحة لحسابك', 'لا تملك الصلاحية المطلوبة لفتحها.', H`<a class="btn primary" href="#/">العودة للرئيسية</a>`)}</div></div>`; navMark(path); return; }
    const ctx = { tok, params, q, path, soft, live: () => tok === navTok, show(h) { if (tok !== navTok) return false; const y = window.scrollY; if (soft) { view.style.minHeight = view.offsetHeight + 'px'; setTimeout(() => { view.style.minHeight = ''; }, 1500); } else view.style.minHeight = ''; view.innerHTML = String(h); if (!ctx.keepScroll) window.scrollTo(0, soft ? y : 0); busyBar(false); return true; }, title: setTitle };
    document.documentElement.classList.toggle('soft', soft);
    if (!soft) { view.innerHTML = skeleton(path); busyBar(true); }
    navMark(path);
    try { await r.fn(ctx); } catch (e) { if (tok === navTok && !soft) renderError(e, view); }
    if (tok === navTok) busyBar(false);
    return;
  }
  setTitle('الصفحة غير موجودة'); view.innerHTML = H`<div class="page"><div class="wrap">${empty('الصفحة غير موجودة', 'ربما حُذف الرابط أو كُتب بشكل خاطئ.', H`<a class="btn primary" href="#/">العودة للرئيسية</a>`)}</div></div>`; navMark(path);
}
// إعادة رسم هادئة بعد وصول بيانات أحدث: لا تقاطع من يكتب أو يختار، ولا تغيّر مكان التمرير
function softRender(tok) {
  if (tok !== navTok || modalEl) return;
  if ($('[data-nosoft]', $('#view'))) return; // فحص العمر شغّال بالكاميرا: لا نعيد الرسم
  const v = $('#view'), a = document.activeElement, pg = v.firstElementChild;
  if (pg && pg.getAnimations && pg.getAnimations().some(x => x.playState === 'running')) return setTimeout(() => softRender(tok), 250);
  if (a && v.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return;
  const dirty = el => el.tagName === 'SELECT' ? ([...el.options].some(o => o.defaultSelected) ? !!el.selectedOptions[0] && !el.selectedOptions[0].defaultSelected : el.selectedIndex > 0) : el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked : el.value !== el.defaultValue;
  if ($$('textarea,select,input:not([type=range]):not([type=file])', v).some(dirty) || $('details[open]', v)) return;
  render(true);
}
const busyBar = on => { const b = $('#pbar'); if (b) b.classList.toggle('on', on); };
function skeleton(path) {
  const box = c => '<div class="skel ' + c + '"></div>';
  let body;
  if (path.startsWith('/read/')) return '<div class="page"><div class="wrap">' + spinner() + '</div></div>';
  if (path.startsWith('/manga/')) body = '<div class="sk-head">' + box('sk-cover') + '<div>' + box('sk-title') + box('sk-line') + box('sk-btn') + '</div></div>' + box('sk-row').repeat(5);
  else if (path === '/' || /^\/(browse|library|reels|publisher|user)\b/.test(path)) body = box('sk-title') + '<div class="sk-grid">' + ('<div>' + box('sk-cover') + box('sk-line') + '</div>').repeat(6) + '</div>';
  else body = box('sk-title') + box('sk-row').repeat(5);
  return '<div class="page sk-page" role="status" aria-label="جارٍ التحميل"><div class="wrap">' + body + '</div></div>';
}
let viewCleanups = [];
const onCleanup = fn => viewCleanups.push(fn);
function cleanupView() { const c = viewCleanups; viewCleanups = []; c.forEach(f => { try { f(); } catch { } }); leaveGuard = null; }
function renderError(e, view) {
  const net = e && e.code === 'NETWORK';
  view.innerHTML = H`<div class="page"><div class="wrap">${empty(net ? 'لا يوجد اتصال' : 'تعذّر تحميل الصفحة', (e && e.message) || 'حدث خطأ.', H`<button class="btn primary" data-act="reload">إعادة المحاولة</button>${net && offSupported() && offList().length ? H` <a class="btn" href="#/offline">المحفوظة على التلفون</a>` : ''}`)}</div></div>`;
}
ACT.reload = () => render();
function setTitle(t) { document.title = (t ? t + ' — ' : '') + ((site && site.name) || 'عالم المانجا'); }
window.addEventListener('hashchange', () => {
  if (leaveGuard && leaveGuard()) { if (!confirm('لديك تغييرات لم تُحفظ. هل تريد المغادرة؟')) { history.replaceState(null, '', lastHash || '#/'); return; } }
  lastHash = location.hash; render();
});
window.addEventListener('beforeunload', e => { if (leaveGuard && leaveGuard()) { e.preventDefault(); e.returnValue = ''; } });
