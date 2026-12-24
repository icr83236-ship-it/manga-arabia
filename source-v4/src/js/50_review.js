// ======================================================================
//  لوحة المراجعين: الطابور، تفاصيل العمل والقرار، السجل، البلاغات، التعليقات، الأرشيف
// ======================================================================
const STAFF = { role: ['reviewer', 'owner'], auth: true };
const revTabs = cur => H`<div class="tabs" role="tablist">${[['queue', '#/review', 'الطابور'], ['history', '#/review/history', 'السجل'], ['reports', '#/review/reports', 'البلاغات'], ['comments', '#/review/comments', 'التعليقات'], ['notes', '#/review/notes', 'ملاحظات الذكاء' + (me && me.ai_notes ? ' (' + me.ai_notes + ')' : '')], ['archive', '#/review/archive', 'الأرشيف']].map(([k, h, t]) => H`<a role="tab" href="${h}" aria-selected="${k === cur}">${t}</a>`)}</div>`;
const safeHttp = u => /^https?:\/\//i.test(u || '') ? u : '';
const DEC_AR = { approved: 'قبول', rejected: 'رفض', changes_requested: 'طلب تعديل' };

// ---------- الطابور ----------
route('/review', async ctx => {
  const type = ['manga', 'chapter'].includes(ctx.q.type) ? ctx.q.type : 'all'; const page = Math.max(1, +ctx.q.page || 1);
  const aiF = ['flagged', 'clean', 'manual'].includes(ctx.q.ai) ? ctx.q.ai : 'all';
  ctx.title('المراجعة');
  const d = await load(ctx, 'rev_queue', { p_type: type, p_page: page, p_ai: aiF });
  const qlink = (t, a) => '#/review' + qs({ type: t === 'all' ? '' : t, ai: a === 'all' ? '' : a });
  aiResume();
  ctx.show(H`<div class="page"><div class="wrap"><h1>لوحة المراجعة</h1>${revTabs('queue')}
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px">${[['all', 'الكل', d.manga + d.chapter], ['manga', 'مانجا جديدة', d.manga], ['chapter', 'فصول', d.chapter]].map(([k, t, n]) => H`<a class="chip ${k === type ? 'on' : ''}" href="${qlink(k, aiF)}">${t} (${n})</a>`)}</div>
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px"><span class="muted small">الفحص الآلي:</span>${[['all', 'كل الحالات'], ['flagged', 'احتجزها الذكاء (' + (d.ai_flagged || 0) + ')'], ['clean', 'سليمة بنظره'], ['manual', 'لم تُفحص']].map(([k, t]) => H`<a class="chip ${k === aiF ? 'on' : ''}" href="${qlink(type, k)}">${t}</a>`)}</div>
    ${d.items.length ? d.items.map(it => H`<a class="q-item" href="#/review/${it.type}/${it.id}">${cover({ cover: it.cover, title: it.title }, { print: false })}<div class="grow"><b>${it.type === 'chapter' ? it.title + ' — فصل ' + numStr(it.number) : it.title}</b>
        <div class="muted small">${it.type === 'manga' ? 'مانجا جديدة' + (it.count ? ' · ' + it.count + ' فصل' : '') : 'فصل جديد'} · ${it.publisher.team || it.publisher.name} ${trustChip(it.publisher.trust)}</div>
        <div class="faint tiny">${ago(it.at)} · موافقات ${it.votes.approvals}/${it.votes.required}${it.mine ? ' · عملك الخاص' : ''}${it.votes.mine ? ' · صوّتّ: ' + DEC_AR[it.votes.mine] : ''}</div>
        ${it.ai && (it.ai.state !== 'none' || it.ai.flagged_chapters) ? H`<div class="row wrap-r" style="gap:6px;margin-top:5px">${aiChip(it.ai)}${it.ai.flagged_chapters ? H`<span class="ai-chip flagged">${it.ai.flagged_chapters} ${it.ai.flagged_chapters === 1 ? 'فصل محتجز' : 'فصول محتجزة'}</span>` : ''}</div>` : ''}</div>${ic('chevL')}</a>`) : empty(aiF === 'all' ? 'الطابور فارغ' : 'لا شيء بهذا الفلتر', aiF === 'all' ? 'لا توجد أعمال بانتظار المراجعة الآن.' : 'غيّر فلتر الفحص الآلي لترى بقية الأعمال.')}
    ${pager(page, d.total, 20, 'revPage')}</div></div>`);
}, STAFF);
ACT.revPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review' + qs(q)); };

// ---------- تفاصيل العمل ----------
route('/review/:type/:id', async ctx => {
  const type = ctx.params.type; if (!['manga', 'chapter'].includes(type) || !UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const d = await rpc('rev_detail', { p_type: type, p_id: ctx.params.id });
  if (!d) return ctx.show(H`<div class="page"><div class="wrap">${empty('العمل غير موجود', '', H`<a class="btn primary" href="#/review">رجوع</a>`)}</div></div>`);
  const m = d.manga, ch = d.chapter, pub = d.publisher, v = d.votes;
  ctx.title('مراجعة: ' + m.title);
  // الروابط الموقّعة: معاينات الغلاف/الصفحات
  let pagePaths = type === 'chapter' ? d.pages.map(p => p.path) : d.chapters.flatMap(c => c.preview || []);
  const urls = pagePaths.length ? await signUrls('pages', pagePaths).catch(() => ({})) : {};
  if (!ctx.live()) return;
  const thumb = p => urls[p] ? H`<img src="${urls[p]}" alt="" loading="lazy" data-act="lightbox" data-src="${urls[p]}">` : '';
  const pending = d.status === 'pending';
  ctx.show(H`<div class="page"><div class="wrap">
    <a class="muted small" href="#/review">← الطابور</a>
    <div class="dash-top" style="margin-top:6px"><h1>${type === 'chapter' ? m.title + ' — فصل ' + numStr(ch.number) : m.title}</h1>${stChip(d.status)}</div>
    <div class="split" style="margin-top:12px"><div>
      <div class="panel revhead">${cover(m, { lazy: false })}<div><div class="row wrap-r" style="gap:6px;margin-bottom:8px">${(m.genres || []).map(g => H`<span class="chip">${g}</span>`)}</div>
        <p class="muted small">${m.author ? 'المؤلف: ' + m.author : ''} ${m.artist ? '· الرسام: ' + m.artist : ''} · اللغة: ${LANGS[m.language] || m.language} · ${WORK[m.work_status] || ''}</p>
        <div class="desc small" style="margin-top:6px">${m.description}</div>
        <div style="margin-top:10px">${type === 'manga' ? H`<a class="btn sm" href="#/manga/${m.id}">صفحة المانجا</a>` : H`<a class="btn sm primary" href="#/read/${ch.id}">قراءة الفصل كاملاً</a> <a class="btn sm" href="#/review/manga/${m.id}">مراجعة المانجا</a>`}</div></div></div>
      ${aiPanel(d.ai, { type, id: type === 'chapter' ? ch.id : m.id, urls })}
      ${type === 'manga' ? H`<div class="panel"><h2>الفصول (${d.chapters.length})</h2>${d.chapters.length ? d.chapters.map(c => H`<div style="margin-bottom:14px"><div class="row wrap-r"><b>فصل ${numStr(c.number)} — ${c.title}</b>${stChip(c.status)}${aiChip(c.ai)}<span class="faint tiny">${c.pages} صفحة</span><span class="sp"></span><a class="btn sm" href="#/read/${c.id}">قراءة كاملة</a>${c.status === 'pending' && d.status === 'approved' ? H`<a class="btn sm primary" href="#/review/chapter/${c.id}">مراجعة</a>` : ''}</div><div class="thumbs">${(c.preview || []).map(thumb)}</div></div>`) : H`<p class="muted">لا فصول (لا يجوز قبول مانجا بلا فصول).</p>`}</div>`
        : H`<div class="panel"><h2>الصفحات (${d.pages.length})</h2><div class="thumbs">${d.pages.slice(0, 60).map(p => thumb(p.path))}</div>${d.pages.length > 60 ? H`<p class="muted small">أول 60 صفحة. اقرأ الفصل كاملاً من الزر أعلاه.</p>` : ''}</div>`}
      ${d.reports && d.reports.length ? H`<div class="panel"><h2>بلاغات على هذا العمل (${d.reports.length})</h2>${d.reports.map(r => H`<div class="opt-row"><div class="tx"><b>${REP_REASON[r.reason] || r.reason}</b> <span class="chip">${REP_STATUS[r.status]}</span><div class="muted small">${r.details || ''}</div></div><span class="faint tiny">${ago(r.at)}</span></div>`)}</div>` : ''}
      <div class="panel"><h2>سجل هذا العمل</h2><div class="hist">${d.history.map(h => H`<div class="h ${h.event}"><b>${EV_AR[h.event] || h.event}</b> · ${h.type === 'chapter' ? 'فصل' : 'مانجا'}: ${h.title}<div class="faint tiny">${fmtDT(h.at)} · ${h.by || ''}${h.category ? ' · ' + CAT_AR[h.category] : ''}</div>${h.reason ? H`<div class="small">السبب: ${h.reason}</div>` : ''}</div>`) || ''}</div></div>
    </div><div>
      <div class="panel"><h2>الناشر</h2><div class="row" style="gap:10px">${avatar(pub)}<div class="grow"><a href="#/publisher/${pub.username}"><b>${pub.team || pub.name}</b></a><div>${trustChip(pub.trust)}${pub.trust_override ? H` <span class="chip">يدوي</span>` : ''}</div></div></div>
        <div class="muted small" style="margin-top:8px">مقبول ${pub.stats.approved} · مرفوض ${pub.stats.rejected} · مخالفات ${pub.stats.violations} · مانجا منشورة ${pub.stats.mangas_approved} · فصول منشورة ${pub.stats.chapters_published}${pub.stats.acceptance != null ? ' · قبول ' + Math.round(pub.stats.acceptance * 100) + '%' : ''}</div>
        ${pub.trust_override_reason ? H`<div class="small" style="margin-top:6px">سبب التعديل اليدوي: ${pub.trust_override_reason}</div>` : ''}
        ${(pub.confirmed_reports || []).length ? H`<div class="alert warn small" style="margin-top:8px"><b>بلاغات مؤكدة:</b>${pub.confirmed_reports.map(r => H`<div>· ${REP_REASON[r.reason] || r.reason} — ${r.label || ''}</div>`)}</div>` : ''}</div>
      <div class="panel"><h2>التصويت</h2><p class="small muted">المطلوب ${v.required} موافقة${v.required > 1 ? ' من مراجعين مختلفين' : ''}. المالك يحسم القرار فوراً. الرفض وطلب التعديل يحسمان فوراً ويتطلبان سبباً.</p>
        ${v.by.length ? v.by.map(x => H`<div class="small">· ${x.name}: <b>${DEC_AR[x.event]}</b>${x.reason ? ' — ' + x.reason : ''}</div>`) : H`<p class="muted small">لا أصوات بعد.</p>`}</div>
      ${pending && d.can_decide ? H`<form class="panel" data-form="decide" data-type="${type}" data-id="${m.id === ctx.params.id || type === 'manga' ? m.id : ch.id}"><h2>قرارك</h2>
        <label class="check"><input type="radio" name="decision" value="approved" checked> قبول</label>
        <label class="check"><input type="radio" name="decision" value="changes_requested"> طلب تعديل (يعاد للناشر)</label>
        <label class="check"><input type="radio" name="decision" value="rejected"> رفض (يُؤرشف)</label>
        <div id="rejbox" hidden style="margin-top:10px"><div class="field"><label for="dr">السبب (إلزامي، يراه الناشر)</label><textarea id="dr" name="reason" maxlength="1000"></textarea></div>
          <div class="field" id="catbox"><label for="dc">نوع المشكلة</label><select id="dc" name="category"><option value="quality">جودة (لا تؤثر سلباً على ثقة الناشر)</option><option value="incomplete">ناقص</option><option value="violation">مخالفة</option><option value="other">أخرى</option></select><div class="hint">تُحتسب «المخالفة» في مستوى ثقة الناشر.</div></div></div>
        ${type === 'manga' ? H`<label class="check" id="wcbox"><input type="checkbox" name="with_chapters" checked> اعتمد الفصول المرفقة معها أيضاً</label>` : ''}
        <button class="btn primary" type="submit" style="margin-top:12px;width:100%">تسجيل القرار</button></form>`
        : H`<div class="panel"><p class="muted small">${!pending ? 'هذا العمل لم يعد قيد المراجعة.' : v.mine ? 'سجّلت قرارك: ' + DEC_AR[v.mine] + '. بانتظار بقية المراجعين.' : 'لا يمكنك اتخاذ قرار على عملك الخاص.'}</p></div>`}
    </div></div></div></div>`);
  const f = $('form[data-form=decide]');
  if (f) f.addEventListener('change', () => {
    const dv = $('input[name=decision]:checked', f).value; $('#rejbox', f).hidden = dv === 'approved'; $('#catbox', f).hidden = dv !== 'rejected'; const w = $('#wcbox', f); if (w) w.hidden = dv !== 'approved';
  });
}, STAFF);
FORM.decide = async (f, v) => {
  const type = f.dataset.type, id = f.dataset.id, dec = v.decision;
  if (dec !== 'approved' && (v.reason || '').trim().length < 5) throw mkErr('اكتب سبباً واضحاً (5 أحرف على الأقل).', 'REASON_REQUIRED');
  if (!await confirmDlg(dec === 'approved' ? 'تأكيد قبول هذا العمل؟' : dec === 'rejected' ? 'سيُرفض العمل ويُؤرشف ويُخفى عن الزوار، ويصل الناشر السبب. تأكيد؟' : 'سيعاد العمل للناشر مع ملاحظتك. تأكيد؟', { ok: 'تأكيد القرار', danger: dec === 'rejected', title: DEC_AR[dec] })) return;
  const r = await rpc('rev_decide', { p_type: type, p_id: id, p_decision: dec, p_reason: dec === 'approved' ? null : v.reason, p_category: dec === 'rejected' ? v.category : null, p_with_chapters: v.with_chapters !== false });
  toast(r.resolved ? 'تم حسم القرار: ' + (STATUS_AR[r.status] || r.status) : 'سُجّل صوتك. بانتظار موافقة مراجع آخر.', 'ok'); go('#/review');
};
let lbEl = null;
ACT.lightbox = el => {
  const src = el.dataset.src; const imgs = $$('.thumbs img[data-src]', el.closest('.panel')).map(i => i.dataset.src);
  const lb = document.createElement('div'); lb.className = 'lightbox'; lbEl = lb;
  lb.innerHTML = '<button class="btn x" data-act="lbClose">إغلاق ✕</button>' + imgs.map(s => `<img src="${esc(s)}" alt="">`).join('');
  document.body.appendChild(lb); const t = $$('img', lb).find(i => i.getAttribute('src') === src); if (t) t.scrollIntoView();
  const k = e => { if (e.key === 'Escape') ACT.lbClose(); }; lb._k = k; document.addEventListener('keydown', k);
};
ACT.lbClose = () => { if (lbEl) { document.removeEventListener('keydown', lbEl._k); lbEl.remove(); lbEl = null; } };

// ---------- السجل ----------
route('/review/history', async ctx => {
  const dec = ctx.q.d || 'all', type = ctx.q.type || 'all', page = Math.max(1, +ctx.q.page || 1);
  ctx.title('سجل القرارات');
  const d = await load(ctx, 'rev_history', { p_decision: dec, p_type: type, p_page: page });
  ctx.show(H`<div class="page"><div class="wrap"><h1>سجل القرارات</h1>${revTabs('history')}
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px"><select data-nav="d" style="width:auto"><option value="all">كل القرارات</option>${['approved', 'auto_approved', 'rejected', 'changes_requested', 'archived', 'restored'].map(k => H`<option value="${k}" ${dec === k ? 'selected' : ''}>${EV_AR[k]}</option>`)}</select>
    <select data-nav="type" style="width:auto"><option value="all">مانجا وفصول</option><option value="manga" ${type === 'manga' ? 'selected' : ''}>مانجا</option><option value="chapter" ${type === 'chapter' ? 'selected' : ''}>فصول</option></select></div>
    ${d.items.length ? H`<div class="hist">${d.items.map(h => H`<div class="h ${h.event}"><b>${EV_AR[h.event] || h.event}</b> · ${h.type === 'chapter' ? 'فصل' : 'مانجا'}: <a href="#/review/${h.type}/${h.target_id}"><u>${h.title}</u></a>
      <div class="faint tiny">${fmtDT(h.at)} · الناشر: ${h.publisher || '—'} · القرار بواسطة: ${h.by || 'النظام'}${h.category ? ' · ' + CAT_AR[h.category] : ''}</div>${h.reason ? H`<div class="small">${h.reason}</div>` : ''}</div>`)}</div>${pager(page, d.total, 30, 'hisPage')}` : empty('لا قرارات بعد', '')}</div></div>`);
}, STAFF);
ACT.hisPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review/history' + qs(q)); };
document.addEventListener('change', e => { const el = e.target.closest('[data-nav]'); if (!el) return; const { path, q } = parseHash(); q[el.dataset.nav] = el.value === 'all' ? '' : el.value; delete q.page; go('#' + path + qs(q)); });

// ---------- البلاغات ----------
route('/review/reports', async ctx => {
  const st = ctx.q.s || 'open', type = ctx.q.type || 'all', page = Math.max(1, +ctx.q.page || 1);
  ctx.title('البلاغات');
  const d = await load(ctx, 'report_list', { p_status: st, p_type: type, p_page: page });
  const tgt = r => r.type === 'manga' ? '#/manga/' + r.target_id : r.type === 'chapter' ? '#/read/' + r.target_id : r.type === 'publisher' ? '#/publisher/' + r.target_id : r.type === 'reel' ? '#/reel/' + r.target_id : r.type === 'message' ? '' : (r.manga_id ? '#/manga/' + r.manga_id : '#/review/comments');
  ctx.show(H`<div class="page"><div class="wrap"><h1>البلاغات</h1>${revTabs('reports')}
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px"><select data-nav="s" style="width:auto"><option value="open">المفتوحة</option><option value="all" ${st === 'all' ? 'selected' : ''}>الكل</option>${Object.entries(REP_STATUS).map(([k, t]) => H`<option value="${k}" ${st === k ? 'selected' : ''}>${t}</option>`)}</select>
    <select data-nav="type" style="width:auto"><option value="all">كل الأنواع</option>${Object.entries(REP_TYPE).map(([k, t]) => H`<option value="${k}" ${type === k ? 'selected' : ''}>${t}</option>`)}</select></div>
    <div class="alert info small" style="margin-bottom:12px">لا يُحذف أي محتوى تلقائياً بسبب البلاغات. «مؤكد» يُحتسب ضمن سجل ثقة الناشر، و«غير مؤكد» لا يؤثر عليه.</div>
    ${d.items.length ? d.items.map(r => H`<div class="panel" data-rid="${r.id}"><div class="row wrap-r" style="gap:8px"><span class="chip">${REP_TYPE[r.type]}</span><b class="grow">${tgt(r) ? H`<a href="${tgt(r)}"><u>${r.label || r.target_id}</u></a>` : (r.label || 'رسالة')}</b><span class="chip ${r.status === 'confirmed' ? 'on' : ''}">${REP_STATUS[r.status]}</span></div>
      <div style="margin:8px 0"><b>${repReasonLabel(r.reason, r.type)}</b>${r.details ? H`<div class="muted">${r.details}</div>` : ''}${r.type === 'message' && r.evidence ? H`<blockquote class="rep-quote">${r.evidence}</blockquote>` : safeHttp(r.evidence) ? H`<div class="small"><a href="${safeHttp(r.evidence)}" target="_blank" rel="noopener noreferrer nofollow" dir="ltr"><u>رابط الدليل</u></a></div>` : (r.evidence ? H`<div class="small muted" dir="ltr">${r.evidence}</div>` : '')}</div>
      <div class="faint tiny">${fmtDT(r.at)} · المُبلِّغ: ${r.reporter ? r.reporter.name : 'زائر'}${r.publisher ? ' · الناشر: ' + r.publisher.name : ''}${r.same_target > 1 ? ' · ' + r.same_target + ' بلاغات على نفس الهدف' : ''}</div>
      ${r.handled_at ? H`<div class="small muted" style="margin-top:6px">عالجه: ${r.handled_by || ''} (${fmtDT(r.handled_at)})${r.handled_note ? ' — ' + r.handled_note : ''}</div>` : ''}
      <div class="row wrap-r" style="margin-top:10px">${['reviewing', 'confirmed', 'unconfirmed', 'closed'].filter(k => k !== r.status).map(k => H`<button class="btn sm ${k === 'confirmed' ? 'bad' : ''}" data-act="repSet" data-s="${k}">${REP_STATUS[k]}</button>`)}</div></div>`) : empty('لا بلاغات', 'لا توجد بلاغات بهذه التصفية.')}
    ${pager(page, d.total, 25, 'repPage')}</div></div>`);
}, STAFF);
ACT.repPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review/reports' + qs(q)); };
ACT.repSet = async el => {
  const s = el.dataset.s, id = el.closest('[data-rid]').dataset.rid; let note = '';
  if (s === 'confirmed' || s === 'unconfirmed') { const r = await askText(s === 'confirmed' ? 'تأكيد البلاغ' : 'البلاغ غير مؤكد', { label: 'ملاحظة (تُسجَّل مع القرار)', min: 5, ok: 'حفظ', danger: s === 'confirmed', hint: s === 'confirmed' ? 'تأكيد البلاغ يدخل في حساب ثقة الناشر.' : '' }); if (!r) return; note = r.text; }
  await rpc('report_set_status', { p_id: id, p_status: s, p_note: note || null }); toast('حُدّثت حالة البلاغ', 'ok'); render();
};

// ---------- التعليقات ----------
route('/review/comments', async ctx => {
  const f = ctx.q.f || 'reported', page = Math.max(1, +ctx.q.page || 1);
  ctx.title('إشراف التعليقات');
  const d = await load(ctx, 'comment_mod_list', { p_filter: f, p_page: page });
  ctx.show(H`<div class="page"><div class="wrap"><h1>إشراف التعليقات</h1>${revTabs('comments')}
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px">${[['reported', 'عليها بلاغات'], ['hidden', 'المخفية'], ['all', 'الكل']].map(([k, t]) => H`<a class="chip ${f === k ? 'on' : ''}" href="#/review/comments?f=${k}">${t}</a>`)}</div>
    ${d.items.length ? d.items.map(c => H`<div class="panel" data-cid="${c.id}"><div class="row"><b>${c.user && c.user.name}</b><span class="faint tiny">${fmtDT(c.created_at)} · على <a href="#/manga/${c.manga_id}"><u>${c.manga_title}</u></a></span><span class="sp"></span>${c.reports ? H`<span class="chip on">${c.reports} بلاغ</span>` : ''}${c.hidden ? H`<span class="chip">مخفي</span>` : ''}</div>
      <div style="margin:8px 0;white-space:pre-wrap">${c.body == null ? (c.deleted ? '(محذوف)' : '(مخفي)') : c.body}</div>${c.hidden_reason ? H`<div class="small muted">سبب الإخفاء: ${c.hidden_reason}</div>` : ''}
      <div class="row" style="margin-top:10px">${c.hidden ? H`<button class="btn sm" data-act="cmUnhideMod">إظهار</button>` : H`<button class="btn sm bad" data-act="cmHideMod">إخفاء</button>`}</div></div>`) : empty('لا توجد تعليقات هنا', '')}
    ${pager(page, d.total, 25, 'cmmPage')}</div></div>`);
}, STAFF);
ACT.cmmPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review/comments' + qs(q)); };
ACT.cmHideMod = async el => { const r = await askText('إخفاء التعليق', { label: 'سبب الإخفاء', min: 5, ok: 'إخفاء', danger: true }); if (!r) return; await rpc('comment_hide', { p_id: el.closest('[data-cid]').dataset.cid, p_reason: r.text }); toast('أُخفي التعليق', 'ok'); render(); };
ACT.cmUnhideMod = async el => { await rpc('comment_unhide', { p_id: el.closest('[data-cid]').dataset.cid }); render(); };

// ---------- الأرشيف ----------
route('/review/archive', async ctx => {
  const kind = ctx.q.k || 'all', q = ctx.q.q || '', page = Math.max(1, +ctx.q.page || 1);
  ctx.title('الأرشيف');
  const d = await load(ctx, 'archive_list', { p_q: q, p_kind: kind, p_page: page });
  ctx.show(H`<div class="page"><div class="wrap"><h1>الأرشيف</h1>${revTabs('archive')}
    <div class="alert info small" style="margin-bottom:12px">الأعمال المرفوضة أو المحذوفة محفوظة هنا ومخفية عن الزوار تماماً (يُطبَّق الإخفاء داخل قاعدة البيانات). يمكن استعادتها، والحذف النهائي للمالك فقط.</div>
    <form class="row" data-form="archSearch" style="margin-bottom:12px"><input type="search" name="q" value="${q}" placeholder="بحث في الأرشيف"><select name="k" style="width:auto"><option value="all">الكل</option><option value="rejected" ${kind === 'rejected' ? 'selected' : ''}>مرفوضة</option><option value="deleted" ${kind === 'deleted' ? 'selected' : ''}>محذوفة</option></select><button class="btn">بحث</button></form>
    ${d.items.length ? d.items.map(a => H`<div class="panel" data-aid="${a.id}"><div class="row" style="gap:12px;align-items:flex-start">${cover(a, { print: false })}<div class="grow"><b>${a.title}</b> <span class="chip">${a.kind === 'rejected' ? 'مرفوضة' : 'محذوفة'}</span>
      <div class="muted small">${a.publisher.team || a.publisher.name} ${trustChip(a.publisher.trust)} · ${a.chapters} فصل · أُرشفت ${fmtDate(a.archived_at)}${a.archived_by ? ' بواسطة ' + a.archived_by : ''}</div>
      ${a.reason ? H`<div class="small" style="margin-top:4px">السبب: ${a.reason}</div>` : ''}
      <details style="margin-top:6px"><summary class="muted small" style="cursor:pointer">سجل القرارات (${a.history.length})</summary><div class="hist" style="margin-top:6px">${a.history.map(h => H`<div class="h ${h.event}"><b>${EV_AR[h.event] || h.event}</b> <span class="faint tiny">${fmtDT(h.at)} · ${h.by || ''}</span>${h.reason ? H`<div class="small">${h.reason}</div>` : ''}</div>`)}</div></details>
      <div class="row wrap-r" style="margin-top:8px"><button class="btn sm" data-act="archRestore">استعادة</button>${me.role === 'owner' ? H`<button class="btn sm bad" data-act="archPurge">حذف نهائي</button>` : ''}</div></div></div></div>`) : empty('الأرشيف فارغ', '')}
    ${pager(page, d.total, 20, 'archPage')}</div></div>`);
}, STAFF);
FORM.archSearch = (f, v) => go('#/review/archive' + qs({ q: v.q, k: v.k === 'all' ? '' : v.k }));
ACT.archPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review/archive' + qs(q)); };
ACT.archRestore = async el => { if (!await confirmDlg('ستعود المانجا إلى طابور المراجعة ويُبلَّغ الناشر بذلك. متابعة؟', { ok: 'استعادة', title: 'استعادة من الأرشيف' })) return; await rpc('archive_restore', { p_id: el.closest('[data-aid]').dataset.aid }); toast('استُعيدت المانجا', 'ok'); render(); };
ACT.archPurge = async el => {
  if (!await confirmDlg('هذا الحذف لا رجعة فيه: تُحذف المانجا وفصولها وملفاتها نهائياً من الموقع. يُسجَّل الإجراء في سجل الإدارة.', { danger: true, ok: 'احذف نهائياً', title: 'حذف نهائي' })) return;
  const out = await rpc('archive_purge', { p_id: el.closest('[data-aid]').dataset.aid });
  const pp = (out && out.paths) || {}; if ((pp.pages || []).length) storageRemove('pages', pp.pages); if ((pp.covers || []).length) storageRemove('covers', pp.covers);
  toast('حُذفت نهائياً', 'ok'); render();
};
