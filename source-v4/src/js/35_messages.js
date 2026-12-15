// ======================================================================
//  الرسائل الخاصة بين الأعضاء (4.1): صندوق الوارد، المحادثة، الحظر، الإبلاغ
// ======================================================================
const tfm = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
function dayLabel(t) {
  const n = new Date(), k = dayKey(t); if (k === dayKey(n)) return 'اليوم';
  const y = new Date(n); y.setDate(n.getDate() - 1); return k === dayKey(y) ? 'أمس' : fmtDate(t);
}
const dmOn = () => !(site && site.messages_enabled === false);
function setUnreadDm(n) { if (me && me.unread_dm !== n) { me.unread_dm = n; chrome(); } }

// ---------- صندوق الوارد ----------
const dmRow = t => {
  const last = t.last.deleted ? 'حُذفت هذه الرسالة' : (t.last.mine ? 'أنت: ' : '') + (t.last.body || '');
  return H`<a class="dm-row ${t.unread ? 'unread' : ''}" href="#/messages/${t.id}">${avatar(t.other)}<div class="grow"><div class="row"><b class="dm-name">${t.other.name}</b>${t.other.role ? H`<span class="chip">${ROLE_AR[t.other.role]}</span>` : ''}${t.blocked ? H`<span class="chip">محظور</span>` : ''}<span class="sp"></span><span class="faint tiny">${ago(t.at)}</span></div><div class="dm-last ${t.unread ? '' : 'muted'} small">${last}</div></div>${t.unread ? H`<span class="badge-n" style="position:static" aria-label="${t.unread} غير مقروءة">${t.unread}</span>` : ''}</a>`;
};
route('/messages', async ctx => {
  const page = Math.max(1, +ctx.q.page || 1);
  ctx.title('الرسائل');
  const d = await rpc('dm_list', { p_page: page });
  setUnreadDm(d.unread);
  const inbox = x => x.items.length ? H`<div class="dm-list">${x.items.map(dmRow)}</div>${pager(page, x.total, 30, 'dmPage')}` : empty('لا توجد محادثات', 'افتح ملف أي عضو واضغط «مراسلة» لتبدأ محادثة.');
  if (!ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><div class="dash-top"><h1>الرسائل</h1></div>
    ${dmOn() ? '' : H`<div class="alert warn" style="margin:10px 0">المراسلة متوقفة حالياً من إدارة الموقع. تستطيع قراءة محادثاتك القديمة فقط.</div>`}
    <p class="muted small" style="margin:6px 0 14px">المحادثات خاصة بين الطرفين. لا يطّلع الطاقم على رسالة إلا إذا أبلغ أحدكما عنها.</p>
    <div id="dm-inbox">${inbox(d)}</div></div></div>`)) return;
  let sig = JSON.stringify(d);
  const iv = setInterval(async () => {
    if (document.hidden || !ctx.live()) return;
    try {
      const n = await rpc('dm_list', { p_page: page }); if (!ctx.live()) return; setUnreadDm(n.unread);
      const s = JSON.stringify(n); if (s !== sig) { sig = s; const box = $('#dm-inbox'); if (box) box.innerHTML = String(inbox(n)); }
    } catch { }
  }, 12000);
  onCleanup(() => clearInterval(iv));
}, { auth: true });
ACT.dmPage = el => go('#/messages?page=' + el.dataset.page);

// بدء محادثة من ملف عضو
ACT.dmStart = async el => {
  if (!me) return go('#/login?next=' + encodeURIComponent(location.hash));
  const r = await rpc('dm_start', { p_user: el.dataset.id }); go('#/messages/' + r.id);
};

// ---------- المحادثة ----------
let dmT = null; // حالة المحادثة المفتوحة حالياً
const dmBubble = m => m.deleted
  ? H`<div class="dm-m ${m.mine ? 'mine' : 'theirs'} gone" data-mid="${m.id}"><div class="dm-b">حُذفت هذه الرسالة</div></div>`
  : H`<div class="dm-m ${m.mine ? 'mine' : 'theirs'}" data-mid="${m.id}"><button type="button" class="dm-b" data-act="dmSel" aria-label="خيارات الرسالة">${m.body}<span class="dm-t">${tfm.format(new Date(m.at))}</span></button>
    <div class="dm-acts">${m.mine ? H`<button class="btn sm bad" data-act="dmDel">حذف</button>` : H`<button class="btn sm" data-act="dmRep">${ic('flag')} إبلاغ</button>`}<button class="btn sm" data-act="dmCopy">نسخ</button></div></div>`;
const dayChip = t => H`<div class="dm-day"><span>${dayLabel(t)}</span></div>`;
function dmBox(T) {
  let prev = '';
  const parts = T.msgs.map(m => { const k = dayKey(m.at); const sep = k !== prev ? dayChip(m.at) : ''; prev = k; return H`${sep}${dmBubble(m)}`; });
  return H`<p class="dm-note">محادثة خاصة بينكما. لا يطّلع الطاقم على رسالة إلا إذا أبلغ أحدكما عنها.</p>${T.more ? H`<div class="center"><button class="btn sm" data-act="dmOlder">عرض رسائل أقدم</button></div>` : ''}${T.msgs.length ? '' : H`<p class="muted small center" id="dm-empty" style="margin:30px 0">لا رسائل بعد. ابدأ المحادثة بتحية 👋</p>`}${parts}`;
}
const dmSig = t => [t.blocked_by_me, t.can_send, dmOn()].join('|');
function dmComposer(T) {
  const t = T.thread;
  if (!dmOn()) return H`<div class="alert warn">المراسلة متوقفة حالياً من إدارة الموقع.</div>`;
  if (t.blocked_by_me) return H`<div class="alert info row wrap-r"><span class="grow">حظرت هذا العضو، فلا يمكنك مراسلته.</span><button class="btn sm" data-act="dmBlock">إلغاء الحظر</button></div>`;
  if (!t.can_send) return H`<div class="alert info">لا يمكنك مراسلة هذا العضو.</div>`;
  return H`<form class="dm-comp" data-form="dmSend" autocomplete="off"><textarea name="body" rows="1" maxlength="2000" placeholder="اكتب رسالة…" aria-label="رسالتك" required></textarea><button class="btn primary" type="submit">إرسال</button></form>`;
}
const dmNear = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 170;
const dmScrollEnd = () => { window.scrollTo(0, document.documentElement.scrollHeight); const p = $('#dm-pill'); if (p) p.hidden = true; };
function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight + 2) + 'px'; }

route('/messages/:id', async ctx => {
  if (!UUID_RE.test(ctx.params.id)) throw mkErr('رابط غير صالح.', 'BAD_ID');
  const d = await rpc('dm_messages', { p_thread: ctx.params.id, p_limit: 40 });
  const T = dmT = { id: ctx.params.id, thread: d.thread, msgs: d.messages.slice(), more: d.has_more, last: d.last_seq, ctx, n: 0, busy: false };
  const o = d.thread.other;
  ctx.title(o.name); setUnreadDm(d.unread);
  document.body.classList.add('chatting');
  if (!ctx.show(H`<div class="dm-wrap"><div class="dm-head"><a class="icon-btn" href="#/messages" aria-label="رجوع إلى الرسائل">${ic('chevR')}</a>
      <a class="row grow" href="#/user/${o.username}" style="min-width:0">${avatar(o)}<b class="dm-name">${o.name}</b>${o.role ? H`<span class="chip">${ROLE_AR[o.role]}</span>` : ''}</a>
      <button class="icon-btn" data-act="dmMenu" aria-label="خيارات المحادثة">${ic('more')}</button></div>
    <div class="dm-box" id="dm-box" role="log" aria-live="polite">${dmBox(T)}</div>
    <div class="dm-foot"><button class="btn sm primary dm-pill" id="dm-pill" data-act="dmDown" hidden>رسائل جديدة ↓</button><div id="dm-comp">${dmComposer(T)}</div></div></div>`)) return;
  dmScrollEnd();
  const iv = setInterval(() => dmPoll(T), 4000);
  const vis = () => { if (!document.hidden) dmPoll(T, true); };
  const sc = () => { if (dmNear()) { const p = $('#dm-pill'); if (p) p.hidden = true; } };
  document.addEventListener('visibilitychange', vis); window.addEventListener('scroll', sc, { passive: true });
  onCleanup(() => { clearInterval(iv); document.removeEventListener('visibilitychange', vis); window.removeEventListener('scroll', sc); document.body.classList.remove('chatting'); if (dmT === T) dmT = null; });
}, { auth: true });

async function dmPoll(T, full) {
  if (!T.ctx.live() || T.busy || (document.hidden && !full)) return;
  T.busy = true;
  try {
    T.n++;
    const r = (full || T.n % 5 === 0) ? await rpc('dm_messages', { p_thread: T.id, p_limit: 40 }) : await rpc('dm_messages', { p_thread: T.id, p_after: T.last, p_limit: 100 });
    if (T.ctx.live()) dmApply(T, r);
  } catch (e) { if (e && e.code === 'NOT_FOUND') { T.ctx.live() && go('#/messages'); } } finally { T.busy = false; }
}
function dmApply(T, r) {
  const sig0 = dmSig(T.thread); T.thread = r.thread; setUnreadDm(r.unread);
  const have = new Map(T.msgs.map(m => [m.id, m])); const fresh = []; let changed = false;
  for (const m of r.messages) { const o = have.get(m.id); if (o) { if (o.deleted !== m.deleted) { o.deleted = m.deleted; o.body = m.body; changed = true; } } else if (m.seq > T.last) fresh.push(m); }
  if (r.last_seq > T.last) T.last = r.last_seq;
  if (dmSig(T.thread) !== sig0) { const c = $('#dm-comp'); if (c) c.innerHTML = String(dmComposer(T)); }
  if (changed) dmRepaint(T);
  if (fresh.length) dmAppend(T, fresh);
}
function dmRepaint(T) { const box = $('#dm-box'); if (!box) return; const y = window.scrollY, near = dmNear(); box.innerHTML = String(dmBox(T)); if (near) dmScrollEnd(); else window.scrollTo(0, y); }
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

FORM.dmSend = async (f, v) => {
  const T = dmT; if (!T || !T.ctx.live()) return; const body = (v.body || '').trim(); if (!body) return;
  const m = await rpc('dm_send', { p_thread: T.id, p_body: body });
  const ta = $('textarea', f); if (ta) { ta.value = ''; autosize(ta); }
  dmAppend(T, [m]); dmScrollEnd(); if (ta) ta.focus();
};
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
  const ta = e.target.closest && e.target.closest('form[data-form=dmSend] textarea'); if (!ta) return;
  if (!window.matchMedia('(pointer: fine)').matches) return; // على الهاتف: Enter سطر جديد، والإرسال بالزر
  e.preventDefault(); ta.form.requestSubmit();
});
document.addEventListener('input', e => { const ta = e.target.closest && e.target.closest('form[data-form=dmSend] textarea'); if (ta) autosize(ta); });

ACT.dmDown = () => dmScrollEnd();
ACT.dmSel = el => { const m = el.closest('.dm-m'), open = !m.classList.contains('sel'); $$('.dm-m.sel').forEach(x => x.classList.remove('sel')); if (open) m.classList.add('sel'); };
const dmMsg = el => { const T = dmT; const id = el.closest('.dm-m').dataset.mid; return { T, m: T && T.msgs.find(x => x.id === id) }; };
ACT.dmCopy = async el => { const { m } = dmMsg(el); if (!m) return; try { await navigator.clipboard.writeText(m.body || ''); toast('نُسخت الرسالة', 'ok'); } catch { toast('تعذّر النسخ', 'bad'); } };
ACT.dmDel = async el => {
  const { T, m } = dmMsg(el); if (!m) return;
  if (!await confirmDlg('ستُحذف هذه الرسالة من المحادثة عند الطرفين، ويظهر مكانها أنها حُذفت.', { danger: true, ok: 'حذف الرسالة', title: 'حذف الرسالة' })) return;
  await rpc('dm_delete_message', { p_id: m.id }); m.deleted = true; m.body = null; dmRepaint(T); toast('حُذفت الرسالة', 'ok');
};
ACT.dmRep = el => { const { T, m } = dmMsg(el); if (!m) return; return reportDlg('message', m.id, 'رسالة من ' + T.thread.other.name); };
ACT.dmOlder = async el => {
  const T = dmT; if (!T || !T.msgs.length) return;
  const r = await rpc('dm_messages', { p_thread: T.id, p_before: T.msgs[0].seq, p_limit: 40, p_mark: false });
  if (!T.ctx.live()) return;
  const h0 = document.documentElement.scrollHeight, y = window.scrollY;
  T.msgs = [...r.messages, ...T.msgs]; T.more = r.has_more; $('#dm-box').innerHTML = String(dmBox(T));
  window.scrollTo(0, y + document.documentElement.scrollHeight - h0);
};
ACT.dmMenu = () => {
  const T = dmT; if (!T) return; const o = T.thread.other;
  modal('خيارات المحادثة', H`<div class="col"><button class="btn" data-act="dmGo" data-href="#/user/${o.username}">${ic('user')} عرض الملف الشخصي</button>
    <button class="btn" data-act="dmClear">${ic('trash')} حذف المحادثة من عندي</button>
    <button class="btn ${T.thread.blocked_by_me ? '' : 'bad'}" data-act="dmBlock">${ic('lock')} ${T.thread.blocked_by_me ? 'إلغاء حظر ' : 'حظر '}${o.name}</button></div>
    <p class="hint" style="margin-top:12px">حذف المحادثة يخفيها عندك فقط. الحظر يمنع الطرفين من المراسلة حتى تلغيه.</p>`, [{ label: 'إغلاق', value: undefined }]);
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
