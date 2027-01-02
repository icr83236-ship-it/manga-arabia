// ======================================================================
//  قفل حساب المالك على أجهزته: اعتماد الجهاز بمفتاح سري، وصفحة حماية الحساب
// ======================================================================
const devName = () => {
  const u = navigator.userAgent || '';
  if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'آيباد';
  if (/iPhone/.test(u)) return 'آيفون';
  if (/Android/.test(u)) return /; wv\)/.test(u) ? 'تطبيق التلفون' : 'متصفح التلفون';
  return 'كمبيوتر';
};

route('/device', async ctx => {
  ctx.title('اعتماد الجهاز');
  if (!session) return go('#/login');
  // ربما اعتُمد الجهاز من تبويب آخر، أو المفتاح محفوظ من قبل
  let st = null; try { st = await rpc('device_status'); } catch (e) { if (!ctx.live()) return; throw e; }
  let v = null;
  if (!st.ok && devKey(false)) v = await rpc('device_verify', { p_key: devKey(false) }).catch(() => null);
  if (st.ok || (v && v.ok)) { devLocked = false; await loadMe(); authChanged('login'); return go(st.owner ? '#/security' : '#/'); }
  if (!ctx.live()) return;
  if (v && v.reason === 'PENDING') return ctx.show(H`<div class="page"><div class="wrap"><div class="panel authbox">${facePending(v.until)}</div></div></div>`);
  ctx.show(H`<div class="page"><div class="wrap"><div class="panel authbox" id="devbox"><h1>هذا الجهاز غير معتمد</h1>
    <p class="muted">حساب المالك مقفول على أجهزتك فقط. حتى من يعرف كلمة السر ما يگدر يدخل من جهاز ثاني.</p>
    <form data-form="devEnroll" style="margin-top:16px" autocomplete="off">
      <div class="field"><label for="dc">رمز اعتماد الجهاز</label><input id="dc" name="code" required dir="ltr" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX" maxlength="20"></div>
      <div class="field"><label for="dn">اسم الجهاز</label><input id="dn" name="name" value="${devName()}" maxlength="40" required></div>
      <div class="alert bad" id="derr" hidden></div>
      <button class="btn primary" style="width:100%;margin-top:12px" type="submit">اعتمد هذا الجهاز</button></form>
    ${st.face ? H`<button type="button" class="btn" data-act="faceRecover" style="width:100%;margin-top:10px">${ic('camera')} ضاع الرمز؟ ادخل ببصمة الوجه</button>` : ''}
    <button class="btn ghost" data-act="logout" style="width:100%;margin-top:10px">تسجيل الخروج</button></div></div></div>`);
});
FORM.devEnroll = async (f, v) => {
  const err = $('#derr', f), show = m => { err.hidden = false; err.textContent = m; };
  err.hidden = true;
  let r; try { r = await rpc('device_enroll', { p_code: v.code, p_key: devKey(true), p_name: v.name }); } catch (e) { return show(e.message); }
  if (!r.ok) return show(r.reason === 'RATE' ? 'محاولات كثيرة. انتظر ساعة وجرّب.' : 'الرمز غلط أو انتهت مدته.');
  devLocked = false; await loadMe(); authChanged('login'); toast('تم اعتماد هذا الجهاز ✅', 'ok'); go('#/security');
};

route('/security', async ctx => {
  ctx.title('حماية الحساب');
  const d = await rpc('device_list');
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:640px"><h1>حماية الحساب</h1>
    <p class="muted">حساب المالك يشتغل فقط على الأجهزة المكتوبة هنا.</p>
    ${d.pw_changed ? '' : H`<div class="alert bad" style="margin-top:12px"><b>غيّر كلمة السر هسه.</b> القديمة انكشفت.</div>`}
    ${d.items.some(x => x.pending) ? H`<div class="alert bad" style="margin-top:12px"><b>⚠️ جهاز جديد طلب الدخول ببصمة الوجه.</b> إذا مو إنت، ألغه من القائمة جوه وغيّر كلمة السر.</div>` : ''}
    <form class="panel" data-form="ownerPw" style="margin-top:14px" autocomplete="off"><h2>كلمة سر جديدة</h2>
      <div class="field"><label for="op1">كلمة السر الجديدة</label><input id="op1" name="p1" type="password" minlength="10" maxlength="72" required dir="ltr" autocomplete="new-password"><div class="hint">10 أحرف على الأقل. لا تستعملها بمكان ثاني ولا تنطيها لأي تطبيق.</div></div>
      <div class="field"><label for="op2">أعدها مرة ثانية</label><input id="op2" name="p2" type="password" minlength="10" maxlength="72" required dir="ltr" autocomplete="new-password"></div>
      <button class="btn primary" type="submit">غيّر كلمة السر</button>${d.pw_changed ? H`<div class="muted tiny" style="margin-top:8px">آخر تغيير: ${ago(d.pw_changed)}</div>` : ''}</form>
    <div class="panel"><h2>الأجهزة المعتمدة</h2>
      ${d.items.map(x => H`<div class="opt-row" style="align-items:center"><div class="tx"><b>${x.name}</b>${x.current ? H` <span class="chip on">هذا الجهاز</span>` : ''}<div class="muted tiny">${x.pending ? H`ينتظر التفعيل: ${fmtDT(x.pending)}` : H`آخر استعمال: ${x.used ? ago(x.used) : '—'}`}</div></div>${x.current ? '' : H`<button class="btn sm bad" data-act="devRevoke" data-id="${x.id}">إلغاء</button>`}</div>`)}
      <button class="btn" data-act="devCode" style="margin-top:10px">أضف جهاز ثاني</button></div>
    ${faceCard(d)}
  </div></div>`);
}, { auth: true, role: ['owner'] });
FORM.ownerPw = async (f, v) => {
  if (v.p1 !== v.p2) throw mkErr('كلمتا السر غير متطابقتين.', 'MISMATCH');
  await rpc('owner_set_password', { p_new: v.p1 }); f.reset(); toast('تغيّرت كلمة السر وطلعت كل الأجهزة الثانية ✅', 'ok'); render();
};
ACT.devCode = async () => {
  const r = await rpc('device_code');
  await modal('رمز لجهاز ثاني', H`<p class="kbd" dir="ltr" style="font-size:1.4rem;text-align:center;display:block;user-select:all">${r.code}</p><p class="muted small" style="margin-top:10px">افتح الموقع على الجهاز الثاني، سجّل دخول بحسابك، واكتب هذا الرمز. يشتغل مرة وحدة ولمدة ساعة. لا تنطيه لأحد.</p>`, [{ label: 'تم', value: true, cls: 'primary' }]);
  render();
};
ACT.devRevoke = async el => {
  if (!await confirmDlg('هذا الجهاز ما راح يگدر يستعمل حساب المالك بعد. متأكد؟', { danger: true, ok: 'إلغاء الجهاز' })) return;
  await rpc('device_revoke', { p_id: el.dataset.id }); toast('تم', 'ok'); render();
};
