// يولّد صفحة التجهيز (setup.html): خطوات بالعربية + أجزاء SQL جاهزة للنسخ + فحص اتصال
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const rd = f => fs.readFileSync(path.join(root, 'sql', f), 'utf8');
const groups = [['01_core.sql', '02_helpers.sql', '03_auth.sql'], ['04_public.sql', '05_user.sql'], ['06_publisher.sql', '07_review.sql'], ['08_admin.sql', '09_storage.sql', '11_v41_messages.sql'], ['12_v41_reels.sql', '13_v41_ai.sql', '14_v42_import.sql', '15_v43_layers.sql', '16_v44_quick.sql', '17_v45_pro.sql', '18_v50_rights.sql', '19_v51_welcome.sql', '20_owner_lock.sql', '21_v503_bulk.sql', '22_v504_face.sql', '99_grants.sql']];
const parts = groups.map(g => g.map(rd).join('\n'));
const SITE = process.env.SITE_URL || 'https://icr83236-ship-it.github.io/manga-arabia/';
const FILES = fs.readdirSync(path.join(root, 'sql')).filter(f => /^\d\d_.*\.sql$/.test(f)).sort().map(f => f.replace(/\.sql$/, ''));
const installer = fs.readFileSync(path.join(__dirname, 'installer.sql'), 'utf8').replace('__BASE__', SITE + 'source-v4/sql/').trim();
if (installer.indexOf(FILES.map(f => "'" + f + "'").join(',')) < 0) throw new Error('قائمة الملفات في installer.sql لا تطابق مجلد sql');
const instJson = JSON.stringify(installer).replace(/</g, '\\u003c');
const json = JSON.stringify(parts).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
const html = `<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self' https://*.supabase.co; img-src data:; base-uri 'none'; form-action 'none'">
<title>تجهيز عالم المانجا</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;600&family=Lalezar&display=swap" rel="stylesheet">
<style>
:root{--bg:#0f1230;--card:#181c45;--line:#2c3270;--tx:#f4f1ff;--mu:#a9a7d0;--pk:#ff4f9a;--ok:#3ddc97;--bad:#ff7b7b;--yl:#ffd23f}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--tx);font:400 16px/1.8 'IBM Plex Sans Arabic',system-ui,Tahoma,sans-serif}
.wrap{max-width:640px;margin:0 auto;padding:20px 16px 60px}
h1{font:400 34px/1.3 Lalezar,'IBM Plex Sans Arabic',sans-serif;margin:8px 0 4px}
h2{font:400 22px/1.4 Lalezar,'IBM Plex Sans Arabic',sans-serif;margin:0 0 6px}
p{margin:6px 0}.mu{color:var(--mu)}.sm{font-size:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin:14px 0}
.card.done{border-color:var(--ok)}
.n{display:inline-grid;place-items:center;width:34px;height:34px;border-radius:50%;background:var(--pk);color:#12112b;font-weight:600;margin-inline-end:8px;vertical-align:middle}
.card.done .n{background:var(--ok)}
.btn{font:inherit;font-weight:600;border:0;border-radius:999px;padding:10px 18px;background:var(--pk);color:#12112b;cursor:pointer;margin:4px 0;display:inline-block;text-decoration:none}
.btn.g{background:transparent;color:var(--tx);border:1px solid var(--line)}
.btn.ok{background:var(--ok)}
.row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
textarea,input{width:100%;font:inherit;color:var(--tx);background:#0c0e27;border:1px solid var(--line);border-radius:12px;padding:10px 12px;direction:ltr;text-align:left}
textarea{height:140px;font:12px/1.5 ui-monospace,Menlo,monospace}
label{display:block;margin-top:10px;font-weight:600}
.res{margin-top:10px}.res div{padding:6px 0;border-bottom:1px dashed var(--line)}
.y{color:var(--ok)}.x{color:var(--bad)}.w{color:var(--yl)}
code{direction:ltr;unicode-bidi:isolate;display:inline-block;white-space:nowrap;max-width:100%;overflow-x:auto;background:#0c0e27;padding:2px 6px;border-radius:6px;font-size:14px}
.warn{border:1px solid var(--yl);border-radius:12px;padding:10px 12px;background:#2a2610;margin-top:10px}
details summary{cursor:pointer;color:var(--mu);margin-top:6px}
.tick{float:left;font-size:14px;color:var(--mu)}.tick input{width:auto;vertical-align:middle;margin-inline-start:6px}
</style></head><body><div class="wrap">
<h1>تجهيز عالم المانجا</h1>
<p class="mu">خمس خطوات تقريباً 15 دقيقة. لا تحتاج أن تفهم الكود: فقط انسخ والصق بالترتيب. لو توقفت في أي خطوة أرسل لي لقطة شاشة.</p>

<div class="card" data-step="1"><label class="tick"><input type="checkbox"> تمّت</label><h2><span class="n">1</span>أنشئ مشروعاً في Supabase</h2>
<p>سجّل الدخول (يمكنك بحساب GitHub)، ثم اضغط <b>New project</b>. الاسم: <code>manga-world</code>. اختر كلمة سر قوية للقاعدة واحفظها في مكان آمن (لن تحتاجها في الموقع). المنطقة: الأقرب لك. اضغط <b>Create new project</b> وانتظر دقيقتين حتى يكتمل.</p>
<a class="btn" href="https://supabase.com/dashboard" target="_blank" rel="noopener">فتح Supabase</a></div>

<div class="card" data-step="2"><label class="tick"><input type="checkbox"> تمّت</label><h2><span class="n">2</span>أطفئ «تأكيد البريد» (موصى به)</h2>
<p>من القائمة: <b>Authentication ← Sign In / Providers ← Email</b>، أطفئ خيار <b>Confirm email</b> ثم <b>Save</b>. السبب: الموقع لا يرسل رسائل بريد، فيدخل العضو الجديد فوراً بعد التسجيل.</p>
<p class="mu sm">لو اختلف اسم الخيار قليلاً عندك فابحث عن خيار تأكيد البريد الإلكتروني للمستخدمين الجدد وأطفئه. إن بقي مفعّلاً ولم تُنشر دالة التسجيل فسيخبرك الفحص في الخطوة 4.</p></div>

<div class="card" data-step="3"><label class="tick"><input type="checkbox"> تمّت</label><h2><span class="n">3</span>ثبّت قاعدة البيانات (أمر واحد)</h2>
<p>من القائمة اليسرى: <b>SQL Editor ← New query</b>. اضغط «نسخ الأمر» أدناه، ثم الصقه في المحرر (احذف أي نص قديم أولاً)، ثم اضغط <b>Run</b>. الأمر قصير، وهو يسحب ملفات القاعدة من مستودعك وينفذها كلها تلقائياً (إما تنجح كلها أو لا يتغير شيء).</p>
<p>النتيجة الصحيحة: <code>Success. No rows returned</code>. قد يستغرق ثوانٍ قليلة.</p>
<div class="row"><button class="btn" id="cpinst">نسخ الأمر</button><span class="mu sm" id="instkb"></span></div>
<details><summary>عرض نص الأمر (للنسخ اليدوي)</summary><textarea id="insttxt" readonly></textarea></details>
<div class="res" id="filechk"></div>
<div class="warn sm">إن ظهر خطأ أحمر: لا تكمل. صوّر الشاشة وأرسلها لي. (يمكن إعادة تشغيل الأمر أكثر من مرة بدون أي ضرر، ولا يمسح بياناتك.)</div>
<details style="margin-top:12px"><summary>الطريقة اليدوية بأجزاء كبيرة (فقط إن فشلت الطريقة أعلاه)</summary>
<p class="sm mu">انسخ كل جزء والصقه ونفّذه بالترتيب 1 ثم 2 ثم 3 ثم 4. الأجزاء كبيرة وقد تعلّق بعض المتصفحات.</p>
<div id="parts"></div></details></div>

<div class="card" data-step="4"><label class="tick"><input type="checkbox"> تمّت</label><h2><span class="n">4</span>انسخ مفاتيح الاتصال وافحصها</h2>
<p>من <b>Project Settings ← API Keys</b> (أو <b>API</b>) انسخ: <b>Project URL</b> و<b>Publishable key</b> (أو المفتاح القديم المسمّى <b>anon public</b>).</p>
<div class="warn sm">⚠️ لا تنسخ مفتاح <b>secret</b> ولا <b>service_role</b> أبداً، ولا ترسلهما لأي أحد. المفتاح العام وحده هو المطلوب.</div>
<label for="u">Project URL (أو رمز المشروع Project ID فقط)</label><input id="u" dir="ltr" placeholder="https://xxxxxxxx.supabase.co" autocomplete="off" autocapitalize="off" spellcheck="false">
<label for="k">Publishable key أو anon public</label><input id="k" dir="ltr" placeholder="sb_publishable_... أو eyJ..." autocomplete="off" autocapitalize="off" spellcheck="false">
<div class="row"><button class="btn" id="chk">افحص الاتصال</button><button class="btn g" id="cpmsg" disabled>انسخ الرسالة لإرسالها لي</button></div>
<div class="res" id="res"></div></div>

<div class="card" data-step="5"><label class="tick"><input type="checkbox"> تمّت</label><h2><span class="n">5</span>أنشئ حساب المالك (بعد أن أخبرك أن الموقع جاهز)</h2>
<p>ارجع إلى <b>SQL Editor ← New query</b>، انسخ هذا الأمر وشغّله: </p>
<div class="row"><code>select public.bootstrap_owner_invite();</code><button class="btn g" data-copy="select public.bootstrap_owner_invite();">نسخ</button></div>
<p>تظهر نتيجة على شكل رمز: <code>XXXXX-XXXXX-XXXXX-XXXXX</code>. الصقه هنا ثم افتح صفحة الانضمام وأكمل التسجيل، فتصير أنت المالك.</p>
<input id="oc" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false">
<div class="row"><a class="btn" id="join" href="#">افتح صفحة الانضمام</a></div>
<p class="mu sm">الرمز يعمل مرة واحدة ولمدة 3 أيام. لو انتهت مدته شغّل الأمر مرة ثانية لتحصل على رمز جديد. وبعد أن يوجد مالك لا يمكن إنشاء مالك ثانٍ.</p></div>

<p class="mu sm">هذه الصفحة تعمل على جهازك فقط: المفاتيح التي تكتبها لا تُرسَل إلا إلى مشروعك في Supabase.</p>
</div>
<script>
'use strict';
var PARTS = ${json}, SITE = ${JSON.stringify(SITE)}, INST = ${instJson}, FILES = ${JSON.stringify(FILES)};
var $ = function (s) { return document.querySelector(s); };
function copy(t, b) {
  var done = function () { if (b) { var o = b.textContent; b.textContent = 'تم النسخ ✓'; setTimeout(function () { b.textContent = o; }, 1800); } };
  if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(t).then(done, function () { fb(); }); } else fb();
  function fb() { var a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) { alert('تعذّر النسخ التلقائي. افتح «عرض النص» وانسخه يدوياً.'); } a.remove(); }
}
PARTS.forEach(function (p, i) {
  var d = document.createElement('div'); d.className = 'row'; d.style.marginTop = '10px';
  var kb = Math.round(new Blob([p]).size / 1024);
  d.innerHTML = '<button class="btn" data-i="' + i + '">نسخ الجزء ' + (i + 1) + '</button><span class="mu sm">' + kb + ' KB</span>';
  d.firstChild.onclick = function () { copy(PARTS[i], this); };
  var ds = document.createElement('details'); ds.innerHTML = '<summary>عرض نص الجزء ' + (i + 1) + ' (للنسخ اليدوي)</summary>';
  var ta = document.createElement('textarea'); ta.readOnly = true; ta.onfocus = function () { this.select(); }; ds.appendChild(ta);
  ds.ontoggle = function () { if (ds.open && !ta.value) ta.value = PARTS[i]; };
  $('#parts').appendChild(d); $('#parts').appendChild(ds);
});
$('#insttxt').value = INST; $('#instkb').dir = 'ltr'; $('#instkb').textContent = (new Blob([INST]).size / 1024).toFixed(1) + ' KB';
$('#cpinst').onclick = function () { copy(INST, this); };
(async function () {
  var box = $('#filechk'), bad = 0;
  for (var i = 0; i < FILES.length; i++) {
    try { var r = await fetch('source-v4/sql/' + FILES[i] + '.sql', { cache: 'no-store' }); var t = await r.text(); if (!r.ok || t.length < 500) bad++; } catch (e) { bad++; }
  }
  var d = document.createElement('div'); d.className = bad ? 'x' : 'y';
  d.textContent = bad ? '✗ ' + bad + ' من ملفات القاعدة غير متاحة على الموقع الآن (قد يحتاج GitHub دقيقة ليظهرها). انتظر قليلاً وأعد تحميل الصفحة قبل التشغيل.' : '✓ ملفات القاعدة (' + FILES.length + ') متاحة وجاهزة للسحب';
  box.appendChild(d);
})();
document.querySelectorAll('[data-copy]').forEach(function (b) { b.onclick = function () { copy(b.getAttribute('data-copy'), b); }; });
// تذكّر الخطوات المنجزة
document.querySelectorAll('.card[data-step]').forEach(function (c) {
  var k = 'mw_setup_' + c.getAttribute('data-step'), cb = c.querySelector('.tick input');
  try { if (localStorage.getItem(k) === '1') { cb.checked = true; c.classList.add('done'); } } catch (e) { }
  cb.onchange = function () { c.classList.toggle('done', cb.checked); try { localStorage.setItem(k, cb.checked ? '1' : '0'); } catch (e) { } };
});
function jwtRole(k) { try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role || ''; } catch (e) { return ''; } }
var last = null;
// تنظيف ما يُلصق: مسافات، علامات اتجاه مخفية، علامات اقتباس، ورمز المشروع وحده أو رابط لوحة التحكم
function clean(s) { return String(s || '').replace(/[\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff\\s"'\\x60<>]/g, ''); }
function normUrl(s) {
  s = clean(s); var m = s.match(/([a-z0-9]{20})\\.supabase\\.co/i) || s.match(/\\/project\\/([a-z0-9]{20})/i) || s.match(/^([a-z0-9]{20})$/i);
  return m ? 'https://' + m[1].toLowerCase() + '.supabase.co' : s.replace(/\\/+$/, '');
}
try { var qp = new URLSearchParams(location.search).get('p'); if (qp) $('#u').value = normUrl(qp); } catch (e) { }
$('#chk').onclick = async function () {
  var res = $('#res'), url = normUrl($('#u').value), key = clean(String($('#k').value).replace(/^\\s*Bearer\\s+/i, '')); $('#u').value = url; res.innerHTML = ''; last = null; $('#cpmsg').disabled = true;
  var add = function (c, t) { var d = document.createElement('div'); d.className = c; d.textContent = t; res.appendChild(d); };
  if (!/^https:\\/\\/[a-z0-9-]{8,40}\\.supabase\\.co$/i.test(url)) return add('x', '✗ رابط المشروع غير صحيح. وصلني: «' + url.slice(0, 50) + '». شكله الصحيح: https://xxxxxxxxxxxxxxxxxxxx.supabase.co. يمكنك لصق رمز المشروع (Project ID) وحده وأنا أكمله.');
  if (!/^[A-Za-z0-9._-]{20,}$/.test(key)) return add('x', '✗ المفتاح غير صحيح (انسخه كاملاً بلا مسافات).');
  if (/^sb_secret_/.test(key) || jwtRole(key) === 'service_role') return add('x', '✗ هذا مفتاح سرّي (secret / service_role). لا تكتبه هنا ولا ترسله لأحد. ارجع وانسخ المفتاح العام (Publishable أو anon public) وانتبه أن تغيّر المفتاح في Supabase إن كنت أرسلته لأي جهة.');
  var H = { apikey: key, 'content-type': 'application/json' }; if (/^eyJ/.test(key)) H.authorization = 'Bearer ' + key;
  var okAll = true;
  try {
    var r = await fetch(url + '/auth/v1/settings', { headers: H });
    if (r.status === 401 || r.status === 403) { add('x', '✗ المفتاح مرفوض من Supabase. تأكد أنك نسخته من مشروعك هذا.'); return; }
    if (!r.ok) { add('x', '✗ لم أستطع الوصول للمشروع (رمز ' + r.status + '). تأكد من الرابط وأن المشروع انتهى من التجهيز.'); return; }
    var s = await r.json(); add('y', '✓ المشروع يعمل والمفتاح مقبول');
    if (s.mailer_autoconfirm === true) add('y', '✓ «تأكيد البريد» مطفأ (صحيح)');
    else if (s.mailer_autoconfirm === false) {
      var fo = false; try { var rf = await fetch(url + '/functions/v1/signup', { method: 'OPTIONS', headers: H }); fo = rf.status < 400; } catch (e) { }
      if (fo) add('y', '✓ دالة التسجيل (signup) منشورة: لا يهم إعداد «تأكيد البريد»');
      else { okAll = false; add('x', '✗ «تأكيد البريد» ما زال مفعّلاً ودالة التسجيل (signup) غير منشورة. أطفئ «تأكيد البريد» (الخطوة 2) أو انشر الدالة.'); }
    }
    if (s.disable_signup === true) { okAll = false; add('x', '✗ التسجيل معطّل من إعدادات Supabase (Allow new users to sign up). فعّله؛ الموقع نفسه يمنع التسجيل بلا دعوة.'); }
  } catch (e) { add('x', '✗ تعذّر الاتصال. تأكد من الإنترنت والرابط.'); return; }
  try {
    var r2 = await fetch(url + '/rest/v1/rpc/site_info', { method: 'POST', headers: H, body: '{}' });
    if (r2.ok) { var si = await r2.json(); add('y', '✓ قاعدة البيانات مثبّتة (نسخة ' + si.version + ')'); add(si.has_owner ? 'w' : 'y', si.has_owner ? '• يوجد مالك للموقع بالفعل' : '✓ لا يوجد مالك بعد (هذا طبيعي قبل الخطوة 5)'); }
    else { okAll = false; add('x', r2.status === 404 ? '✗ قاعدة البيانات لم تُثبَّت (أو لم تكتمل). نفّذ أمر الخطوة 3 (انسخه والصقه في SQL Editor واضغط Run).' : '✗ فشل فحص قاعدة البيانات (رمز ' + r2.status + ').'); }
  } catch (e) { okAll = false; add('x', '✗ تعذّر فحص قاعدة البيانات.'); }
  try {
    var r3 = await fetch(url + '/storage/v1/object/public/covers/check.txt', { headers: H }); var t3 = await r3.text();
    if (/bucket not found/i.test(t3)) { okAll = false; add('x', '✗ مخازن الصور غير موجودة. غالباً الجزء 4 أو 5 لم يُنفَّذ.'); } else add('y', '✓ مخازن الصور (الأغلفة والصفحات) موجودة');
  } catch (e) { add('w', '• تعذّر فحص مخازن الصور'); }
  if (okAll) { add('y', '✅ كل شيء جاهز. اضغط «انسخ الرسالة» وأرسلها لي في المحادثة.'); last = 'رابط المشروع: ' + url + '\\nالمفتاح العام: ' + key; $('#cpmsg').disabled = false; }
  else add('w', 'أصلح ما بالأحمر ثم اضغط «افحص الاتصال» مرة أخرى.');
};
$('#cpmsg').onclick = function () { if (last) copy(last, this); };
$('#oc').oninput = function () { var c = this.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); $('#join').href = SITE + '#/join' + (c ? '?code=' + c : ''); };
$('#join').href = SITE + '#/join';
</script></body></html>`;
// عزل الكلمات الإنجليزية داخل النص العربي كي لا تنتقل علامات الترقيم إلى جهة خاطئة
const cut = html.indexOf('<script>');
const head = html.slice(0, cut)
  .replace(/<b>([A-Za-z][^<]*)<\/b>/g, (m, t) => '<b><bdi dir="ltr">' + t.replace(/ ← /g, ' › ') + '</bdi></b>')
  .replace(/>([^<>]+)</g, (m, t) => '>' + t.replace(/\b(Supabase|GitHub)\b/g, '<bdi dir="ltr">$1</bdi>') + '<');
const out = head + html.slice(cut);
fs.writeFileSync(path.join(root, 'dist', 'setup.html'), out);
console.log('setup.html', Math.round(out.length / 1024) + ' KB', 'parts:', parts.map(p => Math.round(Buffer.byteLength(p) / 1024)).join('/'));
