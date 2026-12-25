// ======================================================================
//  شكل الواجهة حسب الجهاز (4.4): يأخذ الموقع تصميم نظام الهاتف
//  آيفون، سامسونج، شاومي/ريدمي، أوبو، فيفو، هواوي، أندرويد عام.
//  لا يُرسَل أي شيء عن الجهاز إلى الخادم؛ الكشف كله داخل المتصفح.
// ======================================================================
const SKINS = [['auto', 'تلقائي (حسب جهازك)'], ['ios', 'آيفون / آيباد'], ['samsung', 'سامسونج'], ['xiaomi', 'شاومي / ريدمي / بوكو'], ['oppo', 'أوبو / ريلمي / ون بلس'], ['vivo', 'فيفو'], ['huawei', 'هواوي / هونر'], ['material', 'أندرويد (بكسل وغيره)'], ['classic', 'تصميم الموقع الأصلي']];
const SKIN_KEYS = SKINS.map(s => s[0]);

// دالة صافية: تأخذ سلسلة المتصفح وطراز الجهاز وتعيد اسم الشكل
function detectSkin(ua, model, platform, touch) {
  ua = String(ua || ''); model = String(model || '').trim();
  if (/iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && touch > 1)) return 'ios';
  if (!/Android|HarmonyOS/i.test(ua)) return 'classic';
  // المتصفحات الحديثة تخفي الطراز من سلسلة المتصفح، فنأخذه من model إن توفّر، وإلا من السلسلة القديمة
  const m = model || ((ua.match(/Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\)|;)/i) || [])[1] || '');
  if (/SamsungBrowser/i.test(ua) || /^(SM|GT|SC|SCV)-/i.test(m) || /^Galaxy/i.test(m) || /^samsung/i.test(m)) return 'samsung';
  if (/MiuiBrowser|XiaoMi/i.test(ua) || /^(Redmi|POCO|Mi\b|MIX|Xiaomi|HM )/i.test(m) || /^(M2\d{3}[A-Z]\d{1,3}[A-Z]{0,3}|2[1-9]\d{2}[0-9A-Z]{4,9})$/i.test(m)) return 'xiaomi';
  if (/HuaweiBrowser|HarmonyOS|HONOR|HUAWEI/i.test(ua) || /^(HUAWEI|HONOR)/i.test(m) || /^[A-Z]{3}-(AL|TL|LX|NX|AN|L\d|W\d)[0-9A-Za-z]*$/.test(m)) return 'huawei';
  if (/VivoBrowser|\bvivo\b|iQOO/i.test(ua) || /^(vivo|iQOO)/i.test(m) || /^(V2\d{3}[A-Z]?|I2\d{3}[A-Z]?)$/.test(m)) return 'vivo';
  if (/HeyTapBrowser|OppoBrowser|OPPO|RealmeBrowser|OnePlus/i.test(ua) || /^(OPPO|realme|ONEPLUS)/i.test(m) || /^(CPH\d{4}|RMX\d{4}|P[A-Z]{2}[A-Z]?\d{2,3}|(IN|LE|NE|KB|GM|HD)\d{4})$/.test(m)) return 'oppo';
  return 'material';
}

// تبديل الشكل يدوياً: للمالك دائماً، ولغيره فقط إذا فتحه المالك للجميع (إعداد skin_picker_all). غير المسموح له يبقى على «تلقائي».
const skinAllowed = () => store.get('mw_skin_ok') === '1';
const skinPref = () => { if (!skinAllowed()) return 'auto'; const v = store.get('mw_skin'); return SKIN_KEYS.includes(v) ? v : 'auto'; };
// تُنادى بعد معرفة العضو وإعدادات الموقع؛ تعيد true إذا تغيّرت الصلاحية
function syncSkin() {
  if (!site || (session && !me)) return false;
  const ok = !!((me && me.role === 'owner') || site.skin_picker_all);
  if (ok === skinAllowed()) return false;
  store.set('mw_skin_ok', ok ? '1' : ''); applySkin(); return true;
}
function skinAuto() {
  const cached = store.get('mw_skin_det');
  if (SKIN_KEYS.includes(cached) && cached !== 'auto') return cached;
  return detectSkin(navigator.userAgent, '', navigator.platform, navigator.maxTouchPoints || 0);
}
const THEME_BAR = {
  classic: ['#0d1230', '#eef0f7'], ios: ['#000000', '#f2f2f7'], samsung: ['#000000', '#f2f2f4'], xiaomi: ['#07070a', '#eef0f6'],
  oppo: ['#08090b', '#f4f5f7'], vivo: ['#0a0b10', '#f3f4f8'], huawei: ['#000000', '#f1f3f5'], material: ['#161215', '#fff7f9']
};
function themeBar() {
  const m = $('meta[name="theme-color"]'); if (!m) return;
  const c = THEME_BAR[document.documentElement.dataset.os] || THEME_BAR.classic;
  m.content = c[document.documentElement.dataset.theme === 'light' ? 1 : 0];
}
function applySkin() {
  const p = skinPref(); document.documentElement.dataset.os = p === 'auto' ? skinAuto() : p; themeBar();
  // يعاد وضع عدسة الشريط بعد تغيّر الشكل
  if (typeof placeLens === 'function') { const l = document.querySelector('#bottom .lens'); if (l) delete l.dataset.set; placeLens(); }
}
// كروم وأندرويد يخفيان طراز الجهاز؛ نطلبه من Client Hints (داخل المتصفح فقط) ونحفظ النتيجة محلياً
function refineSkin() {
  const d = navigator.userAgentData;
  if (!d || !d.getHighEntropyValues || !/Android/i.test(navigator.userAgent)) return;
  d.getHighEntropyValues(['model']).then(h => {
    const k = detectSkin(navigator.userAgent, h && h.model, navigator.platform, navigator.maxTouchPoints || 0);
    if (k !== store.get('mw_skin_det')) { store.set('mw_skin_det', k); applySkin(); }
  }).catch(() => { });
}
const skinPicker = () => H`<div class="panel" id="skinbox" style="margin-top:14px;text-align:start"><div class="field" style="margin:0"><label for="skinsel">شكل الواجهة</label><select id="skinsel" data-skin-pick>${SKINS.map(([k, v]) => H`<option value="${k}" ${skinPref() === k ? 'selected' : ''}>${v}</option>`)}</select><div class="hint">«تلقائي» يأخذ شكل نظام هاتفك. تستطيع اختيار أي شكل آخر، ويُحفظ على هذا الجهاز فقط.</div></div></div>`;
document.addEventListener('change', e => { const el = e.target.closest && e.target.closest('[data-skin-pick]'); if (!el) return; store.set('mw_skin', el.value); applySkin(); });
// زر أعلى الصفحة: تجربة الأشكال بلمسة، والتغيير يظهر فوراً
ACT.skinOpen = () => { modal('شكل الواجهة', H`<div class="skinlist">${SKINS.map(([k, v]) => H`<button type="button" class="btn ${skinPref() === k ? 'primary' : ''}" data-act="skinSet" data-k="${k}" aria-pressed="${skinPref() === k ? 'true' : 'false'}">${v}</button>`)}</div><p class="hint">${site && site.skin_picker_all ? 'يُحفظ اختيارك على هذا الجهاز فقط.' : 'هذا الزر يظهر لك وحدك. لفتحه للجميع: الإدارة ← الإعدادات.'}</p>`, [{ label: 'تم', cls: 'primary', value: true }]); };
ACT.skinSet = el => {
  store.set('mw_skin', el.dataset.k); applySkin();
  $$('.skinlist [data-act=skinSet]').forEach(b => { const on = b === el; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
};
applySkin(); refineSkin();
