// ======================================================================
//  استيراد مانجا بالروابط (للمالك فقط): تلصق روابط صور الصفحات من سيرفر خارجي والموقع يعرضها مباشرة.
//  لا يُرفع شيء ولا تُستهلك مساحة التخزين. استعمل أعمالاً مرخّصة للنشر الحر أو تملك إذنها.
// ======================================================================
const IMP_CHUNK_PAGES = 1200; // صفحات في الطلب الواحد (يحمي من حجم الطلب والمهلة)
const arDigits = s => String(s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 1776));
// يقرأ نص الفصول. الصيغة:
//   # فصل 1 — عنوان اختياري     (سطر يبدأ بـ # يبدأ فصلاً)
//   https://site/p1.jpg           (كل رابط سطر = صفحة)
//   https://site/{nn}.jpg 1-30    (نمط: {n} أو {nn} أو {nnn} يُستبدل بالأرقام من 1 إلى 30)
function impParse(text) {
  const chapters = [], errors = []; let cur = null, last = 0;
  const lines = arDigits(text || '').split(/\r?\n/).map(l => l.trim());
  const start = (num, title) => { cur = { number: num, title: title || ('الفصل ' + numStr(num)), pages: [] }; chapters.push(cur); last = num; };
  lines.forEach((l, i) => {
    if (!l) return;
    if (l[0] === '#') {
      const m = l.match(/^#\s*(?:(?:الفصل|فصل|chapter|ch)\s*\.?\s*)?(\d+(?:\.\d+)?)?\s*(?:[-—–:،]\s*(.*))?$/i);
      if (!m) { errors.push(`السطر ${i + 1}: عنوان فصل غير مفهوم.`); return; }
      start(m[1] != null ? +m[1] : Math.floor(last) + 1, (m[2] || '').trim().slice(0, 120)); return;
    }
    if (!/^https?:\/\//i.test(l)) { errors.push(`السطر ${i + 1}: ليس رابطاً ولا عنوان فصل (يبدأ العنوان بـ #).`); return; }
    const t = l.split(/\s+/); if (!cur) start(1);
    if (t.length === 1) { cur.pages.push(t[0]); return; }
    const r = t[1].match(/^(\d+)\s*(?:-|\.\.|–)\s*(\d+)$/);
    if (t.length === 2 && r && /\{n{1,4}\}/.test(t[0])) {
      const a = +r[1], b = +r[2]; if (b < a || b - a > 999) { errors.push(`السطر ${i + 1}: مدى الأرقام غير صالح.`); return; }
      for (let k = a; k <= b; k++) cur.pages.push(t[0].replace(/\{(n{1,4})\}/g, (_, nn) => String(k).padStart(nn.length, '0')));
    } else errors.push(`السطر ${i + 1}: رابط واحد في السطر (أو رابط فيه {n} ثم مدى مثل 1-30).`);
  });
  const seen = new Set(); let pages = 0;
  for (const c of chapters) {
    if (!(c.number >= 0 && c.number <= 99999)) errors.push(`رقم فصل غير صالح: ${c.number}`);
    if (seen.has(c.number)) errors.push(`الفصل ${numStr(c.number)} مكرر في القائمة.`); seen.add(c.number);
    if (!c.pages.length) errors.push(`الفصل ${numStr(c.number)}: بلا صفحات.`);
    c.pages.forEach((u, k) => { if (!/^https:\/\//i.test(u)) errors.push(`الفصل ${numStr(c.number)} صفحة ${k + 1}: يجب أن يبدأ الرابط بـ https:// (http غير مقبول).`); else if (u.length > 600) errors.push(`الفصل ${numStr(c.number)} صفحة ${k + 1}: الرابط طويل جداً.`); });
    pages += c.pages.length;
  }
  if (!chapters.length && !errors.length) errors.push('ألصق روابط الصفحات أولاً.');
  return { chapters, errors: errors.slice(0, 8), pages, more: Math.max(0, errors.length - 8) };
}
async function tabImport() {
  const genres = (site && site.genres) || [];
  return H`<div class="imp"><div class="alert info" style="margin-bottom:14px"><b>إضافة مانجا بالروابط</b><div class="small" style="margin-top:6px">تلصق هنا روابط صور الصفحات من أي سيرفر، والموقع يعرضها للقرّاء مباشرة من ذلك السيرفر، فلا تُرفع ولا تأخذ من مساحتك المجانية. تُنشر فوراً باسمك (أو باسم «فريق المالك»).
      <br>استعمل فقط أعمالاً <b>مرخّصة للنشر الحر</b> أو تملك إذنها، واكتب المصدر والترخيص في خانة «المصدر». لا تضف أعمالاً محمية بحقوق النشر بدون إذن صاحبها.
      <br>مثال قانوني ملوّن وله ترجمة عربية: <a href="https://www.peppercarrot.com/ar/" target="_blank" rel="noopener noreferrer"><u>Pepper&amp;Carrot</u></a> (David Revoy، ترخيص CC BY 4.0: يجب ذكر الاسم والترخيص).<div style="margin-top:8px"><button type="button" class="btn sm" data-act="impExample">املأ مثالاً جاهزاً (Pepper&amp;Carrot — الحلقة 7)</button> <span class="faint tiny">يملأ الخانات؛ اضغط «فحص الروابط» ثم «إضافة».</span></div></div></div>
    <form class="panel" data-form="impSubmit" autocomplete="off"><h2>مانجا جديدة أو فصول جديدة</h2>
      <div class="field"><label for="imp_mode">ماذا تريد؟</label><select id="imp_mode" name="mode" data-imp="mode"><option value="new">مانجا جديدة</option><option value="add">فصول جديدة لمانجا أضفتها سابقاً</option></select></div>
      <div id="imp-add" hidden><div class="field"><label for="imp_ref">رابط صفحة المانجا (أو معرّفها)</label><input id="imp_ref" name="manga_ref" class="mono" dir="ltr" placeholder="https://…/#/manga/xxxxxxxx-xxxx-…"><div class="hint">افتح المانجا في الموقع وانسخ الرابط من المتصفح. الفصول الموجودة مسبقاً تُتجاوز ولا تتكرر.</div></div></div>
      <div id="imp-new">
        <div class="field"><label for="imp_title">اسم المانجا</label><input id="imp_title" name="title" maxlength="120"></div>
        <div class="field"><label for="imp_desc">الوصف</label><textarea id="imp_desc" name="description" rows="3" maxlength="3000"></textarea></div>
        <div class="opt-grid"><div class="field"><label for="imp_author">المؤلف</label><input id="imp_author" name="author" maxlength="80"></div><div class="field"><label for="imp_artist">الرسام</label><input id="imp_artist" name="artist" maxlength="80"></div>
          <div class="field"><label for="imp_ws">الحالة</label><select id="imp_ws" name="work_status">${Object.entries(WORK).map(([k, v]) => H`<option value="${k}">${v}</option>`)}</select></div>
          <div class="field"><label for="imp_lang">اللغة</label><select id="imp_lang" name="language">${Object.entries(LANGS).map(([k, v]) => H`<option value="${k}" ${k === 'ar' ? 'selected' : ''}>${v}</option>`)}</select></div></div>
        <div class="field"><label>التصنيفات (واحد على الأقل)</label><div class="row wrap-r" style="gap:8px">${genres.map(g => H`<label class="chip"><input type="checkbox" data-g="${g}" style="margin-inline-end:4px">${g}</label>`)}</div></div>
        <div class="field"><label for="imp_cover">رابط صورة الغلاف (اختياري)</label><input id="imp_cover" name="cover_url" class="mono" dir="ltr" placeholder="https://…/cover.jpg"></div>
        <div class="field"><label for="imp_src">المصدر (يظهر للقرّاء)</label><input id="imp_src" name="source" maxlength="200" placeholder="مثال: Pepper&Carrot — David Revoy — peppercarrot.com"><div class="hint">مهم قانونياً: اذكر صاحب العمل وموقعه الأصلي.</div></div>
        ${rightsFields('imp', {}, { source: false })}
        <div class="opt-grid"><div class="field"><label for="imp_credit">تُنشر باسم</label><select id="imp_credit" name="credit" data-imp="credit"><option value="owner">اسمي أنا (المالك) — للأعمال الأفضل</option><option value="team">${(site && site.owner_team_name) || 'فريق المالك'} — للأعمال المتوسطة</option><option value="custom">اسم آخر…</option></select></div>
          <div class="field" id="imp-team" hidden><label for="imp_team">اسم الفريق</label><input id="imp_team" name="team" maxlength="60"></div></div>
        <div class="field"><label for="imp_age">الفئة العمرية</label><select id="imp_age" name="age_rating"><option value="0">للجميع (نظيف تماماً)</option><option value="1">من 16 فما فوق</option><option value="2">من 18 فما فوق</option></select><div class="hint">القارئ الأصغر لا يرى العمل. ممنوع المحتوى الجنسي الصريح.</div></div>
      </div>
      <div class="field"><label for="imp_ch">الفصول وروابط الصفحات</label><textarea id="imp_ch" name="chapters" rows="12" class="mono" dir="ltr" data-imp="chapters" placeholder="# 1 - Episode 1&#10;https://example.com/ep1/01.jpg&#10;https://example.com/ep1/02.jpg&#10;&#10;# 2&#10;https://example.com/ep2/{nn}.jpg 1-24"></textarea>
        <div class="hint">كل سطر يبدأ بـ <b>#</b> يبدأ فصلاً جديداً (رقمه وعنوانه اختياريان). تحته رابط كل صفحة في سطر، بالترتيب. أو رابط فيه <b dir="ltr">{nn}</b> ثم مدى الأرقام مثل <b dir="ltr">1-24</b>، فيُنشئ الروابط كلها بنفسه. الروابط يجب أن تبدأ بـ https://</div></div>
      <div id="imp-sum" class="alert info small" hidden></div>
      <div class="row wrap-r" style="gap:8px;margin-top:6px"><button type="button" class="btn" data-act="impCheck">فحص الروابط</button><button class="btn primary" type="submit">إضافة إلى الموقع</button></div>
      <div id="imp-test" class="lnk-test" aria-live="polite"></div>
    </form></div>`;
}
document.addEventListener('change', e => {
  const el = e.target.closest && e.target.closest('[data-imp]'); if (!el) return;
  if (el.dataset.imp === 'mode') { const add = el.value === 'add'; const a = $('#imp-add'), n = $('#imp-new'); if (a) a.hidden = !add; if (n) n.hidden = add; }
  if (el.dataset.imp === 'credit') { const t = $('#imp-team'); if (t) t.hidden = el.value !== 'custom'; }
});
let impTm = 0;
document.addEventListener('input', e => {
  const el = e.target.closest && e.target.closest('[data-imp="chapters"]'); if (!el) return;
  clearTimeout(impTm); impTm = setTimeout(() => {
    const box = $('#imp-sum'); if (!box) return; const r = impParse(el.value);
    if (!el.value.trim()) { box.hidden = true; return; }
    box.hidden = false; box.className = 'alert small ' + (r.errors.length ? 'warn' : 'info');
    box.innerHTML = String(r.errors.length ? H`<b>يوجد ما يحتاج تصحيحاً:</b><br>${r.errors.map(x => H`${x}<br>`)}${r.more ? '… و ' + r.more + ' أخرى' : ''}` : H`جاهز: <b>${r.chapters.length}</b> فصل، <b>${r.pages}</b> صفحة.`);
  }, 250);
});
function impLoad(u, ms = 15000) {
  return new Promise(res => { const im = new Image(); let done = false; const end = ok => { if (done) return; done = true; clearTimeout(tm); res(ok ? im : null); }; const tm = setTimeout(() => end(false), ms); im.referrerPolicy = 'no-referrer'; im.onload = () => end(true); im.onerror = () => end(false); im.src = u; });
}
ACT.impExample = el => {
  const f = el.closest('.imp').querySelector('form'), set = (n, val) => { const x = f.querySelector('[name=' + n + ']'); if (x) x.value = val; };
  const m = f.querySelector('[name=mode]'); if (m) { m.value = 'new'; m.dispatchEvent(new Event('change', { bubbles: true })); }
  set('title', 'Pepper&Carrot — الحلقة 7: الأُمنية'); set('description', 'حلقة من الويب كوميك الحر «Pepper&Carrot» للفنان David Revoy: الساحرة الصغيرة بيبر وقطها جزرة في مغامرة طريفة. ملوّنة وبترجمة عربية.');
  set('author', 'David Revoy'); set('artist', 'David Revoy'); set('language', 'ar'); set('work_status', 'completed');
  set('cover_url', 'https://www.peppercarrot.com/0_sources/ep07_The-Wish/low-res/ar_Pepper-and-Carrot_by-David-Revoy_E07P00.jpg');
  set('source', 'Pepper&Carrot — David Revoy — peppercarrot.com'); set('license', 'CC BY 4.0'); set('rights', 'open'); const rs = f.querySelector('[name=rights]'); if (rs) rs.dispatchEvent(new Event('change', { bubbles: true }));
  f.querySelectorAll('input[data-g]').forEach(c => { c.checked = /فانتازيا|كوميدي/.test(c.dataset.g || c.value || ''); });
  const ch = f.querySelector('[name=chapters]'); ch.value = '# 7 - الأُمنية\nhttps://www.peppercarrot.com/0_sources/ep07_The-Wish/low-res/ar_Pepper-and-Carrot_by-David-Revoy_E07P{nn}.jpg 1-6'; ch.dispatchEvent(new Event('input', { bubbles: true }));
  toast('تم ملء المثال. اضغط «فحص الروابط» للتأكد ثم «إضافة إلى الموقع».', 'ok');
};
ACT.impCheck = async el => {
  const f = el.closest('form'), v = formVals(f), r = impParse(v.chapters), box = $('#imp-test');
  if (r.errors.length) { toast(r.errors[0], 'bad'); return; }
  const list = []; if (v.cover_url) list.push(['الغلاف', v.cover_url]);
  r.chapters.slice(0, 5).forEach(c => { list.push(['فصل ' + numStr(c.number) + ' ص1', c.pages[0]]); if (c.pages.length > 1) list.push(['فصل ' + numStr(c.number) + ' آخر ص', c.pages[c.pages.length - 1]]); });
  box.innerHTML = String(spinner());
  const res = await Promise.all(list.map(async ([t, u]) => [t, u, await impLoad(u)]));
  const ok = res.filter(x => x[2]).length;
  box.innerHTML = String(H`${res.map(([t, u, im]) => H`<div class="center" style="width:70px"><img class="${im ? '' : 'bad'}" src="${im ? u : ''}" alt="${t}" referrerpolicy="no-referrer"><div class="tiny ${im ? 'faint' : ''}" style="${im ? '' : 'color:var(--bad)'}">${t}</div></div>`)}`);
  toast(ok === res.length ? `سليمة: تحمّلت ${ok} من ${res.length} روابط تجريبية ✅` : `فشل ${res.length - ok} من ${res.length}. تأكد من الروابط (قد يمنع السيرفر العرض من مواقع أخرى).`, ok === res.length ? 'ok' : 'bad');
};
FORM.impSubmit = async (f, v) => {
  const r = impParse(v.chapters); if (r.errors.length) throw mkErr(r.errors[0], 'BAD_INPUT');
  const add = v.mode === 'add'; let mid = null;
  if (add) { const m = String(v.manga_ref || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i); if (!m) throw mkErr('الصق رابط صفحة المانجا (أو معرّفها).', 'BAD_INPUT'); mid = m[0].toLowerCase(); }
  const base = {};
  if (!add) {
    const genres = $$('input[data-g]:checked', f).map(x => x.dataset.g);
    if ((v.title || '').trim().length < 2) throw mkErr('اكتب اسم المانجا.', 'BAD_INPUT');
    if ((v.description || '').trim().length < 10) throw mkErr('اكتب وصفاً للمانجا (10 أحرف على الأقل).', 'BAD_INPUT');
    if (!genres.length) throw mkErr('اختر تصنيفاً واحداً على الأقل.', 'BAD_INPUT');
    const bad = rightsProblem(v); if (bad) throw mkErr(bad, 'BAD_INPUT');
    if (v.rights === 'waiting') throw mkErr('لا يمكن إضافة عمل قبل أن يصلك الإذن.', 'BAD_INPUT');
    Object.assign(base, { rights: v.rights, license: v.license || '', rights_note: v.rights_note || '' });
    Object.assign(base, { title: v.title, description: v.description, author: v.author, artist: v.artist, genres, work_status: v.work_status, language: v.language, cover_url: v.cover_url || null, source: v.source || '', credit: v.credit, team: v.team || '', age_rating: +v.age_rating || 0 });
  }
  const credit = add ? '' : ({ owner: 'باسمك أنت', team: 'باسم «' + ((site && site.owner_team_name) || 'فريق المالك') + '»', custom: 'باسم «' + (v.team || '') + '»' })[v.credit];
  if (!await confirmDlg(`سيُضاف ${r.chapters.length} فصل (${r.pages} صفحة) ${add ? 'إلى المانجا المحددة' : 'كمانجا جديدة ' + credit} وتظهر للقرّاء فوراً. متابعة؟`, { ok: 'إضافة', title: 'تأكيد الإضافة' })) throw mkErr('أُلغي.', 'ABORT');
  // تقسيم الفصول إلى طلبات متتالية؛ الأولى تنشئ المانجا والباقي يضيف إليها
  const chunks = []; let cur = [], n = 0;
  for (const c of r.chapters) { if (cur.length && n + c.pages.length > IMP_CHUNK_PAGES) { chunks.push(cur); cur = []; n = 0; } cur.push(c); n += c.pages.length; }
  if (cur.length) chunks.push(cur);
  let added = 0, pagesAdded = 0, skipped = 0;
  const btn = $('button[type=submit]', f);
  for (let i = 0; i < chunks.length; i++) {
    if (btn) btn.textContent = `جارٍ الإضافة… (${i + 1} من ${chunks.length})`;
    const p = mid ? { manga_id: mid, chapters: chunks[i] } : { ...base, chapters: chunks[i] };
    try {
      const x = await rpc(p.manga_id ? 'owner_import_manga' : 'owner_import_licensed', { p });
      mid = x.manga_id; added += x.chapters_added; pagesAdded += x.pages_added; skipped += (x.skipped || []).length;
    } catch (e) {
      if (e && e.code === 'NOTHING_ADDED' && i > 0 || (add && e && e.code === 'NOTHING_ADDED')) { skipped += chunks[i].length; continue; }
      if (btn) btn.textContent = 'إضافة إلى الموقع';
      throw mkErr((e.message || 'فشلت الإضافة') + (mid && i > 0 ? ` (أُضيف ${added} فصل قبل الخطأ. أعد المحاولة من «فصول جديدة لمانجا أضفتها سابقاً» بنفس القائمة: الموجود يُتجاوز.)` : ''), e.code, e.status);
    }
  }
  if (btn) btn.textContent = 'إضافة إلى الموقع';
  site = await rpcAnon('site_info').catch(() => site);
  toast(`تمت الإضافة: ${added} فصل، ${pagesAdded} صفحة${skipped ? ' (تُجوّز ' + skipped + ' موجود مسبقاً)' : ''}`, 'ok');
  go('#/manga/' + mid);
};
