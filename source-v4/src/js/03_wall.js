// ======================================================================
//  خلفية التطبيق: سودة صافية أصلاً، مع خلفيات جاهزة أو صورة من الجهاز.
//  تعمل بكل الأشكال، وتُحفظ على هذا الجهاز فقط (لا تُرفع للخادم).
// ======================================================================
const WALLS = [['', 'الأصلية'], ['lights', 'أضواء'], ['night', 'نجوم'], ['sakura', 'ساكورا'], ['ocean', 'بحر'], ['sunset', 'غروب'], ['dots', 'نقاط مانجا'], ['speed', 'خطوط السرعة']];
const wallImg = () => { const v = store.get('mw_wall_img') || ''; return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) ? v : ''; };
const wallKey = () => { const k = store.get('mw_wall') || ''; return (k === 'custom' ? wallImg() : WALLS.some(w => w[0] === k)) ? k : ''; };
const wallDim = () => { const v = parseInt(store.get('mw_wall_dim'), 10); return v >= 0 && v <= 85 ? v : 60; };
function applyWall() {
  const root = document.documentElement; if (!root.style || !root.style.setProperty) return;
  const k = wallKey(), img = wallImg();
  if (img) root.style.setProperty('--wall-img', `url("${img}")`); else root.style.removeProperty('--wall-img');
  root.style.setProperty('--wall-dim', String(wallDim() / 100));
  if (k) root.dataset.wall = k; else delete root.dataset.wall;
}
const wallPanel = () => {
  const cur = wallKey(), img = wallImg();
  const sw = (k, v) => H`<button type="button" class="wsw" data-act="wallSet" data-k="${k}" aria-pressed="${cur === k ? 'true' : 'false'}"><i></i><span>${v}</span></button>`;
  return H`<div class="panel" id="wallbox" style="margin-top:14px;text-align:start"><h2>خلفية التطبيق</h2>
    <div class="walls">${WALLS.map(([k, v]) => sw(k, v))}${img ? sw('custom', 'صورتي') : ''}</div>
    <div class="row wrap-r" style="margin-top:12px"><label class="btn primary" for="wallf">اختيار صورة من جهازك</label><input type="file" id="wallf" accept="image/*" data-wall-file style="display:none">${img ? H`<button type="button" class="btn ghost" data-act="wallDel">حذف صورتي</button>` : ''}</div>
    ${cur === 'custom' ? H`<div class="field" style="margin:12px 0 0"><label for="walld">تعتيم الصورة</label><input type="range" id="walld" min="0" max="85" step="5" value="${wallDim()}" data-wall-dim></div>` : ''}
    <p class="hint">تظهر خلف الصفحات والمحادثات، وتُحفظ على هذا الجهاز فقط.</p></div>`;
};
const wallRedraw = () => { const box = document.getElementById('wallbox'); if (box) box.outerHTML = String(wallPanel()); };
// تصغير الصورة حتى تتسع لها ذاكرة المتصفح
async function wallFromFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    for (const [side, q] of [[1600, .82], [1280, .74], [960, .66], [720, .6]]) {
      const k = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', q);
      if (data.length > 900000) continue;
      try { localStorage.setItem('mw_wall_img', data); return; } catch { }
    }
    throw new Error('wall');
  } finally { URL.revokeObjectURL(url); }
}
ACT.wallSet = el => { store.set('mw_wall', el.dataset.k); applyWall(); wallRedraw(); };
ACT.wallDel = () => { store.del('mw_wall_img'); store.del('mw_wall'); applyWall(); wallRedraw(); };
document.addEventListener('change', e => {
  const el = e.target.closest && e.target.closest('[data-wall-file]'); if (!el || !el.files[0]) return; const file = el.files[0]; el.value = '';
  wallFromFile(file).then(() => { store.set('mw_wall', 'custom'); applyWall(); wallRedraw(); toast('تغيّرت الخلفية', 'ok'); }).catch(() => toast('تعذّر استعمال هذه الصورة. جرّب صورة أخرى.', 'bad'));
});
document.addEventListener('input', e => { const el = e.target.closest && e.target.closest('[data-wall-dim]'); if (!el) return; store.set('mw_wall_dim', el.value); applyWall(); });
applyWall();
