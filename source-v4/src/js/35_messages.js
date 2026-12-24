// ======================================================================
//  الرسائل الخاصة بين الأعضاء (4.2): صندوق الوارد، البحث عن عضو، المحادثة،
//  الرد على رسالة، تعديل الرسالة، علامات القراءة، الإيموجي، مسوّدة محفوظة،
//  وحساب الدعم (المالك) المثبّت لكل الأعضاء. لوحة المفاتيح لا تدفع المحادثة للأعلى.
// ======================================================================
const tfm = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
function dayLabel(t) {
  const n = new Date(), k = dayKey(t); if (k === dayKey(n)) return 'اليوم';
  const y = new Date(n); y.setDate(n.getDate() - 1); return k === dayKey(y) ? 'أمس' : fmtDate(t);
}
const dmOn = () => !(site && site.messages_enabled === false);
function setUnreadDm(n) { if (me && me.unread_dm !== n) { me.unread_dm = n; chrome(); } }
const isSupport = u => !!(u && u.role === 'owner');
const DM_EDIT_MS = 15 * 60 * 1000;
// يحوّل الروابط (https فقط) داخل نص الرسالة إلى روابط قابلة للضغط، وكل شيء آخر يُهرَّب
function linkify(text) {
  const out = []; let last = 0; const s = String(text == null ? '' : text);
  for (const m of s.matchAll(/https?:\/\/[^\s<>"']{3,300}/gi)) {
    let u = m[0], tail = ''; const t = u.match(/[.,;:!?)\]،؛؟]+$/); if (t) { tail = t[0]; u = u.slice(0, -tail.length); }
    out.push(esc(s.slice(last, m.index)), `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow" dir="ltr">${esc(u)}</a>`, esc(tail)); last = m.index + m[0].length;
  }
  out.push(esc(s.slice(last))); return raw(out.join(''));
}

// ---------- صندوق الوارد ----------
const dmRow = t => {
  const last = t.last.deleted ? 'حُذفت هذه الرسالة' : (t.last.mine ? 'أنت: ' : '') + (t.last.body || '');
  return H`<a class="dm-row ${t.unread ? 'unread' : ''}" href="#/messages/${t.id}" data-name="${t.other.name}">${avatar(t.other)}<div class="grow"><div class="row"><b class="dm-name">${t.other.name}</b>${isSupport(t.other) ? H`<span class="chip on">الدعم</span>` : t.other.role ? H`<span class="chip">${ROLE_AR[t.other.role]}</span>` : ''}${t.blocked ? H`<span class="chip">محظور</span>` : ''}<span class="sp"></span><span class="faint tiny">${ago(t.at)}</span></div><div class="dm-last ${t.unread ? '' : 'muted'} small">${last}</div></div>${t.unread ? H`<span class="badge-n" style="position:static" aria-label="${t.unread} غير مقروءة">${t.unread}</span>` : ''}</a>`;
};
// صف الدعم المثبّت: يظهر لكل الأعضاء (غير المالك) حتى قبل أي محادثة
const dmSupportRow = s => H`<a class="dm-row dm-sup" ${s.thread ? H`href="#/messages/${s.thread}"` : H`href="#/messages" data-act="dmStart" data-id="${s.user.id}"`}>${avatar(s.user)}<div class="grow"><div class="row"><b class="dm-name">${s.user.name}</b><span class="chip on">الدعم</span></div><div class="muted small">لديك مشكلة أو خطأ في الموقع أو اقتراح؟ راسلنا هنا مباشرة.</div></div>${ic('chevL')}</a>`;
route('/messages', async ctx => {
  const page = Math.max(1, +ctx.q.page || 1), filter = ctx.q.f === 'unread' ? 'unread' : 'all';
  ctx.title('الرسائل');
  const d = await load(ctx, 'dm_list', { p_page: page, p_filter: filter });
  setUnreadDm(d.unread);
  const inbox = x => x.items.length ? H`<div class="dm-list" id="dm-rows">${x.items.map(dmRow)}</div>${pager(page, x.total, 30, 'dmPage')}` : (filter === 'unread' ? empty('لا رسائل غير مقروءة', 'كل شيء مقروء 👌') : empty('لا توجد محادثات بعد', 'اضغط «محادثة جديدة» وابحث عن أي عضو لتبدأ.'));
  const tab = (f, t) => H`<a class="chip ${filter === f ? 'on' : ''}" href="#/messages${f === 'unread' ? '?f=unread' : ''}">${t}</a>`;
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><div class="dash-top"><h1>الرسائل</h1><a class="btn primary" href="#/messages/new">${ic('plus')} محادثة جديدة</a></div>
    ${dmOn() ? '' : H`<div class="alert warn" style="margin:10px 0">المراسلة متوقفة حالياً من إدارة الموقع. تستطيع قراءة محادثاتك القديمة فقط.</div>`}
    <p class="muted small" style="margin:6px 0 12px">${d.is_owner ? 'أنت المالك: كل عضو يستطيع مراسلتك دائماً، ولا يمكن حظرك. ابحث عن أي عضو في «محادثة جديدة» لتراسله أو لترى من يستطيع مراسلتك.' : 'المحادثات خاصة بين الطرفين. لا يطّلع الطاقم على رسالة إلا إذا أبلغ أحدكما عنها.'}</p>
    ${d.support && page === 1 && filter === 'all' ? H`<div class="dm-list" style="margin-bottom:10px">${dmSupportRow(d.support)}</div>` : ''}
    <div class="row wrap-r" style="gap:8px;margin-bottom:12px">${tab('all', 'الكل')}${tab('unread', 'غير المقروءة' + (d.unread ? ' (' + d.unread + ')' : ''))}<span class="sp"></span><input type="search" id="dm-find" placeholder="ابحث في محادثاتك" aria-label="بحث في المحادثات" style="max-width:200px;min-height:38px"></div>
    <div id="dm-inbox">${inbox(d)}</div></div></div>`)) return;
  let sig = JSON.stringify(d);
  const iv = setInterval(async () => {
    if (document.hidden || !ctx.live()) return;
    try {
      const n = await rpc('dm_list', { p_page: page, p_filter: filter }); if (!ctx.live()) return; setUnreadDm(n.unread);
      const s = JSON.stringify(n); if (s !== sig) { sig = s; const box = $('#dm-inbox'); if (box) { box.innerHTML = String(inbox(n)); dmFilterRows(); } }
    } catch { }
  }, 12000);
  onCleanup(() => clearInterval(iv));
}, { auth: true });
ACT.dmPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/messages' + qs(q)); };
// بحث فوري (في المتصفح) داخل المحادثات الظاهرة
function dmFilterRows() { const inp = $('#dm-find'); if (!inp) return; const q = inp.value.trim().toLowerCase(); $$('#dm-rows .dm-row').forEach(r => { r.hidden = !!q && !(r.dataset.name || '').toLowerCase().includes(q); }); }
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('#dm-find')) dmFilterRows(); });

// بدء محادثة من ملف عضو أو من نتائج البحث
ACT.dmStart = async el => {
  if (!me) return go('#/login?next=' + encodeURIComponent(location.hash));
  const r = await rpc('dm_start', { p_user: el.dataset.id }); go('#/messages/' + r.id);
};

// ---------- محادثة جديدة: بحث عن عضو ----------
route('/messages/new', async ctx => {
  ctx.title('محادثة جديدة');
  const owner = me.role === 'owner';
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><a class="muted small" href="#/messages">← الرسائل</a><h1 style="margin-top:6px">محادثة جديدة</h1>
    <p class="muted small" style="margin:6px 0 12px">${owner ? 'هذه قائمة كل أعضاء الموقع. اكتب اسماً للتصفية. تستطيع مراسلة أي عضو، ويستطيع أي عضو مراسلتك.' : 'اكتب حرفين على الأقل من اسم العضو أو اسم المستخدم.'}</p>
    <form data-form="dmFindUser" class="row" style="gap:8px" role="search"><input type="search" name="q" id="dm-q" placeholder="اسم العضو أو اسم المستخدم" aria-label="بحث عن عضو" maxlength="40" autocomplete="off" style="flex:1"><button class="btn primary">بحث</button></form>
    <div id="dm-res" style="margin-top:14px"></div></div></div>`)) return;
  const inp = $('#dm-q'); let tm = 0, seq = 0;
  const run = async () => {
    const q = inp.value.trim(), my = ++seq, box = $('#dm-res'); if (!box) return;
    if (!owner && q.length < 2) { box.innerHTML = ''; return; }
    box.innerHTML = String(spinner());
    try {
      const d = await rpc('dm_search', { p_q: q, p_page: 1 }); if (my !== seq || !ctx.live()) return;
      box.innerHTML = String(d.items.length ? H`<div class="dm-list">${d.items.map(u => H`<div class="dm-row">${avatar(u)}<div class="grow"><div class="row"><b class="dm-name">${u.name}</b>${isSupport(u) ? H`<span class="chip on">الدعم</span>` : u.role ? H`<span class="chip">${ROLE_AR[u.role]}</span>` : ''}</div><div class="faint small">@${u.username}</div></div>
        ${u.dm_open ? H`<button class="btn sm primary" data-act="dmStart" data-id="${u.id}">${u.thread ? 'فتح المحادثة' : 'مراسلة'}</button>` : H`<span class="faint tiny">أغلق الرسائل الخاصة</span>`}</div>`)}</div>${d.total > d.items.length ? H`<p class="muted small center" style="margin-top:10px">يظهر أول ${d.items.length} من ${d.total}. اكتب اسماً أدق لتضييق النتائج.</p>` : ''}` : empty('لا نتائج', 'جرّب اسماً آخر.'));
    } catch (e) { if (my === seq) box.innerHTML = String(H`<div class="alert bad">${e.message}</div>`); }
  };
  inp.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 350); });
  onCleanup(() => clearTimeout(tm));
  if (owner) run(); setTimeout(() => inp.focus(), 50);
}, { auth: true });
FORM.dmFindUser = async () => { const i = $('#dm-q'); if (i) i.dispatchEvent(new Event('input')); };

// ---------- المحادثة ----------
let dmT = null; // حالة المحادثة المفتوحة حالياً
const dmTick = m => m.mine ? H`<span class="dm-tk ${m.seen ? 'seen' : ''}" aria-label="${m.seen ? 'قُرئت' : 'أُرسلت'}">${m.seen ? '✓✓' : '✓'}</span>` : '';
const dmBubble = m => m.deleted
  ? H`<div class="dm-m ${m.mine ? 'mine' : 'theirs'} gone" data-mid="${m.id}"><div class="dm-b">حُذفت هذه الرسالة</div></div>`
  : H`<div class="dm-m ${m.mine ? 'mine' : 'theirs'}" data-mid="${m.id}" data-seq="${m.seq}"><button type="button" class="dm-b" data-act="dmSel" aria-label="خيارات الرسالة">${m.reply ? H`<span class="dm-q" data-act="dmJump" data-rid="${m.reply.id}"><b>${m.reply.mine ? 'أنت' : (dmT ? dmT.thread.other.name : '')}</b>${m.reply.deleted ? 'حُذفت هذه الرسالة' : m.reply.body}</span>` : ''}${linkify(m.body)}<span class="dm-t">${m.edited ? 'عُدّلت · ' : ''}${tfm.format(new Date(m.at))} ${dmTick(m)}</span></button>
    <div class="dm-acts"><button class="btn sm" data-act="dmReplyTo">${ic('reply')} رد</button><button class="btn sm" data-act="dmCopy">نسخ</button>${m.mine ? H`${Date.now() - new Date(m.at).getTime() < DM_EDIT_MS ? H`<button class="btn sm" data-act="dmEdit">${ic('edit')} تعديل</button>` : ''}<button class="btn sm bad" data-act="dmDel">حذف</button>` : (dmT && isSupport(dmT.thread.other)) ? '' : H`<button class="btn sm" data-act="dmRep">${ic('flag')} إبلاغ</button>`}</div></div>`;
const dayChip = t => H`<div class="dm-day"><span>${dayLabel(t)}</span></div>`;
function dmBox(T) {
  let prev = '';
  const parts = T.msgs.map(m => { const k = dayKey(m.at); const sep = k !== prev ? dayChip(m.at) : ''; prev = k; return H`${sep}${dmBubble(m)}`; });
  const sup = isSupport(T.thread.other);
  return H`<p class="dm-note">${sup ? 'هذه محادثة الدعم مع المالك: اكتب مشكلتك أو اقتراحك أو شكواك بوضوح.' : 'محادثة خاصة بينكما. لا يطّلع الطاقم على رسالة إلا إذا أبلغ أحدكما عنها.'}</p>${T.more ? H`<div class="center"><button class="btn sm" data-act="dmOlder">عرض رسائل أقدم</button></div>` : ''}${T.msgs.length ? '' : H`<p class="muted small center" id="dm-empty" style="margin:30px 0">${sup ? 'لا رسائل بعد. اشرح ما تريد وسنرد عليك. 👋' : 'لا رسائل بعد. ابدأ المحادثة بتحية 👋'}</p>`}${parts}`;
}
const dmSig = t => [t.blocked_by_me, t.can_send, dmOn()].join('|');
const DM_EMO = ['😀', '😂', '🥹', '😍', '😎', '🤔', '😭', '😡', '👍', '👎', '🙏', '❤️', '🔥', '🎉', '👏', '💯', '✅', '❌', '⭐', '📚'];
function dmComposer(T) {
  const t = T.thread;
  if (!dmOn()) return H`<div class="alert warn">المراسلة متوقفة حالياً من إدارة الموقع.</div>`;
  if (t.blocked_by_me) return H`<div class="alert info row wrap-r"><span class="grow">حظرت هذا العضو، فلا يمكنك مراسلته.</span><button class="btn sm" data-act="dmBlock">إلغاء الحظر</button></div>`;
  if (!t.can_send) return H`<div class="alert info">لا يمكنك مراسلة هذا العضو.</div>`;
  const sup = isSupport(t.other) && me.role !== 'owner';
  return H`${sup && !T.msgs.length ? H`<div class="dm-quick" aria-label="اقتراحات سريعة"><button type="button" data-act="dmQuick" data-t="مشكلة في الموقع: ">🐞 مشكلة</button><button type="button" data-act="dmQuick" data-t="اقتراح: ">💡 اقتراح</button><button type="button" data-act="dmQuick" data-t="شكوى: ">📢 شكوى</button></div>` : ''}
    <div class="dm-reply" id="dm-reply" hidden></div>
    <div class="dm-emo" id="dm-emo" hidden>${DM_EMO.map(e => H`<button type="button" data-act="dmEmo" data-e="${e}" aria-label="${e}">${e}</button>`)}</div>
    <form class="dm-comp" data-form="dmSend" autocomplete="off"><button type="button" class="icon-btn dm-emob" data-act="dmEmoji" aria-label="إيموجي">🙂</button><textarea name="body" rows="1" maxlength="2000" placeholder="${sup ? 'اكتب رسالتك للدعم…' : 'اكتب رسالة…'}" aria-label="رسالتك" required enterkeyhint="send"></textarea><button class="btn primary" type="submit">إرسال</button></form>`;
}
// التمرير يكون داخل صندوق الرسائل نفسه (لا الصفحة)، فلا تتأثر المحادثة بظهور لوحة المفاتيح
const dmNear = () => { const b = $('#dm-box'); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 170; };
const dmScrollEnd = () => { const b = $('#dm-box'); if (b) b.scrollTop = b.scrollHeight; const p = $('#dm-pill'); if (p) p.hidden = true; };
function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight + 2) + 'px'; }
const draftKey = id => 'mw_dmdraft_' + id;
const saveDraft = (id, v) => { try { v ? localStorage.setItem(draftKey(id), v) : localStorage.removeItem(draftKey(id)); } catch { } };
const loadDraft = id => { try { return localStorage.getItem(draftKey(id)) || ''; } catch { return ''; } };

route('/messages/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const d = await rpc('dm_messages', { p_thread: ctx.params.id, p_limit: 40 });
  const T = dmT = { id: ctx.params.id, thread: d.thread, msgs: d.messages.slice(), more: d.has_more, last: d.last_seq, ctx, n: 0, busy: false, reply: null, stick: true };
  const o = d.thread.other;
  ctx.title(o.name); setUnreadDm(d.unread);
  document.body.classList.add('chatting');
  if (!ctx.show(H`<div class="dm-wrap" id="dm-wrap"><div class="dm-head"><a class="icon-btn" href="#/messages" aria-label="رجوع إلى الرسائل">${ic('chevR')}</a>
      <a class="row grow" href="#/user/${o.username}" style="min-width:0">${avatar(o)}<div style="min-width:0"><b class="dm-name">${o.name}</b>${isSupport(o) ? H`<div class="tiny faint">حساب الدعم الرسمي</div>` : ''}</div>${isSupport(o) ? H`<span class="chip on">الدعم</span>` : o.role ? H`<span class="chip">${ROLE_AR[o.role]}</span>` : ''}</a>
      <button class="icon-btn" data-act="dmMenu" aria-label="خيارات المحادثة">${ic('more')}</button></div>
    <div class="dm-box" id="dm-box" role="log" aria-live="polite">${dmBox(T)}</div>
    <div class="dm-foot"><button class="btn sm primary dm-pill" id="dm-pill" data-act="dmDown" hidden>رسائل جديدة ↓</button><div id="dm-comp">${dmComposer(T)}</div></div></div>`)) return;
  const ta0 = $('#dm-comp textarea'); if (ta0) { const dr = loadDraft(T.id); if (dr) { ta0.value = dr; autosize(ta0); } }
  dmScrollEnd();
  const wrap = $('#dm-wrap'), box = $('#dm-box');
  // ربط الحاوية بالمنطقة المرئية فعلاً: عند ظهور لوحة المفاتيح تصغر ويبقى كل شيء ظاهراً ولا يُدفع للأعلى
  const unbind = bindViewport(wrap, vv => { wrap.classList.toggle('kb', vv.height < window.innerHeight - 120); if (T.stick) requestAnimationFrame(dmScrollEnd); });
  box.addEventListener('scroll', () => { T.stick = dmNear(); if (T.stick) { const p = $('#dm-pill'); if (p) p.hidden = true; } }, { passive: true });
  const foc = e => { if (e.target.closest && e.target.closest('.dm-comp textarea')) { T.stick = true; setTimeout(dmScrollEnd, 120); setTimeout(dmScrollEnd, 420); window.scrollTo(0, 0); } };
  document.addEventListener('focusin', foc);
  const iv = setInterval(() => dmPoll(T), 4000);
  const vis = () => { if (!document.hidden) dmPoll(T, true); };
  document.addEventListener('visibilitychange', vis);
  onCleanup(() => { clearInterval(iv); unbind(); document.removeEventListener('focusin', foc); document.removeEventListener('visibilitychange', vis); document.body.classList.remove('chatting'); if (dmT === T) dmT = null; });
}, { auth: true });

async function dmPoll(T, full) {
  if (!T.ctx.live() || T.busy || (document.hidden && !full)) return;
  T.busy = true;
  try {
    T.n++;
    const r = (full || T.n % 3 === 0) ? await rpc('dm_messages', { p_thread: T.id, p_limit: 40 }) : await rpc('dm_messages', { p_thread: T.id, p_after: T.last, p_limit: 100 });
    if (T.ctx.live()) dmApply(T, r);
  } catch (e) { if (e && e.code === 'NOT_FOUND') { T.ctx.live() && go('#/messages'); } } finally { T.busy = false; }
}
function dmApply(T, r) {
  const sig0 = dmSig(T.thread); T.thread = r.thread; setUnreadDm(r.unread);
  const have = new Map(T.msgs.map(m => [m.id, m])); const fresh = []; let changed = false;
  for (const m of r.messages) {
    const o = have.get(m.id);
    if (o) { if (o.deleted !== m.deleted || o.body !== m.body || !!o.edited !== !!m.edited || !!o.seen !== !!m.seen) { Object.assign(o, m); changed = true; } }
    else if (m.seq > T.last) fresh.push(m);
  }
  // علامة «قُرئت»: كل رسائلي حتى آخر ما قرأه الطرف الآخر
  const rd = +r.thread.other_read || 0; for (const m of T.msgs) if (m.mine && !m.seen && m.seq <= rd) { m.seen = true; changed = true; }
  if (r.last_seq > T.last) T.last = r.last_seq;
  if (dmSig(T.thread) !== sig0) { const c = $('#dm-comp'); if (c) { const ta = $('textarea', c), v = ta ? ta.value : ''; c.innerHTML = String(dmComposer(T)); const n = $('textarea', c); if (n && v) { n.value = v; autosize(n); } dmReplyBar(T); } }
  if (changed) dmRepaint(T);
  if (fresh.length) dmAppend(T, fresh);
}
function dmRepaint(T) { const box = $('#dm-box'); if (!box) return; const y = box.scrollTop, near = dmNear(); box.innerHTML = String(dmBox(T)); if (near) dmScrollEnd(); else box.scrollTop = y; }
function dmAppend(T, list) {
  const box = $('#dm-box'); if (!box) return; const near = dmNear(); let mineNew = false;
  const em = $('#dm-empty'); if (em) em.remove();
  let prev = T.msgs.length ? dayKey(T.msgs[T.msgs.length - 1].at) : '';
  for (const m of list) {
    if (T.msgs.some(x => x.id === m.id)) continue;
    T.msgs.push(m); if (m.mine) mineNew = true; const k = dayKey(m.at);
    box.insertAdjacentHTML('beforeend', String(H`${k !== prev ? dayChip(m.at) : ''}${dmBubble(m)}`)); prev = k;
  }
  if (m_last(T) > T.last) T.last = m_last(T);
  if (near || mineNew) dmScrollEnd(); else { const p = $('#dm-pill'); if (p) p.hidden = false; }
}
const m_last = T => T.msgs.length ? T.msgs[T.msgs.length - 1].seq : 0;

// شريط «الرد على»
function dmReplyBar(T) {
  const b = $('#dm-reply'); if (!b) return;
  if (!T.reply) { b.hidden = true; b.innerHTML = ''; return; }
  const m = T.reply; b.hidden = false;
  b.innerHTML = String(H`<div class="grow"><b>رد على ${m.mine ? 'نفسك' : T.thread.other.name}</b><div class="dm-rq">${m.body || ''}</div></div><button type="button" class="icon-btn" data-act="dmReplyX" aria-label="إلغاء الرد">${ic('x')}</button>`);
}
FORM.dmSend = async (f, v) => {
  const T = dmT; if (!T || !T.ctx.live()) return; const body = (v.body || '').trim(); if (!body) return;
  const m = await rpc('dm_send', { p_thread: T.id, p_body: body, p_reply: T.reply ? T.reply.id : null });
  const ta = $('textarea', f); if (ta) { ta.value = ''; autosize(ta); }
  saveDraft(T.id, ''); T.reply = null; dmReplyBar(T); const em = $('#dm-emo'); if (em) em.hidden = true;
  const q = $('.dm-quick'); if (q) q.remove();
  T.stick = true; dmAppend(T, [m]); dmScrollEnd(); if (ta) ta.focus();
};
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  const ta = e.target.closest && e.target.closest('form[data-form=dmSend] textarea'); if (!ta) return;
  if (!window.matchMedia('(pointer: fine)').matches) return; // على الهاتف: Enter سطر جديد، والإرسال بالزر
  e.preventDefault(); ta.form.requestSubmit();
});
document.addEventListener('input', e => { const ta = e.target.closest && e.target.closest('form[data-form=dmSend] textarea'); if (ta) { autosize(ta); if (dmT) saveDraft(dmT.id, ta.value); } });

ACT.dmDown = () => dmScrollEnd();
ACT.dmSel = el => { const m = el.closest('.dm-m'), open = !m.classList.contains('sel'); $$('.dm-m.sel').forEach(x => x.classList.remove('sel')); if (open) m.classList.add('sel'); };
const dmMsg = el => { const T = dmT; const id = el.closest('.dm-m').dataset.mid; return { T, m: T && T.msgs.find(x => x.id === id) }; };
ACT.dmCopy = async el => { const { m } = dmMsg(el); if (!m) return; try { await navigator.clipboard.writeText(m.body || ''); toast('نُسخت الرسالة', 'ok'); } catch { toast('تعذّر النسخ', 'bad'); } };
ACT.dmReplyTo = el => {
  const { T, m } = dmMsg(el); if (!m || !T.thread.can_send) return;
  T.reply = { id: m.id, mine: m.mine, body: (m.body || '').slice(0, 140) }; $$('.dm-m.sel').forEach(x => x.classList.remove('sel')); dmReplyBar(T);
  const ta = $('#dm-comp textarea'); if (ta) ta.focus();
};
ACT.dmReplyX = () => { const T = dmT; if (!T) return; T.reply = null; dmReplyBar(T); };
ACT.dmJump = el => {
  const t = $('.dm-m[data-mid="' + el.dataset.rid + '"]'); if (!t) return toast('الرسالة الأصلية أقدم من المعروض. اضغط «عرض رسائل أقدم».');
  t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('flash'); setTimeout(() => t.classList.remove('flash'), 1400);
};
ACT.dmEdit = async el => {
  const { T, m } = dmMsg(el); if (!m) return;
  const r = await askText('تعديل الرسالة', { label: 'نص الرسالة', min: 1, max: 2000, ok: 'حفظ', value: m.body || '', hint: 'يمكنك التعديل خلال 15 دقيقة من الإرسال، وتظهر كلمة «عُدّلت» للطرف الآخر.' }); if (!r) return;
  const x = await rpc('dm_edit_message', { p_id: m.id, p_body: r.text }); m.body = x && x.body != null ? x.body : r.text; m.edited = true; dmRepaint(T); toast('تم التعديل', 'ok');
};
ACT.dmDel = async el => {
  const { T, m } = dmMsg(el); if (!m) return;
  if (!await confirmDlg('ستُحذف هذه الرسالة من المحادثة عند الطرفين، ويظهر مكانها أنها حُذفت.', { danger: true, ok: 'حذف الرسالة', title: 'حذف الرسالة' })) return;
  await rpc('dm_delete_message', { p_id: m.id }); m.deleted = true; m.body = null; dmRepaint(T); toast('حُذفت الرسالة', 'ok');
};
ACT.dmRep = el => { const { T, m } = dmMsg(el); if (!m) return; return reportDlg('message', m.id, 'رسالة من ' + T.thread.other.name); };
ACT.dmQuick = el => { const ta = $('#dm-comp textarea'); if (!ta) return; ta.value = el.dataset.t; autosize(ta); ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch { } if (dmT) saveDraft(dmT.id, ta.value); };
ACT.dmEmoji = () => { const e = $('#dm-emo'); if (e) { e.hidden = !e.hidden; const T = dmT; if (T && T.stick) setTimeout(dmScrollEnd, 60); } };
ACT.dmEmo = el => {
  const ta = $('#dm-comp textarea'); if (!ta) return; const s = ta.selectionStart == null ? ta.value.length : ta.selectionStart, e = ta.selectionEnd == null ? s : ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + el.dataset.e + ta.value.slice(e); const p = s + el.dataset.e.length; try { ta.setSelectionRange(p, p); } catch { } autosize(ta); if (dmT) saveDraft(dmT.id, ta.value);
};
ACT.dmOlder = async () => {
  const T = dmT; if (!T || !T.msgs.length) return;
  const r = await rpc('dm_messages', { p_thread: T.id, p_before: T.msgs[0].seq, p_limit: 40, p_mark: false });
  if (!T.ctx.live()) return;
  const box = $('#dm-box'), h0 = box.scrollHeight, y = box.scrollTop;
  T.msgs = [...r.messages, ...T.msgs]; T.more = r.has_more; box.innerHTML = String(dmBox(T));
  box.scrollTop = y + box.scrollHeight - h0;
};
ACT.dmMenu = () => {
  const T = dmT; if (!T) return; const o = T.thread.other, sup = isSupport(o);
  modal('خيارات المحادثة', H`<div class="col"><button class="btn" data-act="dmGo" data-href="#/user/${o.username}">${ic('user')} عرض الملف الشخصي</button>
    <button class="btn" data-act="dmClear">${ic('trash')} حذف المحادثة من عندي</button>
    ${sup ? '' : H`<button class="btn ${T.thread.blocked_by_me ? '' : 'bad'}" data-act="dmBlock">${ic('lock')} ${T.thread.blocked_by_me ? 'إلغاء حظر ' : 'حظر '}${o.name}</button>`}</div>
    <p class="hint" style="margin-top:12px">${sup ? 'هذا حساب الدعم الرسمي للموقع: لا يمكن حظره أو الإبلاغ عنه، وهو مفتوح للجميع لتبليغ الأخطاء والشكاوى.' : 'حذف المحادثة يخفيها عندك فقط. الحظر يمنع الطرفين من المراسلة حتى تلغيه.'}</p>`, [{ label: 'إغلاق', value: undefined }]);
};
ACT.dmGo = el => { closeModal(); go(el.dataset.href); };
ACT.dmClear = async () => {
  const T = dmT; if (!T) return; closeModal();
  if (!await confirmDlg('ستختفي كل رسائل هذه المحادثة من عندك فقط. تبقى عند الطرف الآخر، وإن راسلك مجدداً تظهر الرسائل الجديدة.', { danger: true, ok: 'حذف من عندي', title: 'حذف المحادثة' })) return;
  await rpc('dm_clear', { p_thread: T.id }); toast('حُذفت المحادثة من عندك', 'ok'); go('#/messages');
};
ACT.dmBlock = async () => {
  const T = dmT; if (!T) return; closeModal(); const o = T.thread.other, was = T.thread.blocked_by_me;
  if (!was && !await confirmDlg(`لن تستطيع مراسلة ${o.name} ولن يستطيع مراسلتك حتى تلغي الحظر.`, { danger: true, ok: 'حظر', title: 'حظر العضو' })) return;
  await rpc('user_block', { p_user: o.id, p_block: !was });
  toast(was ? 'أُلغي الحظر' : 'تم الحظر', 'ok'); await dmPoll(T, true);
};
