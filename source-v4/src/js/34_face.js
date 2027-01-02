// =====================================================================
//  بصمة وجه المالك: احتياط إذا ضاع رمز الأجهزة. كل شي يُحسب على الهاتف:
//  الصورة ما ترتفع ولا تنحفظ، بس أرقام تصف ملامح الوجه.
// =====================================================================
const FACE_DIR = 'ai/';   // أداة الوجه (تتحمّل فقط عند فتح الكاميرا)
const CAM_APP = 51000;    // أول إصدار من التطبيق يفتح الكاميرا
const FACE_STEP = { front: 'طالع بالكاميرا مباشرة', right: 'لف راسك ليمينك', left: 'لف راسك ليسارك', mouth: 'افتح فمك' };

let faceScript = null;
async function faceLib(nets) {
  if (!faceScript) faceScript = new Promise((res, rej) => {
    if (window.faceapi) return res(window.faceapi);
    const s = document.createElement('script');
    s.src = FACE_DIR + 'face-api.js';
    s.onload = () => window.faceapi ? res(window.faceapi) : rej(new Error('face'));
    s.onerror = () => { s.remove(); rej(new Error('face')); };
    document.head.appendChild(s);
  });
  try {
    const api = await faceScript;
    await Promise.all(nets.filter(n => !api.nets[n].isLoaded).map(n => api.nets[n].loadFromUri(FACE_DIR + 'models')));
    return api;
  } catch (e) { faceScript = null; throw mkErr('ما قدرنا نحمّل أداة الوجه. تأكد من الإنترنت وجرّب مرة ثانية.', 'FACE_LOAD', 0); }
}

function camMessage(e) {
  const n = e && e.name;
  if (n === 'NotAllowedError' || n === 'SecurityError') return !appVer
    ? 'الكاميرا ما انسمحت. اضغط على القفل جنب عنوان الموقع، اسمح بالكاميرا، وجرّب مرة ثانية.'
    : appVer < CAM_APP ? 'هذي نسخة التطبيق ما تفتح الكاميرا. حدّث التطبيق، أو افتح الموقع من متصفح Chrome.'
      : 'التطبيق ما عنده إذن الكاميرا. من إعدادات التلفون ← التطبيقات ← مانجا العربية ← الأذونات، فعّل الكاميرا وارجع.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'ما لقينا كاميرا بهذا الجهاز.';
  if (n === 'NotReadableError' || n === 'AbortError') return 'الكاميرا مشغولة بتطبيق ثاني. سدّه وجرّب.';
  return e && typeof e.code === 'string' ? e.message : 'ما اشتغلت الكاميرا. جرّب من متصفح Chrome.';
}

// لف الرأس: موضع الأنف بين العينين (0.5 = مستقيم). فتح الفم: ارتفاعه على عرضه.
function faceYaw(p) {
  const mid = (a, b) => { let x = 0; for (let i = a; i <= b; i++) x += p[i].x; return x / (b - a + 1); };
  const l = mid(36, 41), r = mid(42, 47);
  return (p[30].x - l) / ((r - l) || 1);
}
const faceMouth = p => Math.hypot(p[66].x - p[62].x, p[66].y - p[62].y) / (Math.hypot(p[54].x - p[48].x, p[54].y - p[48].y) || 1);
const FACE_OK = {
  front: p => Math.abs(faceYaw(p) - 0.5) <= 0.12 && faceMouth(p) < 0.3,
  right: p => faceYaw(p) < 0.36,
  left: p => faceYaw(p) > 0.64,
  mouth: p => faceMouth(p) > 0.35 && Math.abs(faceYaw(p) - 0.5) <= 0.2
};

// يلتقط count لقطات تحقق الخطوة، ويرجع متوسط أرقامها
async function faceShot(api, video, ui, step, count) {
  const opt = new api.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  const got = []; const start = Date.now(); let last = 0;
  ui.say(FACE_STEP[step]);
  while (ui.alive()) {
    if (Date.now() - start > 60000) throw mkErr('ما قدرنا نلتقط وجهك. خلي الضوء قدامك وجرّب مرة ثانية.', 'SCAN_TIME', 0);
    const found = video.readyState >= 2 ? await api.detectAllFaces(video, opt).withFaceLandmarks() : [];
    if (!ui.alive()) break;
    if (!found.length) ui.say('خلي وجهك داخل الدائرة');
    else if (found.length > 1) ui.say('لازم وجه واحد بس قدام الكاميرا');
    else if (found[0].detection.box.width < video.videoWidth * 0.22) ui.say('قرّب وجهك شوية');
    else if (!FACE_OK[step](found[0].landmarks.positions)) ui.say(FACE_STEP[step]);
    else if (Date.now() - last > 250) {
      // الأرقام تُحسب من صورة ثابتة لنفس اللحظة
      ui.say('ثابت هيج…');
      const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight;
      c.getContext('2d').drawImage(video, 0, 0);
      const d = await api.detectSingleFace(c, opt).withFaceLandmarks().withFaceDescriptor();
      if (d && FACE_OK[step](d.landmarks.positions)) { got.push(Array.from(d.descriptor)); last = Date.now(); if (got.length >= count) break; }
    }
    await new Promise(res => setTimeout(res, 80));
  }
  if (got.length < count) return null;
  return got[0].map((_, i) => Math.round(got.reduce((s, d) => s + d[i], 0) / got.length * 1e5) / 1e5);
}

// يفتح الكاميرا داخل host، ثم ينفّذ الخطوات التي ترجعها plan (تُسأل بعد ما تجهز الأداة).
// يرجع null إذا أُلغي أو تغيّرت الصفحة. الكاميرا تنطفي دائماً بالنهاية.
async function faceScanIn(host, plan) {
  host.innerHTML = String(H`<div class="center facebox" data-nosoft><div class="facecam"><video playsinline muted autoplay></video></div><p class="facemsg" role="status">دا نفتح الكاميرا…</p><div class="facebar"><i></i></div><button type="button" class="btn ghost" data-act="reload">إلغاء</button></div>`);
  const video = $('video', host), msg = $('.facemsg', host), bar = $('.facebar i', host);
  host.scrollIntoView({ block: 'center', behavior: 'smooth' });
  let stream = null, stopped = false;
  const stop = () => { stopped = true; if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; };
  onCleanup(stop);
  const ui = { alive: () => !stopped && video.isConnected, say: t => { if (msg.textContent !== t) msg.textContent = t; } };
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw mkErr('هذا المتصفح ما يفتح الكاميرا. افتح الموقع من Chrome.', 'NO_CAM', 0);
    const lib = faceLib(['tinyFaceDetector', 'faceLandmark68Net', 'faceRecognitionNet']); lib.catch(() => { });
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
    if (!ui.alive()) { s.getTracks().forEach(t => t.stop()); return null; }
    stream = s; video.srcObject = s; await video.play().catch(() => { });
    ui.say('دا نجهّز… أول مرة تاخذ شوية');
    const api = await lib;
    if (!ui.alive()) return null;
    const steps = await plan(), out = [];
    for (let i = 0; i < steps.length; i++) {
      const d = await faceShot(api, video, ui, steps[i][0], steps[i][1]);
      if (!d) return null;
      out.push(d); bar.style.width = Math.round((i + 1) / steps.length * 100) + '%';
    }
    ui.say('دا نتأكد…');
    return out;
  } finally { stop(); }
}

// ---------- تسجيل الوجه (من جهاز معتمد، صفحة حماية الحساب) ----------
const faceCard = d => H`<div class="panel" id="facecard"><h2>بصمة الوجه</h2>
  <p class="muted small">احتياط إذا ضاع رمز الأجهزة أو غيّرت هاتفك: تدخل بكلمة السر وتثبت وجهك، ويتفعّل الجهاز الجديد بعد ٢٤ ساعة. صورتك ما ترتفع ولا تنحفظ، بس أرقام تصف ملامح الوجه.</p>
  ${d.face ? H`<p style="margin:10px 0"><span class="chip on">مسجّلة</span> <span class="muted tiny">${ago(d.face)}</span></p><button type="button" class="btn" data-act="faceEnroll">أعد التسجيل</button> <button type="button" class="btn ghost" data-act="faceDelete">احذفها</button>`
    : H`<button type="button" class="btn primary" data-act="faceEnroll" style="margin-top:10px">${ic('camera')} سجّل وجهي</button>`}</div>`;
ACT.faceEnroll = async () => {
  const host = $('#facecard'); if (!host) return;
  try {
    const shots = await faceScanIn(host, async () => [['front', 3], ['right', 1], ['left', 1]]);
    if (!shots) return;
    await rpc('face_ref_set', { p_descriptors: shots });
    toast('تسجّلت بصمة وجهك ✅', 'ok');
  } catch (e) { if (!host.isConnected) return; toast(camMessage(e), 'bad'); }
  render();
};
ACT.faceDelete = async () => {
  if (!await confirmDlg('بعدها ما تنفتح الأجهزة الجديدة إلا بالرمز. تحذف بصمة الوجه؟', { danger: true, ok: 'احذفها' })) return;
  await rpc('face_ref_delete'); toast('انحذفت', 'ok'); render();
};

// ---------- الدخول بالوجه من جهاز غير معتمد ----------
const facePending = until => H`<h1>تم التحقق من وجهك ✅</h1>
  <p class="muted">حتى نحمي حسابك، هذا الجهاز يتفعّل بعد: <b>${fmtDT(until)}</b></p>
  <p class="muted small">بعد هالوقت افتح الموقع على هذا الجهاز وسجّل دخولك. وإذا عندك جهاز معتمد، تگدر تلغي الطلب من «حماية الحساب».</p>
  <button type="button" class="btn primary" data-act="reload" style="width:100%;margin-top:12px">تحقّق هسه</button>
  <button type="button" class="btn ghost" data-act="logout" style="width:100%;margin-top:10px">تسجيل الخروج</button>`;
ACT.faceRecover = async () => {
  const host = $('#devbox'); if (!host) return;
  let ch = null;
  const fail = m => { host.innerHTML = String(H`<h1>ما انفتح</h1><p class="muted">${m}</p><button type="button" class="btn primary" data-act="faceRecover" style="width:100%;margin-top:12px">جرّب مرة ثانية</button><button type="button" class="btn ghost" data-act="reload" style="width:100%;margin-top:10px">رجوع</button>`); };
  try {
    const shots = await faceScanIn(host, async () => {
      ch = await rpc('face_challenge');
      if (!ch.ok) throw mkErr('محاولات كثيرة. انتظر يوم وجرّب، أو استعمل رمز الأجهزة.', 'RATE', 0);
      return [['front', 3], [ch.gesture, 1]];
    });
    if (!shots) return;
    const r = await rpc('face_recover', { p_challenge: ch.id, p_front: shots[0], p_gesture: shots[1], p_key: devKey(true), p_name: devName() });
    if (!host.isConnected) return;
    if (r.ok) host.innerHTML = String(facePending(r.until));
    else fail(r.reason === 'FACE' ? 'ما تطابق الوجه. خلي الضوء قدامك وشيل النظارة إذا لابسها.'
      : r.reason === 'RATE' ? 'محاولات كثيرة. انتظر يوم وجرّب، أو استعمل رمز الأجهزة.' : 'انتهى وقت المحاولة. أعدها من جديد.');
  } catch (e) { if (host.isConnected) fail(camMessage(e)); }
};
