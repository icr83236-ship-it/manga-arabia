// ======================================================================
//  الحساب: دخول، تسجيل بدعوة، إعدادات، مكتبة، إشعارات، طلب النشر
// ======================================================================
const safeNext = n => (typeof n === 'string' && /^#\/[a-zA-Z0-9\/_\-?=&%.,]*$/.test(n)) ? n : '';
const homeFor = r => r === 'owner' ? '#/admin' : r === 'publisher' ? '#/dash' : r === 'reviewer' ? '#/review' : '#/';

// ---------- تسجيل الدخول ----------
route('/login', async ctx => {
  if (me) return go(safeNext(ctx.q.next) || '#/');
  ctx.title('تسجيل الدخول');
  const lock = loginLock(); const open = !!(site && site.open_signup);
  ctx.show(H`<div class="page"><div class="wrap"><div class="panel authbox"><h1>تسجيل الدخول</h1><p class="muted">أهلاً بعودتك.</p>
    <form data-form="login" style="margin-top:16px" autocomplete="on">
      <div class="field"><label for="le">البريد الإلكتروني</label><input id="le" name="email" type="email" required autocomplete="username" dir="ltr" inputmode="email"></div>
      <div class="field"><label for="lp">كلمة المرور</label><input id="lp" name="password" type="password" required autocomplete="current-password" dir="ltr"></div>
      <div class="alert bad" id="lerr" ${lock ? '' : 'hidden'}>${lock ? 'محاولات كثيرة خاطئة. انتظر ' + lock + ' ثانية.' : ''}</div>
      <button class="btn primary" style="width:100%;margin-top:12px" type="submit">دخول</button></form>
    ${open ? H`<div class="center" style="margin-top:18px"><p class="muted small" style="margin-bottom:8px">ما عندك حساب؟</p><a class="btn" style="width:100%" href="#/join">إنشاء حساب جديد</a></div>`
      : H`<p class="muted small" style="margin-top:16px">الحسابات تُنشأ بدعوة من إدارة الموقع فقط. <a href="#/join"><u>لديك رمز دعوة؟</u></a></p>`}
    <p class="faint small">نسيت كلمة المرور؟ تواصل مع إدارة الموقع لإعادة تعيينها.</p></div></div></div>`);
});
FORM.login = async (f, v) => {
  const err = $('#lerr', f);
  try { await doLogin(v.email, v.password); } catch (e) { err.hidden = false; err.textContent = e.message; return; }
  if (!me) return go('#/device');
  toast('أهلاً ' + me.name, 'ok'); const { q } = parseHash(); go(safeNext(q.next) || '#/');
};

// ---------- التسجيل بدعوة ----------
route('/join', async ctx => {
  if (me) return go('#/');
  ctx.title('إنشاء حساب');
  const open = site && site.open_signup; const code = ctx.q.code || '';
  ctx.show(H`<div class="page"><div class="wrap"><div class="panel authbox"><h1>إنشاء حساب</h1>
    <p class="muted">${open ? 'سجّل بالبريد وكلمة مرور وابدأ فوراً. ما تحتاج دعوة.' : 'الموقع مغلق للتسجيل العام. تحتاج رمز دعوة من الإدارة.'}</p>
    <form data-form="join" style="margin-top:16px" autocomplete="on">
      ${open ? H`<details class="field" ${code ? 'open' : ''}><summary class="muted small" style="cursor:pointer">عندي رمز دعوة (اختياري)</summary><input id="jc" name="code" value="${code}" dir="ltr" autocomplete="off" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" style="letter-spacing:.05em;margin-top:8px"></details>`
        : H`<div class="field"><label for="jc">رمز الدعوة</label><input id="jc" name="code" value="${code}" required dir="ltr" autocomplete="off" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" style="letter-spacing:.05em"></div>`}
      <div class="field"><label for="jn">الاسم الظاهر</label><input id="jn" name="name" required minlength="2" maxlength="40" autocomplete="name"></div>
      <div class="field"><label for="ju">اسم المستخدم (اختياري)</label><input id="ju" name="username" maxlength="24" dir="ltr" autocomplete="off" placeholder="ali_90"><div class="hint">3 إلى 24 حرفاً: أحرف وأرقام وشرطة سفلية.</div></div>
      <div class="field"><label for="je">البريد الإلكتروني</label><input id="je" name="email" type="email" required dir="ltr" autocomplete="email" inputmode="email"></div>
      <div class="field"><label for="jp">كلمة المرور</label><input id="jp" name="password" type="password" required minlength="8" dir="ltr" autocomplete="new-password"><div class="hint">8 أحرف على الأقل.</div></div>
      <div class="field"><label for="jp2">تأكيد كلمة المرور</label><input id="jp2" name="password2" type="password" required minlength="8" dir="ltr" autocomplete="new-password"></div>
      <div class="alert bad" id="jerr" hidden></div>
      <button class="btn primary" style="width:100%;margin-top:12px" type="submit">إنشاء الحساب</button></form>
    <p class="muted small" style="margin-top:16px">لديك حساب؟ <a href="#/login"><u>تسجيل الدخول</u></a></p></div></div></div>`);
});
FORM.join = async (f, v) => {
  const err = $('#jerr', f); err.hidden = true;
  const fail = m => { err.hidden = false; err.textContent = m; };
  if (v.password !== v.password2) return fail('كلمتا المرور غير متطابقتين.');
  if (v.password.length < 8) return fail('كلمة المرور قصيرة. استخدم 8 أحرف على الأقل.');
  if (v.username && !/^[a-zA-Z0-9_]{3,24}$/.test(v.username)) return fail('اسم المستخدم: 3 إلى 24 حرفاً إنكليزياً أو أرقاماً أو شرطة سفلية.');
  try {
    const code = v.code.replace(/[^A-Za-z0-9]/g, '');
    if (code) {
      const st = await rpcAnon('signup_status', { p_code: code });
      if (!st.invite || !st.invite.valid) return fail('رمز الدعوة غير صالح أو مستعمل أو منتهي. اطلب رمزاً جديداً من الإدارة.');
    } else if (!(await rpcAnon('signup_status', { p_code: '' })).open) return fail('التسجيل مغلق. تحتاج رمز دعوة.');
    await doSignup(v.email, v.password, { invite_code: code, name: v.name, username: (v.username || '').toLowerCase() || undefined });
  } catch (e) { return fail(e.message); }
  toast('تم إنشاء حسابك. أهلاً بك!', 'ok'); go(homeFor(me && me.role));
};

// ---------- مركز الحساب ----------
route('/me', async ctx => {
  ctx.title('حسابي');
  if (!me) return ctx.show(H`<div class="page"><div class="wrap"><div class="panel authbox center"><h1>مرحباً بك</h1><p class="muted">سجّل الدخول لحفظ مكتبتك ومتابعة القراءة من أي جهاز.</p><div class="col" style="margin-top:16px"><a class="btn primary" href="#/login">تسجيل الدخول</a><a class="btn" href="#/join">${site && site.open_signup ? 'إنشاء حساب جديد' : 'لديّ رمز دعوة'}</a><button class="btn ghost" data-act="theme">${ic('moon')} تبديل المظهر</button></div>${skinAllowed() ? skinPicker() : ''}${appCard()}</div>${wallPanel()}${skinAllowed() ? '' : familyPanel()}</div></div>`);
  const link = (href, icon, title, sub, n) => H`<a class="q-item" href="${href}" style="margin:0 0 10px"><span class="icon-btn" style="background:var(--surface2)">${ic(icon)}</span><div class="grow"><b>${title}</b><div class="muted small">${sub}</div></div>${n ? H`<span class="badge-n" style="position:static">${n}</span>` : ''}</a>`;
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:640px">
    <div class="row" style="gap:14px;margin-bottom:18px">${avatar(me, true)}<div class="grow"><h1 style="font-size:1.8rem">${me.name}</h1><div class="muted">@${me.username} · <span class="chip">${ROLE_AR[me.role]}</span></div></div></div>
    ${me.suspended ? H`<div class="alert bad" style="margin-bottom:14px">حسابك موقوف ${suspUntilTxt(me.suspended_until)}. السبب: ${me.suspend_reason || '—'}</div>` : ''}
    ${site && site.age_gate && !['owner', 'reviewer'].includes(me.role) ? H`<div class="panel" id="agecard" style="margin-bottom:14px"><div class="row wrap-r" style="gap:8px"><b>الفئة العمرية:</b><span class="chip">${AGE_BAND_AR[me.age_band] || AGE_BAND_AR.unknown}</span></div>
      <div class="muted small" style="margin-top:6px">${+me.age_level >= 2 ? 'تظهر لك كل الأعمال.' : +me.age_level === 1 ? 'تظهر لك الأعمال المناسبة للجميع وحتى فئة 16.' : 'تظهر لك الأعمال المناسبة للجميع فقط، وتُغطّى الشتائم في التعليقات والرسائل بالأسود.'}${me.age_band && me.age_band !== 'unknown' ? '' : ' لم تُحدَّد فئتك العمرية بعد.'} ${ageUnknown() ? 'تتحدد بفحص سريع بالكاميرا، وصورتك ما تنحفظ.' : 'إذا الفئة غلط، راسل الدعم.'}</div>${ageUnknown() ? H`<a class="btn primary sm" href="#/age" style="margin-top:10px">${ic('camera')} فحص العمر</a>` : ''}</div>` : ''}
    <div id="giftpanel"></div>
    ${link('#/user/' + me.username, 'user', 'ملفي الشخصي', 'كما يراه الآخرون')}
    ${link('#/library', 'book', 'مكتبتي', 'المفضلة وما تقرأه')}
    ${site && site.pro_on ? link('#/pro', 'crown', 'اشتراك Pro', 'افتح مانجات Pro باشتراك شهري') : ''}
    ${appCard()}
    ${link('#/notifications', 'bell', 'الإشعارات', 'فصول جديدة وردود وقرارات', me.unread)}
    ${link('#/settings', 'gear', 'الإعدادات', 'خلفية التطبيق والملف الشخصي والخصوصية')}
    ${me.role === 'publisher' || me.role === 'owner' ? link('#/dash', 'upload', 'لوحة الناشر', 'أعمالك وفصولك وحالة المراجعة') : ''}
    ${me.role === 'user' ? link('#/become-publisher', 'upload', 'أريد النشر', me.publisher_request === 'pending' ? 'طلبك قيد المراجعة' : 'اطلب أن تصبح ناشراً') : ''}
    ${me.role === 'reviewer' || me.role === 'owner' ? link('#/review', 'shield', 'لوحة المراجعة', 'الأعمال بانتظار قرارك', me.pending_reviews) : ''}
    ${me.role === 'owner' ? link('#/quick', 'upload', 'رفع سريع للمانجا', 'ملفات ZIP أو صور، وينشرها دفعة واحدة') : ''}
    ${me.role === 'owner' ? link('#/admin', 'key', 'لوحة الإدارة', 'المستخدمون والدعوات والإعدادات') : ''}
    ${me.role === 'owner' ? link('#/security', 'shield', 'حماية الحساب', 'أجهزتك المعتمدة وكلمة السر') : ''}
    <div class="row" style="margin-top:14px"><button class="btn" data-act="theme">${ic('moon')} تبديل المظهر</button><button class="btn bad" data-act="logout">${ic('logout')} تسجيل الخروج</button></div>
    ${skinAllowed() ? skinPicker() : ''}
  </div></div>`);
  const fill = g => { const el = $('#giftpanel'); if (el && ctx.live() && g) el.innerHTML = String(giftSaved(g.saved)); };
  if (giftUid === me.id) fill(gifts);
  checkGifts(true).then(fill);
});
ACT.logout = () => doLogout();

// ---------- طلب أن تصبح ناشراً ----------
route('/become-publisher', async ctx => {
  ctx.title('طلب النشر');
  if (me.role !== 'user') return ctx.show(H`<div class="page"><div class="wrap">${empty('حسابك ليس بحاجة لهذا الطلب', 'رتبتك الحالية: ' + ROLE_AR[me.role], H`<a class="btn primary" href="#/me">رجوع</a>`)}</div></div>`);
  const st = me.publisher_request;
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:640px"><h1>أريد النشر</h1>
    <p class="muted">الناشرون يضيفون أعمالهم وفصولهم، وتمر كل الأعمال على مراجعة قبل ظهورها للعامة.</p>
    ${st === 'pending' ? H`<div class="alert info" style="margin-top:14px">طلبك قيد المراجعة. سيصلك إشعار بالقرار.</div>` : ''}
    ${st === 'rejected' ? H`<div class="alert warn" style="margin-top:14px">رُفض طلبك السابق. يمكنك إرسال طلب جديد بعد تحسين التعريف بنفسك.</div>` : ''}
    ${st !== 'pending' ? H`<form data-form="pubreq" class="panel" style="margin-top:14px"><div class="field"><label for="pm">عرّفنا بنفسك وبعملك</label><textarea id="pm" name="message" required minlength="10" maxlength="800" placeholder="من أنت؟ ماذا تريد أن تنشر؟ هل لديك فريق؟ ما خبرتك بالترجمة أو النشر؟"></textarea><div class="hint">10 إلى 800 حرف.</div></div><button class="btn primary" type="submit">إرسال الطلب</button></form>` : ''}
  </div></div>`);
}, { auth: true });
FORM.pubreq = async (f, v) => { await rpc('request_publisher', { p_message: v.message }); await loadMe(); toast('وصل طلبك للإدارة', 'ok'); go('#/become-publisher'); };

// ---------- المكتبة ----------
const SHELVES = { all: 'الكل', reading: 'أقرأها', favorite: 'المفضلة', later: 'لاحقاً', completed: 'أنهيتها', dropped: 'تركتها' };
route('/library', async ctx => {
  const shelf = SHELVES[ctx.q.shelf] ? ctx.q.shelf : 'all'; const page = Math.max(1, +ctx.q.page || 1);
  ctx.title('مكتبتي');
  const d = await load(ctx, 'lib_list', { p_shelf: shelf, p_page: page });
  ctx.show(H`<div class="page"><div class="wrap"><h1>مكتبتي</h1>
    <div class="tabs" role="tablist">${Object.entries(SHELVES).map(([k, v]) => H`<a role="tab" href="#/library${k === 'all' ? '' : '?shelf=' + k}" aria-selected="${k === shelf}">${v}${(d.counts && d.counts[k]) ? H`<span class="n">${d.counts[k]}</span>` : ''}</a>`)}${offSupported() ? H`<a role="tab" href="#/offline">على التلفون${offList().length ? H`<span class="n">${offList().length}</span>` : ''}</a>` : ''}</div>
    ${d.items.length ? H`<div class="grid">${d.items.map(it => H`<div><a class="mcard" href="#/manga/${it.manga.id}">${cover(it.manga)}<h3>${it.manga.title}</h3></a>
      <div class="sub muted small" style="margin-top:2px">${it.progress ? H`<a href="#/read/${it.progress.chapter_id}"><u>تابع: فصل ${numStr(it.progress.number)}</u></a>` : 'لم تبدأ بعد'}${it.new_count ? H` <span class="chip on" style="margin-inline-start:6px">${it.new_count} جديد</span>` : ''}</div></div>`)}</div>${pager(page, d.total, 24, 'libPage')}`
      : empty(shelf === 'all' ? 'مكتبتك فارغة' : 'لا توجد أعمال في هذا الرف', 'افتح أي مانجا واختر «أضف للمفضلة» أو ضعها على رف.', H`<a class="btn primary" href="#/browse">تصفح الأعمال</a>`)}
  </div></div>`);
}, { auth: true });
ACT.libPage = el => { const { q } = parseHash(); q.page = el.dataset.page; go('#/library' + qs(q)); };

// ---------- الإشعارات ----------
route('/notifications', async ctx => {
  const page = Math.max(1, +ctx.q.page || 1);
  ctx.title('الإشعارات');
  const d = await load(ctx, 'notif_list', { p_page: page });
  if (me && me.unread !== d.unread) { me.unread = d.unread; chrome(); }
  const icon = { new_chapter: 'book', comment_reply: 'chat', review_result: 'shield', publisher_activity: 'users', system: 'bell' };
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><div class="dash-top"><h1>الإشعارات</h1>${d.unread ? H`<button class="btn sm" data-act="notifAll">تعليم الكل كمقروء</button>` : ''}</div>
    ${d.items.length ? H`<div class="col" style="margin-top:12px">${d.items.map(n => H`<a class="q-item" href="${safeNext(n.link) || '#/notifications'}" data-act="notifOpen" data-id="${n.id}" style="${n.read ? 'opacity:.7' : 'border-color:var(--pink)'}"><span class="icon-btn" style="background:var(--surface2)">${ic(icon[n.type] || 'bell')}</span><div class="grow"><b>${n.title}</b><div class="muted small">${n.body || ''}</div><div class="faint tiny">${ago(n.at)}</div></div></a>`)}</div>${pager(page, d.total, 20, 'notifPage')}`
      : empty('لا توجد إشعارات', 'سيصلك هنا كل جديد عن مانجاك المفضلة وقرارات المراجعة والردود.')}
  </div></div>`);
}, { auth: true });
ACT.notifOpen = async (el) => { const href = el.getAttribute('href'); try { await rpc('notif_read', { p_ids: [el.dataset.id] }); await loadMe(); chrome(); } catch { } go(href); };
ACT.notifAll = async () => { await rpc('notif_read', {}); await loadMe(); chrome(); render(); };
ACT.notifPage = el => go('#/notifications?page=' + el.dataset.page);

// ---------- الإعدادات ----------
route('/settings', async ctx => {
  ctx.title('الإعدادات');
  const pr = me.privacy || {}, np = me.notif_prefs || {};
  const sw = (name, label, on, sub) => H`<label class="opt-row"><div class="tx"><b>${label}</b>${sub ? H`<div class="muted small">${sub}</div>` : ''}</div><input type="checkbox" name="${name}" ${on ? 'checked' : ''}></label>`;
  ctx.show(H`<div class="page"><div class="wrap" style="max-width:720px"><h1>الإعدادات</h1>
    ${wallPanel()}
    ${familyPanel()}
    <form class="panel" data-form="saveProfile" style="margin-top:14px"><h2>الملف الشخصي</h2>
      <div class="row" style="gap:14px;margin-bottom:14px">${avatar(me, true)}<div><label class="btn sm" for="avf">تغيير الصورة</label><input type="file" id="avf" accept="image/*" style="display:none" data-file="avatar">${me.avatar ? H` <button type="button" class="btn sm ghost" data-act="avatarDel">إزالة</button>` : ''}<div class="hint">تستطيع تحريك الصورة وتكبيرها وتدويرها قبل الحفظ.</div></div></div>
      <div class="field"><label for="sn">الاسم الظاهر</label><input id="sn" name="name" value="${me.name}" maxlength="40" required></div>
      <div class="field"><label for="su">اسم المستخدم</label><input id="su" name="username" value="${me.username}" maxlength="24" dir="ltr"></div>
      <div class="field"><label for="sb">نبذة</label><textarea id="sb" name="bio" maxlength="400">${me.bio || ''}</textarea></div>
      ${['publisher', 'owner'].includes(me.role) ? H`<div class="field"><label for="st">اسم الفريق (يظهر في صفحة الناشر)</label><input id="st" name="team" value="${me.team || ''}" maxlength="60"></div>` : ''}
      <button class="btn primary" type="submit">حفظ الملف</button></form>
    <form class="panel" data-form="savePrivacy"><h2>الخصوصية والإشعارات</h2>
      ${sw('stats', 'إظهار إحصائياتي في ملفي', pr.stats !== false)}${sw('favorites', 'إظهار مفضلتي للآخرين', pr.favorites)}${sw('activity', 'إظهار نشاطي الأخير', pr.activity)}${sw('dm', 'السماح للأعضاء بمراسلتي', pr.dm !== false, 'إن أغلقتها لا يستطيع أحد بدء محادثة جديدة معك، وتبقى محادثاتك الحالية.')}
      <div class="lbl" style="margin:14px 0 4px">أريد إشعاراً عند</div>
      ${sw('new_chapter', 'صدور فصل جديد من مانجا في مكتبتي', np.new_chapter !== false)}${sw('comment_reply', 'رد أحد على تعليقي', np.comment_reply !== false)}${sw('review_result', 'قرار مراجعة أعمالي', np.review_result !== false)}${sw('publisher_activity', 'نشاط الناشرين الذين أتابعهم', np.publisher_activity !== false)}
      <button class="btn primary" type="submit" style="margin-top:12px">حفظ</button></form>
    <div class="panel" id="blk"><h2>الأعضاء المحظورون</h2><div id="blk-body">${spinner()}</div></div>
    ${me.role === 'owner' ? H`<div class="panel"><h2>كلمة المرور والأجهزة</h2><p class="muted small">حساب المالك يتغيّر من صفحة «حماية الحساب».</p><a class="btn" href="#/security">${ic('shield')} حماية الحساب</a></div>` : H`<form class="panel" data-form="changePw" autocomplete="off"><h2>كلمة المرور</h2><div class="field"><label for="pw1">كلمة مرور جديدة</label><input id="pw1" name="p1" type="password" minlength="8" required dir="ltr" autocomplete="new-password"></div><div class="field"><label for="pw2">تأكيد كلمة المرور</label><input id="pw2" name="p2" type="password" minlength="8" required dir="ltr" autocomplete="new-password"></div><button class="btn" type="submit">تغيير كلمة المرور</button></form>`}
    ${me.role === 'owner' ? H`<div class="panel"><h2>حذف الحساب</h2><p class="muted small">حساب المالك لا يُحذف من هنا.</p></div>` : H`<form class="panel" data-form="delAccount" autocomplete="off"><h2>حذف الحساب</h2>
      <p class="muted small">يحذف حسابك وبريدك ومكتبتك وتقييماتك وتعليقاتك نهائياً ولا يمكن التراجع. بدون ذلك يبقى حسابك محفوظاً دائماً. كلمة المرور تُحفظ مشفّرة ولا يراها أحد.</p>
      <div class="field"><label for="dpw">كلمة المرور الحالية</label><input id="dpw" name="pw" type="password" required dir="ltr" autocomplete="current-password"></div>
      <button class="btn bad" type="submit">حذف حسابي نهائياً</button></form>`}
    <div class="panel"><h2>المظهر والقراءة</h2><div class="row wrap-r"><button class="btn" data-act="theme">${ic('moon')} تبديل المظهر (فاتح / داكن)</button><button class="btn" data-act="resetRead">إعادة إعدادات القراءة</button></div><p class="muted small" style="margin-top:10px">البريد: <span class="kbd">${me.email || ''}</span> · الرتبة: ${ROLE_AR[me.role]}</p></div>
    <div class="row"><button class="btn bad" data-act="logout">${ic('logout')} تسجيل الخروج</button></div>
  </div></div>`);
  loadBlocked(ctx);
}, { auth: true });
async function loadBlocked(ctx) {
  const box = $('#blk-body'); if (!box) return;
  try {
    const list = await load(ctx, 'block_list'); if (!ctx.live()) return;
    box.innerHTML = list.length ? H`<p class="muted small" style="margin-bottom:8px">لا يستطيع هؤلاء مراسلتك، ولا تستطيع مراسلتهم.</p>${list.map(u => H`<div class="opt-row" style="align-items:center">${avatar(u)}<div class="tx"><a href="#/user/${u.username}"><b>${u.name}</b></a><div class="muted small">@${u.username}</div></div><button class="btn sm" data-act="unblock" data-id="${u.id}">إلغاء الحظر</button></div>`)}`
      : H`<p class="muted small">لم تحظر أحداً.</p>`;
  } catch (e) { if (ctx.live()) box.innerHTML = H`<p class="muted small">${e.message}</p>`; }
}
ACT.unblock = async el => { await rpc('user_block', { p_user: el.dataset.id, p_block: false }); toast('أُلغي الحظر', 'ok'); const row = el.closest('.opt-row'); row.remove(); const b = $('#blk-body'); if (b && !$('.opt-row', b)) b.innerHTML = H`<p class="muted small">لم تحظر أحداً.</p>`; };
FORM.saveProfile = async (f, v) => {
  const p = { name: v.name, bio: v.bio, username: v.username }; if ('team' in v) p.team = v.team;
  me = await rpc('update_profile', { p }); toast('حُفظ الملف الشخصي', 'ok'); chrome(); render();
};
FORM.savePrivacy = async (f, v) => {
  me = await rpc('update_profile', { p: { privacy: { stats: v.stats, favorites: v.favorites, activity: v.activity, dm: v.dm }, notif_prefs: { new_chapter: v.new_chapter, comment_reply: v.comment_reply, review_result: v.review_result, publisher_activity: v.publisher_activity } } });
  toast('حُفظت الإعدادات', 'ok');
};
FORM.changePw = async (f, v) => {
  if (v.p1 !== v.p2) throw mkErr('كلمتا المرور غير متطابقتين.', 'MISMATCH');
  await setPassword(v.p1); f.reset(); toast('تم تغيير كلمة المرور', 'ok');
};
FORM.delAccount = async (f, v) => {
  const w = loginLock(); if (w) throw mkErr(`محاولات كثيرة خاطئة. انتظر ${w} ثانية ثم حاول.`, 'LOCK', 0);
  const r = await rawFetch('POST', '/auth/v1/token?grant_type=password', { body: { email: String(me.email || '').toLowerCase(), password: v.pw }, noAuth: true });
  if (!r.ok) { if (r.status === 400 || r.status === 422) loginFailed(); throw mkErr('كلمة المرور غير صحيحة.', 'BAD_PW'); }
  if (!await confirmDlg('سيُحذف حسابك نهائياً ولا يمكن استرجاعه. هل أنت متأكد؟', { danger: true, ok: 'حذف حسابي', title: 'حذف الحساب' })) return;
  // خطوة تمهيد: يحذف الخادم ريلاتك من القاعدة ويعيد مسارات ملفاتك فنحذفها من التخزين، ثم الحذف النهائي
  const prep = await rpc('delete_my_account', { p_prepare: true });
  for (const [bucket, list] of [['reels', prep.reels || []], ['reelvideos', prep.videos || []], ['avatars', prep.avatars || []]]) {
    for (let i = 0; i < list.length; i += 100) { try { await storageRemove(bucket, list.slice(i, i + 100)); } catch { } }
  }
  await rpc('delete_my_account');
  loginOk(); setSession(null); me = null; authChanged('logout'); go('#/'); toast('تم حذف حسابك نهائياً', 'ok');
};
document.addEventListener('change', e => {
  const el = e.target.closest('[data-file="avatar"]'); if (!el || !el.files[0]) return; const file = el.files[0]; el.value = '';
  busy(el.closest('form').querySelector('label.btn'), async () => {
    const img = await cropImage(file, { size: 256, maxBytes: 400000, title: 'اضبط صورة حسابك' });
    if (!img) return;
    const path = `${me.id}/a-${rid()}.${img.ext}`;
    await uploadRetry('avatars', path, img.blob);
    const old = me.avatar; me = await rpc('update_profile', { p: { avatar: path } });
    if (old) storageRemove('avatars', [old]);
    toast('تم تحديث الصورة', 'ok'); chrome(); render();
  });
});
ACT.avatarDel = async () => { const old = me.avatar; me = await rpc('update_profile', { p: { avatar: null } }); if (old) storageRemove('avatars', [old]); chrome(); render(); };
ACT.resetRead = () => { store.del('mw_read'); toast('أُعيدت إعدادات القراءة', 'ok'); };
