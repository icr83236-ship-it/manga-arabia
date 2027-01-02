// =====================================================================
//  تطبيق أندرويد: رابط التحميل، وتنبيه التحديث داخل التطبيق
// =====================================================================
const APP_BUILD = 51000; // آخر إصدار من ملف التطبيق (يُرفع مع كل ملف جديد)
const APP_URL = 'manga-arabia.apk';
const appVer = +(/MangaArabiaApp\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0;
const appOld = () => appVer > 0 && appVer < APP_BUILD;
function appCard() {
  if (!/Android/i.test(navigator.userAgent) || appVer >= APP_BUILD) return '';
  return H`<a class="q-item" href="${APP_URL}" style="margin:10px 0"><span class="icon-btn" style="background:var(--surface2);transform:rotate(180deg)">${ic('upload')}</span><div class="grow"><b>${appOld() ? 'تحديث التطبيق' : 'تطبيق أندرويد'}</b><div class="muted small">${appOld() ? 'توجد نسخة أحدث، اضغط لتنزيلها' : 'نزّل تطبيق مانجا العربية على تلفونك'}</div></div></a>`;
}
