// =====================================================================
//  5.1: فحص العمر بالكاميرا (كل شي داخل الهاتف) وجوائز Pro
// =====================================================================
const FACE_NEED = 12;       // عدد اللقطات الأمامية التي نأخذ وسيطها

// ---------- فحص العمر ----------
function staffAge() { return !!me && (me.role === 'owner' || me.role === 'reviewer'); }
function ageUnknown() { return !!(me && site && site.age_gate && !staffAge() && (!me.age_band || me.age_band === 'unknown')); }
const AGE_MEANS = { adult: 'تظهر لك كل الأعمال.', teen: 'تظهر لك الأعمال المناسبة للجميع وحتى فئة 16+.', under16: 'تظهر لك الأعمال المناسبة للجميع فقط.' };

const agePanel = (icon, title, body, acts) => H`<div class="panel center agebox-in"><div class="lk-ic">${ic(icon)}</div><h1>${title}</h1>${body}<div class="row agebtns">${acts}</div></div>`;
const ageDone = band => agePanel('check', 'فئتك: ' + AGE_BAND_AR[band], H`<p class="muted">${AGE_MEANS[band] || ''}</p><p class="muted small">إذا النتيجة غلط، راسل الدعم من «الرسائل» وتتصحّح.</p>`, H`<a class="btn primary" href="#/">شوف المانجا</a>`);

route('/age', async ctx => {
  ctx.title('فحص العمر');
  const show = inner => ctx.show(H`<div class="page"><div class="wrap" style="max-width:520px" id="agebox">${inner}</div></div>`);
  const home = H`<a class="btn primary" href="#/">الرئيسية</a>`;
  if (!me) return show(agePanel('camera', 'فحص العمر', H`<p class="muted">سجّل الدخول أولاً حتى يرتبط العمر بحسابك.</p>`, H`<a class="btn primary" href="#/login?next=%23%2Fage">تسجيل الدخول</a>`));
  if (staffAge()) return show(agePanel('shield', 'حسابك من فريق الموقع', H`<p class="muted">تظهر لك كل الأعمال بلا فحص.</p>`, home));
  if (!site || !site.age_gate) return show(agePanel('check', 'ما تحتاج فحص', H`<p class="muted">الفئات العمرية غير مفعّلة حالياً.</p>`, home));
  if (me.age_band && me.age_band !== 'unknown') return show(ageDone(me.age_band));
  if (appVer > 0 && appVer < CAM_APP) return show(agePanel('camera', 'حدّث التطبيق أولاً', H`<p class="muted">الفحص يحتاج الكاميرا، ونسختك من التطبيق ما تفتحها. نزّل النسخة الجديدة وثبّتها فوق القديمة، وحسابك يبقى مثل ما هو.</p>`, H`<a class="btn primary" href="${APP_URL}">تحديث التطبيق</a>`));
  show(agePanel('camera', 'فحص العمر', H`<p>نفتح الكاميرا الأمامية، تطالع بيها وتلف راسك شوية لليمين واليسار.</p><ul class="agefacts"><li>الفحص يصير داخل تلفونك. صورتك ما ترتفع لأي مكان ولا تنحفظ.</li><li>النتيجة تقريبية، ومرة وحدة للحساب. إذا غلطت، راسل الدعم.</li></ul>`,
    H`<button type="button" class="btn primary" data-act="ageStart">${ic('camera')} افتح الكاميرا</button><a class="btn ghost" href="#/me">مو هسه</a>`));
});

const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// لقطات أمامية أولاً، ثم لف الرأس لجهة وللجهة الثانية (حتى لا تكفي صورة ثابتة)
async function faceScan(api, video, ui) {
  const opt = new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const ages = []; let phase = 0, first = 0, side = 0, hits = 0;
  const start = Date.now();
  while (ui.alive()) {
    if (Date.now() - start > 90000) throw mkErr('ما كمل الفحص. خلي الضوء قدام وجهك وجرّب مرة ثانية.', 'SCAN_TIME', 0);
    const found = video.readyState >= 2 ? await api.detectAllFaces(video, opt).withFaceLandmarks(true).withAgeAndGender() : [];
    if (!ui.alive()) break;
    if (!found.length) ui.say('خلي وجهك داخل الدائرة');
    else if (found.length > 1) ui.say('لازم وجه واحد بس قدام الكاميرا');
    else if (found[0].detection.box.width < video.videoWidth * 0.2) ui.say('قرّب وجهك شوية');
    else {
      const r = faceYaw(found[0].landmarks.positions), now = r < 0.36 ? -1 : r > 0.64 ? 1 : 0;
      if (phase === 0) {
        if (Math.abs(r - 0.5) <= 0.12) { ages.push(found[0].age); ui.say('ثابت هيج…'); ui.prog(0.6 * ages.length / FACE_NEED); }
        else ui.say('طالع بالكاميرا مباشرة');
        if (ages.length >= FACE_NEED) { phase = 1; ui.say('زين! هسه لف راسك شوية لجهة وحدة'); }
      } else {
        ui.say(phase === 1 ? 'زين! هسه لف راسك شوية لجهة وحدة' : 'ممتاز، هسه لف للجهة الثانية');
        if (now && (phase === 1 || now === -first)) {
          if (now !== side) { side = now; hits = 0; }
          if (++hits >= 2) {
            if (phase === 2) return { age: median(ages), frames: ages.length };
            phase = 2; first = now; hits = 0; ui.prog(0.8); ui.say('ممتاز، هسه لف للجهة الثانية');
          }
        }
      }
    }
    await new Promise(res => setTimeout(res, 70));
  }
  return null;
}

ACT.ageStart = async () => {
  const host = $('#agebox'); if (!host) return;
  host.innerHTML = String(H`<div class="panel center" data-nosoft><div class="agecam"><video id="agev" playsinline muted autoplay></video></div><p class="agemsg" id="agemsg" role="status">دا نفتح الكاميرا…</p><div class="agebar"><i id="ageprog"></i></div><button type="button" class="btn ghost" data-act="reload">إلغاء</button></div>`);
  const video = $('#agev', host), msg = $('#agemsg', host), bar = $('#ageprog', host);
  let stream = null, stopped = false;
  const stop = () => { stopped = true; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  onCleanup(stop);
  const ui = { alive: () => !stopped && video.isConnected, say: t => { if (msg.textContent !== t) msg.textContent = t; }, prog: p => { bar.style.width = Math.round(p * 100) + '%'; } };
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw mkErr('هذا المتصفح ما يفتح الكاميرا. افتح الموقع من Chrome.', 'NO_CAM', 0);
    const apiReady = faceLib(['tinyFaceDetector', 'faceLandmark68TinyNet', 'ageGenderNet']); apiReady.catch(() => { });
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    if (!ui.alive()) { s.getTracks().forEach(t => t.stop()); return; }
    stream = s; video.srcObject = s; await video.play().catch(() => { });
    ui.say('دا نجهّز الفحص… أول مرة تاخذ شوية');
    const res = await faceScan(await apiReady, video, ui);
    stop();
    if (!res || !video.isConnected) return;
    ui.prog(1); ui.say('دا نحفظ النتيجة…');
    const r = await rpc('age_face_check', { p_age: Math.round(res.age * 10) / 10, p_frames: res.frames });
    try { await loadMe(); } catch { }
    chrome();
    if (video.isConnected) host.innerHTML = String(ageDone(r.age_band));
  } catch (e) {
    stop();
    if (!video.isConnected) return;
    host.innerHTML = String(agePanel('camera', 'ما كمل الفحص', H`<p class="muted">${camMessage(e)}</p>`, H`<button type="button" class="btn primary" data-act="ageStart">جرّب مرة ثانية</button><a class="btn ghost" href="#/me">رجوع</a>`));
  }
};

// تذكير في الرئيسية لمن لم يفحص عمره (يُخفى بزر)
const AGE_HIDE = 'mw_agehide';
function ageNudge() {
  if (!ageUnknown() || store.get(AGE_HIDE) === me.id) return '';
  return H`<div class="panel agenudge" id="agenudge"><div class="grow"><b>شوف مانجات أكثر</b><div class="muted small">افحص عمرك مرة وحدة بالكاميرا، وتظهر لك مانجات 16+ و18+ حسب عمرك.</div></div><a class="btn primary sm" href="#/age">فحص العمر</a><button type="button" class="icon-btn" data-act="ageHide" aria-label="إخفاء التذكير">${ic('x')}</button></div>`;
}
ACT.ageHide = () => { if (me) store.set(AGE_HIDE, me.id); const n = $('#agenudge'); if (n) n.remove(); };

// ---------- الجوائز ----------
const GIFT_AR = { week: 'أسبوع', month: 'شهر', five: '5 أشهر', year: 'سنة' };
const giftOptions = () => Object.entries(GIFT_AR).map(([k, v]) => H`<option value="${k}">${v} Pro</option>`);
let gifts = null, giftUid = null, giftAt = 0, giftBusy = false;

function giftModal(g) {
  const how = g.applied ? 'اشتراكك Pro صار فعّال من هسه.' : 'محفوظة إلك، وتتفعّل وحدها أول ما يفتح قسم Pro.';
  return modal('🎁 مبروك!', H`<div class="giftwin"><div class="gift-ic">${ic('gift')}</div><b>ربحت ${GIFT_AR[g.prize]} Pro مجاناً</b><p class="muted">${g.source === 'owner' ? 'هدية من إدارة الموقع.' : 'حظك حلو، جائزة الحساب الجديد.'} ${how}</p></div>`, [{ label: 'تمام', cls: 'primary', value: true }]);
}
// يعرض الجوائز الجديدة مرة واحدة، ويرجع ما هو محفوظ
async function checkGifts(force) {
  if (!me || !session || giftBusy) return gifts;
  if (!force && giftUid === me.id && Date.now() - giftAt < 600000) return gifts;
  giftBusy = true;
  try {
    const uid = me.id, g = await rpc('gift_mine');
    if (!me || me.id !== uid) return null;
    gifts = g; giftUid = uid; giftAt = Date.now();
    if (g.new.some(x => x.applied)) { memoDrop(); try { await loadMe(); } catch { } chrome(); }
    for (const it of g.new) {
      if (modalEl) { giftAt = 0; break; } // نافذة ثانية مفتوحة: نعرضها بالمرة الجاية
      await giftModal(it);
      await rpc('gift_seen', { p_id: it.id });
    }
  } catch { } finally { giftBusy = false; }
  return gifts;
}
const giftSaved = saved => saved.length ? H`<div class="panel giftsaved"><span class="gift-ic sm">${ic('gift')}</span><div class="grow"><b>جوائزك المحفوظة</b><div class="muted small">${saved.map(p => GIFT_AR[p] + ' Pro').join('، ')}. تتفعّل وحدها أول ما يفتح قسم Pro.</div></div></div>` : '';

// ---------- لوحة المالك: الجوائز ----------
async function giftAdmin() {
  const g = await rpc('gift_admin').catch(() => null); if (!g) return '';
  const odds = g.odds || {};
  const num = k => H`<div class="field"><label for="go_${k}">${GIFT_AR[k]} (%)</label><input id="go_${k}" name="${k}" type="number" min="0" max="100" step="0.1" dir="ltr" value="${odds[k] || 0}"></div>`;
  return H`
  <form class="panel" data-form="giftGrant" id="giftgrant"><h2>🎁 وزّع جائزة</h2><p class="muted small">${g.pro_on ? 'تتفعّل عند العضو فوراً.' : 'قسم Pro مغلق حالياً، فتُحفظ الجائزة وتتفعّل وحدها عندما تفتحه.'}</p>
    <div class="split"><div class="field"><label for="ggu">اسم المستخدم</label><input id="ggu" name="username" dir="ltr" placeholder="@username" autocomplete="off" required></div>
      <div class="field"><label for="ggp">الجائزة</label><select id="ggp" name="prize">${giftOptions()}</select></div></div>
    <button class="btn primary" type="submit">أرسل الجائزة</button></form>
  <form class="panel" data-form="giftConfig" id="giftconfig"><h2>جائزة الحساب الجديد</h2>
    <label class="opt-row"><div class="tx"><b>سحب عشوائي عند إنشاء حساب</b><div class="muted small">كل حساب جديد عنده فرصة صغيرة يربح.</div></div><input type="checkbox" name="on" ${g.on ? 'checked' : ''}></label>
    <p class="muted small" style="margin:12px 0 8px">كم واحد يربح من كل 100 حساب جديد:</p>
    <div class="split">${num('week')}${num('month')}</div>
    <div class="split">${num('five')}${num('year')}</div>
    <div class="field"><label for="gcap">أقصى عدد جوائز باليوم</label><input id="gcap" name="cap" type="number" min="0" max="1000" dir="ltr" value="${g.cap}"><div class="hint">حتى لا يفتح واحد حسابات كثيرة إلى أن يربح.</div></div>
    <button class="btn" type="submit">حفظ</button></form>
  <div class="panel" id="giftlog"><h2>الرابحين (${numStr(g.total)})</h2>${g.recent.length ? g.recent.map(x => H`<div class="proreq"><div><b>${x.user.name}</b> <span class="muted small" dir="ltr">@${x.user.username}</span><div class="faint tiny">${GIFT_AR[x.prize]}، ${x.source === 'random' ? 'ربح عشوائي' : 'أرسلتها أنت'}، ${x.applied ? 'مفعّلة' : 'محفوظة'}، ${ago(x.at)}</div></div></div>`) : H`<p class="muted small">ما ربح أحد بعد.</p>`}</div>`;
}
const giftSent = r => toast('وصلت الجائزة لـ ' + r.name + (r.applied ? ' وتفعّلت' : '، وتتفعّل عند فتح Pro'), 'ok');
FORM.giftGrant = async (f, v) => { giftSent(await rpc('gift_grant', { p_username: v.username, p_prize: v.prize })); render(); };
FORM.giftConfig = async (f, v) => {
  await rpc('gift_config', { p_on: !!v.on, p_week: +v.week || 0, p_month: +v.month || 0, p_five: +v.five || 0, p_year: +v.year || 0, p_cap: Math.round(+v.cap) || 0 });
  toast('حُفظت إعدادات الجوائز', 'ok'); render();
};
ACT.admGift = async el => {
  const tr = el.closest('tr');
  const prize = await modal('🎁 جائزة لـ ' + tr.dataset.uname, H`<div class="field"><label for="agp">الجائزة</label><select id="agp">${giftOptions()}</select></div><p class="hint">توصله رسالة. إذا قسم Pro مغلق تُحفظ وتتفعّل عند فتحه.</p>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'أرسل', cls: 'primary', collect: bg => $('#agp', bg).value }]);
  if (!prize) return; giftSent(await rpc('gift_grant', { p_username: tr.dataset.login, p_prize: prize }));
};
