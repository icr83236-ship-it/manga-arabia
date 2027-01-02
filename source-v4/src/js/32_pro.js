// ======================================================================
//  4.7: اشتراك Pro الشهري — صفحة الاشتراك، شاشة القفل، وإدارة المالك
// ======================================================================
const proBadge = () => raw(`<span class="probadge" title="مانجا Pro للمشتركين">${String(ic('crown'))}Pro</span>`);
const proDate = d => new Date(d).toLocaleDateString('ar-IQ-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
const proDaysLeft = d => Math.max(0, Math.ceil((new Date(d) - Date.now()) / 864e5));
const PRO_METHODS = ['زين كاش', 'آسيا حوالة', 'FastPay', 'كي كارد', 'طريقة أخرى'];

// شاشة القفل داخل القارئ
function proLock(d) {
  const back = '#/manga/' + d.manga.id;
  return H`<div class="page"><div class="wrap"><div class="empty lockbox"><div class="lk-ic pro">${ic('crown')}</div><b>هذا الفصل من مانجا Pro</b><p>«${d.manga.title}» متاحة للمشتركين. اشترك شهرياً وافتح كل مانجات Pro.</p>
    <div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">${me ? H`<a class="btn primary" href="#/pro">اشترك الآن</a>` : H`<a class="btn primary" href="#/login?next=${encodeURIComponent('#/pro')}">سجّل الدخول للاشتراك</a>`}<a class="btn ghost" href="${back}">رجوع</a></div></div></div></div>`;
}

route('/pro', async ctx => {
  ctx.title('اشتراك Pro');
  const d = await rpc('pro_info');
  if (!ctx.live()) return;
  const req = d.request;
  const status = d.active ? H`<div class="alert ok" id="prostat"><b>اشتراكك فعّال</b> حتى ${proDate(d.until)} (بقي ${proDaysLeft(d.until)} يوم).</div>`
    : d.staff ? H`<div class="alert ok" id="prostat">حسابك من فريق الموقع، فتقرأ مانجات Pro بلا اشتراك.</div>`
    : d.until ? H`<div class="alert warn" id="prostat">انتهى اشتراكك في ${proDate(d.until)}. جدّده لتكمل القراءة.</div>` : '';
  const pending = req && req.status === 'pending';
  const join = !d.on ? H`<div class="panel"><p class="muted">الاشتراك غير متاح حالياً.</p></div>`
    : !me ? H`<div class="panel center"><p>سجّل الدخول أولاً حتى يرتبط الاشتراك بحسابك.</p><a class="btn primary" href="#/login?next=${encodeURIComponent('#/pro')}">تسجيل الدخول</a></div>`
    : H`
    <form class="panel" data-form="proRedeem"><h2>عندك كود تفعيل؟</h2>
      <div class="field"><label for="pcode">الكود</label><input id="pcode" name="code" dir="ltr" autocomplete="off" autocapitalize="characters" placeholder="XXXX-XXXX-XXXX-XXXX" maxlength="40" required></div>
      <button class="btn primary" type="submit">تفعيل</button></form>
    ${pending ? H`<div class="panel" id="propending"><h2>طلبك قيد المراجعة</h2><p class="muted">أرسلته ${ago(req.created_at)}. يوصلك إشعار أول ما يتفعّل.</p></div>` : H`
    <form class="panel" data-form="proRequest"><h2>${d.active ? 'تجديد الاشتراك' : 'الاشتراك بالتحويل'}</h2>
      ${d.howto ? H`<div class="prohow">${d.howto}</div>` : ''}
      ${req && req.status === 'rejected' ? H`<div class="alert bad">طلبك السابق لم يُقبل${req.reason ? ': ' + req.reason : '.'}</div>` : ''}
      <div class="field"><label for="pm">حوّلت عن طريق</label><select id="pm" name="method">${PRO_METHODS.map(x => H`<option>${x}</option>`)}</select></div>
      <div class="field"><label for="pref">رقم العملية أو رقم الهاتف الذي حوّلت منه</label><input id="pref" name="ref" maxlength="120" minlength="3" required></div>
      <button class="btn primary" type="submit">حوّلت، أرسل الطلب</button></form>`}`;
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:640px">
    <div class="prohead"><span class="lk-ic pro">${ic('crown')}</span><div><h1>اشتراك Pro</h1><div class="muted">اشتراك شهري يفتح لك كل مانجات Pro.</div></div></div>
    ${d.on && d.price ? H`<div class="proprice">${d.price}<span class="muted"> / شهر</span></div>` : ''}
    ${status}${join}
    ${(d.items || []).length ? H`<div class="sechead"><h2>مانجات Pro</h2></div><div class="grid">${d.items.map(mcard)}</div>` : ''}
  </div></div>`);
});
FORM.proRedeem = async (f, v) => { const r = await rpc('pro_redeem', { p_code: v.code }); toast('تفعّل اشتراكك حتى ' + proDate(r.until), 'ok'); render(); };
FORM.proRequest = async (f, v) => { await rpc('pro_request', { p_method: v.method, p_ref: v.ref }); toast('وصل طلبك، ننتظر التأكيد', 'ok'); render(); };

// ---------- لوحة المالك ----------
const proDurations = () => [[7, 'أسبوع'], [30, 'شهر'], [90, '3 أشهر'], [150, '5 أشهر'], [365, 'سنة']].map(([v, t]) => H`<option value="${v}" ${v === 30 ? 'selected' : ''}>${t}</option>`);
async function tabPro() {
  const [d, giftsUi] = await Promise.all([rpc('pro_admin'), giftAdmin()]);
  const who = u => H`<b>${u.name}</b> <span class="muted small" dir="ltr">@${u.username}</span>`;
  return H`
  ${giftsUi}
  <form class="panel" data-form="proSettings"><h2>إعدادات الاشتراك</h2>
    <label class="opt-row"><div class="tx"><b>تفعيل الاشتراك الشهري</b><div class="muted small">متوقف: كل المانجا مفتوحة للجميع. مفعّل: مانجات Pro للمشتركين فقط.</div></div><input type="checkbox" name="on" ${d.on ? 'checked' : ''}></label>
    <div class="field" style="margin-top:12px"><label for="proprice">سعر الشهر</label><input id="proprice" name="price" value="${d.price}" maxlength="40" placeholder="مثلاً: 5,000 دينار"></div>
    <div class="field"><label for="prohowto">طريقة الدفع (يراها المسجّلون)</label><textarea id="prohowto" name="howto" rows="4" maxlength="600" placeholder="مثلاً: حوّل المبلغ على زين كاش للرقم …">${d.howto}</textarea></div>
    <button class="btn primary" type="submit">حفظ</button></form>

  <div class="panel" id="propend"><h2>طلبات بانتظارك (${d.pending.length})</h2>
    ${d.pending.length ? d.pending.map(r => H`<div class="proreq" data-id="${r.id}"><div>${who(r.user)}<div class="small">${r.method} · <bdi>${r.ref}</bdi></div><div class="faint tiny">${ago(r.at)}</div></div>
      <div class="row" style="gap:6px"><button class="btn sm primary" data-act="proApprove">قبول شهر</button><button class="btn sm bad" data-act="proReject">رفض</button></div></div>`) : H`<p class="muted small">لا طلبات الآن. تأكد من وصول المبلغ لمحفظتك قبل القبول.</p>`}</div>

  <div class="panel" id="promangas"><h2>أي مانجا تكون Pro؟</h2><p class="muted small">ضع علامة على المانجا التي للمشتركين. ضع فيها أعمالك أو ما عندك إذن ببيعه فقط.</p>
    ${d.mangas.length ? d.mangas.map(m => H`<label class="opt-row"><div class="tx"><b>${m.title}</b></div><input type="checkbox" data-pro-manga="${m.id}" ${m.is_pro ? 'checked' : ''}></label>`) : H`<p class="muted small">لا توجد مانجا منشورة بعد.</p>`}</div>

  <form class="panel" data-form="proCodes"><h2>أكواد التفعيل</h2><p class="muted small">ولّد كوداً وأرسله لمن دفع لك، فيدخله في صفحة الاشتراك ويتفعّل فوراً. كل كود لشخص واحد.</p>
    <div class="split"><div class="field"><label for="pcn">العدد</label><input id="pcn" name="count" type="number" min="1" max="50" value="1" dir="ltr"></div>
      <div class="field"><label for="pcd">المدة</label><select id="pcd" name="days">${proDurations()}</select></div></div>
    <div class="field"><label for="pcnote">ملاحظة لك (اختياري)</label><input id="pcnote" name="note" maxlength="80" placeholder="مثلاً: لأحمد"></div>
    <button class="btn primary" type="submit">توليد</button>
    ${d.codes.length ? H`<div class="lbl" style="margin-top:14px">أكواد لم تُستخدم (${d.codes.length})</div>${d.codes.map(k => H`<div class="proreq" data-id="${k.id}"><div class="small">${k.days} يوم${k.note ? ' · ' + k.note : ''}<div class="faint tiny">${ago(k.at)}</div></div><button type="button" class="btn sm ghost" data-act="proCodeDel">إلغاء</button></div>`)}` : ''}</form>

  <form class="panel" data-form="proGrant"><h2>المشتركون (${d.subs_count})</h2>
    <div class="split"><div class="field"><label for="pgu">تفعيل مباشر لعضو (اسم المستخدم)</label><input id="pgu" name="username" dir="ltr" placeholder="@username" required></div>
      <div class="field"><label for="pgd">المدة</label><select id="pgd" name="days">${proDurations()}</select></div></div>
    <button class="btn" type="submit">تفعيل</button>
    ${d.subs.map(s => H`<div class="proreq" data-u="${s.user.username}"><div>${who(s.user)}<div class="faint tiny">حتى ${proDate(s.until)}</div></div><button type="button" class="btn sm ghost" data-act="proStop">إيقاف</button></div>`)}</form>`;
}
async function refreshSiteNow() { site = await rpcAnon('site_info'); chrome(); }
FORM.proSettings = async (f, v) => {
  await rpc('settings_set', { p_key: 'pro_price', p_value: v.price });
  await rpc('settings_set', { p_key: 'pro_howto', p_value: v.howto });
  await rpc('settings_set', { p_key: 'pro_on', p_value: !!v.on });
  await refreshSiteNow(); toast('حُفظت إعدادات الاشتراك', 'ok'); render();
};
FORM.proCodes = async (f, v) => {
  const r = await rpc('pro_codes_create', { p_count: +v.count || 1, p_days: +v.days, p_note: v.note });
  const text = r.codes.join('\n');
  const copy = await modal('الأكواد الجديدة', H`<p class="muted small">انسخها الآن، لن تظهر مرة أخرى.</p><textarea id="newcodes" readonly dir="ltr" rows="${Math.min(8, r.codes.length + 1)}" style="width:100%">${text}</textarea>`, [{ label: 'إغلاق', value: false }, { label: 'نسخ', cls: 'primary', value: true }]);
  if (copy) { try { await navigator.clipboard.writeText(text); toast('نُسخت', 'ok'); } catch { toast('انسخها يدوياً من المربع', 'bad'); } }
  render();
};
FORM.proGrant = async (f, v) => { const r = await rpc('pro_grant', { p_username: v.username, p_days: +v.days }); toast('تفعّل الاشتراك لـ ' + r.name, 'ok'); render(); };
ACT.proApprove = async el => { if (!await confirmDlg('تأكدت من وصول المبلغ؟ سيتفعّل الاشتراك شهراً.', { ok: 'قبول', title: 'قبول الطلب' })) return; await rpc('pro_decide', { p_id: el.closest('[data-id]').dataset.id, p_approve: true, p_days: 30 }); toast('تفعّل الاشتراك', 'ok'); render(); };
ACT.proReject = async el => { const r = await askText('رفض الطلب', { label: 'السبب (يصل للعضو)', ok: 'رفض', danger: true, max: 200 }); if (!r) return; await rpc('pro_decide', { p_id: el.closest('[data-id]').dataset.id, p_approve: false, p_reason: r.text }); toast('رُفض الطلب', 'ok'); render(); };
ACT.proCodeDel = async el => { if (!await confirmDlg('إلغاء هذا الكود؟ لن يعمل بعدها.', { danger: true, ok: 'إلغاء الكود' })) return; await rpc('pro_code_revoke', { p_id: el.closest('[data-id]').dataset.id }); render(); };
ACT.proStop = async el => { const u = el.closest('[data-u]').dataset.u; if (!await confirmDlg('إيقاف اشتراك @' + u + '؟', { danger: true, ok: 'إيقاف' })) return; await rpc('pro_grant', { p_username: u, p_days: 0 }); toast('أُوقف الاشتراك', 'ok'); render(); };
document.addEventListener('change', e => {
  const el = e.target.closest && e.target.closest('[data-pro-manga]'); if (!el) return;
  busy(el, async () => { try { await rpc('manga_set_pro', { p_manga: el.dataset.proManga, p_on: el.checked }); toast(el.checked ? 'صارت مانجا Pro' : 'صارت مفتوحة للجميع', 'ok'); } catch (err) { el.checked = !el.checked; throw err; } });
});
