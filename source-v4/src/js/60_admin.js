// ======================================================================
//  لوحة المالك: نظرة عامة، المستخدمون، الدعوات، الناشرون والثقة، الأعمال، الطلبات، الإعدادات، السجل، الصحة
// ======================================================================
const OWNER = { role: ['owner'], auth: true };
const ADMIN_TABS = [['overview', 'نظرة عامة'], ['users', 'المستخدمون'], ['invites', 'الدعوات'], ['requests', 'طلبات النشر'], ['pro', 'الاشتراكات والجوائز'], ['publishers', 'الناشرون والثقة'], ['mangas', 'الأعمال'], ['import', 'استيراد مانجا'], ['rights', 'التراخيص'], ['settings', 'الإعدادات'], ['audit', 'سجل الإدارة'], ['health', 'الصحة']];
const ACTION_AR = { 'ai.key_set': 'حفظ مفتاح الذكاء الاصطناعي', 'ai.key_clear': 'حذف مفتاح الذكاء الاصطناعي', 'invite.create': 'إنشاء دعوة', 'invite.revoke': 'إلغاء دعوة', 'user.role': 'تغيير رتبة', 'user.suspend': 'إيقاف عضو', 'user.unsuspend': 'إلغاء إيقاف', 'trust.override': 'تعديل ثقة ناشر', 'manga.feature': 'تمييز مانجا', 'manga.unfeature': 'إلغاء تمييز', 'manga.archive': 'أرشفة مانجا', 'manga.purge': 'حذف نهائي', 'chapter.archive': 'أرشفة فصل', 'chapter.restore': 'استعادة فصل للمراجعة', 'pubreq.approve': 'قبول طلب نشر', 'pubreq.reject': 'رفض طلب نشر', 'genre.add': 'إضافة تصنيف', 'genre.remove': 'حذف تصنيف', 'report.confirmed': 'تأكيد بلاغ', 'report.unconfirmed': 'بلاغ غير مؤكد', 'report.closed': 'إغلاق بلاغ', 'report.reviewing': 'بلاغ قيد الفحص', 'manga.import': 'استيراد مانجا بالروابط', 'manga.quick': 'رفع سريع', 'manga.pro': 'جعل مانجا Pro', 'manga.unpro': 'فتح مانجا للجميع', 'pro.codes': 'توليد أكواد اشتراك', 'pro.approve': 'قبول اشتراك', 'pro.reject': 'رفض اشتراك', 'pro.grant': 'تفعيل اشتراك لعضو', 'pro.revoke': 'إيقاف اشتراك', 'reel.delete': 'حذف ريل', 'reel.hide': 'إخفاء ريل', 'reel.unhide': 'إظهار ريل', 'comment.hide': 'إخفاء تعليق', 'comment.unhide': 'إظهار تعليق', 'user.age': 'تحديد فئة عمرية لعضو', 'manga.rating': 'تغيير الفئة العمرية لمانجا' };
ACTION_AR['manga.rights'] = 'تعديل ترخيص مانجا';
Object.assign(ACTION_AR, { 'user.age_face': 'فحص عمر بالكاميرا', 'gift.grant': 'إرسال جائزة', 'gift.config': 'تعديل الجوائز' });
const actAr = a => ACTION_AR[a] || (a.startsWith('settings.') ? 'تعديل إعداد: ' + a.slice(9) : a);
const adminTabs = cur => H`<a class="btn primary" href="#/quick" id="quickbtn" style="width:100%;margin-top:8px">${ic('upload')} رفع سريع للمانجا من الهاتف</a><div class="tabs" role="tablist">${ADMIN_TABS.map(([k, t]) => H`<a role="tab" href="#/admin?tab=${k}" aria-selected="${k === cur}">${t}</a>`)}</div>`;

// سجلّ المكتبة: مصدر كل عمل وحالة ترخيصه (الناقصة أولاً)
let RL_ROWS = [];
async function tabRights() {
  RL_ROWS = await rpc('rights_list') || [];
  const miss = RL_ROWS.filter(r => !rightsDeclared(r.rights)).length;
  return H`<div class="panel"><h2>المصدر والترخيص</h2><p class="muted small">${miss ? numStr(miss) + ' عمل بلا ترخيص محدد (التحديد اختياري، لكنه شرط لـPro).' : 'كل الأعمال محدد ترخيصها.'}</p>
    <div class="col" style="gap:8px;margin-top:12px">${RL_ROWS.map((r, i) => H`<div class="q-item"><div class="grow"><b>${r.title}</b><div class="small" style="color:${r.rights === 'waiting' ? 'var(--warn)' : rightsDeclared(r.rights) ? 'var(--ok)' : 'var(--muted)'}">${RIGHTS_AR[r.rights]}${r.license ? ' · ' + r.license : ''}</div>${r.source ? H`<div class="faint tiny">${r.source}</div>` : ''}${r.note ? H`<div class="faint tiny">${r.note}</div>` : ''}</div><button class="btn sm" data-act="rightsEdit" data-i="${i}">تعديل</button></div>`)}</div></div>`;
}
ACT.rightsEdit = async el => {
  const r = RL_ROWS[+el.dataset.i]; if (!r) return;
  const v = await modal('ترخيص «' + r.title + '»', rightsFields('adm', r), [{ label: 'إلغاء', value: undefined }, { label: 'حفظ', cls: 'primary', collect: bg => Object.fromEntries(['rights', 'license', 'rights_note', 'source'].map(n => [n, ($('[name=' + n + ']', bg) || {}).value || ''])) }]);
  if (!v) return;
  await saveRights(r.id, v); toast('حُفظ الترخيص', 'ok'); render();
};
route('/admin', async ctx => {
  const tab = ADMIN_TABS.find(t => t[0] === ctx.q.tab) ? ctx.q.tab : 'overview';
  ctx.title('الإدارة');
  const body = await ({ overview: tabOverview, users: tabUsers, invites: tabInvites, requests: tabRequests, pro: tabPro, publishers: tabPublishers, mangas: tabMangas, import: tabImport, settings: tabSettings, audit: tabAudit, health: tabHealth, rights: tabRights })[tab](ctx);
  ctx.show(H`<div class="page"><div class="wrap"><h1>لوحة الإدارة</h1>${adminTabs(tab)}${body}</div></div>`);
  if (tab === 'settings') wmPrevPaint();
}, OWNER);
const pgq = (el, tab) => { const { q } = parseHash(); q.page = el.dataset.page; go('#/admin' + qs(q)); };
ACT.admPage = el => pgq(el);

// ----- نظرة عامة -----
async function tabOverview() {
  const s = await rpc('admin_stats');
  const tile = (n, t, href) => H`<a class="stat" ${href ? raw('href="' + href + '"') : ''} style="display:block"><b>${n}</b><span>${t}</span></a>`;
  const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
  return H`<div class="stats">${tile(s.pending_manga + s.pending_chapters, 'بانتظار المراجعة', '#/review')}${tile(s.open_reports, 'بلاغات مفتوحة', '#/review/reports')}${tile(s.publisher_requests, 'طلبات نشر', '#/admin?tab=requests')}${tile(s.hidden_comments, 'تعليقات مخفية', '#/review/comments?f=hidden')}${tile(s.signups_7d, 'تسجيلات آخر 7 أيام')}</div>
    <div class="split"><div class="panel"><h2>المحتوى</h2><div class="muted">مانجا: ${Object.entries(s.mangas || {}).map(([k, v]) => v + ' ' + (STATUS_AR[k] || k)).join(' · ') || '—'}</div><div class="muted" style="margin-top:6px">فصول: ${Object.entries(s.chapters || {}).map(([k, v]) => v + ' ' + (STATUS_AR[k] || k)).join(' · ') || '—'}</div><div class="muted" style="margin-top:6px">التقييمات: ${s.ratings} · التعليقات: ${s.comments} · المشاهدات: ${fmtN(s.views_total)} (آخر 7 أيام: ${fmtN(s.views_7d)})</div></div>
    <div class="panel"><h2>المجتمع</h2><div class="muted">الأعضاء: ${sum(s.users)} (${Object.entries(s.users || {}).map(([k, v]) => v + ' ' + ROLE_AR[k]).join(' · ')})</div><div style="margin-top:8px" class="row wrap-r">${Object.entries(s.trust || {}).map(([k, v]) => H`<span>${trustChip(k)} ${v}</span>`)}</div></div></div>`;
}

// ----- المستخدمون -----
async function tabUsers(ctx) {
  const q = ctx.q.q || '', role = ctx.q.role || 'all', page = Math.max(1, +ctx.q.page || 1);
  const d = await load(ctx, 'admin_users', { p_q: q, p_role: role, p_page: page });
  return H`<form class="row wrap-r" data-form="admFilter" data-tab="users" style="margin-bottom:12px"><input type="search" name="q" value="${q}" placeholder="بحث بالاسم أو البريد" style="flex:1;min-width:180px"><select name="role" style="width:auto"><option value="all">كل الرتب</option>${Object.entries(ROLE_AR).map(([k, v]) => H`<option value="${k}" ${role === k ? 'selected' : ''}>${v}</option>`)}</select><button class="btn">بحث</button></form>
    <div class="tscroll"><table class="t"><thead><tr><th>العضو</th><th>الرتبة</th><th>الفئة العمرية</th><th>آخر ظهور</th><th>الحالة</th><th></th></tr></thead><tbody>${d.items.map(u => H`<tr data-uid="${u.id}" data-uname="${u.name}" data-login="${u.username}"><td><a href="#/user/${u.username}"><b>${u.name}</b></a><div class="faint tiny" dir="ltr" style="text-align:start">${u.email}</div></td><td><span class="chip">${ROLE_AR[u.role]}</span></td><td>${u.role === 'owner' ? H`<span class="muted small">يرى كل شيء</span>` : H`<button class="btn sm ${u.age_band && u.age_band !== 'unknown' ? '' : 'ghost'}" data-act="admAge" data-band="${u.age_band || 'unknown'}" title="تغيير الفئة العمرية">${AGE_BAND_AR[u.age_band] || AGE_BAND_AR.unknown}</button>${u.age_method === 'face' ? H`<div class="faint tiny">بفحص الوجه</div>` : ''}`}</td><td class="faint small">${u.last_seen ? ago(u.last_seen) : '—'}</td>
      <td>${u.suspended ? H`<span class="chip" style="color:var(--bad)">موقوف</span><div class="faint tiny">${u.suspend_reason || ''}</div>` : H`<span class="muted small">نشط</span>`}</td>
      <td>${u.role === 'owner' ? '' : H`<div class="row wrap-r" style="gap:6px"><button class="btn sm" data-act="admGift">🎁 جائزة</button><button class="btn sm" data-act="admRole" data-role="${u.role}">الرتبة</button>${u.suspended ? H`<button class="btn sm" data-act="admUnsuspend">رفع الإيقاف</button>` : H`<button class="btn sm bad" data-act="admSuspend">إيقاف</button>`}</div>`}</td></tr>`)}</tbody></table></div>
    ${pager(page, d.total, 30, 'admPage')}`;
}
ACT.admAge = async el => {
  const tr = el.closest('tr'); const cur = el.dataset.band;
  const r = await modal('الفئة العمرية لـ ' + tr.dataset.uname, H`<div class="field"><label for="ag">الفئة</label><select id="ag">${Object.entries(AGE_BAND_AR).map(([k, v]) => H`<option value="${k}" ${k === cur ? 'selected' : ''}>${v}${k === 'unknown' ? ' (للجميع فقط)' : k === 'under16' ? ' (للجميع فقط + تغطية الشتائم)' : k === 'teen' ? ' (حتى فئة 16)' : ' (كل شيء)'}</option>`)}</select></div><div class="field"><label for="agr">السبب (يُسجَّل)</label><input id="agr" maxlength="200"></div><p class="hint">لا تُحفظ أي صورة للوجه. يُسجَّل فقط أنك حددت الفئة.</p>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'حفظ', cls: 'primary', collect: bg => ({ band: $('#ag', bg).value, reason: $('#agr', bg).value.trim() }) }]);
  if (!r || r.band === cur) return; await rpc('admin_set_age', { p_user: tr.dataset.uid, p_band: r.band, p_reason: r.reason || null }); toast('حُدّثت الفئة العمرية', 'ok'); render();
};
FORM.admFilter = (f, v) => go('#/admin' + qs({ tab: f.dataset.tab, q: v.q, role: v.role === 'all' ? '' : v.role, trust: v.trust === 'all' ? '' : v.trust, status: v.status === 'all' ? '' : v.status }));
ACT.admRole = async el => {
  const tr = el.closest('tr'); const cur = el.dataset.role;
  const r = await modal('تغيير رتبة ' + tr.dataset.uname, H`<div class="field"><label for="ar">الرتبة الجديدة</label><select id="ar">${['user', 'publisher', 'reviewer'].map(k => H`<option value="${k}" ${k === cur ? 'selected' : ''}>${ROLE_AR[k]}</option>`)}</select></div><div class="field"><label for="arr">السبب (يُسجَّل)</label><input id="arr" maxlength="200"></div><p class="hint">لا يمكن منح رتبة المالك لأحد.</p>`, [{ label: 'إلغاء', value: undefined }, { label: 'حفظ', cls: 'primary', collect: bg => ({ role: $('#ar', bg).value, reason: $('#arr', bg).value.trim() }) }]);
  if (!r || r.role === cur) return; await rpc('admin_set_role', { p_user: tr.dataset.uid, p_role: r.role, p_reason: r.reason || null }); toast('تم تغيير الرتبة', 'ok'); render();
};
ACT.admSuspend = async el => {
  const tr = el.closest('tr');
  const r = await modal('إيقاف ' + tr.dataset.uname, H`<div class="field"><label for="sh">المدة</label><select id="sh"><option value="24">يوم</option><option value="72">3 أيام</option><option value="168">أسبوع</option><option value="720">30 يوماً</option><option value="">دائم</option></select></div><div class="field"><label for="sr">السبب (يراه العضو)</label><input id="sr" maxlength="200" autofocus></div>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'إيقاف', cls: 'bad', collect: bg => { const reason = $('#sr', bg).value.trim(); if (reason.length < 3) { $('#sr', bg).focus(); return false; } const h = $('#sh', bg).value; return { hours: h === '' ? null : +h, reason }; } }]);
  if (!r) return; await rpc('admin_suspend', { p_user: tr.dataset.uid, p_hours: r.hours, p_reason: r.reason }); toast('أُوقف الحساب', 'ok'); render();
};
ACT.admUnsuspend = async el => { await rpc('admin_suspend', { p_user: el.closest('tr').dataset.uid, p_hours: 0, p_reason: null }); toast('رُفع الإيقاف', 'ok'); render(); };

// ----- الدعوات -----
async function tabInvites(ctx) {
  const list = await load(ctx, 'invite_list');
  const stOf = i => i.used ? 'مستخدمة' : i.revoked ? 'ملغاة' : i.expired ? 'منتهية' : 'فعّالة';
  return H`<div class="split"><form class="panel" data-form="invCreate"><h2>دعوة جديدة</h2><p class="muted small">الحسابات في الموقع مغلقة. كل حساب يحتاج دعوة تحدد رتبته. يظهر الرمز مرة واحدة فقط، فانسخه عند إنشائه.</p>
      <div class="field"><label for="ir">الرتبة</label><select id="ir" name="role"><option value="publisher">ناشر</option><option value="reviewer">مراجع</option><option value="user">عضو</option></select></div>
      <div class="field"><label for="in">ملاحظة (لمن هذه الدعوة؟)</label><input id="in" name="note" maxlength="80"></div>
      <div class="field"><label for="id">صلاحيتها</label><select id="id" name="days"><option value="1">يوم</option><option value="3">3 أيام</option><option value="7" selected>7 أيام</option><option value="30">30 يوماً</option></select></div>
      <button class="btn primary" type="submit">إنشاء الدعوة</button><div id="invout"></div></form>
    <div class="panel"><h2>الدعوات (${list.length})</h2>${list.length ? list.map(i => H`<div class="opt-row" data-iid="${i.id}"><div class="tx"><b>${ROLE_AR[i.role]}</b> <span class="chip">${stOf(i)}</span><div class="muted small">${i.note || ''}${i.used_by ? ' · استخدمها: ' + i.used_by : ''}</div><div class="faint tiny">${fmtDate(i.created_at)} · تنتهي ${fmtDate(i.expires_at)}</div></div>${!i.used && !i.revoked && !i.expired ? H`<button class="btn sm bad" data-act="invRevoke">إلغاء</button>` : ''}</div>`) : H`<p class="muted">لا دعوات.</p>`}</div></div>`;
}
FORM.invCreate = async (f, v) => {
  const r = await rpc('invite_create', { p_role: v.role, p_note: v.note, p_days: +v.days });
  const link = location.origin + location.pathname + '#/join?code=' + encodeURIComponent(r.code);
  $('#invout', f).innerHTML = H`<div style="margin-top:14px"><div class="lbl">رمز الدعوة (يظهر مرة واحدة)</div><div class="codebox" id="invcode">${r.code}</div><div class="row" style="margin-top:8px"><button type="button" class="btn sm" data-act="copyTxt" data-t="${r.code}">${ic('copy')} نسخ الرمز</button><button type="button" class="btn sm" data-act="copyTxt" data-t="${link}">${ic('link')} نسخ رابط التسجيل</button></div></div>`.toString();
  toast('أُنشئت الدعوة', 'ok');
};
ACT.copyTxt = async el => { try { await navigator.clipboard.writeText(el.dataset.t); toast('نُسخ', 'ok'); } catch { prompt('انسخ:', el.dataset.t); } };
ACT.invRevoke = async el => { if (!await confirmDlg('إلغاء هذه الدعوة نهائياً؟', { danger: true, ok: 'إلغاء الدعوة' })) return; await rpc('invite_revoke', { p_id: el.closest('[data-iid]').dataset.iid }); toast('أُلغيت الدعوة', 'ok'); render(); };

// ----- طلبات النشر -----
async function tabRequests() {
  const l = await rpc('pubreq_list');
  return l.length ? H`${l.map(r => H`<div class="panel" data-uid="${r.user_id}"><div class="row wrap-r"><a href="#/user/${r.username}"><b>${r.name}</b></a><span class="chip">${r.status === 'pending' ? 'بانتظار القرار' : r.status === 'approved' ? 'مقبول' : 'مرفوض'}</span><span class="faint tiny">${ago(r.at)}</span></div><p style="margin:8px 0;white-space:pre-wrap">${r.message}</p>${r.note ? H`<div class="muted small">ملاحظة القرار: ${r.note}</div>` : ''}
    ${r.status === 'pending' ? H`<div class="row"><button class="btn ok sm" data-act="reqApprove">قبول (يصبح ناشراً)</button><button class="btn sm bad" data-act="reqReject">رفض</button></div>` : ''}</div>`)}` : empty('لا طلبات', 'ستظهر هنا طلبات الأعضاء الراغبين بالنشر.');
}
ACT.reqApprove = async el => { await rpc('pubreq_decide', { p_user: el.closest('[data-uid]').dataset.uid, p_approve: true, p_note: null }); toast('أصبح ناشراً', 'ok'); render(); };
ACT.reqReject = async el => { const r = await askText('رفض الطلب', { label: 'سبب الرفض (يراه صاحب الطلب)', min: 3, ok: 'رفض', danger: true }); if (!r) return; await rpc('pubreq_decide', { p_user: el.closest('[data-uid]').dataset.uid, p_approve: false, p_note: r.text }); toast('رُفض الطلب', 'ok'); render(); };

// ----- الناشرون والثقة -----
async function tabPublishers(ctx) {
  const q = ctx.q.q || '', trust = ctx.q.trust || 'all', page = Math.max(1, +ctx.q.page || 1);
  const d = await load(ctx, 'admin_publishers', { p_q: q, p_trust: trust, p_page: page });
  return H`<div class="alert info small" style="margin-bottom:12px">يُحسب المستوى تلقائياً من قرارات المراجعة النهائية والبلاغات <b>المؤكدة</b> فقط. أي تعديل يدوي يتطلب سبباً ويُسجَّل. الزوار لا يرون إلا شارة التوثيق للناشر الأخضر.</div>
    <form class="row wrap-r" data-form="admFilter" data-tab="publishers" style="margin-bottom:12px"><input type="search" name="q" value="${q}" placeholder="بحث بالاسم" style="flex:1;min-width:160px"><select name="trust" style="width:auto"><option value="all">كل المستويات</option>${Object.entries(TRUST_AR).map(([k, v]) => H`<option value="${k}" ${trust === k ? 'selected' : ''}>${v}</option>`)}</select><button class="btn">بحث</button></form>
    ${d.items.length ? d.items.map(p => H`<div class="panel" data-uid="${p.id}" data-uname="${p.team || p.name}" data-auto="${p.trust_auto}" data-ovr="${p.trust_override || ''}"><div class="row wrap-r" style="gap:10px"><a href="#/publisher/${p.username}"><b>${p.team || p.name}</b></a>${trustChip(p.trust)}${p.trust_override ? H`<span class="chip">يدوي (تلقائي: ${TRUST_AR[p.trust_auto]})</span>` : ''}<span class="sp"></span><button class="btn sm" data-act="admTrust">تعديل المستوى</button></div>
      <div class="muted small" style="margin-top:6px">${p.mangas} مانجا · مقبول ${p.stats.approved} · مرفوض ${p.stats.rejected} · مخالفات ${p.stats.violations} · بلاغات مؤكدة ${p.stats.confirmed_reports} · فصول منشورة ${p.stats.chapters_published}${p.stats.acceptance != null ? ' · قبول ' + Math.round(p.stats.acceptance * 100) + '%' : ''}</div>
      ${p.trust_override_reason ? H`<div class="small" style="margin-top:4px">سبب التعديل اليدوي: ${p.trust_override_reason}</div>` : ''}</div>`) : empty('لا ناشرين', '')}${pager(page, d.total, 30, 'admPage')}`;
}
ACT.admTrust = async el => {
  const p = el.closest('[data-uid]');
  const r = await modal('تعديل مستوى ' + p.dataset.uname, H`<div class="field"><label for="tl">المستوى</label><select id="tl"><option value="">تلقائي (إزالة التعديل اليدوي)</option>${Object.entries(TRUST_AR).map(([k, v]) => H`<option value="${k}" ${p.dataset.ovr === k ? 'selected' : ''}>${v}</option>`)}</select></div><div class="field"><label for="tr">السبب (إلزامي ويُسجَّل)</label><textarea id="tr" maxlength="300" autofocus></textarea></div>`,
    [{ label: 'إلغاء', value: undefined }, { label: 'حفظ', cls: 'primary', collect: bg => { const reason = $('#tr', bg).value.trim(); if (reason.length < 5) { $('#tr', bg).focus(); return false; } return { level: $('#tl', bg).value || null, reason }; } }]);
  if (!r) return; await rpc('trust_override', { p_user: p.dataset.uid, p_level: r.level, p_reason: r.reason }); toast('تم التعديل', 'ok'); render();
};

// ----- الأعمال -----
async function tabMangas(ctx) {
  if (ctx.q.m && UUID_RE.test(ctx.q.m)) return mangaChapters(ctx.q.m);
  const q = ctx.q.q || '', status = ctx.q.status || 'all', page = Math.max(1, +ctx.q.page || 1);
  const d = await load(ctx, 'admin_manga_list', { p_q: q, p_status: status, p_page: page });
  return H`<form class="row wrap-r" data-form="admFilter" data-tab="mangas" style="margin-bottom:12px"><input type="search" name="q" value="${q}" placeholder="اسم المانجا" style="flex:1;min-width:160px"><select name="status" style="width:auto"><option value="all">كل الحالات</option>${['draft', 'pending', 'changes_requested', 'approved', 'archived'].map(k => H`<option value="${k}" ${status === k ? 'selected' : ''}>${STATUS_AR[k]}</option>`)}</select><button class="btn">بحث</button></form>
    ${d.items.length ? d.items.map(m => H`<div class="q-item" data-mid="${m.id}" data-title="${m.title}">${cover(m, { print: false })}<div class="grow"><b>${m.title}</b> ${stChip(m.status)}${m.featured ? H` <span class="chip on">مميزة</span>` : ''}<div class="muted small">${m.publisher} · ${m.chapters} فصل منشور${m.pending_chapters ? ' · ' + m.pending_chapters + ' بالمراجعة' : ''} · ${fmtN(m.views)} مشاهدة</div>
      <div class="row wrap-r" style="margin-top:6px;gap:6px"><a class="btn sm" href="#/admin?tab=mangas&m=${m.id}">الفصول</a><a class="btn sm ghost" href="#/${m.status === 'approved' ? 'manga' : 'review/manga'}/${m.id}">فتح</a>${m.status === 'approved' ? H`<button class="btn sm" data-act="admFeature" data-on="${m.featured ? 0 : 1}">${m.featured ? 'إلغاء التمييز' : 'تمييز في الرئيسية'}</button>` : ''}${m.status !== 'archived' ? H`<button class="btn sm bad" data-act="admArchive">أرشفة</button>` : ''}</div></div></div>`).map(x => H`<div style="margin-bottom:10px">${x}</div>`) : empty('لا أعمال', '')}${pager(page, d.total, 30, 'admPage')}`;
}
async function mangaChapters(id) {
  const d = await rpc('pub_manga_detail', { p_id: id }); const chs = [...d.chapters, ...(d.archived_chapters || [])].sort((a, b) => a.number - b.number);
  return H`<a class="muted small" href="#/admin?tab=mangas">← كل الأعمال</a><h2 style="margin:8px 0">${d.manga.title} ${stChip(d.manga.status)}</h2>
    <div class="ch-list">${chs.map(c => H`<div class="li" data-cid="${c.id}" data-num="${numStr(c.number)}"><span class="num">${numStr(c.number)}</span><span class="grow"><b>${c.title}</b> ${stChip(c.status)}</span><span class="faint tiny">${c.pages} صفحة</span><a class="btn sm ghost" href="#/read/${c.id}">قراءة</a>${c.status !== 'archived' ? H`<button class="btn sm bad" data-act="admChArchive">أرشفة</button>` : H`<button class="btn sm" data-act="admChRestore">استعادة للمراجعة</button>`}</div>`)}</div>`;
}
ACT.admFeature = async el => { await rpc('admin_manga_action', { p_id: el.closest('[data-mid]').dataset.mid, p_action: +el.dataset.on ? 'feature' : 'unfeature', p_reason: null }); toast('تم', 'ok'); render(); };
ACT.admArchive = async el => { const r = await askText('أرشفة المانجا', { label: 'سبب الأرشفة (إلزامي، يصل للناشر ويُسجَّل)', min: 5, ok: 'أرشفة', danger: true, hint: 'تختفي المانجا عن الزوار فوراً، ويمكن استعادتها من الأرشيف.' }); if (!r) return; await rpc('admin_manga_action', { p_id: el.closest('[data-mid]').dataset.mid, p_action: 'archive', p_reason: r.text }); toast('أُرشفت المانجا', 'ok'); render(); };
ACT.admChRestore = async el => { if (!await confirmDlg('سيعود الفصل إلى طابور المراجعة ويُبلَّغ الناشر، ولا يظهر للقرّاء قبل أن يوافق عليه مراجع. متابعة؟', { ok: 'استعادة', title: 'استعادة الفصل' })) return; await rpc('admin_chapter_action', { p_id: el.closest('[data-cid]').dataset.cid, p_action: 'restore' }); toast('أُعيد الفصل إلى المراجعة', 'ok'); render(); };
ACT.admChArchive = async el => { const r = await askText('أرشفة الفصل', { label: 'سبب الأرشفة (إلزامي)', min: 5, ok: 'أرشفة', danger: true }); if (!r) return; await rpc('admin_chapter_action', { p_id: el.closest('[data-cid]').dataset.cid, p_action: 'archive', p_reason: r.text }); toast('أُرشف الفصل', 'ok'); render(); };

// ----- الإعدادات -----
async function tabSettings() {
  const s = await rpc('settings_get');
  const keySt = await rpc('ai_key_status').catch(() => ({ set: false }));
  const num = (k, label, hint, step) => H`<div class="field"><label for="s_${k}">${label}</label><input id="s_${k}" name="${k}" type="number" step="${step || 1}" value="${s[k]}" dir="ltr">${hint ? H`<div class="hint">${hint}</div>` : ''}</div>`;
  const tog = (k, label, hint) => H`<label class="opt-row"><div class="tx"><b>${label}</b><div class="muted small">${hint}</div></div><input type="checkbox" name="${k}" ${s[k] ? 'checked' : ''}></label>`;
  return H`<form class="panel" data-form="saveSettings"><h2>إعدادات الموقع</h2>
    <div class="field"><label for="s_site_name">اسم الموقع</label><input id="s_site_name" name="site_name" value="${s.site_name}" maxlength="40"></div>
    ${tog('open_signup', 'فتح التسجيل للجميع', 'مفتوح افتراضياً: أي شخص ينشئ حسابه بنفسه. عند إغلاقه لا ينشئ حساباً إلا من لديه دعوة.')}${tog('comments_enabled', 'تفعيل التعليقات', 'إيقافه يخفي التعليقات ويمنع إضافة جديدة.')}
    <div class="field" style="margin-top:12px"><label for="s_review_chapters">مراجعة الفصول</label><select id="s_review_chapters" name="review_chapters"><option value="all" ${s.review_chapters === 'all' ? 'selected' : ''}>مراجعة كل الفصول</option><option value="new_only" ${s.review_chapters === 'new_only' ? 'selected' : ''}>الناشر الموثوق (الأخضر) تُنشر فصوله الجديدة مباشرة بعد قبول مانجته</option></select><div class="hint">المانجا الجديدة تُراجع دائماً مهما كانت الثقة.</div></div>
    ${num('required_approvals', 'عدد الموافقات المطلوبة', 'من 1 إلى 5. المالك يحسم القرار فوراً دائماً.')}${num('min_pages', 'أقل عدد صفحات للفصل', '')}${num('max_pages', 'أكثر عدد صفحات للفصل', '')}
    <h3 style="margin:16px 0 8px">عتبات مستوى ثقة الناشر</h3>${num('trust_purple_min', 'فصول مقبولة للوصول للبنفسجي', '')}${num('trust_green_min', 'فصول مقبولة للوصول للأخضر', '')}${num('trust_purple_rate', 'أقل نسبة قبول للبنفسجي', 'من 0.1 إلى 1', 0.05)}${num('trust_green_rate', 'أقل نسبة قبول للأخضر', 'من 0.1 إلى 1', 0.05)}${num('trust_red_strikes', 'مخالفات مؤكدة للوصول للأحمر', '')}
    <h3 style="margin:16px 0 8px">الرسائل والريلز</h3>
    ${tog('skin_picker_all', 'السماح للجميع بتغيير شكل الواجهة', 'متوقف: أنت وحدك تبدّل الأشكال من زر الهاتف أعلى الصفحة، والبقية يأخذ الموقع عندهم شكل هواتفهم تلقائياً.')}
    ${tog('messages_enabled', 'تفعيل الرسائل الخاصة', 'إيقافه يخفي الرسائل ويمنع الإرسال. لا تُحذف المحادثات.')}${tog('reels_enabled', 'تفعيل الريلز', 'إيقافه يخفي الريلز ويمنع النشر. لا يُحذف شيء.')}
    <div class="field" style="margin-top:12px"><label for="s_reels_who">من يستطيع نشر ريل؟</label><select id="s_reels_who" name="reels_who"><option value="everyone" ${s.reels_who === 'everyone' ? 'selected' : ''}>كل الأعضاء</option><option value="publishers" ${s.reels_who === 'publishers' ? 'selected' : ''}>الناشرون فقط</option></select></div>
    ${num('reels_per_day', 'أقصى عدد ريلز للعضو في اليوم', 'من 1 إلى 50.')}
    <h3 style="margin:16px 0 8px">حدود الريلز حسب مستوى الحساب</h3>
    <p class="muted small">المستويات: «عضو» = أي عضو عادي (ولا يملك صلاحية ناشر). «ناشر» = ناشر نشط أو جديد. «الأقوى» = الناشر الأخضر (الموثوق) والمراجعون والمالك. الفيديو: العضو والناشر الأبيض بنفس الحد، والناشر البنفسجي «المتوسط»، والأخضر «الأقوى».</p>
    <div class="split">${num('reel_pages_user', 'مانجا سريعة: أقصى صفحات للعضو', 'من 4 إلى 50.')}${num('reel_pages_pub', 'مانجا سريعة: أقصى صفحات للناشر', 'من 4 إلى 50.')}${num('reel_pages_top', 'مانجا سريعة: أقصى صفحات للأقوى', 'من 4 إلى 50.')}</div>
    <div class="split">${num('reel_video_user', 'فيديو: أقصى مدة للعضو (ثواني)', '180 = 3 دقائق.')}${num('reel_video_mid', 'فيديو: أقصى مدة للمتوسط (ثواني)', '300 = 5 دقائق.')}${num('reel_video_top', 'فيديو: أقصى مدة للأقوى (ثواني)', '900 = 15 دقيقة. من 10 إلى 1800.')}</div>
    <div class="split">${num('reel_video_mb', 'أقصى حجم للفيديو (ميغابايت)', 'من 5 إلى 50. الباقة المجانية في Supabase تسمح بـ 50 كحد أعلى للملف الواحد. يُضغط الفيديو تلقائياً ليناسب هذا الحجم.')}${num('reel_videos_per_day', 'أقصى فيديوهات للعضو في اليوم', 'من 1 إلى 20.')}</div>
    <h3 style="margin:16px 0 8px">الفئات العمرية وحماية القرّاء</h3>
    ${tog('age_gate_on', 'تفعيل نظام الفئات العمرية', 'عند الإيقاف يرى الجميع كل شيء. عند التفعيل: للجميع / من 16 / من 18، ويُحجب ما فوق فئة القارئ (العمل والصفحات والصور نفسها).')}
    <div class="field" style="margin-top:12px"><label for="s_age_unverified_level">ما الذي يراه الزائر أو من لم تُحدَّد فئته؟</label><select id="s_age_unverified_level" name="age_unverified_level"><option value="0" ${+s.age_unverified_level === 0 ? 'selected' : ''}>الأعمال المناسبة للجميع فقط (الأكثر أماناً)</option><option value="1" ${+s.age_unverified_level === 1 ? 'selected' : ''}>حتى فئة 16</option></select><div class="hint">المالك والمراجعون يرون كل شيء دائماً. فئة العضو تحددها أنت من تبويب «الأعضاء».</div></div>
    <div class="field"><label for="s_profanity_words">كلمات الشتائم التي تُغطّى بالأسود لمن هم تحت 16</label><textarea id="s_profanity_words" name="profanity_words" rows="5" style="min-height:110px">${(s.profanity_words || []).join('\n')}</textarea><div class="hint">كلمة في كل سطر (أو افصل بفاصلة). تُغطّى أيضاً مع التشكيل والتطويل والحروف المكررة وبادئات مثل «و»، «ال»، «ب». يبقى النص الأصلي محفوظاً كما كتبه صاحبه، والتغطية للعرض فقط.</div></div>
    <h3 style="margin:16px 0 8px">العلامة المائية (طبقة واحدة لكل الصفحات)</h3>
    <p class="muted small">تُرسم فوق الصفحات كطبقة منفصلة ولا تُدمج في الصور نفسها، لذلك تغييرها هنا يغيّر كل الفصول فوراً، وتبقى الصور الأصلية سليمة.</p>
    <div class="split"><div>
      ${tog('wm_on', 'إظهار العلامة المائية', 'إيقافها يخفيها من كل الصفحات.')}
      <div class="field"><label for="s_wm_scope">أين تظهر؟</label><select id="s_wm_scope" name="wm_scope"><option value="all" ${s.wm_scope !== 'external' ? 'selected' : ''}>على كل الصفحات</option><option value="external" ${s.wm_scope === 'external' ? 'selected' : ''}>فقط على الصفحات المضافة بالروابط (الخارجية)</option></select></div>
      <div class="field"><label for="s_wm_text">نص العلامة (فارغ = اسم الموقع)</label><input id="s_wm_text" name="wm_text" value="${s.wm_text || ''}" maxlength="40"></div>
      <div class="field"><label for="s_wm_image">أو رابط صورة الشعار (https، اختياري)</label><input id="s_wm_image" name="wm_image" value="${s.wm_image || ''}" dir="ltr" placeholder="https://…/logo.png"><div class="hint">إن وُجد رابط صورة تُعرض الصورة بدل النص.</div></div>
      <div class="field"><label for="s_wm_pos">المكان</label><select id="s_wm_pos" name="wm_pos">${[['br', 'أسفل اليمين'], ['bl', 'أسفل اليسار'], ['tr', 'أعلى اليمين'], ['tl', 'أعلى اليسار'], ['c', 'الوسط'], ['tile', 'مكرّرة على كامل الصفحة']].map(([k, v]) => H`<option value="${k}" ${s.wm_pos === k ? 'selected' : ''}>${v}</option>`)}</select></div>
      ${num('wm_opacity', 'الشفافية (0.05 خفيفة جداً إلى 1 كاملة)', '', 0.05)}${num('wm_size', 'الحجم (من 5 إلى 60)', '')}
    </div><div><div class="lbl">معاينة مباشرة</div><div class="wmprev" id="wmprev" aria-hidden="true"></div></div></div>
    <h3 style="margin:16px 0 8px">نشر المانجا المستوردة</h3>
    <div class="field"><label for="s_owner_team_name">اسم «فريق المالك»</label><input id="s_owner_team_name" name="owner_team_name" value="${s.owner_team_name || 'فريق المالك'}" maxlength="40"><div class="hint">يظهر هذا الاسم كناشر للمانجا التي تضيفها بالروابط وتختار لها «فريق المالك».</div></div>
    <h3 style="margin:16px 0 8px">فحص الذكاء الاصطناعي للمانجا</h3>
    <div class="field"><label for="s_ai_review">الفحص الآلي</label><select id="s_ai_review" name="ai_review"><option value="on" ${s.ai_review !== 'off' ? 'selected' : ''}>يعمل</option><option value="off" ${s.ai_review === 'off' ? 'selected' : ''}>متوقف (مراجعة يدوية كاملة)</option></select><div class="hint">لا يعمل الفحص قبل حفظ مفتاح Gemini (في الخانة أسفل هذه الإعدادات). وقبل ذلك تبقى المراجعة يدوية كما هي.</div></div>
    ${tog('ai_autopublish', 'السماح بالنشر التلقائي لما يجتاز الفحص', 'عند الإيقاف يُفحص كل شيء وتصلك الملاحظات، لكن النشر يبقى بقرار المراجعين.')}
    ${num('ai_daily_pages', 'أقصى عدد صفحات تُفحص يومياً', 'من 50 إلى 50000. يحمي الحصة المجانية من النفاد؛ ما زاد عنه يذهب للمراجعة اليدوية.')}
    <button class="btn primary" type="submit" style="margin-top:12px">حفظ الإعدادات</button></form>
    <div class="panel"><h2>مفتاح الذكاء الاصطناعي (Gemini)</h2>
      <p class="muted small">الصق المفتاح هنا ثم اضغط «حفظ المفتاح واختباره». تستطيع لصق كل ما نسخته من Google (حتى لو فيه كلام زائد) وسيجد الموقع المفتاح بنفسه. لا يُعرض المفتاح بعد الحفظ لأي أحد، ويظهر فقط آخر 4 رموز منه.</p>
      ${keySt.set ? H`<div class="alert info small">المفتاح محفوظ، وينتهي بـ <b dir="ltr">${keySt.tail}</b> · ${ago(keySt.at)}</div>` : H`<div class="alert warn small">لم يُحفظ مفتاح بعد، فالفحص الآلي متوقف والمراجعة يدوية.</div>`}
      <form data-form="aiKeySave"><div class="field"><label for="ai_key">مفتاح Gemini</label><textarea id="ai_key" name="key" rows="3" dir="ltr" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="AQ.…" required></textarea></div>
        <div class="row wrap-r" style="gap:8px"><button class="btn primary">حفظ المفتاح واختباره</button>${keySt.set ? H`<button class="btn" type="button" data-act="aiKeyClear">حذف المفتاح</button>` : ''}</div></form></div>
    <div class="panel"><h2>اختبار اتصال الذكاء الاصطناعي</h2><p class="muted small">يتأكد أن الدالة منشورة وأن مفتاح Gemini سليم، بصورة صغيرة جداً لا تُحتسب من حصة الأعمال.</p>
      ${s.ai_last_test ? H`<div class="alert ${s.ai_last_test.ok ? 'info' : 'warn'} small">آخر اختبار ${ago(s.ai_last_test.at)}: ${s.ai_last_test.msg}</div>` : ''}
      <button class="btn" data-act="aiPing">اختبر الاتصال الآن</button></div>
    <div class="panel"><h2>التصنيفات</h2><div class="row wrap-r" style="gap:8px;margin-bottom:12px">${((site && site.genres) || []).map(g => H`<span class="chip">${g} <button data-act="genreDel" data-g="${g}" aria-label="حذف ${g}" style="color:var(--bad)">×</button></span>`)}</div>
    <form class="row" data-form="genreAdd"><input name="name" placeholder="تصنيف جديد" maxlength="30" required><button class="btn">إضافة</button></form></div>`;
}
function wmPrevPaint() {
  const f = $('form[data-form=saveSettings]'), box = $('#wmprev'); if (!f || !box) return;
  const v = formVals(f);
  box.innerHTML = '<div class="wmp-bg"><i></i><i></i><i></i></div>' + String(wmLayer(true, { on: !!v.wm_on, scope: 'all', text: v.wm_text, image: v.wm_image, pos: v.wm_pos, opacity: v.wm_opacity, size: v.wm_size }));
}
document.addEventListener('input', e => { if (e.target.closest && e.target.closest('form[data-form=saveSettings]')) wmPrevPaint(); });
document.addEventListener('change', e => { if (e.target.closest && e.target.closest('form[data-form=saveSettings]')) wmPrevPaint(); });
async function aiPingNow() {
  const token = await authToken(); const r = await rawFetch('POST', AI_URL, { body: { action: 'ping' }, token, timeout: 60000 });
  if (r.status === 404) return { ok: false, message: 'الدالة ai-check غير منشورة بعد على Supabase.' };
  return r.body && r.body.message ? r.body : { ok: false, message: 'تعذّر الاختبار.' };
}
ACT.aiPing = async () => { const b = await aiPingNow(); toast(b.message, b.ok ? 'ok' : 'bad'); render(); };
FORM.aiKeySave = async (f, v) => {
  await rpc('ai_key_set', { p_value: v.key });
  toast('حُفظ المفتاح، جارٍ اختباره…', 'ok');
  const b = await aiPingNow();
  toast(b.ok ? 'حُفظ المفتاح والاتصال سليم ✅' : 'حُفظ المفتاح لكنه لم ينجح: ' + b.message, b.ok ? 'ok' : 'bad'); render();
};
ACT.aiKeyClear = async () => {
  if (!await confirmDlg('حذف مفتاح Gemini المحفوظ؟ سيتوقف الفحص الآلي وتبقى المراجعة يدوية إلى أن تحفظ مفتاحاً جديداً.', { danger: true, ok: 'حذف' })) return;
  await rpc('ai_key_clear'); toast('حُذف المفتاح', 'ok'); render();
};
FORM.saveSettings = async (f, v) => {
  const cur = await rpc('settings_get'); let n = 0;
  for (const k of Object.keys(cur)) {
    if (!(k in v)) continue; let nv = v[k]; if (typeof cur[k] === 'number') nv = +nv; if (typeof cur[k] === 'boolean') nv = !!nv;
    if (k === 'profanity_words') nv = [...new Set(String(nv).split(/[\n,،]+/).map(x => x.trim()).filter(Boolean))];
    if (JSON.stringify(nv) !== JSON.stringify(cur[k])) { await rpc('settings_set', { p_key: k, p_value: nv }); n++; }
  }
  site = await rpcAnon('site_info'); chrome(); toast(n ? 'حُفظت الإعدادات (' + n + ')' : 'لا تغييرات', 'ok');
};
FORM.genreAdd = async (f, v) => { await rpc('genre_set', { p_name: v.name, p_remove: false }); site = await rpcAnon('site_info'); toast('أُضيف التصنيف', 'ok'); render(); };
ACT.genreDel = async el => { if (!await confirmDlg('حذف التصنيف «' + el.dataset.g + '»؟ لا يتأثر ما سُجّل على المانجا الحالية.', { danger: true, ok: 'حذف' })) return; await rpc('genre_set', { p_name: el.dataset.g, p_remove: true }); site = await rpcAnon('site_info'); render(); };

// ----- سجل الإدارة -----
async function tabAudit(ctx) {
  const page = Math.max(1, +ctx.q.page || 1), a = ctx.q.a || '';
  const d = await load(ctx, 'audit_list', { p_page: page, p_action: a });
  return H`<p class="muted small">كل إجراء إداري يُسجَّل هنا تلقائياً مع الفاعل والسبب. لا يمكن تعديل السجل أو حذفه.</p>
    <form class="row" data-form="auditF" style="margin-bottom:12px"><input name="a" value="${a}" placeholder="فلترة بنوع الإجراء (مثل: trust أو invite)" dir="ltr"><button class="btn">تصفية</button></form>
    ${d.items.length ? H`<div class="hist">${d.items.map(x => H`<div class="h"><b>${actAr(x.action)}</b> <span class="faint tiny" dir="ltr">${x.action}</span><div class="small">${x.actor || '—'} (${ROLE_AR[x.role] || x.role || ''}) · ${fmtDT(x.at)}</div>${x.reason ? H`<div class="small">السبب: ${x.reason}</div>` : ''}${x.after ? H`<div class="faint tiny" dir="ltr" style="text-align:start;word-break:break-all">${JSON.stringify(x.after).slice(0, 200)}</div>` : ''}</div>`)}</div>${pager(page, d.total, 40, 'admPage')}` : empty('السجل فارغ', '')}`;
}
FORM.auditF = (f, v) => go('#/admin' + qs({ tab: 'audit', a: v.a }));

// ----- الصحة -----
async function tabHealth() {
  const h = await rpc('admin_health');
  let gs = null; try { const r = await rawFetch('GET', '/auth/v1/settings', { noAuth: true, timeout: 8000 }); if (r.ok) gs = r.body; } catch { }
  let fnOk = false; try { const r = await rawFetch('OPTIONS', '/functions/v1/signup', { noAuth: true, timeout: 8000 }); fnOk = r.status < 400; } catch { }
  const row = (ok, t, sub) => H`<div class="opt-row"><span style="color:${ok === true ? 'var(--ok)' : ok === false ? 'var(--bad)' : 'var(--muted)'}">${ic(ok === true ? 'check' : ok === false ? 'alert' : 'clock')}</span><div class="tx"><b>${t}</b>${sub ? H`<div class="muted small">${sub}</div>` : ''}</div></div>`;
  const mb = b => (b / 1048576).toFixed(1) + ' م.ب';
  return H`<div class="panel"><h2>حالة النظام</h2>
    ${row(h.ok, 'قاعدة البيانات تعمل', 'الإصدار ' + h.version + ' · ' + fmtDT(h.time))}
    ${row(fnOk, fnOk ? 'دالة التسجيل (signup) تعمل' : 'دالة التسجيل (signup) غير منشورة', fnOk ? 'الحسابات الجديدة تُنشأ مؤكَّدة البريد ويدخل صاحبها مباشرة، بغض النظر عن إعداد Confirm email.' : 'التسجيل يعتمد هنا على تعطيل «Confirm email» من Supabase.')}
    ${gs ? row(gs.mailer_autoconfirm === true || fnOk, gs.mailer_autoconfirm ? 'تأكيد البريد معطّل (صحيح)' : fnOk ? 'تأكيد البريد في Supabase مفعّل، ولا مشكلة' : 'تأكيد البريد (Confirm email) ما زال مفعّلاً!', gs.mailer_autoconfirm ? 'الحسابات الجديدة تدخل مباشرة.' : fnOk ? 'دالة signup تنشئ الحساب مؤكَّداً من السيرفر، فلا تحتاج لتغيير أي إعداد.' : 'عطّله من Supabase ← Authentication ← Providers ← Email وإلا لن يتمكن الأعضاء الجدد من الدخول.') : row(null, 'تعذّر قراءة إعدادات المصادقة', '')}
    ${gs ? row(gs.disable_signup === false || gs.disable_signup === undefined, 'التسجيل على مستوى Supabase مفتوح للمشغّل', 'الإغلاق الفعلي يتم داخل قاعدة البيانات: لا يُنشأ حساب بلا دعوة صالحة، حتى لو استُدعي واجهة Supabase مباشرة.') : ''}
    ${row(true, 'حجم قاعدة البيانات', mb(h.db_bytes))}${row(true, 'ملفات التخزين', h.storage_files + ' ملف · ' + mb(h.storage_bytes))}
    ${row(true, 'نشاط الإدارة', h.actions_last_hour + ' إجراء في آخر ساعة' + (h.last_signup ? ' · آخر تسجيل ' + ago(h.last_signup) : ''))}
    ${row(true, 'الرسائل والريلز', fmtN(h.messages || 0) + ' رسالة · ' + fmtN(h.reels || 0) + ' ريل')}
    ${h.ai ? row(!h.ai.on ? null : (h.ai.last_test ? !!h.ai.last_test.ok : null), 'فحص الذكاء الاصطناعي: ' + (h.ai.on ? 'يعمل' : 'متوقف'), 'آخر 24 ساعة: سليم ' + h.ai.today.passed + ' · مشتبه ' + h.ai.today.flagged + ' · لم يُفحص ' + (h.ai.today.skipped + h.ai.today.error) + ' · ' + h.ai.today.pages + ' صفحة من ' + h.ai.daily_limit + ' · بانتظار الفحص ' + h.ai.waiting + ' · ملاحظات مفتوحة ' + h.ai.open_notes + (h.ai.last_test ? '' : ' · لم يُجرَ اختبار اتصال بعد')) : ''}</div>
    <div class="panel"><h2>ملاحظات أمان</h2><ul class="small muted" style="padding-inline-start:18px;line-height:2"><li>الصلاحيات تُفرض في قاعدة البيانات نفسها، لا في الواجهة: إخفاء زر لا يمنح ولا يحجب صلاحية.</li><li>الحماية من تخمين كلمات المرور تعتمد على حدود Supabase المدمجة، إضافةً لقفل مؤقت في المتصفح لا يُعتمد عليه وحده.</li><li>استعادة كلمة المرور بالبريد غير مفعّلة. لإعادة تعيين كلمة مرور عضو: Supabase ← Authentication ← Users.</li><li>لا تشارك مفتاح <span class="kbd">service_role</span> مع أحد ولا تضعه في الموقع أبداً.</li></ul></div>`;
}
