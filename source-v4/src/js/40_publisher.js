// ======================================================================
//  لوحة الناشر: أعمالي، محرر المانجا، محرر الفصل (رفع وترتيب الصفحات)، الإرسال للمراجعة
// ======================================================================
const PUB = { role: ['publisher', 'owner'], auth: true };
const TRUST_HELP = {
  white: 'ناشر جديد: تُراجع كل أعمالك وفصولك قبل النشر.',
  purple: 'ناشر نشط: قدّمت عدة فصول مقبولة. ما زالت الفصول تُراجع قبل النشر.',
  green: 'ناشر موثوق: سجلّك ممتاز. قد تُنشر فصولك الجديدة مباشرة إن فعّلت الإدارة ذلك.',
  red: 'تحت المراقبة: كثرت المخالفات المؤكدة. تُراجع كل أعمالك بدقة، ويمكنك التواصل مع الإدارة.'
};
const lastEvent = (hist, ...evs) => (hist || []).find(h => evs.includes(h.event));

route('/dash', async ctx => {
  ctx.title('لوحة الناشر');
  const d = await load(ctx, 'pub_dashboard'); const s = d.stats; aiResume();
  const att = d.mangas.filter(m => ['changes_requested'].includes(m.status) || (m.status === 'archived' && m.archive_kind === 'rejected') || m.pending_reason_chapters > 0);
  const tr = d.trust || 'white', rv = d.review || {};
  ctx.show(H`<div class="page"><div class="wrap">
    <div class="dash-top"><div><h1>لوحة الناشر</h1><div class="muted small">${me.team || me.name} · <a href="#/publisher/${me.username}"><u>صفحتي العامة</u></a></div></div><a class="btn primary" href="#/dash/manga/new">${ic('plus')} مانجا جديدة</a></div>
    ${att.length ? H`<div class="alert warn" style="margin-top:14px"><b>أعمال تحتاج انتباهك</b><div class="small" style="margin-top:6px">${att.map(m => H`<div>· <a href="#/dash/manga/${m.id}"><u>${m.title}</u></a> — ${m.status === 'changes_requested' ? 'طلب المراجعون تعديلاً' : m.status === 'archived' ? 'رُفضت' : m.pending_reason_chapters + ' فصل يحتاج تعديلاً'}${m.last_reason ? ': ' + m.last_reason : ''}</div>`)}</div></div>` : ''}
    <div class="stats"><div class="stat"><b>${fmtN(s.views)}</b><span>مشاهدة</span></div><div class="stat"><b>${s.chapters_published}</b><span>فصل منشور</span></div><div class="stat"><b>${s.chapters_pending}</b><span>قيد المراجعة</span></div><div class="stat"><b>${+s.rating > 0 ? numStr(+s.rating) : '—'}</b><span>متوسط التقييم</span></div><div class="stat"><b>${s.followers}</b><span>متابع</span></div></div>
    <div class="panel" style="margin-bottom:16px"><div class="row wrap-r" style="gap:10px"><b>مستوى الثقة</b>${trustChip(tr)}<span class="muted small">${TRUST_HELP[tr] || ''}</span></div>
      <div class="muted small" style="margin-top:8px">المقبول: ${rv.approved || 0} · المرفوض: ${rv.rejected || 0} · المخالفات المؤكدة: ${rv.confirmed_reports || 0}${rv.acceptance != null ? ' · نسبة القبول: ' + Math.round(rv.acceptance * 100) + '%' : ''}. هذا المستوى يراه أنت والإدارة فقط؛ الزوار يرون شارة التوثيق فقط للناشر الموثوق.</div></div>
    <div class="sechead" style="margin-top:8px"><h2>أعمالي</h2></div>
    ${d.mangas.length ? H`<div class="wk">${d.mangas.map(m => H`<div class="wcard"><a href="#/dash/manga/${m.id}">${cover(m, { lazy: true })}</a><div class="grow"><h3><a href="#/dash/manga/${m.id}">${m.title}</a></h3>
        <div class="meta">${stChip(m.status)}${m.archive_kind ? H`<span class="chip">${m.archive_kind === 'rejected' ? 'مرفوضة' : 'محذوفة'}</span>` : ''}</div>
        <div class="muted small">${Object.entries(m.counts || {}).map(([k, v]) => v + ' ' + (STATUS_AR[k] || k)).join(' · ') || 'لا فصول بعد'}</div>
        ${m.last_reason && m.status !== 'approved' ? H`<div class="small" style="margin-top:4px;color:var(--warn)">ملاحظة المراجعة: ${m.last_reason}</div>` : ''}
        <div class="row" style="margin-top:8px"><a class="btn sm" href="#/dash/manga/${m.id}">إدارة</a>${m.status === 'approved' ? H`<a class="btn sm ghost" href="#/manga/${m.id}">الصفحة العامة</a>` : ''}</div></div></div>`)}</div>`
      : empty('لم تضف أي مانجا بعد', 'ابدأ بمانجا جديدة: أضف بياناتها وغلافها، ثم ارفع فصلها الأول وأرسل العمل للمراجعة.', H`<a class="btn primary" href="#/dash/manga/new">إضافة أول مانجا</a>`)}
  </div></div>`);
}, PUB);

// ---------- المصدر والترخيص (5.0) ----------
const RIGHTS_AR = { own: 'عملي الخاص', permission: 'بإذن صاحب الحق', open: 'رخصة تسمح بإعادة النشر', waiting: 'بانتظار الإذن', unset: 'لم تُحدَّد' };
const RIGHTS_PUBLIC = { own: 'عمل أصلي للناشر', permission: 'منشور بإذن صاحب الحق', open: 'رخصة مفتوحة' };
// الترخيص اختياري: المنع الوحيد عندما يختار الناشر «ما عندي إذن بعد»
const rightsOk = r => r !== 'waiting';
const rightsDeclared = r => r === 'own' || r === 'permission' || r === 'open';
function rightsFields(id, v = {}, { source = true } = {}) {
  const r = v.rights || 'unset';
  const opt = (k, t) => H`<option value="${k}" ${r === k ? 'selected' : ''}>${t}</option>`;
  return H`<div data-rights>
    <div class="field"><label for="${id}-rg">حالة الترخيص (اختياري)</label><select id="${id}-rg" name="rights">
      ${opt('unset', 'لا أحدد الآن')}${opt('own', 'عملي الخاص (أنا صاحبه)')}${opt('permission', 'عندي إذن من صاحب الحق')}${opt('open', 'رخصة مفتوحة (Creative Commons أو ملك عام)')}${opt('waiting', 'ما عندي إذن بعد')}</select></div>
    <div class="alert info small" data-rf="waiting" ${r === 'waiting' ? '' : 'hidden'} style="margin-bottom:12px">يُحفظ العمل عندك كمسودة، لكن لا تُرفع صفحاته ولا يُنشر حتى يصلك الإذن.</div>
    <div class="field" data-rf="open" ${r === 'open' ? '' : 'hidden'}><label for="${id}-lc">اسم الرخصة (اختياري)</label><input id="${id}-lc" name="license" maxlength="80" value="${v.license || ''}" placeholder="مثال: CC BY 4.0 أو ملك عام"><div class="hint">الرخص التي فيها NC تمنع البيع، فلا يصير العمل Pro.</div></div>
    <div class="field" data-rf="permission" ${r === 'permission' ? '' : 'hidden'}><label for="${id}-nt">ممن أخذت الإذن وكيف (اختياري)</label><input id="${id}-nt" name="rights_note" maxlength="300" value="${v.note || ''}" placeholder="مثال: الرسام نفسه، برسالة تليجرام"><div class="hint">تبقى خاصة بك ولا يراها القرّاء.</div></div>
    ${source ? H`<div class="field"><label for="${id}-sr">المصدر (اختياري، يظهر للقرّاء)</label><input id="${id}-sr" name="source" maxlength="200" value="${v.source || ''}" placeholder="رابط أو اسم الموقع الأصلي"></div>` : ''}
    <p class="hint" style="margin:-4px 0 12px">بنشرك العمل تؤكد أنك صاحبه أو لديك إذن من صاحبه.</p>
  </div>`;
}
document.addEventListener('change', e => { const s = e.target; const box = s && s.name === 'rights' && s.closest('[data-rights]'); if (box) $$('[data-rf]', box).forEach(f => { f.hidden = f.dataset.rf !== s.value; }); });
const saveRights = (id, v) => rpc('manga_set_rights', { p_manga: id, p_rights: v.rights || 'unset', p_license: v.license || '', p_source: v.source || '', p_note: v.rights_note || '' });

// ---------- محرر المانجا ----------
let ME = null; // حالة محرر المانجا
route('/dash/manga/new', ctx => mangaEditor(ctx, null), PUB);
route('/dash/manga/:id', ctx => mangaEditor(ctx, ctx.params.id), PUB);
async function mangaEditor(ctx, id) {
  if (id && !UUID_RE.test(id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  let d = null, rg = null;
  if (id) { [d, rg] = await Promise.all([rpc('pub_manga_detail', { p_id: id }), rpc('manga_rights', { p_manga: id }).catch(() => null)]); if (!d) return ctx.show(H`<div class="page"><div class="wrap">${empty('المانجا غير موجودة', '', H`<a class="btn primary" href="#/dash">رجوع</a>`)}</div></div>`); }
  const m = d ? d.manga : { title: '', description: '', genres: [], alt_titles: [], work_status: 'ongoing', language: 'ar', extra: {}, status: 'draft' };
  ctx.title(id ? m.title : 'مانجا جديدة');
  const st = m.status, canEdit = !id || ['draft', 'changes_requested', 'approved'].includes(st) || (st === 'archived' && m.archive_kind === 'rejected');
  ME = { id, pendingCover: null, dirty: false, m, rights: rg };
  leaveGuard = () => ME && ME.dirty;
  const ex = m.extra || {}; const hist = d ? d.history : []; const chs = d ? [...d.chapters].sort((a, b) => a.number - b.number) : [];
  const mreason = lastEvent(hist.filter(h => h.type === 'manga'), 'changes_requested', 'rejected');
  const ready = { cover: !!m.cover, desc: (m.description || '').trim().length >= 20, genre: (m.genres || []).length > 0, chapter: chs.some(c => c.pages > 0 && ['draft', 'pending', 'published', 'changes_requested', 'rejected'].includes(c.status)), rights: rightsOk(rg && rg.rights) };
  const canSubmit = id && ['draft', 'changes_requested'].includes(st) || (id && st === 'archived' && m.archive_kind === 'rejected');
  const chk = (ok, t) => H`<div class="row small" style="gap:8px;color:${ok ? 'var(--ok)' : 'var(--muted)'}">${ic(ok ? 'check' : 'x')}<span>${t}</span></div>`;
  ctx.show(H`<div class="page"><div class="wrap">
    <a class="muted small" href="#/dash">← لوحة الناشر</a>
    <div class="dash-top" style="margin-top:6px"><h1>${id ? m.title : 'مانجا جديدة'}</h1>${id ? stChip(st) : ''}</div>
    ${st === 'pending' ? H`<div class="alert info">هذه المانجا قيد المراجعة. لا يمكن تعديلها حتى يصدر القرار، وسيصلك إشعار.${d && d.ai_busy ? ' يجري الآن فحص آلي سريع، وقد تُنشر مباشرة إن اجتازته.' : ''}</div>` : ''}
    ${st === 'changes_requested' ? H`<div class="alert info"><b>طلب المراجعون تعديلاً:</b> ${mreason ? mreason.reason : ''}<div class="small muted">عدّل ما طُلب ثم أعد الإرسال.</div></div>` : ''}
    ${st === 'archived' && m.archive_kind === 'rejected' ? H`<div class="alert bad"><b>رُفضت هذه المانجا:</b> ${m.archive_reason || (mreason && mreason.reason) || ''}<div class="small muted">وُضعت في الأرشيف وهي مخفية عن الزوار. يمكنك تعديلها وإعادة إرسالها للمراجعة.</div></div>` : ''}
    ${st === 'archived' && m.archive_kind !== 'rejected' ? H`<div class="alert bad"><b>هذه المانجا في الأرشيف:</b> ${m.archive_reason || ''}</div>` : ''}
    ${st === 'approved' ? H`<div class="alert ok">منشورة ومرئية للزوار. <a href="#/manga/${m.id}"><u>عرض الصفحة العامة</u></a></div>` : ''}
    <div class="split" style="margin-top:14px"><div>
    <form class="panel" data-form="saveManga" id="mform"><h2>بيانات المانجا</h2><fieldset ${canEdit ? '' : 'disabled'} style="border:0;display:contents">
      <div class="cover-up" style="margin-bottom:16px"><div id="cvprev">${cover(m.cover ? m : { title: m.title || 'غلاف', cover: null }, { lazy: false })}</div><div><label class="btn sm" for="cvf">${ic('image')} ${m.cover ? 'تغيير الغلاف' : 'اختر الغلاف'}</label><input type="file" id="cvf" accept="image/*" style="display:none" data-file="cover"><div class="hint">صورة عمودية بنسبة 2:3. تُقصّ وتُضغط تلقائياً.</div></div></div>
      <div class="field"><label for="mt1">اسم المانجا</label><input id="mt1" name="title" value="${m.title}" required maxlength="120"></div>
      <div class="field"><label for="mt2">أسماء بديلة (اسم في كل سطر)</label><textarea id="mt2" name="alts" style="min-height:70px">${(m.alt_titles || []).join('\n')}</textarea></div>
      <div class="field"><label for="mt3">الوصف</label><textarea id="mt3" name="description" maxlength="3000" style="min-height:140px">${m.description || ''}</textarea><div class="hint">20 حرفاً على الأقل. اكتب نبذة جذابة بلا حرق للأحداث.</div></div>
      <div class="row wrap-r" style="gap:12px"><div class="field grow" style="min-width:150px"><label for="ma">المؤلف</label><input id="ma" name="author" value="${m.author || ''}" maxlength="80"></div><div class="field grow" style="min-width:150px"><label for="mi">الرسام</label><input id="mi" name="artist" value="${m.artist || ''}" maxlength="80"></div></div>
      <div class="field"><div class="lbl">التصنيفات (حتى 6)</div><div class="genre-pick" id="gpick">${((site && site.genres) || []).map(g => H`<label class="chip ${(m.genres || []).includes(g) ? 'on' : ''}" style="cursor:pointer"><input type="checkbox" name="genre" value="${g}" ${(m.genres || []).includes(g) ? 'checked' : ''} style="display:none">${g}</label>`)}</div></div>
      <div class="row wrap-r" style="gap:12px"><div class="field grow" style="min-width:150px"><label for="mw">حالة العمل</label><select id="mw" name="work_status">${Object.entries(WORK).map(([k, v]) => H`<option value="${k}" ${m.work_status === k ? 'selected' : ''}>${v}</option>`)}</select></div>
        <div class="field grow" style="min-width:150px"><label for="ml">لغة الفصول</label><select id="ml" name="language">${Object.entries(LANGS).map(([k, v]) => H`<option value="${k}" ${m.language === k ? 'selected' : ''}>${v}</option>`)}</select></div></div>
      <div class="field"><label for="mtm">اسم الفريق (اختياري)</label><input id="mtm" name="team" value="${m.team || me.team || ''}" maxlength="60"></div>
      <div class="field"><label for="mage">الفئة العمرية للعمل</label><select id="mage" name="age_rating">${[[0, 'للجميع (نظيف تماماً)'], [1, 'من 16 فما فوق (مشاهد عادية بلا صراحة)'], [2, 'من 18 فما فوق (عنف أو ألفاظ قوية أو مواضيع ناضجة)']].map(([k, v]) => H`<option value="${k}" ${+(m.age || 0) === k ? 'selected' : ''} ${(st === 'approved' && me.role !== 'owner' && k < +(m.age || 0)) ? 'disabled' : ''}>${v}</option>`)}</select><div class="hint">اختر بصدق. القارئ الأصغر لا يرى العمل ولا صفحاته. ${st === 'approved' && me.role !== 'owner' ? 'بعد النشر يمكنك رفع الفئة فقط.' : 'بعد النشر يمكن رفع الفئة فقط. تخفيضها من صلاحية الإدارة.'} ممنوع المحتوى الجنسي الصريح في الموقع.</div></div>
      ${rightsFields('mr', rg || { source: ex.source })}
      <details style="margin-bottom:14px"><summary class="muted small" style="cursor:pointer">معلومات إضافية</summary><div style="margin-top:10px">
        <div class="field"><label for="x1">الاسم الأصلي</label><input id="x1" name="original_title" value="${ex.original_title || ''}" maxlength="200"></div>
        <div class="field"><label for="x2">سنة الإصدار</label><input id="x2" name="year" value="${ex.year || ''}" maxlength="10"></div>
        <div class="field"><label for="x4">ملاحظات</label><textarea id="x4" name="notes" maxlength="200" style="min-height:70px">${ex.notes || ''}</textarea></div></div></details>
      ${canEdit ? H`<button class="btn primary" type="submit">${id ? 'حفظ التغييرات' : 'إنشاء المانجا (مسودة)'}</button>` : ''}
    </fieldset></form>
    </div><div>
      ${id ? H`<div class="panel"><h2>الإرسال للمراجعة</h2>
        <div class="col" style="gap:6px;margin-bottom:12px">${chk(ready.cover, 'صورة الغلاف')}${chk(ready.desc, 'وصف (20 حرفاً على الأقل)')}${chk(ready.genre, 'تصنيف واحد على الأقل')}${chk(ready.chapter, 'فصل واحد على الأقل بصفحات مرفوعة')}${ready.rights ? '' : chk(false, 'إذن النشر (الحالة الآن: ما عندي إذن بعد)')}</div>
        ${canSubmit ? H`<button class="btn primary" data-act="submitManga" ${Object.values(ready).every(Boolean) ? '' : 'disabled'} style="width:100%">إرسال المانجا وفصولها للمراجعة</button><p class="hint" style="margin-top:8px">تُرسل معها كل الفصول الجاهزة. بعد الإرسال لا يمكن التعديل حتى صدور القرار.</p>` : H`<p class="muted small">${st === 'approved' ? 'المانجا منشورة. أضف فصولاً جديدة وأرسلها للمراجعة.' : st === 'pending' ? 'بانتظار قرار المراجعين.' : ''}</p>`}</div>` : H`<div class="panel"><p class="muted">احفظ بيانات المانجا أولاً، ثم تُفتح لك إضافة الفصول والإرسال للمراجعة.</p></div>`}
      ${id && hist.length ? H`<div class="panel"><h2>سجل القرارات</h2><div class="hist">${hist.slice(0, 12).map(h => H`<div class="h ${h.event}"><b>${EV_AR[h.event] || h.event}</b> · ${h.title}<div class="faint tiny">${fmtDT(h.at)}${h.by ? ' · ' + (h.by === 'reviewer' ? 'المراجعة' : h.by === 'publisher' ? 'أنت' : h.by) : ''}</div>${h.reason ? H`<div class="small">السبب: ${h.reason}</div>` : ''}</div>`)}</div></div>` : ''}
    </div></div>
    ${id ? H`<div class="sechead"><h2>الفصول <span class="muted small">(${chs.length})</span></h2>${['pending'].includes(st) || (st === 'archived' && m.archive_kind !== 'rejected') ? '' : H`<div class="row wrap-r" style="gap:8px"><a class="btn sm" href="#/dash/manga/${m.id}/pdf">${ic('upload')} ملف PDF كامل</a><a class="btn primary sm" href="#/dash/chapter/new?manga=${m.id}">${ic('plus')} فصل جديد</a></div>`}</div>
      ${chs.length ? H`<div class="ch-list">${chs.map(c => H`<a href="#/dash/chapter/${c.id}"><span class="num">${numStr(c.number)}</span><span class="grow"><b>${c.title}</b>${c.reason && ['changes_requested', 'rejected'].includes(c.status) ? H`<div class="small" style="color:var(--warn)">ملاحظة: ${c.reason}</div>` : ''}</span><span class="faint tiny">${c.pages} صفحة</span>${stChip(c.status)}</a>`)}</div>`
        : empty('لا فصول بعد', 'أضف الفصل الأول وارفع صفحاته. لا يمكن إرسال مانجا بلا فصل فعلي.', H`<div class="row wrap-r" style="gap:8px;justify-content:center"><a class="btn primary" href="#/dash/chapter/new?manga=${m.id}">إضافة فصل</a><a class="btn" href="#/dash/manga/${m.id}/pdf">عندي ملف PDF كامل</a></div>`)}
      ${d && (d.archived_chapters || []).length ? H`<div class="sechead"><h2>فصول مخفية عن القرّاء</h2></div><div class="ch-list">${d.archived_chapters.map(c => H`<a href="#/dash/chapter/${c.id}"><span class="num">${numStr(c.number)}</span><span class="grow"><b>${c.title}</b><div class="small" style="color:var(--warn)">السبب: ${c.reason || '—'}</div></span>${stChip(c.status)}</a>`)}</div>` : ''}
      <div class="sechead"><h2>إدارة</h2></div><div class="row wrap-r"><button class="btn bad" data-act="deleteManga">${ic('trash')} ${st === 'draft' && !hist.length ? 'حذف المسودة' : 'نقل للأرشيف'}</button></div>` : ''}
  </div></div>`);
  const form = $('#mform'); form.addEventListener('input', () => { ME.dirty = true; });
  $$('input[name=genre]', form).forEach(i => i.addEventListener('change', () => {
    if ($$('input[name=genre]:checked', form).length > 6) { i.checked = false; toast('الحد الأقصى 6 تصنيفات', 'bad'); }
    i.parentElement.classList.toggle('on', i.checked); ME.dirty = true;
  }));
}
document.addEventListener('change', e => {
  const el = e.target.closest('[data-file="cover"]'); if (!el || !el.files[0]) return; const file = el.files[0]; el.value = '';
  busy(el.previousElementSibling, async () => {
    const img = await processImage(file, { maxW: 700, cropRatio: 2 / 3, quality: .86, maxBytes: 1.4e6 });
    if (ME.pendingCover) URL.revokeObjectURL(ME.pendingCover.url);
    ME.pendingCover = { ...img, url: URL.createObjectURL(img.blob) }; ME.dirty = true;
    $('#cvprev').innerHTML = `<div class="cover print"><div class="in"><img src="${ME.pendingCover.url}" alt=""></div></div>`;
    toast('اختيار الغلاف جاهز. اضغط حفظ لرفعه.', 'ok');
  });
});
FORM.saveManga = async (f, v) => {
  const genres = $$('input[name=genre]:checked', f).map(i => i.value);
  const p = { title: v.title, alt_titles: v.alts.split('\n').map(s => s.trim()).filter(Boolean), description: v.description, author: v.author, artist: v.artist, genres, work_status: v.work_status, language: v.language, team: v.team, age_rating: +v.age_rating || 0, extra: { original_title: v.original_title, year: v.year, source: v.source, notes: v.notes } };
  if (ME.id) p.id = ME.id;
  let saved = await rpc('pub_save_manga', { p });
  const id = saved.id;
  try { ME.rights = await saveRights(id, v); } catch (e) { if (ME.id) throw e; ME.dirty = false; toast('حُفظت المانجا، لكن الترخيص لم يُحفظ: ' + e.message, 'bad'); go('#/dash/manga/' + id); return; }
  if (ME.pendingCover) {
    const c = ME.pendingCover; const path = `${id}/c-${rid()}.${c.ext}`;
    try { await uploadRetry('covers', path, c.blob); } catch (e) { ME.dirty = false; if (!ME.id) { toast('حُفظت المانجا لكن رفع الغلاف فشل: ' + e.message, 'bad'); go('#/dash/manga/' + id); return; } throw e; }
    const old = ME.m.cover; await rpc('pub_save_manga', { p: { id, cover: path } });
    if (old) storageRemove('covers', [old]);
    URL.revokeObjectURL(c.url); ME.pendingCover = null;
  }
  ME.dirty = false; toast(ME.id ? 'حُفظت التغييرات' : 'أُنشئت المانجا. أضف الآن فصلها الأول.', 'ok');
  if (!ME.id) go('#/dash/manga/' + id); else render();
};
ACT.submitManga = async () => {
  if (ME.dirty && !await confirmDlg('لديك تغييرات غير محفوظة لن تُرسل. احفظها أولاً.', { ok: 'متابعة بدونها', title: 'تغييرات غير محفوظة' })) return;
  if (!await confirmDlg('سيُرسل العمل وكل فصوله الجاهزة للمراجعة، ولن تستطيع تعديله حتى يصدر القرار.', { ok: 'أرسل للمراجعة', title: 'إرسال للمراجعة' })) return;
  const r = await rpc('pub_submit_manga', { p_id: ME.id }); aiAfterSubmit(r); toast(r && r.status === 'approved' ? 'اجتازت المانجا المراجعة ونُشرت' : 'أُرسلت المانجا للمراجعة', 'ok'); ME.dirty = false; render();
};
ACT.deleteManga = async () => {
  if (!await confirmDlg('المسودة الفارغة تُحذف نهائياً، وما سبق إرساله ينتقل للأرشيف ويُخفى عن الزوار. هل تريد المتابعة؟', { danger: true, ok: 'متابعة', title: 'حذف المانجا' })) return;
  const out = await rpc('pub_delete_manga', { p_id: ME.id });
  const pp = (out && out.paths) || {}; if ((pp.pages || []).length) storageRemove('pages', pp.pages); if ((pp.covers || []).length) storageRemove('covers', pp.covers);
  ME.dirty = false; toast(out.deleted ? 'حُذفت المسودة' : 'نُقلت المانجا للأرشيف', 'ok'); go('#/dash');
};

// ---------- محرر الفصل ----------
let CE = null;
route('/dash/chapter/new', async ctx => {
  const mid = ctx.q.manga; if (!UUID_RE.test(mid || '')) throw mkErr('اختر مانجا أولاً.', 'BAD_ID');
  const md = await rpc('pub_manga_detail', { p_id: mid });
  if (!md) throw mkErr('المانجا غير موجودة.', 'NF');
  const next = Math.max(0, ...md.chapters.map(c => +c.number)) + 1;
  ctx.title('فصل جديد');
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:640px"><a class="muted small" href="#/dash/manga/${mid}">← ${md.manga.title}</a><h1 style="margin-top:6px">فصل جديد</h1>
    <form class="panel" data-form="newChapter" data-manga="${mid}" style="margin-top:14px">
      <div class="field"><label for="cn">رقم الفصل</label><input id="cn" name="number" type="number" step="any" min="0" value="${numStr(next)}" required dir="ltr"></div>
      <div class="field"><label for="ct">عنوان الفصل (اختياري)</label><input id="ct" name="title" maxlength="120" placeholder="الفصل ${numStr(next)}"></div>
      <div class="field"><label for="cl">لغة الفصل</label><select id="cl" name="language">${Object.entries(LANGS).map(([k, v]) => H`<option value="${k}" ${md.manga.language === k ? 'selected' : ''}>${v}</option>`)}</select></div>
      <button class="btn primary" type="submit">إنشاء ورفع الصفحات ←</button></form></div></div>`);
}, PUB);
FORM.newChapter = async (f, v) => { const c = await rpc('pub_save_chapter', { p: { manga_id: f.dataset.manga, number: +v.number, title: v.title || ('الفصل ' + v.number), language: v.language } }); go('#/dash/chapter/' + c.id); };

route('/dash/chapter/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const d = await rpc('pub_get_chapter', { p_id: ctx.params.id });
  if (!d) return ctx.show(H`<div class="page"><div class="wrap">${empty('الفصل غير موجود', '', H`<a class="btn primary" href="#/dash">رجوع</a>`)}</div></div>`);
  const ch = d.chapter, m = d.manga;
  const editable = ['draft', 'changes_requested', 'rejected'].includes(ch.status) && m.status !== 'pending' && m.status !== 'archived' || (m.status === 'archived' && false);
  const urls = {}; d.pages.forEach(p => { if (p.url && isExtUrl(p.url)) urls[p.path] = p.url; });
  const need = d.pages.filter(p => !urls[p.path]).map(p => p.path); if (need.length) Object.assign(urls, await signUrls('pages', need).catch(() => ({})));
  if (!ctx.live()) return;
  CE = { id: ch.id, manga: m, ch, editable, dirty: false, saved: new Set(d.pages.map(p => p.path)), tiles: d.pages.map(p => ({ key: rid(), path: p.path, w: p.w, h: p.h, bytes: p.bytes, hash: p.hash, age: +p.age || 0, url: urls[p.path] || '', state: 'ready', name: '' })), busyN: 0 };
  leaveGuard = () => CE && (CE.dirty || CE.tiles.some(t => t.state === 'busy'));
  onCleanup(() => { CE && CE.tiles.forEach(t => t.blobUrl && URL.revokeObjectURL(t.blobUrl)); CE = null; });
  ctx.title('فصل ' + numStr(ch.number));
  const lastRej = lastEvent(d.history, 'changes_requested', 'rejected');
  const canSubmitHere = editable && m.status === 'approved';
  ctx.show(H`<div class="page"><div class="wrap">
    <a class="muted small" href="#/dash/manga/${m.id}">← ${m.title}</a>
    <div class="dash-top" style="margin-top:6px"><h1>فصل ${numStr(ch.number)}${ch.title && ch.title !== 'الفصل ' + numStr(ch.number) ? ' — ' + ch.title : ''}</h1>${stChip(ch.status)}</div>
    ${ch.status === 'pending' ? H`<div class="alert info">هذا الفصل قيد المراجعة ولا يمكن تعديله الآن.${ch.ai_busy ? ' يجري الآن فحص آلي سريع، وقد يُنشر مباشرة إن اجتازه.' : ''}</div>` : ''}
    ${['changes_requested', 'rejected'].includes(ch.status) ? H`<div class="alert ${ch.status === 'rejected' ? 'bad' : 'info'}"><b>${ch.status === 'rejected' ? 'رُفض هذا الفصل' : 'طُلب تعديل'}:</b> ${ch.reason || (lastRej && lastRej.reason) || ''}<div class="small muted">عدّل الصفحات أو البيانات ثم أعد الإرسال.</div></div>` : ''}
    ${ch.status === 'published' ? H`<div class="alert ok">منشور. <a href="#/read/${ch.id}"><u>قراءة</u></a></div>` : ''}
    ${m.status === 'archived' ? H`<div class="alert bad">المانجا في الأرشيف.</div>` : ''}
    <form class="panel" data-form="saveChapter" style="margin-top:14px"><h2>بيانات الفصل</h2><fieldset ${editable ? '' : 'disabled'} style="border:0;display:contents"><div class="row wrap-r" style="gap:12px">
      <div class="field" style="width:130px"><label for="cn">الرقم</label><input id="cn" name="number" type="number" step="any" min="0" value="${numStr(ch.number)}" required dir="ltr"></div>
      <div class="field grow" style="min-width:180px"><label for="ct">العنوان</label><input id="ct" name="title" value="${ch.title}" maxlength="120"></div>
      <div class="field" style="min-width:130px"><label for="cl">اللغة</label><select id="cl" name="language">${Object.entries(LANGS).map(([k, v]) => H`<option value="${k}" ${ch.language === k ? 'selected' : ''}>${v}</option>`)}</select></div></div>
      ${editable ? H`<button class="btn" type="submit">حفظ البيانات</button>` : ''}</fieldset></form>
    <div class="panel"><div class="dash-top"><h2 style="margin:0">الصفحات <span class="muted small" id="pgcount"></span></h2>${editable ? H`<div class="row"><label class="btn primary sm" for="pgf">${ic('upload')} رفع صفحات</label><input type="file" id="pgf" accept="image/*,application/pdf" multiple style="display:none" data-file="pages"></div>` : ''}</div>
      ${editable ? H`<div class="drop" id="drop" style="margin-top:12px">اسحب الصور أو ملف PDF هنا أو اضغط «رفع صفحات». تُرتَّب تلقائياً حسب أسماء الملفات (1، 2، 3…) ويمكنك تغيير الترتيب بالأسهم أو بالضغط على رقم الصفحة.</div>` : ''}
      <div class="pgs" id="pgs"></div>
      <div class="row wrap-r" style="margin-top:8px" id="pgacts"></div></div>
    ${d.history.length ? H`<div class="panel"><h2>سجل هذا الفصل</h2><div class="hist">${d.history.map(h => H`<div class="h ${h.event}"><b>${EV_AR[h.event] || h.event}</b><div class="faint tiny">${fmtDT(h.at)}</div>${h.reason ? H`<div class="small">السبب: ${h.reason}</div>` : ''}</div>`)}</div></div>` : ''}
    ${editable ? H`<div class="row wrap-r" style="margin-top:6px">${canSubmitHere ? H`<button class="btn primary" data-act="submitChapter">إرسال الفصل للمراجعة</button>` : H`<span class="muted small">${m.status === 'approved' ? '' : 'هذا الفصل سيُرسل للمراجعة مع المانجا عند الضغط على «إرسال المانجا» في صفحتها.'}</span>`}<a class="btn ghost" href="#/read/${ch.id}" data-act="previewChapter">معاينة القراءة</a><button class="btn bad" data-act="deleteChapter">${ic('trash')} حذف الفصل</button></div>` : ''}
  </div></div>`);
  paintPages();
  const drop = $('#drop');
  if (drop) { ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); })); ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); })); drop.addEventListener('drop', e => addFiles(e.dataTransfer.files)); drop.addEventListener('click', () => $('#pgf').click()); }
  $('#view').querySelector('form[data-form=saveChapter]').addEventListener('input', () => { CE.dirty = true; });
}, PUB);

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function paintPages() {
  if (!CE) return; const box = $('#pgs'); if (!box) return;
  const ed = CE.editable; const n = CE.tiles.length;
  box.innerHTML = n ? CE.tiles.map((t, i) => H`<div class="pgt ${t.state === 'error' ? 'err' : ''}" data-key="${t.key}"><div class="img" style="${t.url ? "background-image:url('" + t.url + "')" : ''}">${t.state === 'busy' ? 'جارٍ الرفع…' : t.state === 'error' ? t.err : (t.url ? '' : (CE.ch.status === 'archived' ? 'مخفية (الفصل مؤرشف)' : 'لا معاينة'))}</div>
      <button class="no" ${ed ? '' : 'disabled'} data-act="pgMoveTo" title="نقل لرقم آخر">${i + 1}</button>${(ed || t.age) ? H`<button class="agebtn a${t.age || 0}" ${ed && t.state === 'ready' ? '' : 'disabled'} data-act="pgAge" title="الفئة العمرية لهذه الصفحة (اضغط للتبديل)">${t.age ? AGE_TXT[t.age] : 'للجميع'}</button>` : ''}${t.state === 'busy' ? H`<div class="prog"><i style="width:${Math.round((t.prog || 0) * 100)}%"></i></div>` : ''}
      ${ed ? H`<div class="ctl"><button data-act="pgUp" aria-label="للأمام" ${i === 0 ? 'disabled' : ''}>${ic('chevR')}</button><button class="x" data-act="pgDel" aria-label="حذف الصفحة">${ic('trash')}</button><button data-act="pgDown" aria-label="للخلف" ${i === n - 1 ? 'disabled' : ''}>${ic('chevL')}</button></div>` : ''}</div>`).join('')
    : '<div class="empty" style="grid-column:1/-1"><b>لا توجد صفحات بعد</b>ارفع صور الفصل بالترتيب.</div>';
  const cnt = $('#pgcount'); if (cnt) cnt.textContent = '(' + n + ')';
  const acts = $('#pgacts'); if (acts && ed) acts.innerHTML = H`<button class="btn primary sm" data-act="savePages" ${CE.tiles.some(t => t.state !== 'ready') ? 'disabled' : ''}>حفظ ترتيب الصفحات</button>${CE.dirty ? H`<span class="chip" style="color:var(--warn)">تغييرات غير محفوظة</span>` : ''}`;
}
const tileOf = el => CE.tiles.findIndex(t => t.key === el.closest('.pgt').dataset.key);
ACT.pgAge = el => { const i = tileOf(el); const t = CE.tiles[i]; if (!t) return; t.age = ((t.age || 0) + 1) % 3; CE.dirty = true; paintPages(); };
ACT.pgUp = el => { const i = tileOf(el); if (i > 0) { [CE.tiles[i - 1], CE.tiles[i]] = [CE.tiles[i], CE.tiles[i - 1]]; CE.dirty = true; paintPages(); } };
ACT.pgDown = el => { const i = tileOf(el); if (i < CE.tiles.length - 1) { [CE.tiles[i + 1], CE.tiles[i]] = [CE.tiles[i], CE.tiles[i + 1]]; CE.dirty = true; paintPages(); } };
ACT.pgDel = async el => {
  const i = tileOf(el); const t = CE.tiles[i];
  if (!await confirmDlg('حذف هذه الصفحة من الفصل؟', { danger: true, ok: 'حذف', title: 'حذف صفحة' })) return;
  CE.tiles.splice(i, 1); if (t.blobUrl) URL.revokeObjectURL(t.blobUrl);
  if (t.path && !CE.saved.has(t.path)) storageRemove('pages', [t.path]);
  CE.dirty = true; paintPages();
};
ACT.pgMoveTo = async el => {
  const i = tileOf(el); const n = CE.tiles.length;
  const r = await modal('نقل الصفحة ' + (i + 1), H`<div class="field"><label for="mv">انقلها إلى الرقم (1 إلى ${n})</label><input id="mv" type="number" min="1" max="${n}" value="${i + 1}" dir="ltr" autofocus></div>`, [{ label: 'إلغاء', value: undefined }, { label: 'نقل', cls: 'primary', collect: bg => +$('#mv', bg).value }]);
  if (!r || r < 1 || r > n || r === i + 1) return;
  const [t] = CE.tiles.splice(i, 1); CE.tiles.splice(r - 1, 0, t); CE.dirty = true; paintPages();
};
document.addEventListener('change', e => { const el = e.target.closest('[data-file="pages"]'); if (!el || !el.files.length) return; const fl = Array.from(el.files); el.value = ''; addFiles(fl); });

async function addFiles(fl) {
  if (!CE || !CE.editable) return;
  const files = Array.from(fl).filter(f => f.type.startsWith('image/') || isPdfFile(f)).sort((a, b) => collator.compare(a.name, b.name));
  if (!files.length) return toast('اختر صوراً (JPG أو PNG أو WebP) أو ملف PDF.', 'bad');
  const mine = CE, items = [], docs = [];
  try {
    for (const f of files) {
      if (!isPdfFile(f)) { items.push({ name: f.name, file: f }); continue; }
      toast('جارٍ قراءة ملف PDF…');
      const doc = await pdfOpen(f); docs.push(doc);
      (await pdfPieces(doc)).forEach((pc, i) => items.push({ name: `${f.name} — ${i + 1}`, file: () => pdfPieceFile(doc, pc, `${i + 1}.jpg`) }));
    }
    if (CE !== mine) return;
    if (mine.tiles.length + items.length > 250) return toast(docs.length ? `الفصل الواحد 250 صفحة كحد أقصى. للملف الكامل استعمل «ملف PDF كامل» في صفحة المانجا.` : 'الحد الأقصى 250 صفحة للفصل الواحد.', 'bad');
    const batch = items.map(it => ({ key: rid(), state: 'busy', prog: 0, name: it.name, url: '', file: it.file }));
    mine.tiles.push(...batch); mine.dirty = true; paintPages();
    let idx = 0; const worker = async () => {
      while (idx < batch.length && CE === mine) {
        const t = batch[idx++]; await processTile(t, mine);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (CE === mine) { const bad = batch.filter(t => t.state === 'error').length; paintPages(); if (bad) toast(bad + ' صفحة فشلت. راجع الصفحات الحمراء.', 'bad'); else toast('اكتمل رفع ' + batch.length + ' صفحة. اضغط «حفظ ترتيب الصفحات».', 'ok'); }
  } catch (e) { toast(e.message || 'تعذّر فتح الملف.', 'bad'); }
  finally { docs.forEach(pdfClose); }
}
async function processTile(t, st) {
  const mark = (s, err) => { t.state = s; if (err) t.err = err; delete t.file; if (CE === st) paintPages(); };
  try {
    const img = await processImage(typeof t.file === 'function' ? await t.file() : t.file, { maxW: 1600, quality: .86, maxBytes: 2.8e6 });
    const hash = await sha256(img.blob);
    if (CE !== st) return;
    const dup = CE.tiles.find(o => o !== t && o.hash === hash);
    if (dup) return mark('error', 'صورة مكررة (نفس صفحة سابقة)');
    t.hash = hash; t.w = img.w; t.h = img.h; t.bytes = img.blob.size; t.blobUrl = URL.createObjectURL(img.blob); t.url = t.blobUrl;
    t.path = `${st.id}/${rid()}.${img.ext}`;
    let lastPaint = 0;
    await uploadRetry('pages', t.path, img.blob, p => { t.prog = p; const now = Date.now(); if (now - lastPaint > 250 && CE === st) { lastPaint = now; paintPages(); } });
    mark('ready');
  } catch (e) { if (t.blobUrl) { URL.revokeObjectURL(t.blobUrl); t.blobUrl = ''; t.url = ''; } mark('error', e.message || 'فشل الرفع'); }
}
async function savePagesNow() {
  if (CE.tiles.some(t => t.state === 'busy')) throw mkErr('انتظر اكتمال الرفع.', 'BUSY');
  const bad = CE.tiles.filter(t => t.state === 'error'); if (bad.length) throw mkErr('احذف الصفحات الحمراء أو أعد رفعها قبل الحفظ.', 'BAD_TILES');
  const pages = CE.tiles.map(t => ({ path: t.path, w: t.w, h: t.h, bytes: t.bytes, hash: t.hash, age: t.age || 0 }));
  const r = await rpc('pub_set_pages', { p_chapter: CE.id, p_pages: pages });
  if (r.orphans && r.orphans.length) storageRemove('pages', r.orphans);
  CE.saved = new Set(pages.map(p => p.path)); CE.dirty = false; paintPages(); return r;
}
ACT.savePages = async () => { await savePagesNow(); toast('حُفظت الصفحات (' + CE.tiles.length + ')', 'ok'); };
FORM.saveChapter = async (f, v) => {
  const c = await rpc('pub_save_chapter', { p: { id: CE.id, number: +v.number, title: v.title, language: v.language } });
  CE.ch = { ...CE.ch, ...c }; toast('حُفظت بيانات الفصل', 'ok'); CE.dirty = CE.tiles.some(t => !CE.saved.has(t.path)) || false; paintPages();
};
ACT.submitChapter = async () => {
  if (!CE.tiles.length) throw mkErr('لا يمكن إرسال فصل فارغ. ارفع صفحاته أولاً.', 'EMPTY');
  if (!await confirmDlg('سيُرسل الفصل للمراجعة ولن تستطيع تعديله حتى صدور القرار.', { ok: 'أرسل للمراجعة', title: 'إرسال الفصل' })) return;
  const form = $('form[data-form=saveChapter]'); const v = formVals(form);
  await rpc('pub_save_chapter', { p: { id: CE.id, number: +v.number, title: v.title, language: v.language } });
  await savePagesNow();
  const r = await rpc('pub_submit_chapter', { p_id: CE.id }); aiAfterSubmit(r);
  toast(r.status === 'published' ? 'نُشر الفصل مباشرة (ناشر موثوق)' : 'أُرسل الفصل للمراجعة', 'ok'); const mid = CE.manga.id; CE.dirty = false; go('#/dash/manga/' + mid);
};
ACT.previewChapter = async el => { if (CE.dirty || CE.tiles.some(t => !CE.saved.has(t.path))) { if (CE.tiles.some(t => t.state === 'busy')) throw mkErr('انتظر اكتمال الرفع.', 'BUSY'); await savePagesNow(); } go('#/read/' + CE.id); };
ACT.deleteChapter = async () => {
  if (!await confirmDlg('حذف هذا الفصل؟ المسودة تُحذف نهائياً، وما سبق إرساله ينتقل للأرشيف.', { danger: true, ok: 'حذف الفصل', title: 'حذف الفصل' })) return;
  const r = await rpc('pub_delete_chapter', { p_id: CE.id }); if (r.paths && r.paths.length) storageRemove('pages', r.paths);
  const mid = CE.manga.id; CE.dirty = false; CE.tiles.forEach(t => t.state = 'ready'); toast('تم الحذف', 'ok'); go('#/dash/manga/' + mid);
};
