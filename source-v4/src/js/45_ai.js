// ======================================================================
//  فحص المانجا بالذكاء الاصطناعي (4.1)
//  - يُشغَّل من متصفح الناشر بعد الإرسال: دالة Edge اسمها ai-check تحمّل الصور وتسأل Gemini وتسجّل النتيجة.
//  - الناشر لا يرى أسباب الفحص أبداً (لا يستطيع إعادة صياغة عمله ليتجاوزه)، بل يعرف فقط أنه انتهى.
//  - المراجعون يرون الأسباب والصفحات المعلّمة، وتصلهم ملاحظات حتى على ما نُشر تلقائياً.
//  - إن لم تُضبط الدالة أو المفتاح تنتهي الفحوص بـ «لم يُفحص» ويبقى العمل للمراجعة اليدوية كما كان.
// ======================================================================
const AI_URL = '/functions/v1/ai-check';
const AI_STATE_AR = { queued: 'بانتظار الفحص', checking: 'قيد الفحص', passed: 'سليم', flagged: 'مشتبه به', error: 'تعذّر الفحص', skipped: 'لم يُفحص' };
const AI = { queue: [], busy: false, failed: new Map(), seen: new Set(), bar: null, hideT: 0, lastResume: 0, publisherIds: new Set(), total: 0, done: 0 };

const aiStaff = () => !!(me && (me.role === 'reviewer' || me.role === 'owner'));
const aiCanRun = () => !!(me && ['publisher', 'reviewer', 'owner'].includes(me.role)) && CONFIGURED;

function aiBar(text, { busy = true, ms = 0 } = {}) {
  if (!AI.bar) { AI.bar = document.createElement('div'); AI.bar.className = 'ai-run'; AI.bar.setAttribute('role', 'status'); AI.bar.setAttribute('aria-live', 'polite'); document.body.appendChild(AI.bar); }
  clearTimeout(AI.hideT);
  AI.bar.innerHTML = String(H`<div class="row" style="gap:10px">${busy ? spinner() : ic('ai')}<div class="grow small">${text}</div></div>`);
  AI.bar.hidden = false;
  if (ms) AI.hideT = setTimeout(() => { if (AI.bar) AI.bar.hidden = true; }, ms);
}
const aiBarHide = () => { clearTimeout(AI.hideT); if (AI.bar) AI.bar.hidden = true; };

// يشغّل فحصاً واحداً حتى ينتهي. يعيد حالة نهائية أو 'unreachable' إن لم تُجب الدالة.
async function aiRunOne(id) {
  let fails = 0;
  for (let i = 0; i < 40; i++) {
    let r = null;
    try {
      const token = await authToken(); if (!token) return 'unreachable';
      r = await rawFetch('POST', AI_URL, { body: { action: 'run', check_id: id }, token, timeout: 110000 });
    } catch { r = null; }
    if (r && r.status === 401 && fails === 0) { fails++; if (session) session.expires_at = 0; try { await refreshSession(); } catch { } continue; }
    const b = r && r.body;
    if (!r || !r.ok || !b || typeof b !== 'object' || b.ok === false) {
      // الدالة غير منشورة (404) أو تعطّلت: لا نعيد المحاولة كثيراً، يبقى العمل للمراجعة اليدوية
      if (r && (r.status === 403 || r.status === 404)) return 'unreachable';
      if (++fails >= 3) return 'unreachable';
      await sleep(2500 * fails); continue;
    }
    fails = 0;
    if (b.done) return b.state || 'error';
    await sleep(Math.min(30, Math.max(1, +b.retry_after || 2)) * 1000);
  }
  return 'unreachable';
}

// يضيف فحوصاً لطابور المتصفح. opts.mine: العمل عمل هذا المستخدم (يُخبَر بالنتيجة بلا أسباب). opts.quiet: بلا شريط.
async function aiRunChecks(ids, opts = {}) {
  if (!aiCanRun()) return;
  const now = Date.now();
  ids = [...new Set(ids || [])].filter(x => UUID_RE.test(x) && !AI.seen.has(x) && !(AI.failed.get(x) > now - 600000));
  if (!ids.length) return;
  // لا نشغّل إلا ما ما زال ينتظر (فحص سابق لنفس المحتوى قد يكون منتهياً)
  try { const st = await rpc('ai_status', { p_ids: ids }); ids = (st || []).filter(s => s.busy).map(s => s.id); } catch { return; }
  ids.forEach(x => { AI.seen.add(x); AI.queue.push({ id: x, mine: !!opts.mine, quiet: !!opts.quiet }); });
  AI.total += ids.length;
  if (!AI.busy) aiWorker();
}
async function aiWorker() {
  AI.busy = true; const finished = [];
  try {
    while (AI.queue.length) {
      const it = AI.queue.shift();
      if (!it.quiet) aiBar(`جارٍ فحص العمل آلياً قبل المراجعة… (${AI.done + 1} من ${AI.total}). يمكنك متابعة التصفح.`);
      const s = await aiRunOne(it.id);
      if (s === 'unreachable') AI.failed.set(it.id, Date.now()); AI.seen.delete(it.id);
      AI.done++; finished.push({ ...it, state: s });
      aiRefreshView();
    }
  } finally { AI.busy = false; }
  const mine = finished.filter(x => x.mine);
  AI.total = 0; AI.done = 0;
  if (mine.length) {
    let msg = 'اكتمل الفحص الآلي. عملك بانتظار مراجعة الفريق.';
    try {
      const st = await rpc('ai_status', { p_ids: mine.map(x => x.id) });
      if ((st || []).some(s => s.outcome === 'approved' || s.outcome === 'published')) msg = 'اجتاز عملك الفحص الآلي ونُشر.';
    } catch { }
    aiBar(msg, { busy: false, ms: 7000 });
  } else aiBarHide();
  if (me) { try { const m = await rpc('my_profile'); if (m && me) { me = m; chrome(); } } catch { } }
  aiRefreshView();
}
// يحدّث الصفحة الحالية إن كانت تعرض حالة الأعمال، دون المساس بما يكتبه المستخدم
let aiRefreshT = 0;
function aiRefreshView() {
  clearTimeout(aiRefreshT);
  aiRefreshT = setTimeout(() => {
    const h = location.hash || '';
    if (!/^#\/(dash|review)/.test(h) || modalEl || (typeof leaveGuard === 'function' && leaveGuard())) return;
    if (/^#\/dash\/(manga|chapter)\/new/.test(h)) return;
    if (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) return;
    render();
  }, 600);
}
// فحوص معلّقة (أُغلقت الصفحة قبل نهايتها): تُستأنف عند فتح الموقع
async function aiResume() {
  if (!aiCanRun() || Date.now() - AI.lastResume < 60000) return; AI.lastResume = Date.now();
  try {
    const t = await rpc('ai_todo'); if (!t || !t.length) return;
    aiRunChecks(t.map(x => x.id), { quiet: aiStaff(), mine: !aiStaff() });
  } catch { }
}
// بعد إرسال مانجا/فصل: r.ai = معرّفات الفحوص
function aiAfterSubmit(r) { if (r && r.ai && r.ai.length) aiRunChecks(r.ai, { mine: true }); }

// ---------- عرض النتائج للمراجعين ----------
const aiChip = b => {
  if (!b || !b.state || b.state === 'none') return '';
  const s = b.state, n = b.notes || 0;
  const cls = s === 'passed' ? 'clean' : s === 'flagged' ? 'flagged' : (s === 'queued' || s === 'checking') ? 'busy' : '';
  const t = s === 'passed' ? 'سليم بنظر الذكاء' : s === 'flagged' ? 'احتجزه الذكاء الاصطناعي' : AI_STATE_AR[s] || s;
  return H`<span class="ai-chip ${cls}">${ic('ai')} ${t}</span>${s === 'passed' && n ? H` <span class="ai-chip notes">${n} ${n === 1 ? 'ملاحظة' : 'ملاحظات'}</span>` : ''}`;
};
// urls: روابط موقّعة لصفحات الفصل. للمانجا يكون المسار غلافاً في الحاوية العامة.
function aiPanel(a, { type, id, urls = {} }) {
  if (!a) return '';
  const st = a.state || 'none', busy = st === 'queued' || st === 'checking';
  const flagged = (a.pages || []).filter(p => p.flag), noted = (a.pages || []).filter(p => !p.flag && p.note);
  const src = p => p.path ? (type === 'chapter' ? urls[p.path] : publicUrl('covers', p.path)) : '';
  const pg = p => H`<div class="aip"><div class="thumbs">${src(p) ? H`<img src="${src(p)}" alt="" loading="lazy" data-act="lightbox" data-src="${src(p)}">` : ''}</div><div class="small"><b>${type === 'chapter' ? 'صفحة ' + p.i : 'الغلاف'}</b>${p.note ? ': ' + p.note : ''}</div></div>`;
  return H`<div class="ai-panel ${st === 'flagged' ? 'flagged' : ''}"><h3>${ic('ai')} فحص الذكاء الاصطناعي ${aiChip({ state: st, notes: (a.notes || []).length })}</h3>
    ${st === 'none' ? H`<p class="muted small">لم يُفحص هذا العمل آلياً بعد.</p>` : ''}
    ${busy ? H`<p class="muted small">الفحص جارٍ أو ينتظر أن يفتح الناشر الموقع ليكتمل. يمكنك مراجعة العمل يدوياً دون انتظاره.</p>` : ''}
    ${st === 'passed' ? H`<p class="small">لم يجد الفحص ما يمنع النشر. هذا لا يغني عن نظرتك: الذكاء الاصطناعي قد يخطئ.</p>` : ''}
    ${st === 'flagged' ? H`<p class="small"><b>احتجز الذكاء الاصطناعي هذا العمل لتراجعه بنفسك</b>، ولا يُنشر إلا بقرار منك.</p>` : ''}
    ${(st === 'error' || st === 'skipped') && a.summary ? H`<p class="muted small">${a.summary}</p>` : ''}
    ${(a.reasons || []).length ? H`<ul class="ai-reasons">${a.reasons.map(r => H`<li class="bad">${r}</li>`)}</ul>` : ''}
    ${(a.notes || []).length ? H`<div class="small muted">ملاحظات للعلم:</div><ul class="ai-reasons">${a.notes.map(r => H`<li class="warn">${r}</li>`)}</ul>` : ''}
    ${flagged.length ? H`<div class="aipgs">${flagged.slice(0, 12).map(pg)}</div>` : ''}${!flagged.length && noted.length ? H`<div class="aipgs">${noted.slice(0, 6).map(pg)}</div>` : ''}
    <div class="row wrap-r" style="margin-top:8px"><span class="faint tiny grow">${a.model ? 'النموذج: ' + a.model + ' · ' : ''}${a.at ? fmtDT(a.at) : ''}${a.total ? ' · ' + a.total + ' صفحة' : ''}</span>
      ${st !== 'checking' ? H`<button class="btn sm" data-act="aiRequeue" data-type="${type}" data-id="${id}">${st === 'none' ? 'افحصه الآن' : 'أعد الفحص'}</button>` : ''}</div></div>`;
}
ACT.aiRequeue = async el => {
  const r = await rpc('ai_requeue', { p_type: el.dataset.type, p_id: el.dataset.id });
  if (!r || !r.check) throw mkErr('تعذّر بدء الفحص.', 'AI_NONE');
  AI.seen.delete(r.check); AI.failed.delete(r.check);
  toast('بدأ الفحص. ستظهر النتيجة هنا خلال لحظات.', 'ok');
  aiRunChecks([r.check], { quiet: false });
  render();
};

// ---------- ملاحظات الذكاء للمراجعين ----------
route('/review/notes', async ctx => {
  const f = ['open', 'done', 'all'].includes(ctx.q.f) ? ctx.q.f : 'open', page = Math.max(1, +ctx.q.page || 1);
  ctx.title('ملاحظات الذكاء الاصطناعي');
  const d = await load(ctx, 'ai_note_list', { p_filter: f, p_page: page });
  const canTake = x => ['approved', 'published', 'pending'].includes(x.target_status);
  ctx.show(H`<div class="page"><div class="wrap"><h1>ملاحظات الذكاء الاصطناعي</h1>${revTabs('notes')}
    <div class="alert info small" style="margin-bottom:12px">يفحص الذكاء الاصطناعي كل مانجا وفصل. ما اجتاز الفحص يُنشر تلقائياً (إن لم يكن ناشره في المستوى الأحمر)، وهنا تصلك ملاحظاته حتى على المنشور: صفحات فارغة، علامات مائية، جودة منخفضة، أو ما يستحق نظرة. يمكنك «الاطلاع» أو سحب العمل من النشر مع سبب.</div>
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px">${[['open', 'تنتظر اطلاعك (' + d.open + ')'], ['done', 'تم التعامل معها'], ['all', 'الكل']].map(([k, t]) => H`<a class="chip ${f === k ? 'on' : ''}" href="#/review/notes${k === 'open' ? '' : '?f=' + k}">${t}</a>`)}</div>
    ${d.items.length ? d.items.map(x => H`<div class="panel" data-ck="${x.id}"><div class="row wrap-r" style="gap:8px"><span class="chip">${x.type === 'chapter' ? 'فصل' : 'مانجا'}</span><b class="grow"><a href="#/review/${x.type}/${x.target_id}"><u>${x.label}</u></a></b>${stChip(x.target_status || 'archived')}${aiChip({ state: x.state })}</div>
      <div class="faint tiny" style="margin:4px 0 8px">الناشر: ${x.publisher || '—'} · ${x.at ? fmtDT(x.at) : ''}${x.pages ? ' · ' + x.pages + ' صفحة' : ''}${x.flagged ? ' · معلّمة: ' + x.flagged : ''}</div>
      ${(x.reasons || []).length ? H`<ul class="ai-reasons">${x.reasons.map(r => H`<li class="bad">${r}</li>`)}</ul>` : ''}
      ${(x.notes || []).length ? H`<ul class="ai-reasons">${x.notes.map(r => H`<li class="warn">${r}</li>`)}</ul>` : ''}
      ${x.notes_state === 'open' ? H`<div class="row wrap-r" style="margin-top:8px"><button class="btn sm" data-act="aiSeen">اطلعت عليها</button>${canTake(x) ? H`<button class="btn sm bad" data-act="aiTakedown">سحب من النشر</button>` : ''}<a class="btn sm" href="#/review/${x.type}/${x.target_id}">فتح العمل</a></div>`
        : H`<div class="small muted">${x.notes_state === 'taken_down' ? 'سُحب العمل' : 'تم الاطلاع'}${x.reviewed_by ? ' بواسطة ' + x.reviewed_by : ''}${x.review_note ? ' — ' + x.review_note : ''}</div>`}</div>`)
      : empty(f === 'open' ? 'لا ملاحظات جديدة' : 'لا شيء هنا', f === 'open' ? 'كل ملاحظات الذكاء الاصطناعي تم الاطلاع عليها.' : '')}
    ${pager(page, d.total, 20, 'aiNotesPage')}</div></div>`);
}, { role: ['reviewer', 'owner'], auth: true });
ACT.aiNotesPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/review/notes' + qs(q)); };
ACT.aiSeen = async el => {
  await rpc('ai_note_action', { p_check: el.closest('[data-ck]').dataset.ck, p_action: 'seen' });
  toast('سُجّل الاطلاع', 'ok');
  try { const m = await rpc('my_profile'); if (m && me) { me = m; chrome(); } } catch { }
  render();
};
ACT.aiTakedown = async el => {
  const r = await askText('سحب العمل من النشر', {
    label: 'سبب السحب (إلزامي، يصل للناشر)', min: 5, ok: 'سحب العمل', danger: true, hint: 'يُسجَّل القرار في سجل المراجعة ويُحتسب حسب نوع المشكلة.',
    extra: H`<div class="field"><label for="mc">نوع المشكلة</label><select id="mc" data-extra="category"><option value="quality">جودة (لا تؤثر سلباً على ثقة الناشر)</option><option value="violation" selected>مخالفة</option><option value="incomplete">ناقص</option><option value="other">أخرى</option></select></div>`
  });
  if (!r) return;
  await rpc('ai_note_action', { p_check: el.closest('[data-ck]').dataset.ck, p_action: 'takedown', p_reason: r.text, p_category: r.extra.category || 'violation' });
  toast('سُحب العمل من النشر', 'ok');
  try { const m = await rpc('my_profile'); if (m && me) { me = m; chrome(); } } catch { }
  render();
};
