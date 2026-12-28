// ======================================================================
//  شكل الواجهة حسب الجهاز (4.4): يأخذ الموقع تصميم نظام الهاتف
//  آيفون، سامسونج، شاومي/ريدمي، أوبو، فيفو، هواوي، أندرويد عام.
//  لا يُرسَل أي شيء عن الجهاز إلى الخادم؛ الكشف كله داخل المتصفح.
// ======================================================================
const SKINS = [['auto', 'تلقائي (حسب جهازك)'], ['ios', 'آيفون / آيباد'], ['samsung', 'سامسونج'], ['xiaomi', 'شاومي'], ['redmi', 'ريدمي'], ['poco', 'بوكو'], ['oppo', 'أوبو'], ['realme', 'ريلمي'], ['oneplus', 'ون بلس'], ['vivo', 'فيفو'], ['iqoo', 'iQOO'], ['huawei', 'هواوي'], ['honor', 'هونر'], ['infinix', 'إنفينكس'], ['tecno', 'تكنو'], ['itel', 'آيتل itel'], ['motorola', 'موتورولا'], ['nothing', 'Nothing'], ['cmf', 'CMF'], ['nokia', 'نوكيا / HMD'], ['sony', 'سوني إكسبيريا'], ['rog', 'أسوس ROG'], ['redmagic', 'ريدماجيك / نوبيا'], ['lenovo', 'لينوفو'], ['material', 'بكسل'], ['classic', 'تصميم الموقع الأصلي']];
const SKIN_KEYS = SKINS.map(s => s[0]);
// الشركة الأم وماركاتها: صاحب أي ماركة يبدّل بين واجهات عائلته من الإعدادات
const FAMILIES = [['xiaomi', 'redmi', 'poco'], ['oppo', 'realme', 'oneplus'], ['huawei', 'honor'], ['vivo', 'iqoo'], ['infinix', 'tecno', 'itel'], ['lenovo', 'motorola'], ['nothing', 'cmf']];
const familyOf = k => FAMILIES.find(f => f.includes(k)) || null;
// ماركات تشترك مع شقيقتها بنفس نظام التشغيل: نفس التصميم بلون الماركة
const SKIN_BASE = { redmi: 'xiaomi', poco: 'xiaomi', iqoo: 'vivo', itel: 'tecno', cmf: 'nothing', redmagic: 'rog' };

// دالة صافية: تأخذ سلسلة المتصفح وطراز الجهاز وتعيد اسم الشكل
// القاعدة (4.9): الكمبيوتر يأخذ شكل iOS، والهاتف المجهول يأخذ شكل سامسونج.
function detectSkin(ua, model, platform, touch) {
  ua = String(ua || ''); model = String(model || '').trim(); platform = String(platform || '');
  if (/iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && touch > 1)) return 'ios';
  if (!/Android|HarmonyOS/i.test(ua)) {
    // تابلت أندرويد بوضع «موقع سطح المكتب» يبدو كأنه لينكس على معالج ARM
    if ((/Linux (arm|aarch64)/i.test(platform) && touch > 1) || /Mobi|KaiOS|Tizen/i.test(ua)) return 'samsung';
    return 'ios';
  }
  // المتصفحات الحديثة تخفي الطراز من سلسلة المتصفح، فنأخذه من model إن توفّر، وإلا من السلسلة القديمة
  const m = model || ((ua.match(/Android [\d.]+; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\)|;)/i) || [])[1] || '');
  if (/SamsungBrowser/i.test(ua) || /^(SM|GT|SC|SCV)-/i.test(m) || /^Galaxy/i.test(m) || /^samsung/i.test(m)) return 'samsung';
  if (/MiuiBrowser|XiaoMi/i.test(ua) || /^(Redmi|POCO|Mi\b|MIX|Xiaomi|HM )/i.test(m) || /^(M2\d{3}[A-Z]\d{1,3}[A-Z]{0,3}|2[1-9]\d{2}[0-9A-Z]{4,9})$/i.test(m)) {
    // رمز الطراز بعد تاريخه: PC = بوكو، وRA/RN/RK = ريدمي (تقديري، وصاحب الهاتف يقدر يبدّل من الإعدادات)
    if (/^POCO/i.test(m) || /^\d{4,5}[A-Z]?PC[A-Z0-9]/i.test(m) || /^\d{6,8}P[GI]$/i.test(m)) return 'poco';
    if (/^(Redmi|HM )/i.test(m) || /^\d{4,5}[A-Z]?(RA|RN|RK|DRA|DRK|BRN|ERN)/i.test(m)) return 'redmi';
    return 'xiaomi';
  }
  if (/\bInfinix\b/i.test(ua) || /^Infinix/i.test(m) || /^X(6\d{2,3}|1[01]\d{2})[A-Z]?$/.test(m)) return 'infinix';
  if (/\bitel\b/i.test(ua) || /^itel/i.test(m)) return 'itel';
  if (/\bTECNO\b/i.test(ua) || /^TECNO/i.test(m)) return 'tecno';
  // ماركات لها شكلها الخاص: نتعرف عليها من اسم الطراز أو رمزه
  if (/^CMF\b/i.test(m) || /^(A015|A001)$/.test(m)) return 'cmf';
  if (/^Nothing\b/i.test(m) || /^(A0(24|59|63|65)|A142)P?$/.test(m)) return 'nothing';
  if (/^(moto|motorola|XT\d{4})/i.test(m)) return 'motorola';
  if (/^(Nokia|HMD)\b/i.test(m) || /^TA-\d{4}$/.test(m)) return 'nokia';
  if (/^(Sony|Xperia)\b/i.test(m) || /^(XQ-[A-Z]{2}\d{2}|SO-\d{2}[A-Z]|SOG\d{2}|A\d{3}SO)$/.test(m)) return 'sony';
  if (/^(RedMagic|nubia)/i.test(m) || /^NX\d{3}[A-Z]?$/.test(m)) return 'redmagic';
  if (/^(ASUS|ROG|Zenfone)/i.test(m) || /^(AI2\d{3}|I00[0-9A-Z]{2})(_[A-Z])?$/.test(m)) return 'rog';
  if (/^Lenovo/i.test(m) || /^TB-?[A-Z]?\d{3}[A-Z]{0,2}$/.test(m)) return 'lenovo';
  if (/HONOR/i.test(ua) || /^HONOR/i.test(m) || /^(REA|NTH|ELI|BVL|PGT|RMO|CMA|NLA|VNE|TFY|LLY|FNE|DNP|PTP|BKQ)-(AN|NX|LX)\d/.test(m)) return 'honor';
  if (/HuaweiBrowser|HarmonyOS|HUAWEI/i.test(ua) || /^HUAWEI/i.test(m) || /^[A-Z]{3}-(AL|TL|LX|NX|AN|L\d|W\d)[0-9A-Za-z]*$/.test(m)) return 'huawei';
  if (/iQOO/i.test(ua) || /^iQOO/i.test(m) || /^I2\d{3}[A-Z]?$/.test(m)) return 'iqoo';
  if (/VivoBrowser|\bvivo\b/i.test(ua) || /^vivo/i.test(m) || /^(V2\d{3}[A-Z]?|PA\d{4})$/.test(m)) return 'vivo';
  // ريلمي وون بلس قبل أوبو: متصفح HeyTap مشترك بين الثلاثة
  if (/RealmeBrowser|realme/i.test(ua) || /^realme/i.test(m) || /^(RMX|RMP)\d{4}$/.test(m)) return 'realme';
  if (/OnePlus/i.test(ua) || /^ONEPLUS/i.test(m) || /^(IN|LE|NE|KB|GM|HD)\d{4}$/.test(m) || /^CPH(2447|2449|2451|2551|2573|2581|2583|2649|2653|2655|2745|2747|2749)$/.test(m)) return 'oneplus';
  if (/HeyTapBrowser|OppoBrowser|OPPO/i.test(ua) || /^OPPO/i.test(m) || /^(CPH\d{4}|OPD\d{4}|P[A-Z]{2}[A-Z]?\d{2,3})$/.test(m)) return 'oppo';
  if (/^(Pixel|Nexus)/i.test(m)) return 'material';
  return 'samsung';
}

// تبديل الشكل يدوياً: للمالك دائماً، ولغيره فقط إذا فتحه المالك للجميع (إعداد skin_picker_all). غير المسموح له يبقى على «تلقائي».
const skinAllowed = () => store.get('mw_skin_ok') === '1';
const skinPref = () => { const v = store.get('mw_skin'); if (!SKIN_KEYS.includes(v)) return 'auto'; return skinAllowed() || (familyOf(skinAuto()) || []).includes(v) ? v : 'auto'; };
// تُنادى بعد معرفة العضو وإعدادات الموقع؛ تعيد true إذا تغيّرت الصلاحية
function syncSkin() {
  if (!site || (session && !me)) return false;
  const ok = !!((me && me.role === 'owner') || site.skin_picker_all);
  if (ok === skinAllowed()) return false;
  store.set('mw_skin_ok', ok ? '1' : ''); applySkin(); return true;
}
function skinAuto() {
  const cached = store.get('mw_skin_det3');
  if (SKIN_KEYS.includes(cached) && cached !== 'auto') return cached;
  return detectSkin(navigator.userAgent, '', navigator.platform, navigator.maxTouchPoints || 0);
}
const THEME_BAR = {
  classic: ['#000000', '#eef0f7'], ios: ['#000000', '#f2f2f7'], samsung: ['#000000', '#f2f2f4'], xiaomi: ['#000000', '#f7f7f7'],
  oppo: ['#090b0b', '#f3f7f5'], realme: ['#0b0b08', '#f7f5ea'], oneplus: ['#000000', '#f6f6f6'], vivo: ['#0a0b10', '#f2f3f8'],
  huawei: ['#000000', '#f1f3f5'], tecno: ['#05080f', '#eff4fb'], nothing: ['#000000', '#f1f1ef'], motorola: ['#110c14', '#f6f4fa'], nokia: ['#0a0e16', '#f1f3f7'], sony: ['#000000', '#fafaf9'], rog: ['#0b0709', '#f7f2f4'], lenovo: ['#0c0f15', '#f1f3f7'], honor: ['#030916', '#eef5fb'], infinix: ['#05070a', '#f1f5ea'], material: ['#000000', '#fff7f9']
};
function themeBar() {
  const m = $('meta[name="theme-color"]'); if (!m) return;
  const c = THEME_BAR[document.documentElement.dataset.os] || THEME_BAR.classic;
  m.content = c[document.documentElement.dataset.theme === 'light' ? 1 : 0];
}
function applySkin() {
  const p = skinPref(), k = p === 'auto' ? skinAuto() : p, d = document.documentElement.dataset;
  d.os = SKIN_BASE[k] || k; d.brand = k; themeBar();
  // يعاد وضع عدسة الشريط بعد تغيّر الشكل
  if (typeof placeLens === 'function') { const l = document.querySelector('#bottom .lens'); if (l) delete l.dataset.set; placeLens(); }
}
// كروم وأندرويد يخفيان طراز الجهاز؛ نطلبه من Client Hints (داخل المتصفح فقط) ونحفظ النتيجة محلياً
function refineSkin() {
  const d = navigator.userAgentData;
  if (!d || !d.getHighEntropyValues || !/Android/i.test(navigator.userAgent)) return;
  d.getHighEntropyValues(['model']).then(h => {
    const k = detectSkin(navigator.userAgent, h && h.model, navigator.platform, navigator.maxTouchPoints || 0);
    if (k !== store.get('mw_skin_det3')) { store.set('mw_skin_det3', k); applySkin(); }
  }).catch(() => { });
}
const skinPicker = () => H`<div class="panel" id="skinbox" style="margin-top:14px;text-align:start"><div class="field" style="margin:0"><label for="skinsel">شكل الواجهة</label><select id="skinsel" data-skin-pick>${SKINS.map(([k, v]) => H`<option value="${k}" ${skinPref() === k ? 'selected' : ''}>${v}</option>`)}</select><div class="hint">«تلقائي» يأخذ شكل نظام هاتفك. تستطيع اختيار أي شكل آخر، ويُحفظ على هذا الجهاز فقط.</div></div></div>`;
document.addEventListener('change', e => { const el = e.target.closest && e.target.closest('[data-skin-pick]'); if (!el) return; store.set('mw_skin', el.value); applySkin(); });
// اختيار واجهة العائلة: يظهر للجميع في الإعدادات (شاومي/ريدمي/بوكو وهكذا)
function familyPanel() {
  const fam = familyOf(skinAuto()); if (!fam) return '';
  const cur = skinPref(), opts = SKINS.filter(([k]) => k === 'auto' || fam.includes(k));
  return H`<div class="panel" id="fambox" style="margin-top:14px;text-align:start"><h2>واجهة هاتفك</h2><p class="muted small">ماركتك من عائلة واحدة مع هذه، اختر الواجهة التي تحبها.</p><div class="skinlist">${opts.map(([k, v]) => H`<button type="button" class="btn ${cur === k ? 'primary' : ''}" data-act="skinSet" data-k="${k}" aria-pressed="${cur === k ? 'true' : 'false'}">${v}</button>`)}</div></div>`;
}
// زر أعلى الصفحة: تجربة الأشكال بلمسة، والتغيير يظهر فوراً
ACT.skinOpen = () => { modal('شكل الواجهة', H`<div class="skinlist">${SKINS.map(([k, v]) => H`<button type="button" class="btn ${skinPref() === k ? 'primary' : ''}" data-act="skinSet" data-k="${k}" aria-pressed="${skinPref() === k ? 'true' : 'false'}">${v}</button>`)}</div><p class="hint">${site && site.skin_picker_all ? 'يُحفظ اختيارك على هذا الجهاز فقط.' : 'هذا الزر يظهر لك وحدك. لفتحه للجميع: الإدارة ← الإعدادات.'}</p>`, [{ label: 'تم', cls: 'primary', value: true }]); };
ACT.skinSet = el => {
  store.set('mw_skin', el.dataset.k); applySkin();
  $$('.skinlist [data-act=skinSet]').forEach(b => { const on = b === el; b.classList.toggle('primary', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); });
};
applySkin(); refineSkin();
