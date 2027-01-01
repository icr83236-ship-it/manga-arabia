const H = require('./sqlhelp.cjs');
const { admin, rpc, svc, sqlAs, ok, eq, expectErr, uuid, section } = H;
const crypto = require('crypto');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const norm = c => c.replace(/-/g, '');

function signup(email, meta = {}) {
  const id = uuid();
  admin(`insert into auth.users(id,email,raw_user_meta_data) values ('${id}','${email}',$m$${JSON.stringify(meta)}$m$::jsonb)`);
  return id;
}
function obj(bucket, name, owner) { admin(`insert into storage.objects(bucket_id,name,owner_id) values ('${bucket}','${name}',${owner ? `'${owner}'` : 'null'})`); }
function mkPages(chId, n, tag = 'a') {
  const out = [];
  for (let i = 1; i <= n; i++) { const path = `${chId}/${tag}${i}.webp`; obj('pages', path, null); out.push({ path, w: 800, h: 1200, bytes: 90000, hash: sha(tag + i + chId) }); }
  return out;
}
function role(id) { return admin(`select role from public.profiles where id='${id}'`); }

// ===================================================================
section('1. الحسابات المغلقة وحساب المالك الأول');
// الافتراضي في 4.1: التسجيل مفتوح لأي شخص (يغلقه المالك من الإعدادات)
eq(JSON.parse(admin("select public.site_info()::text")).open_signup, true, 'الافتراضي: التسجيل مفتوح للجميع');
eq(JSON.parse(admin("select public.signup_status('')::text")).open, true, 'signup_status يخبر أن التسجيل مفتوح افتراضياً');
admin("update public.site_settings set value='false' where key='open_signup'"); // بقية الاختبارات تبدأ بوضع الدعوة
expectErr(() => signup('x@x.com'), 'SIGNUP_CLOSED', 'تسجيل بدون دعوة مرفوض (التسجيل مغلق)');
expectErr(() => signup('x@x.com', { invite_code: 'AAAA-BBBB' }), 'INVITE_INVALID', 'رمز دعوة مزيف مرفوض');
expectErr(() => signup('x@x.com', { role: 'owner' }), 'SIGNUP_CLOSED', 'تمرير role=owner في البيانات لا يفيد');
expectErr(() => rpc(null, 'bootstrap_owner_invite'), 'permission denied', 'الزائر لا يستطيع استدعاء دعوة المالك');
const ocode = admin('select public.bootstrap_owner_invite()');
ok(/^[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}-[0-9A-F]{5}$/.test(ocode), 'شكل رمز دعوة المالك');
eq(rpc(null, 'signup_status', { p_code: ocode }).invite, { valid: true, role: 'owner' }, 'signup_status يعرف أن دعوة المالك صالحة');
const OWNER = signup('owner@x.com', { invite_code: ocode, name: 'المالك' });
eq(role(OWNER), 'owner', 'الحساب بدعوة المالك صار مالكاً');
expectErr(() => signup('owner2@x.com', { invite_code: ocode }), 'INVITE_INVALID', 'دعوة المالك لا تُستخدم مرتين');
expectErr(() => admin('select public.bootstrap_owner_invite()'), 'OWNER_EXISTS', 'لا دعوة مالك ثانية بعد وجود مالك');
eq(rpc(null, 'site_info').has_owner, true, 'site_info يعرف وجود مالك');

// المالك ينشئ دعوات
const inv = {};
for (const r of ['reviewer', 'publisher', 'user']) inv[r] = rpc(OWNER, 'invite_create', { p_role: r, p_note: 'اختبار ' + r, p_days: 7 });
expectErr(() => rpc(OWNER, 'invite_create', { p_role: 'owner' }), 'BAD_ROLE', 'المالك لا ينشئ دعوة مالك');
const REV = signup('rev@x.com', { invite_code: inv.reviewer.code, name: 'مراجع أول', username: 'reviewer1' });
const PUB = signup('pub@x.com', { invite_code: inv.publisher.code, name: 'ناشر أول', username: 'publisher1' });
const USR = signup('usr@x.com', { invite_code: inv.user.code, name: 'قارئ' });
eq([role(REV), role(PUB), role(USR)], ['reviewer', 'publisher', 'user'], 'الأدوار تأتي من الدعوة');
expectErr(() => signup('late@x.com', { invite_code: inv.user.code }), 'INVITE_INVALID', 'الدعوة صالحة لمرة واحدة');
const inv2 = rpc(OWNER, 'invite_create', { p_role: 'user' });
rpc(OWNER, 'invite_revoke', { p_id: inv2.id });
expectErr(() => signup('rev2@x.com', { invite_code: inv2.code }), 'INVITE_INVALID', 'دعوة ملغاة مرفوضة');
const inv3 = rpc(OWNER, 'invite_create', { p_role: 'user' });
admin(`update public.invites set expires_at = now() - interval '1 minute' where id='${inv3.id}'`);
expectErr(() => signup('exp@x.com', { invite_code: inv3.code }), 'INVITE_INVALID', 'دعوة منتهية مرفوضة');
// التسجيل المفتوح
rpc(OWNER, 'settings_set', { p_key: 'open_signup', p_value: true });
const OPEN = signup('open@x.com', { name: 'زائر جديد' });
eq(role(OPEN), 'user', 'التسجيل المفتوح ينتج مستخدماً عادياً فقط');
const OPEN2 = signup('open2@x.com', { role: 'owner', invite_code: '' });
eq(role(OPEN2), 'user', 'حتى مع التسجيل المفتوح لا يمكن طلب دور من المتصفح');
rpc(OWNER, 'settings_set', { p_key: 'open_signup', p_value: false });
expectErr(() => signup('closed-again@x.com'), 'SIGNUP_CLOSED', 'بعد الإغلاق يرجع التسجيل مغلقاً');

// ===================================================================
section('2. منع تصعيد الصلاحيات');
expectErr(() => sqlAs(USR, `update public.profiles set role='owner' where id='${USR}'`), 'permission denied', 'المستخدم لا يعدّل جدول الحسابات مباشرة');
expectErr(() => sqlAs(USR, `select * from public.profiles`), 'permission denied', 'المستخدم لا يقرأ جدول الحسابات مباشرة');
expectErr(() => sqlAs(null, `select * from public.mangas`), 'permission denied', 'الزائر لا يقرأ جدول المانجا مباشرة');
expectErr(() => sqlAs(PUB, `insert into public.mangas(publisher_id,title) values ('${PUB}','x y z')`), 'permission denied', 'الناشر لا يكتب بجدول المانجا مباشرة');
expectErr(() => sqlAs(PUB, `update public.chapters set status='published'`), 'permission denied', 'الناشر لا ينشر فصله بنفسه مباشرة');
expectErr(() => sqlAs(USR, `select * from public.audit_log`), 'permission denied', 'سجل العمليات لا يُقرأ مباشرة');
for (const [who, name] of [[USR, 'مستخدم'], [PUB, 'ناشر'], [REV, 'مراجع']]) {
  expectErr(() => rpc(who, 'admin_set_role', { p_user: USR, p_role: 'reviewer' }), 'FORBIDDEN', `${name} لا يستدعي admin_set_role`);
  expectErr(() => rpc(who, 'settings_set', { p_key: 'open_signup', p_value: true }), 'FORBIDDEN', `${name} لا يغيّر الإعدادات`);
  expectErr(() => rpc(who, 'invite_create', { p_role: 'user' }), 'FORBIDDEN', `${name} لا ينشئ دعوات`);
  expectErr(() => rpc(who, 'admin_users', {}), 'FORBIDDEN', `${name} لا يرى قائمة المستخدمين`);
  expectErr(() => rpc(who, 'audit_list', {}), 'FORBIDDEN', `${name} لا يرى سجل العمليات`);
  expectErr(() => rpc(who, 'trust_override', { p_user: PUB, p_level: 'green', p_reason: 'تجربة تصعيد' }), 'FORBIDDEN', `${name} لا يعدّل الموثوقية`);
}
expectErr(() => rpc(null, 'admin_stats', {}), 'permission denied', 'الزائر لا يستدعي دوال الإدارة أصلاً');
expectErr(() => rpc(null, 'my_profile', {}), 'permission denied', 'الزائر لا يستدعي my_profile');
expectErr(() => rpc(null, 'rev_queue', {}), 'permission denied', 'الزائر لا يرى طابور المراجعة');
expectErr(() => rpc(USR, 'rev_queue', {}), 'FORBIDDEN', 'المستخدم لا يرى طابور المراجعة');
expectErr(() => rpc(PUB, 'rev_queue', {}), 'FORBIDDEN', 'الناشر لا يرى طابور المراجعة');
expectErr(() => rpc(USR, 'pub_dashboard', {}), 'FORBIDDEN', 'المستخدم العادي ليس ناشراً');
expectErr(() => rpc(REV, 'pub_dashboard', {}), 'FORBIDDEN', 'المراجع لا ينشر');
expectErr(() => rpc(PUB, '_fail', { p_code: 'x', p_msg: 'y' }), 'permission denied', 'الدوال الداخلية غير قابلة للاستدعاء');
expectErr(() => rpc(PUB, '_audit', { p_action: 'x', p_type: 'x', p_target: 'x', p_before: {}, p_after: {}, p_reason: 'x' }), 'permission denied', 'دالة السجل الداخلية مغلقة');
expectErr(() => rpc(OWNER, 'admin_set_role', { p_user: OWNER, p_role: 'user' }), 'FORBIDDEN', 'لا يمكن تنزيل رتبة المالك');
expectErr(() => rpc(OWNER, 'admin_set_role', { p_user: USR, p_role: 'owner' }), 'BAD_ROLE', 'لا يمكن منح رتبة المالك');
expectErr(() => rpc(OWNER, 'admin_suspend', { p_user: OWNER, p_hours: 1, p_reason: 'تجربة' }), 'FORBIDDEN', 'لا يمكن إيقاف المالك');
expectErr(() => admin(`update public.profiles set role='reviewer' where id='${USR}'`), 'FORBIDDEN', 'حتى مدير القاعدة لا يغيّر الدور بلا مسار إداري (مشغّل الحماية)');
eq(role(USR), 'user', 'دور المستخدم لم يتغير');
// المالك يرى المستخدمين مع البريد
expectErr(() => admin(`update public.profiles set role='owner' where id = '${REV}'`), null, 'لا يمكن وجود مالكين (مشغّل + فهرس فريد)');
const users = rpc(OWNER, 'admin_users', {});
ok(users.total >= 6 && users.items.some(u => u.email === 'owner@x.com'), 'المالك يرى المستخدمين والبريد');

// ===================================================================
section('3. مسار الناشر: مانجا وفصول');
let m = rpc(PUB, 'pub_save_manga', { p: { title: 'أرض الأحلام', description: 'قصة طويلة عن فتى يبحث عن أرض الأحلام عبر البحار.', genres: ['أكشن', 'مغامرة'], author: 'مؤلف', artist: 'رسام' } });
const MID = m.id; eq(m.status, 'draft', 'المانجا الجديدة مسودة');
expectErr(() => rpc(PUB, 'pub_save_manga', { p: { title: 'x' } }), 'BAD_TITLE', 'اسم قصير مرفوض');
expectErr(() => rpc(PUB, 'pub_save_manga', { p: { title: 'مانجا ثانية', genres: ['تصنيف وهمي'] } }), 'BAD_GENRE', 'تصنيف غير معروف مرفوض');
expectErr(() => rpc(PUB, 'pub_submit_manga', { p_id: MID }), 'NO_COVER', 'لا إرسال بلا غلاف');
expectErr(() => rpc(PUB, 'pub_save_manga', { p: { id: MID, cover: MID + '/c.webp' } }), 'BAD_COVER', 'غلاف لم يُرفع مرفوض');
obj('covers', `${MID}/c.webp`, PUB);
m = rpc(PUB, 'pub_save_manga', { p: { id: MID, cover: `${MID}/c.webp` } });
eq(m.cover, `${MID}/c.webp`, 'حفظ مسار الغلاف');
expectErr(() => rpc(PUB, 'pub_save_manga', { p: { id: MID, cover: `${uuid()}/c.webp` } }), 'BAD_COVER', 'غلاف بمسار مانجا أخرى مرفوض');
expectErr(() => rpc(PUB, 'pub_submit_manga', { p_id: MID }), 'NO_CHAPTERS', 'لا يمكن إرسال مانجا بدون فصل فعلي');
// ناشر آخر لا يلمس مانجا غيره
const inv4 = rpc(OWNER, 'invite_create', { p_role: 'publisher' });
const PUB2 = signup('pub2@x.com', { invite_code: inv4.code, name: 'ناشر ثان' });
expectErr(() => rpc(PUB2, 'pub_save_manga', { p: { id: MID, title: 'سرقة اسم' } }), 'FORBIDDEN', 'ناشر آخر لا يعدّل مانغتي');
expectErr(() => rpc(PUB2, 'pub_delete_manga', { p_id: MID }), 'FORBIDDEN', 'ناشر آخر لا يحذف مانغتي');
expectErr(() => rpc(PUB2, 'pub_save_chapter', { p: { manga_id: MID, number: 1 } }), 'FORBIDDEN', 'ناشر آخر لا يضيف فصلاً لمانغتي');
// فصل 1
let c1 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 1, title: 'البداية' } });
expectErr(() => rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 1, title: 'مكرر' } }), 'DUP_NUMBER', 'رقم فصل مكرر مرفوض');
expectErr(() => rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: -3 } }), 'BAD_NUMBER', 'رقم فصل سالب مرفوض');
expectErr(() => rpc(PUB, 'pub_submit_chapter', { p_id: c1.id }), 'EMPTY_CHAPTER', 'لا يمكن إرسال فصل فارغ');
expectErr(() => rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [{ path: `${c1.id}/ghost.webp`, hash: sha('g') }] }), 'MISSING_FILE', 'صفحة لم تُرفع فعلياً مرفوضة');
expectErr(() => rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [{ path: `${uuid()}/x.webp`, hash: sha('g') }] }), 'BAD_PATH', 'مسار صفحة يخص فصلاً آخر مرفوض');
let pg1 = mkPages(c1.id, 4, 'p');
expectErr(() => rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [pg1[0], { ...pg1[1], hash: pg1[0].hash }] }), 'DUP_PAGES', 'صفحتان متطابقتان داخل الفصل مرفوضتان');
let r = rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [pg1[2], pg1[0], pg1[1], pg1[3]] });
eq(r.pages, 4, 'حفظ 4 صفحات');
let det = rpc(PUB, 'pub_get_chapter', { p_id: c1.id });
eq(det.pages.map(p => p.path), [pg1[2], pg1[0], pg1[1], pg1[3]].map(p => p.path), 'ترتيب الصفحات محفوظ كما أُرسل');
r = rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [pg1[0], pg1[1], pg1[3]] });
eq(r.orphans, [pg1[2].path], 'حذف صفحة يرجع الملف اليتيم لحذفه من التخزين');
// فصل ثان مطابق الصفحات
let c2 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 2, title: 'نسخة' } });
const dupPages = [pg1[0], pg1[1], pg1[3]].map((p, i) => { const path = `${c2.id}/d${i}.webp`; obj('pages', path, null); return { ...p, path }; });
rpc(PUB, 'pub_set_pages', { p_chapter: c2.id, p_pages: dupPages });
expectErr(() => rpc(PUB, 'pub_submit_chapter', { p_id: c2.id }), 'DUP_CHAPTER', 'فصل مطابق لفصل آخر في نفس المانجا مرفوض');
rpc(PUB, 'pub_set_pages', { p_chapter: c2.id, p_pages: mkPages(c2.id, 3, 'z') });
// إرسال المانجا يحمل الفصول الجاهزة
r = rpc(PUB, 'pub_submit_manga', { p_id: MID });
eq(r.status, 'pending', 'المانجا بانتظار المراجعة');
const dash = rpc(PUB, 'pub_dashboard', {});
eq(dash.mangas[0].counts.pending, 2, 'الفصلان الجاهزان أُرسلا مع المانجا');
expectErr(() => rpc(PUB, 'pub_save_manga', { p: { id: MID, title: 'تعديل أثناء المراجعة' } }), 'UNDER_REVIEW', 'لا تعديل أثناء المراجعة');
expectErr(() => rpc(PUB, 'pub_set_pages', { p_chapter: c1.id, p_pages: [] }), 'BAD_STATE', 'لا تعديل صفحات فصل قيد المراجعة');

// ===================================================================
section('4. الزائر لا يرى غير المنشور (قاعدة البيانات)');
eq(rpc(null, 'get_manga', { p_id: MID }), null, 'مانجا قيد المراجعة غير ظاهرة للزائر');
eq(rpc(null, 'get_chapter', { p_id: c1.id }), null, 'فصل قيد المراجعة غير ظاهر للزائر');
eq(rpc(USR, 'get_manga', { p_id: MID }), null, 'ولا للمستخدم العادي');
eq(rpc(PUB2, 'get_manga', { p_id: MID }), null, 'ولا لناشر آخر');
ok(rpc(PUB, 'get_manga', { p_id: MID }) !== null, 'صاحبها يراها');
ok(rpc(REV, 'get_manga', { p_id: MID }) !== null, 'المراجع يراها');
eq(rpc(null, 'search_manga', {}).total, 0, 'البحث العام لا يعيد شيئاً');
eq(rpc(null, 'home_data', {}).latest, [], 'الرئيسية فارغة');
eq(rpc(null, 'get_publisher', { p_ref: PUB }).mangas, [], 'صفحة الناشر العامة لا تعرض غير المنشور');
eq(admin(`select count(*) from storage.objects where bucket_id='pages'`) > 0, true, '(تأكيد وجود ملفات في التخزين)');
eq(sqlAs(null, `select count(*) from storage.objects where bucket_id='pages'`), '0', 'الزائر لا يرى ملفات الصفحات غير المنشورة في التخزين');
eq(sqlAs(USR, `select count(*) from storage.objects where bucket_id='pages'`), '0', 'المستخدم العادي لا يراها');
ok(Number(sqlAs(REV, `select count(*) from storage.objects where bucket_id='pages'`)) > 0, 'المراجع يراها للمعاينة');
ok(Number(sqlAs(PUB, `select count(*) from storage.objects where bucket_id='pages'`)) > 0, 'الناشر صاحب الفصل يراها');
eq(sqlAs(PUB2, `select count(*) from storage.objects where bucket_id='pages'`), '0', 'ناشر آخر لا يراها');

// ===================================================================
section('5. المراجعة');
const q = rpc(REV, 'rev_queue', {});
eq([q.manga, q.chapter], [1, 0], 'الطابور: مانجا واحدة، والفصول تنتظر قبول المانجا');
eq(q.items[0].publisher.trust, 'white', 'الناشر الجديد أبيض');
expectErr(() => rpc(PUB, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'approved' }), 'FORBIDDEN', 'الناشر لا يقبل مانغته');
expectErr(() => rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'rejected' }), 'REASON_REQUIRED', 'الرفض بدون سبب مرفوض');
expectErr(() => rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'changes_requested', p_reason: '..' }), 'REASON_REQUIRED', 'سبب قصير جداً مرفوض');
expectErr(() => rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c1.id, p_decision: 'approved' }), 'MANGA_NOT_APPROVED', 'لا قبول فصل قبل قبول المانجا');
// طلب تعديل ثم إعادة إرسال
r = rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'changes_requested', p_reason: 'الوصف قصير، وأضف تصنيفاً أدق' });
eq(r.status, 'changes_requested', 'طلب تعديل');
expectErr(() => rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'approved' }), 'BAD_STATE', 'لا قرار على عنصر ليس بانتظار المراجعة');
const dash2 = rpc(PUB, 'pub_dashboard', {});
eq(dash2.mangas[0].status, 'changes_requested', 'الناشر يرى الحالة');
eq(dash2.mangas[0].last_reason, 'الوصف قصير، وأضف تصنيفاً أدق', 'الناشر يرى سبب طلب التعديل');
const note1 = rpc(PUB, 'notif_list', {});
ok(note1.items.some(n => n.type === 'review_result' && n.body.includes('الوصف قصير')), 'وصل تنبيه بسبب التعديل');
rpc(PUB, 'pub_save_manga', { p: { id: MID, description: 'قصة طويلة ومفصلة عن فتى شجاع يبحث عن أرض الأحلام عبر البحار والجزر الغامضة.' } });
r = rpc(PUB, 'pub_submit_manga', { p_id: MID });
eq(r.status, 'pending', 'أُعيد الإرسال');
// رفض ثم أرشفة
r = rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'rejected', p_reason: 'محتوى منسوخ من موقع آخر', p_category: 'violation' });
eq(r.status, 'rejected', 'رفض');
let mm = rpc(PUB, 'get_manga', { p_id: MID });
eq([mm.manga.status, mm.manga.archive_kind], ['archived', 'rejected'], 'المرفوضة تنتقل للأرشيف');
eq(mm.manga.archive_reason, 'محتوى منسوخ من موقع آخر', 'سبب الرفض يظهر للناشر');
eq(rpc(null, 'get_manga', { p_id: MID }), null, 'المؤرشفة مخفية عن الزائر');
const arch = rpc(REV, 'archive_list', {});
eq(arch.total, 1, 'تظهر في الأرشيف للمراجع');
ok(arch.items[0].history.length >= 3, 'سجل المراجعة ظاهر في الأرشيف');
expectErr(() => rpc(USR, 'archive_list', {}), 'FORBIDDEN', 'المستخدم لا يرى الأرشيف');
expectErr(() => rpc(PUB, 'archive_list', {}), 'FORBIDDEN', 'الناشر لا يرى الأرشيف العام');
expectErr(() => rpc(null, 'archive_list', {}), 'permission denied', 'الزائر لا يرى الأرشيف');
eq(sqlAs(null, `select count(*) from storage.objects where bucket_id='pages'`), '0', 'ملفات المؤرشفة غير متاحة للزائر');
expectErr(() => rpc(REV, 'archive_purge', { p_id: MID }), 'FORBIDDEN', 'المراجع لا يحذف نهائياً');
// الناشر يعدّل ويعيد إرسال المرفوضة
rpc(PUB, 'pub_save_manga', { p: { id: MID, description: 'نسخة معدلة: قصة أصلية بالكامل عن فتى يسافر بحثاً عن أرض الأحلام.' } });
r = rpc(PUB, 'pub_submit_manga', { p_id: MID });
eq(r.status, 'pending', 'الناشر يعيد إرسال المرفوضة بعد التعديل');
// استعادة من الأرشيف بواسطة الطاقم
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'rejected', p_reason: 'غلاف غير مناسب للعرض العام', p_category: 'quality' });
r = rpc(REV, 'archive_restore', { p_id: MID });
eq(r.ok, true, 'المراجع يعيد المانجا للمراجعة');
// قبول مع الفصول
expectErr(() => rpc(PUB, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'approved' }), 'FORBIDDEN', 'الناشر ما زال لا يقبل');
// مراجع لا يراجع أعمال نفسه: نجرّب بمراجع ناشر
r = rpc(REV, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'approved' });
eq(r.resolved, true, 'قبول المانجا مع فصولها');
mm = rpc(null, 'get_manga', { p_id: MID });
eq([mm.manga.chapters, mm.chapters.length], [2, 2], 'ظهرت للعامة بفصلين منشورين');
ok(rpc(null, 'get_chapter', { p_id: c1.id }) !== null, 'الفصل ظاهر للقارئ');
eq(rpc(null, 'get_chapter', { p_id: c1.id }).pages.length, 3, 'صفحاته الثلاث');
eq(rpc(null, 'search_manga', { p_q: 'ارض الاحلام' }).total, 1, 'البحث بالعربية يتجاهل الهمزة والتشكيل (أرض → ارض)');
eq(rpc(null, 'search_manga', { p_q: 'ناشر اول' }).total, 1, 'البحث باسم الناشر');
eq(rpc(null, 'search_manga', { p_genres: ['أكشن'] }).total, 1, 'التصفية بالتصنيف');
eq(rpc(null, 'search_manga', { p_q: '%' }).total, 0, 'البحث بـ % لا يطابق كل شيء (يُعامل كحرف عادي)');
eq(rpc(null, 'search_manga', { p_q: '%%%' }).total, 0, 'البحث بـ %%% لا يطابق كل شيء');
eq(rpc(null, 'search_manga', { p_q: '_' }).total, 0, 'البحث بـ _ لا يطابق كل شيء');
eq(rpc(null, 'search_manga', { p_q: 'ارض_الاحلام' }).total, 0, 'الشرطة السفلية ليست رمزاً بديلاً لأي حرف');
eq(rpc(null, 'search_manga', { p_q: 'ا%ض' }).total, 0, '% داخل الكلمة ليست رمزاً بديلاً');
eq(rpc(null, 'search_manga', { p_q: '\\' }).total, 0, 'الشرطة المائلة العكسية لا تكسر البحث');
eq(rpc(null, 'search_manga', { p_genres: ['رعب'] }).total, 0, 'تصنيف آخر لا يطابق');
eq(rpc(null, 'search_manga', { p_min_chapters: 3 }).total, 0, 'تصفية بعدد الفصول');
eq(rpc(null, 'search_manga', { p_status: 'completed' }).total, 0, 'تصفية بحالة العمل');
for (const s of ['updated', 'new', 'views', 'rating', 'trending', 'alpha']) ok(rpc(null, 'search_manga', { p_sort: s }).total === 1, 'ترتيب ' + s);
eq(sqlAs(null, `select count(*) from storage.objects where bucket_id='pages'`) > 0, true, 'الصفحات المنشورة قابلة للقراءة للزائر');
expectErr(() => rpc(PUB2, 'rev_decide', { p_type: 'manga', p_id: MID, p_decision: 'approved' }), 'FORBIDDEN', 'ناشر آخر لا يراجع');

// فصل جديد بعد القبول يمر على المراجعة
let c3 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 3, title: 'الجزيرة' } });
rpc(PUB, 'pub_set_pages', { p_chapter: c3.id, p_pages: mkPages(c3.id, 5, 'k') });
eq(rpc(PUB, 'pub_submit_chapter', { p_id: c3.id }).status, 'pending', 'الفصل الجديد ينتظر المراجعة (الإعداد: الكل)');
eq(rpc(null, 'get_manga', { p_id: MID }).chapters.length, 2, 'الفصل الجديد غير ظاهر قبل القبول');
eq(rpc(REV, 'rev_queue', { p_type: 'chapter' }).chapter, 1, 'يظهر في طابور المراجعة');
r = rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c3.id, p_decision: 'rejected', p_reason: 'صفحات غير مرتبة', p_category: 'quality' });
eq(rpc(PUB, 'pub_get_chapter', { p_id: c3.id }).chapter.reason, 'صفحات غير مرتبة', 'سبب رفض الفصل يصل الناشر');
eq(rpc(null, 'get_manga', { p_id: MID }).chapters.length, 2, 'الفصل المرفوض غير ظاهر');
rpc(PUB, 'pub_save_chapter', { p: { id: c3.id, number: 3, title: 'الجزيرة (معدّل)' } });
eq(rpc(PUB, 'pub_submit_chapter', { p_id: c3.id }).status, 'pending', 'إعادة إرسال فصل مرفوض بعد التعديل');
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c3.id, p_decision: 'approved' });
eq(rpc(null, 'get_manga', { p_id: MID }).chapters.length, 3, 'نُشر بعد القبول');
const hist = rpc(REV, 'rev_history', {});
ok(hist.total >= 5, 'سجل قرارات المراجعة محفوظ: ' + hist.total);
eq(rpc(REV, 'rev_history', { p_decision: 'rejected' }).items.every(i => i.event === 'rejected'), true, 'تصفية السجل بالقرار');

// ===================================================================
section('6. مراجعون متعددون (إعداد required_approvals = 2)');
const inv5 = rpc(OWNER, 'invite_create', { p_role: 'reviewer' });
const REV2 = signup('rev2b@x.com', { invite_code: inv5.code, name: 'مراجع ثان' });
rpc(OWNER, 'settings_set', { p_key: 'required_approvals', p_value: 2 });
let c4 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 4 } });
rpc(PUB, 'pub_set_pages', { p_chapter: c4.id, p_pages: mkPages(c4.id, 2, 'm') });
rpc(PUB, 'pub_submit_chapter', { p_id: c4.id });
r = rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c4.id, p_decision: 'approved' });
eq(r.resolved, false, 'قبول واحد لا يكفي');
expectErr(() => rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c4.id, p_decision: 'approved' }), 'ALREADY_VOTED', 'المراجع لا يصوّت مرتين');
r = rpc(REV2, 'rev_decide', { p_type: 'chapter', p_id: c4.id, p_decision: 'approved' });
eq(r.resolved, true, 'القبول الثاني يحسم');
rpc(OWNER, 'settings_set', { p_key: 'required_approvals', p_value: 1 });

// ===================================================================
section('7. التقييم');
expectErr(() => rpc(null, 'rate_manga', { p_manga: MID, p_stars: 5 }), 'permission denied', 'الزائر لا يقيّم');
expectErr(() => rpc(USR, 'rate_manga', { p_manga: MID, p_stars: 6 }), 'BAD_STARS', 'تقييم 6 مرفوض');
expectErr(() => rpc(USR, 'rate_manga', { p_manga: MID, p_stars: 0 }), 'BAD_STARS', 'تقييم 0 مرفوض');
r = rpc(USR, 'rate_manga', { p_manga: MID, p_stars: 4 });
eq([r.rating, r.votes], [4, 1], 'تقييم 4');
rpc(OPEN, 'rate_manga', { p_manga: MID, p_stars: 2 });
r = rpc(USR, 'rate_manga', { p_manga: MID, p_stars: 5 });
eq([r.rating, r.votes, r.mine], [3.5, 2, 5], 'تعديل التقييم يستبدل القديم (متوسط 3.5 من اثنين)');
eq(r.dist, { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 }, 'توزيع النجوم');
expectErr(() => rpc(USR, 'rate_manga', { p_manga: uuid(), p_stars: 3 }), 'NOT_FOUND', 'تقييم مانجا غير موجودة');
mm = rpc(USR, 'get_manga', { p_id: MID });
eq([mm.me.rating, mm.rating_dist['5']], [5, 1], 'تقييمي يظهر لي');
r = rpc(OPEN, 'unrate_manga', { p_manga: MID });
eq([r.rating, r.votes], [5, 1], 'حذف تقييم');
eq(admin(`select count(*) from public.ratings where manga_id='${MID}' and user_id='${USR}'`), '1', 'تقييم واحد فقط لكل مستخدم');

// ===================================================================
section('8. التعليقات');
expectErr(() => rpc(null, 'add_comment', { p_manga: MID, p_body: 'x' }), 'permission denied', 'الزائر لا يعلّق');
const cm1 = rpc(USR, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: null, p_body: 'مانجا رائعة!' });
expectErr(() => rpc(USR, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: null, p_body: 'مانجا رائعة!' }), 'DUPLICATE', 'تعليق مكرر مرفوض');
expectErr(() => rpc(USR, 'add_comment', { p_manga: MID, p_body: '   ' }), 'BAD_COMMENT', 'تعليق فارغ مرفوض');
const cm2 = rpc(OPEN, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: cm1.id, p_body: 'أوافقك الرأي' });
eq(cm2.depth, 1, 'رد بعمق 1');
const cm3 = rpc(USR, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: cm2.id, p_body: 'شكراً' });
const cm4 = rpc(OPEN, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: cm3.id, p_body: 'عفواً' });
const cm5 = rpc(USR, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: cm4.id, p_body: 'أعمق ما يمكن' });
const cm6 = rpc(OPEN, 'add_comment', { p_manga: MID, p_chapter: null, p_parent: cm5.id, p_body: 'تجاوز العمق' });
eq([cm5.depth, cm6.depth], [3, 3], 'العمق الأقصى 3');
ok(rpc(USR, 'notif_list', {}).items.some(n => n.type === 'comment_reply'), 'تنبيه عند الرد على تعليقي');
const cl = rpc(null, 'list_comments', { p_manga: MID });
eq(cl.items.length, 6, 'الزائر يقرأ التعليقات المتفرعة');
eq(cl.items[0].id, cm1.id, 'الترتيب: الجذر ثم الردود');
r = rpc(OPEN, 'like_comment', { p_id: cm1.id });
eq([r.liked, r.likes], [true, 1], 'إعجاب');
r = rpc(OPEN, 'like_comment', { p_id: cm1.id });
eq([r.liked, r.likes], [false, 0], 'إلغاء الإعجاب');
expectErr(() => rpc(OPEN, 'edit_comment', { p_id: cm1.id, p_body: 'تعديل غيري' }), 'FORBIDDEN', 'لا تعديل تعليق غيري');
r = rpc(USR, 'edit_comment', { p_id: cm1.id, p_body: 'مانجا رائعة جداً' });
eq(r.edited, true, 'تعديل تعليقي');
expectErr(() => rpc(OPEN, 'delete_comment', { p_id: cm1.id }), 'FORBIDDEN', 'لا حذف تعليق غيري');
expectErr(() => rpc(USR, 'comment_hide', { p_id: cm1.id, p_reason: 'مخالف' }), 'FORBIDDEN', 'المستخدم لا يخفي تعليقات');
expectErr(() => rpc(PUB, 'comment_hide', { p_id: cm1.id, p_reason: 'مخالف' }), 'FORBIDDEN', 'الناشر لا يخفي تعليقات');
expectErr(() => rpc(REV, 'comment_hide', { p_id: cm2.id, p_reason: '' }), 'REASON_REQUIRED', 'الإخفاء بدون سبب مرفوض');
rpc(REV, 'comment_hide', { p_id: cm2.id, p_reason: 'إساءة مباشرة' });
const asVisitor = rpc(null, 'list_comments', { p_manga: MID }).items.find(i => i.id === cm2.id);
eq([asVisitor.hidden, asVisitor.body], [true, null], 'التعليق المخفي لا يظهر نصه للعامة');
const asStaff = rpc(REV, 'list_comments', { p_manga: MID }).items.find(i => i.id === cm2.id);
eq(asStaff.body, 'أوافقك الرأي', 'الطاقم يرى المخفي');
expectErr(() => rpc(USR, 'add_comment', { p_manga: MID, p_parent: cm2.id, p_body: 'رد على مخفي' }), 'BAD_PARENT', 'لا رد على تعليق مخفي');
rpc(REV, 'comment_unhide', { p_id: cm2.id });
r = rpc(USR, 'delete_comment', { p_id: cm1.id });
ok(rpc(null, 'list_comments', { p_manga: MID }).items.find(i => i.id === cm1.id).deleted, 'حذف تعليق له ردود يبقيه محذوفاً دون كسر النقاش');
eq(rpc(null, 'list_comments', { p_manga: MID, p_chapter: c1.id }).items.length, 0, 'تعليقات الفصل منفصلة عن تعليقات المانجا');
rpc(USR, 'add_comment', { p_manga: MID, p_chapter: c1.id, p_parent: null, p_body: 'تعليق على الفصل الأول' });
eq(rpc(null, 'list_comments', { p_manga: MID, p_chapter: c1.id }).items.length, 1, 'تعليق فصل');
rpc(OWNER, 'settings_set', { p_key: 'comments_enabled', p_value: false });
expectErr(() => rpc(USR, 'add_comment', { p_manga: MID, p_body: 'بعد الإيقاف' }), 'COMMENTS_OFF', 'إيقاف التعليقات من الإعدادات');
rpc(OWNER, 'settings_set', { p_key: 'comments_enabled', p_value: true });

// ===================================================================
section('9. البلاغات');
r = rpc(null, 'submit_report', { p_type: 'chapter', p_target: c1.id, p_reason: 'missing_pages', p_details: 'الصفحة 3 ناقصة' });
eq(r.ok, true, 'الزائر يبلّغ');
ok(r.message.includes('لن يُحذف'), 'رسالة التأكيد واضحة');
expectErr(() => rpc(null, 'submit_report', { p_type: 'chapter', p_target: c1.id, p_reason: 'other', p_details: 'قصير' }), 'DETAILS_REQUIRED', 'سبب "أخرى" يحتاج تفاصيل');
expectErr(() => rpc(null, 'submit_report', { p_type: 'chapter', p_target: uuid(), p_reason: 'violation' }), 'NOT_FOUND', 'بلاغ عن عنصر غير موجود');
expectErr(() => rpc(null, 'submit_report', { p_type: 'manga', p_target: MID, p_reason: 'hack' }), 'BAD_REASON', 'سبب غير معروف');
rpc(USR, 'submit_report', { p_type: 'manga', p_target: MID, p_reason: 'violation', p_details: 'يحتوي مشاهد غير مناسبة', p_evidence: 'https://example.com/x' });
expectErr(() => rpc(USR, 'submit_report', { p_type: 'manga', p_target: MID, p_reason: 'violation' }), 'DUPLICATE', 'لا بلاغ مكرر مفتوح');
rpc(OPEN, 'submit_report', { p_type: 'comment', p_target: cm3.id, p_reason: 'abusive_comment', p_details: 'إساءة' });
rpc(OPEN, 'submit_report', { p_type: 'publisher', p_target: PUB, p_reason: 'violation', p_details: 'ينسخ أعمال غيره' });
expectErr(() => rpc(PUB, 'report_list', {}), 'FORBIDDEN', 'الناشر لا يرى البلاغات (ولا هوية المبلّغ)');
expectErr(() => rpc(USR, 'report_list', {}), 'FORBIDDEN', 'المستخدم لا يرى البلاغات');
const rl = rpc(REV, 'report_list', { p_status: 'open' });
eq(rl.total, 4, 'أربعة بلاغات جديدة');
ok(rl.items.some(i => i.reporter && i.reporter.name === 'قارئ'), 'المراجع يرى هوية المبلّغ');
ok(rl.items.some(i => i.reporter === null), 'بلاغ الزائر بلا هوية');
const rep = rl.items.find(i => i.type === 'manga');
expectErr(() => rpc(REV, 'report_set_status', { p_id: rep.id, p_status: 'confirmed' }), 'NOTE_REQUIRED', 'التثبيت يتطلب ملاحظة');
expectErr(() => rpc(REV, 'report_set_status', { p_id: rep.id, p_status: 'hacked', p_note: 'xxxxxx' }), 'BAD_STATUS', 'حالة غير معروفة');
eq(rpc(REV, 'report_set_status', { p_id: rep.id, p_status: 'reviewing' }).status, 'reviewing', 'قيد المراجعة');
eq(rpc(null, 'get_manga', { p_id: MID }) !== null, true, 'لا حذف تلقائي بسبب بلاغ غير متحقق');
eq(rpc(REV, 'report_set_status', { p_id: rep.id, p_status: 'unconfirmed', p_note: 'فحصنا المانجا ولم نجد مخالفة' }).status, 'unconfirmed', 'غير مثبت');
eq(rpc(PUB, 'pub_dashboard', {}).stats.confirmed_reports, 0, 'غير المثبت لا يُحسب على الناشر');
const rep2 = rl.items.find(i => i.type === 'chapter');
rpc(REV, 'report_set_status', { p_id: rep2.id, p_status: 'confirmed', p_note: 'تأكدنا من نقص الصفحة 3' });
eq(rpc(PUB, 'pub_dashboard', {}).stats.confirmed_reports, 1, 'المثبت يظهر في إحصاء الناشر');
ok(rpc(PUB, 'notif_list', {}).items.some(n => n.type === 'publisher_activity'), 'الناشر يُنبَّه دون معرفة هوية المبلّغ');
eq(rpc(null, 'get_manga', { p_id: MID }) !== null, true, 'حتى بعد التثبيت لا يُحذف المحتوى تلقائياً');
const cmod = rpc(REV, 'comment_mod_list', { p_filter: 'reported' });
eq(cmod.total, 1, 'تعليق مبلّغ عنه في قائمة الإشراف');

// ===================================================================
section('10. موثوقية الناشر');
let pst = rpc(REV, 'admin_publishers', {}).items.find(p => p.id === PUB);
ok(['white', 'purple', 'green', 'red'].includes(pst.trust), 'مستوى الموثوقية محسوب: ' + pst.trust);
eq(pst.stats.approved >= 4, true, 'عدد الفصول المقبولة محسوب من السجل: ' + pst.stats.approved);
eq(pst.stats.confirmed_reports, 1, 'البلاغ المثبت محسوب');
// رفض عادي (جودة) لا يعتبر مخالفة
eq(pst.stats.violations >= 1, true, 'الرفض بسبب مخالفة (violation) محسوب كمخالفة: ' + pst.stats.violations);
expectErr(() => rpc(OWNER, 'trust_override', { p_user: PUB, p_level: 'green', p_reason: '' }), 'REASON_REQUIRED', 'التعديل اليدوي يتطلب سبباً');
eq(rpc(OWNER, 'trust_override', { p_user: PUB, p_level: 'green', p_reason: 'ناشر معروف خارج الموقع' }).trust, 'green', 'المالك يعدّل الموثوقية بسبب');
eq(rpc(null, 'get_publisher', { p_ref: PUB }).verified, true, 'الأخضر يظهر له شارة توثيق عامة فقط');
eq(rpc(null, 'get_publisher', { p_ref: PUB }).trust, undefined, 'اللون نفسه لا يُكشف علناً');
rpc(OWNER, 'trust_override', { p_user: PUB, p_level: 'red', p_reason: 'مخالفات متكررة مثبتة' });
eq(rpc(null, 'get_publisher', { p_ref: PUB }).verified, false, 'الأحمر لا يظهر علناً (لا تشهير)');
eq(rpc(REV, 'rev_queue', {}).items.length, 0, '(لا شيء معلّق)');
rpc(OWNER, 'trust_override', { p_user: PUB, p_level: null, p_reason: 'إلغاء التعديل اليدوي' });
// مسار تلقائي: 7 فصول مقبولة بلا مخالفات -> بنفسجي
const PUB3 = signup('pub3@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'publisher' }).code, name: 'ناشر ثالث' });
let m3 = rpc(PUB3, 'pub_save_manga', { p: { title: 'مانجا الفصول السبعة', description: 'وصف كافٍ للمانجا الطويلة التي تحتوي فصولاً كثيرة.', genres: ['دراما'] } });
obj('covers', `${m3.id}/c.webp`, PUB3); rpc(PUB3, 'pub_save_manga', { p: { id: m3.id, cover: `${m3.id}/c.webp` } });
const seven = [];
for (let i = 1; i <= 7; i++) { const c = rpc(PUB3, 'pub_save_chapter', { p: { manga_id: m3.id, number: i } }); rpc(PUB3, 'pub_set_pages', { p_chapter: c.id, p_pages: mkPages(c.id, 2, 'q' + i) }); seven.push(c); }
rpc(PUB3, 'pub_submit_manga', { p_id: m3.id });
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: m3.id, p_decision: 'approved' });
eq(admin(`select coalesce(trust_override,trust_auto) from public.profiles where id='${PUB3}'`), 'purple', 'بعد 7 فصول مقبولة بلا مخالفات: بنفسجي');
// أحمر تلقائي بعد 3 مخالفات مثبتة
const REVX = REV2;
for (let i = 0; i < 3; i++) {
  const c = rpc(PUB3, 'pub_save_chapter', { p: { manga_id: m3.id, number: 100 + i } });
  rpc(PUB3, 'pub_set_pages', { p_chapter: c.id, p_pages: mkPages(c.id, 1, 'v' + i) });
  rpc(PUB3, 'pub_submit_chapter', { p_id: c.id });
  rpc(REVX, 'rev_decide', { p_type: 'chapter', p_id: c.id, p_decision: 'rejected', p_reason: 'محتوى مخالف لقواعد الموقع ' + i, p_category: 'violation' });
}
eq(admin(`select trust_auto from public.profiles where id='${PUB3}'`), 'red', 'ثلاث مخالفات مثبتة: أحمر');
rpc(OWNER, 'settings_set', { p_key: 'trust_red_strikes', p_value: 10 });
ok(admin(`select trust_auto from public.profiles where id='${PUB3}'`) !== 'red', 'رفع عتبة الأحمر يسري فوراً على الناشرين الحاليين');
rpc(OWNER, 'settings_set', { p_key: 'trust_red_strikes', p_value: 3 });
eq(admin(`select trust_auto from public.profiles where id='${PUB3}'`), 'red', 'وإرجاع العتبة يعيد الأحمر فوراً');
// الرفض بدافع الجودة لا يخفض
const PUB4 = signup('pub4@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'publisher' }).code, name: 'ناشر رابع' });
let m4 = rpc(PUB4, 'pub_save_manga', { p: { title: 'مانجا الجودة', description: 'وصف كافٍ للمانجا التي سترفض فصولها لأسباب جودة.', genres: ['دراما'] } });
obj('covers', `${m4.id}/c.webp`, PUB4); rpc(PUB4, 'pub_save_manga', { p: { id: m4.id, cover: `${m4.id}/c.webp` } });
const c40 = rpc(PUB4, 'pub_save_chapter', { p: { manga_id: m4.id, number: 1 } }); rpc(PUB4, 'pub_set_pages', { p_chapter: c40.id, p_pages: mkPages(c40.id, 2, 'w') });
rpc(PUB4, 'pub_submit_manga', { p_id: m4.id }); rpc(REV, 'rev_decide', { p_type: 'manga', p_id: m4.id, p_decision: 'approved' });
for (let i = 0; i < 4; i++) {
  const c = rpc(PUB4, 'pub_save_chapter', { p: { manga_id: m4.id, number: 10 + i } }); rpc(PUB4, 'pub_set_pages', { p_chapter: c.id, p_pages: mkPages(c.id, 1, 'y' + i) });
  rpc(PUB4, 'pub_submit_chapter', { p_id: c.id }); rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c.id, p_decision: 'rejected', p_reason: 'جودة الصور ضعيفة جداً ' + i, p_category: 'quality' });
}
ok(admin(`select trust_auto from public.profiles where id='${PUB4}'`) !== 'red', 'الرفض لأسباب جودة لا يجعل الناشر أحمر');
// اعتماد: الإعداد review_chapters=new_only مع ناشر أخضر ينشر مباشرة
rpc(OWNER, 'trust_override', { p_user: PUB4, p_level: 'green', p_reason: 'اختبار النشر المباشر' });
rpc(OWNER, 'settings_set', { p_key: 'review_chapters', p_value: 'new_only' });
const cAuto = rpc(PUB4, 'pub_save_chapter', { p: { manga_id: m4.id, number: 50 } }); rpc(PUB4, 'pub_set_pages', { p_chapter: cAuto.id, p_pages: mkPages(cAuto.id, 1, 'au') });
eq(rpc(PUB4, 'pub_submit_chapter', { p_id: cAuto.id }).status, 'published', 'بإعداد new_only الناشر الأخضر ينشر مباشرة بعد قبول المانجا');
const cNo = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 51 } }); rpc(PUB, 'pub_set_pages', { p_chapter: cNo.id, p_pages: mkPages(cNo.id, 1, 'no') });
rpc(OWNER, 'trust_override', { p_user: PUB, p_level: 'white', p_reason: 'اختبار غير الموثوق' });
eq(rpc(PUB, 'pub_submit_chapter', { p_id: cNo.id }).status, 'pending', 'غير الأخضر يبقى بالمراجعة حتى مع الإعداد');
rpc(OWNER, 'settings_set', { p_key: 'review_chapters', p_value: 'all' });
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: cNo.id, p_decision: 'approved' });
rpc(OWNER, 'trust_override', { p_user: PUB, p_level: null, p_reason: 'إلغاء تعديل' });

// ===================================================================
section('11. المكتبة والتقدم والتنبيهات');
expectErr(() => rpc(null, 'lib_set', { p_manga: MID, p_patch: { favorite: true } }), 'permission denied', 'الزائر لا مكتبة له');
rpc(USR, 'lib_set', { p_manga: MID, p_patch: { favorite: true } });
r = rpc(USR, 'lib_set', { p_manga: MID, p_patch: { status: 'reading' } });
eq([r.status, r.favorite], ['reading', true], 'مفضلة + قيد القراءة معاً');
expectErr(() => rpc(USR, 'lib_set', { p_manga: MID, p_patch: { status: 'bogus' } }), 'BAD_STATUS', 'حالة مكتبة غير معروفة');
rpc(USR, 'progress_save', { p_manga: MID, p_chapter: c1.id, p_page: 2, p_done: false });
rpc(USR, 'progress_save', { p_manga: MID, p_chapter: c2.id, p_page: 1, p_done: true });
let lib = rpc(USR, 'lib_list', { p_shelf: 'all' });
eq(lib.items[0].progress.number, 2, 'آخر فصل وصل إليه المستخدم محفوظ في القاعدة (يتزامن بين الأجهزة)');
eq(lib.items[0].new_count >= 1, true, 'عدد الفصول الجديدة بعد آخر قراءة');
eq(lib.counts.favorite, 1, 'عدّاد المفضلة');
eq(rpc(USR, 'continue_reading', {})[0].number, 2, 'تابع القراءة');
eq(rpc(USR, 'get_manga', { p_id: MID }).me.read, [c2.id], 'الفصل المقروء مسجل');
eq(rpc(PUB2, 'lib_list', {}).items.length, 0, 'مكتبة كل مستخدم منفصلة');
rpc(USR, 'lib_set', { p_manga: MID, p_patch: { status: null, favorite: false } });
eq(rpc(USR, 'lib_list', { p_shelf: 'all' }).total, 0, 'إزالة من المكتبة');
// تنبيه فصل جديد للمتابعين
rpc(USR, 'lib_set', { p_manga: MID, p_patch: { favorite: true } });
rpc(OPEN, 'follow_toggle', { p_user: PUB });
let c5 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 5 } });
rpc(PUB, 'pub_set_pages', { p_chapter: c5.id, p_pages: mkPages(c5.id, 2, 'nn') });
rpc(PUB, 'pub_submit_chapter', { p_id: c5.id });
rpc(USR, 'notif_read', {});
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c5.id, p_decision: 'approved' });
ok(rpc(USR, 'notif_list', { p_unread: true }).items.some(n => n.type === 'new_chapter'), 'المتابع (مفضلة) يُنبَّه بفصل جديد');
ok(rpc(OPEN, 'notif_list', {}).items.some(n => n.type === 'new_chapter'), 'متابع الناشر يُنبَّه أيضاً');
rpc(USR, 'update_profile', { p: { notif_prefs: { new_chapter: false, comment_reply: true, review_result: true, publisher_activity: true } } });
let c6 = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 6 } }); rpc(PUB, 'pub_set_pages', { p_chapter: c6.id, p_pages: mkPages(c6.id, 2, 'oo') });
rpc(PUB, 'pub_submit_chapter', { p_id: c6.id }); rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c6.id, p_decision: 'approved' });
eq(rpc(USR, 'notif_list', { p_unread: true }).items.filter(n => n.type === 'new_chapter').length, 1, 'تعطيل نوع التنبيه يوقف وصوله');
eq(rpc(USR, 'notif_read', {}).unread, 0, 'تعليم الكل كمقروء');

// ===================================================================
section('12. الملفات الشخصية والخصوصية');
r = rpc(USR, 'update_profile', { p: { bio: 'أحب الأكشن', username: 'reader_one' } });
eq(r.username, 'reader_one', 'تغيير اسم المستخدم');
expectErr(() => rpc(USR, 'update_profile', { p: { username: 'publisher1' } }), 'USERNAME_TAKEN', 'اسم مستخدم مأخوذ');
expectErr(() => rpc(USR, 'update_profile', { p: { username: 'a b' } }), 'BAD_USERNAME', 'اسم مستخدم غير صالح');
expectErr(() => rpc(USR, 'update_profile', { p: { avatar: `${PUB}/x.webp` } }), 'BAD_AVATAR', 'صورة شخصية بمسار غيري مرفوضة');
let pr = rpc(null, 'get_profile', { p_ref: 'reader_one' });
eq([pr.favorites, pr.activity], [null, null], 'الخصوصية الافتراضية: المفضلة والنشاط مخفيان');
ok(pr.stats !== null, 'الإحصاءات ظاهرة افتراضياً');
ok(pr.email === undefined && pr.privacy === null, 'لا معلومات خاصة في الملف العام');
rpc(USR, 'update_profile', { p: { privacy: { favorites: true, activity: true, stats: false } } });
pr = rpc(null, 'get_profile', { p_ref: USR });
eq(pr.stats, null, 'إخفاء الإحصاءات');
eq(pr.favorites.length, 1, 'إظهار المفضلة عند السماح');
eq(rpc(USR, 'get_profile', { p_ref: USR }).is_me, true, 'صاحب الملف يتعرف على نفسه');
eq(rpc(null, 'get_profile', { p_ref: 'nope' }), null, 'ملف غير موجود');
expectErr(() => rpc(USR, 'follow_toggle', { p_user: USR }), 'BAD_FOLLOW', 'لا متابعة النفس');
const pp = rpc(null, 'get_publisher', { p_ref: 'publisher1' });
eq([pp.name, pp.mangas.length], ['ناشر أول', 1], 'صفحة الناشر العامة بالاسم المستعار');
ok(pp.stats.chapters >= 4 && pp.latest.length > 0, 'صفحة الناشر: إحصاءات وآخر الفصول');

// ===================================================================
section('13. طلب الانضمام كناشر');
expectErr(() => rpc(USR, 'request_publisher', { p_message: 'قصير' }), 'BAD_MESSAGE', 'نبذة قصيرة مرفوضة');
rpc(USR, 'request_publisher', { p_message: 'أترجم من الإنجليزية منذ ثلاث سنوات وأحب الأكشن' });
expectErr(() => rpc(USR, 'request_publisher', { p_message: 'أترجم من الإنجليزية منذ ثلاث سنوات وأحب الأكشن' }), 'PENDING', 'طلب معلّق لا يتكرر');
expectErr(() => rpc(REV, 'pubreq_list', {}), 'FORBIDDEN', 'المراجع لا يدير الطلبات');
eq(rpc(OWNER, 'pubreq_list', {})[0].status, 'pending', 'المالك يرى الطلب');
rpc(OWNER, 'pubreq_decide', { p_user: USR, p_approve: true });
eq(role(USR), 'publisher', 'القبول يرقّي إلى ناشر');

// ===================================================================
section('14. إدارة المالك وسجل العمليات');
rpc(OWNER, 'admin_set_role', { p_user: USR, p_role: 'user', p_reason: 'تجربة تخفيض' });
eq(role(USR), 'user', 'المالك يعيد الرتبة');
expectErr(() => rpc(OWNER, 'admin_suspend', { p_user: OPEN, p_hours: 2, p_reason: '' }), 'REASON_REQUIRED', 'الإيقاف يتطلب سبباً');
rpc(OWNER, 'admin_suspend', { p_user: OPEN, p_hours: 2, p_reason: 'إزعاج المستخدمين' });
expectErr(() => rpc(OPEN, 'add_comment', { p_manga: MID, p_body: 'أنا موقوف' }), 'SUSPENDED', 'الموقوف لا يكتب');
expectErr(() => rpc(OPEN, 'rate_manga', { p_manga: MID, p_stars: 3 }), 'SUSPENDED', 'الموقوف لا يقيّم');
ok(rpc(null, 'list_comments', { p_manga: MID }).items.length > 0, 'القراءة العامة لا تتأثر');
ok(Array.isArray(rpc(OPEN, 'lib_list', {}).items), 'الموقوف يقرأ مكتبته');
ok(rpc(OPEN, 'notif_list', {}).items !== undefined, 'ويقرأ إشعاراته');
rpc(OPEN, 'notif_read', {});
expectErr(() => rpc(OPEN, 'follow_toggle', { p_user: admin("select id from public.profiles where role='owner'") }), 'SUSPENDED', 'الموقوف لا يتابع');
expectErr(() => rpc(OPEN, 'update_profile', { p: { bio: 'x' } }), 'SUSPENDED', 'ولا يعدّل ملفه العام');
rpc(OWNER, 'admin_suspend', { p_user: OPEN, p_hours: 0 });
rpc(OPEN, 'add_comment', { p_manga: MID, p_body: 'عدت' });
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'hack', p_value: 1 }), 'BAD_KEY', 'مفتاح إعداد غير معروف');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'required_approvals', p_value: 99 }), 'BAD_VALUE', 'قيمة إعداد خارج المجال');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'ip_salt', p_value: 'x' }), 'BAD_KEY', 'الملح السري لا يُعدَّل');
ok(!('ip_salt' in rpc(OWNER, 'settings_get', {})), 'الملح السري لا يُكشف');
eq(rpc(OWNER, 'admin_manga_action', { p_id: MID, p_action: 'feature' }).ok, true, 'تمييز مانجا');
eq(rpc(null, 'home_data', {}).featured.length, 1, 'تظهر في المميزة');
expectErr(() => rpc(OWNER, 'admin_manga_action', { p_id: MID, p_action: 'archive' }), 'REASON_REQUIRED', 'الأرشفة بلا سبب مرفوضة');
r = rpc(OWNER, 'admin_manga_action', { p_id: m4.id, p_action: 'archive', p_reason: 'مخالفة لسياسة النشر' });
eq(rpc(null, 'get_manga', { p_id: m4.id }), null, 'أرشفة إدارية تخفيها فوراً');
eq(rpc(OWNER, 'archive_purge', { p_id: m4.id }).ok, true, 'المالك يحذف نهائياً من الأرشيف');
eq(admin(`select count(*) from public.mangas where id='${m4.id}'`), '0', 'حُذفت فعلاً');
eq(admin(`select count(*) from public.chapters where manga_id='${m4.id}'`), '0', 'وفصولها معها');
const au = rpc(OWNER, 'audit_list', {});
ok(au.total >= 15, 'سجل العمليات يحتوي ' + au.total + ' عملية');
ok(au.items.every(a => a.actor && a.role), 'كل عملية فيها من فعلها ودوره');
ok(au.items.some(a => a.action === 'user.role' && a.before && a.after && a.reason), 'السجل يحفظ قبل/بعد والسبب');
ok(au.items.some(a => a.action === 'settings.open_signup'), 'تغيير الإعدادات مسجل');
ok(au.items.some(a => a.action === 'trust.override'), 'تعديل الموثوقية مسجل');
ok(au.items.some(a => a.action === 'manga.purge'), 'الحذف النهائي مسجل');
const st = rpc(OWNER, 'admin_stats', {});
ok(st.users.owner === 1 && st.mangas.approved >= 1, 'إحصاءات الموقع');
const hl = rpc(OWNER, 'admin_health', {});
ok(hl.ok && hl.db_bytes > 0, 'حالة الخادم');
eq(rpc(null, 'health', {}).ok, true, 'فحص الصحة العام');

// ===================================================================
section('15. سياسات التخزين (رفع الملفات)');
const stIns = (uid, bucket, name) => sqlAs(uid, `insert into storage.objects(bucket_id,name,owner_id) values ('${bucket}','${name}','${uid}')`);
const cDraft = rpc(PUB, 'pub_save_chapter', { p: { manga_id: MID, number: 60 } });
stIns(PUB, 'pages', `${cDraft.id}/ok1.webp`); H.ok(true, 'الناشر يرفع لفصله المسودة');
expectErr(() => stIns(PUB2, 'pages', `${cDraft.id}/evil.webp`), 'row-level security', 'ناشر آخر لا يرفع لفصلي');
expectErr(() => stIns(USR, 'pages', `${cDraft.id}/evil2.webp`), 'row-level security', 'مستخدم عادي لا يرفع صفحات');
expectErr(() => stIns(null, 'pages', `${cDraft.id}/evil3.webp`), null, 'الزائر لا يرفع');
expectErr(() => stIns(PUB, 'pages', `${c1.id}/late.webp`), 'row-level security', 'لا رفع لفصل منشور');
expectErr(() => stIns(PUB, 'covers', `${uuid()}/c.webp`), 'row-level security', 'لا رفع غلاف لمانجا ليست لي');
expectErr(() => stIns(PUB, 'pages', `${cDraft.id}/sub/dir/x.webp`), 'row-level security', 'لا مجلدات متداخلة');
stIns(USR, 'avatars', `${USR}/me.webp`); H.ok(true, 'صورتي الشخصية في مجلدي');
expectErr(() => stIns(USR, 'avatars', `${PUB}/me.webp`), 'row-level security', 'لا رفع صورة بمجلد غيري');
const delCount = (uid, like) => sqlAs(uid, `with d as (delete from storage.objects where name like '${like}' returning 1) select count(*) from d`);
eq(delCount(PUB2, `${c1.id}/%`), '0', 'ناشر آخر لا يحذف ملفات غيره');
eq(delCount(USR, `${c1.id}/%`), '0', 'مستخدم عادي لا يحذف ملفات');
eq(admin(`select count(*) from storage.objects where name like '${c1.id}/%'`) > 0, true, 'ملفات الفصل المنشور ما زالت موجودة');
obj('pages', `${c1.id}/mine-orphan.webp`, PUB);
eq(delCount(PUB, `${c1.id}/%`), '1', 'صاحب الفصل المنشور يحذف فقط ملفاً يتيماً لا تستخدمه صفحة، وصفحاته المنشورة محفوظة');
eq(admin(`select count(*) from storage.objects where name like '${c1.id}/%' and name <> '${c1.id}/mine-orphan.webp'`) > 0, true, 'صفحات الفصل المنشور سليمة');
eq(sqlAs(PUB, `with d as (delete from storage.objects where name = '${cDraft.id}/ok1.webp' returning 1) select count(*) from d`), '1', 'صاحب المسودة يحذف ملفها اليتيم');

// ===================================================================
section('16. حذف الناشر');
const mDel = rpc(PUB2, 'pub_save_manga', { p: { title: 'مسودة للحذف' } });
r = rpc(PUB2, 'pub_delete_manga', { p_id: mDel.id });
eq(r.deleted, true, 'مسودة بلا سجل تُحذف نهائياً');
r = rpc(PUB, 'pub_delete_manga', { p_id: MID });
eq([r.deleted, r.archived], [false, true], 'مانجا منشورة تُؤرشف ولا تُحذف');
eq(rpc(null, 'get_manga', { p_id: MID }), null, 'بعد حذف الناشر لها: مخفية عن العامة');
eq(rpc(null, 'get_chapter', { p_id: c1.id }), null, 'وفصولها كذلك');
eq(sqlAs(null, `select count(*) from storage.objects where name like '${c1.id}/%'`), '0', 'ولا يمكن قراءة صفحاتها من التخزين');
eq(rpc(null, 'search_manga', {}).total, 1, 'البحث لا يعيدها (يبقى فقط عمل ناشر ثالث)');
expectErr(() => rpc(PUB, 'pub_submit_manga', { p_id: MID }), 'BAD_STATE', 'الناشر لا يعيد المحذوفة بنفسه');
eq(rpc(REV, 'archive_restore', { p_id: MID }).ok, true, 'الطاقم يستعيدها');

// ===================================================================
section('17. حدود المعدّل والمشاهدات وبقية الدوال');
for (let i = 0; i < 3; i++) rpc(null, 'submit_report', { p_type: 'manga', p_target: m3.id, p_reason: 'violation', p_details: 'بلاغ تجريبي ' + i }, '198.51.100.9');
expectErr(() => { for (let i = 0; i < 4; i++) rpc(null, 'submit_report', { p_type: 'manga', p_target: m3.id, p_reason: 'violation', p_details: 'بلاغ زائد ' + i }, '198.51.100.9'); }, 'RATE_LIMITED', 'الزائر الواحد لا يرسل أكثر من 5 بلاغات بالساعة');
ok(rpc(null, 'submit_report', { p_type: 'manga', p_target: m3.id, p_reason: 'violation', p_details: 'زائر آخر' }, '198.51.100.77').ok, 'زائر بعنوان آخر غير متأثر');
const v0 = rpc(null, 'get_manga', { p_id: m3.id }).manga.views;
rpc(null, 'track_view', { p_chapter: seven[0].id }, '192.0.2.1');
rpc(null, 'track_view', { p_chapter: seven[0].id }, '192.0.2.1');
eq(rpc(null, 'get_manga', { p_id: m3.id }).manga.views, v0 + 1, 'المشاهدة تُعدّ مرة واحدة للزائر خلال نصف ساعة');
rpc(null, 'track_view', { p_chapter: seven[0].id }, '192.0.2.2');
eq(rpc(null, 'get_manga', { p_id: m3.id }).manga.views, v0 + 2, 'زائر ثان يُعدّ');
rpc(null, 'track_view', { p_chapter: uuid() }, '192.0.2.3');
ok(rpc(null, 'home_data', {}).trending.length >= 1, 'الرائجة من المشاهدات الأخيرة');
const det3 = rpc(REV, 'rev_detail', { p_type: 'manga', p_id: m3.id });
ok(det3.publisher && det3.chapters.length >= 7 && det3.history.length > 0, 'rev_detail للمانجا: ناشر وفصول وسجل');
const detc = rpc(REV, 'rev_detail', { p_type: 'chapter', p_id: seven[0].id });
ok(detc.pages.length === 2 && Array.isArray(detc.duplicates), 'rev_detail للفصل: صفحات وفحص التكرار');
expectErr(() => rpc(PUB, 'rev_detail', { p_type: 'manga', p_id: m3.id }), 'FORBIDDEN', 'الناشر لا يفتح تفاصيل المراجعة');
const mdet = rpc(PUB3, 'pub_manga_detail', { p_id: m3.id });
ok(mdet.history.length > 0 && mdet.private_view === false, 'pub_manga_detail مع سجل المراجعة');
expectErr(() => rpc(PUB2, 'pub_manga_detail', { p_id: m3.id }), 'FORBIDDEN', 'ناشر آخر لا يفتح تفاصيل مانجا غيره');
expectErr(() => rpc(PUB2, 'pub_get_chapter', { p_id: seven[0].id }), 'FORBIDDEN', 'ولا فصلاً من غيره');
r = rpc(OWNER, 'genre_set', { p_name: 'تصنيف جديد' }); eq(r.ok, true, 'إضافة تصنيف');
ok(rpc(null, 'site_info', {}).genres.includes('تصنيف جديد'), 'يظهر في قائمة التصنيفات');
expectErr(() => rpc(OWNER, 'genre_set', { p_name: 'أكشن', p_remove: true }), 'IN_USE', 'لا حذف تصنيف مستخدم');
rpc(OWNER, 'genre_set', { p_name: 'تصنيف جديد', p_remove: true });
expectErr(() => rpc(REV, 'genre_set', { p_name: 'مخرّب' }), 'FORBIDDEN', 'المراجع لا يضيف تصنيفات');
ok(rpc(OWNER, 'invite_list', {}).length >= 5, 'قائمة الدعوات');
ok(rpc(OWNER, 'admin_manga_list', { p_status: 'approved' }).total >= 1, 'قائمة المانجا للمالك');
expectErr(() => rpc(REV, 'admin_manga_list', {}), 'FORBIDDEN', 'المراجع لا يدخل قائمة إدارة المانجا');
expectErr(() => rpc(OWNER, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'archive', p_reason: '' }), 'REASON_REQUIRED', 'أرشفة فصل بلا سبب مرفوضة');
rpc(OWNER, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'archive', p_reason: 'مخالف لسياسة الموقع' });
eq(rpc(null, 'get_manga', { p_id: m3.id }).chapters.length, 6, 'الفصل المؤرشف إدارياً اختفى من العامة');
expectErr(() => rpc(OWNER, 'admin_chapter_action', { p_id: seven[3].id, p_action: 'restore' }), 'BAD_STATE', 'استعادة فصل غير مؤرشف مرفوضة');
expectErr(() => rpc(REV, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'restore' }), 'FORBIDDEN', 'المراجع لا يستعيد فصلاً (للمالك فقط)');
expectErr(() => rpc(PUB3, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'restore' }), 'FORBIDDEN', 'الناشر لا يستعيد فصله بنفسه');
{
  const dd = rpc(PUB3, 'pub_manga_detail', { p_id: m3.id });
  ok(dd.archived_chapters.some(c => c.id === seven[1].id && c.reason === 'مخالف لسياسة الموقع'), 'الناشر يرى فصله المؤرشف مع السبب');
  ok(!dd.chapters.some(c => c.id === seven[1].id), 'والفصل المؤرشف ليس ضمن الفصول الفعّالة');
  // فصل بديل بنفس الرقم أُنشئ أثناء الأرشفة → الاستعادة ترفض
  const rep = rpc(PUB3, 'pub_save_chapter', { p: { manga_id: m3.id, number: 2 } });
  expectErr(() => rpc(OWNER, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'restore' }), 'DUP_NUMBER', 'لا تُستعاد الفصول إن وُجد فصل بنفس الرقم');
  rpc(PUB3, 'pub_delete_chapter', { p_id: rep.id });
}
rpc(OWNER, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'restore' });
eq(admin(`select status from public.chapters where id='${seven[1].id}'`), 'pending', 'الفصل المستعاد يعود إلى المراجعة (لا ينشر مباشرة)');
eq(rpc(null, 'get_manga', { p_id: m3.id }).chapters.length, 6, 'الفصل المستعاد لا يظهر للعامة قبل الموافقة');
ok(admin(`select count(*) from public.audit_log where action='chapter.restore' and target_id='${seven[1].id}'`) === '1', 'الاستعادة مسجّلة في سجل الإدارة');
ok(admin(`select count(*) from public.review_log where target_id='${seven[1].id}' and event='restored'`) === '1', 'وفي سجل المراجعة');
ok(+admin(`select count(*) from public.notifications where link='#/dash/manga/${m3.id}' and title like 'أُعيد فصل%'`) >= 1, 'وصل الناشر إشعار الاستعادة');
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: seven[1].id, p_decision: 'approved' });
eq(rpc(null, 'get_manga', { p_id: m3.id }).chapters.length, 7, 'بعد موافقة المراجع يعود الفصل للعامة');
rpc(OWNER, 'admin_chapter_action', { p_id: seven[1].id, p_action: 'archive', p_reason: 'مخالف لسياسة الموقع' });
// حذف فصل
const cx = rpc(PUB3, 'pub_save_chapter', { p: { manga_id: m3.id, number: 900 } });
r = rpc(PUB3, 'pub_delete_chapter', { p_id: cx.id }); eq(r.deleted, true, 'حذف مسودة فصل');
r = rpc(PUB3, 'pub_delete_chapter', { p_id: seven[2].id }); eq([r.deleted, r.archived], [false, true], 'فصل منشور يُؤرشف');
eq(rpc(null, 'get_chapter', { p_id: seven[2].id }), null, 'ولا يظهر');
// الفصل الأخير: عندما تُحذف كل الفصول المنشورة تختفي المانجا من العامة (غلاف فقط ممنوع)
const mo = rpc(PUB4, 'pub_save_manga', { p: { title: 'مانجا بفصل واحد', description: 'وصف طويل كفاية لإرسال هذه المانجا للمراجعة.', genres: ['دراما'] } });
obj('covers', `${mo.id}/c.webp`, PUB4); rpc(PUB4, 'pub_save_manga', { p: { id: mo.id, cover: `${mo.id}/c.webp` } });
const co = rpc(PUB4, 'pub_save_chapter', { p: { manga_id: mo.id, number: 1 } }); rpc(PUB4, 'pub_set_pages', { p_chapter: co.id, p_pages: mkPages(co.id, 2, 'only') });
rpc(PUB4, 'pub_submit_manga', { p_id: mo.id });
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: mo.id, p_decision: 'approved', p_with_chapters: false });
eq(rpc(null, 'get_manga', { p_id: mo.id }), null, 'مانجا مقبولة بدون فصول منشورة (غلاف فقط) لا تظهر للعامة');
eq(rpc(null, 'search_manga', { p_q: 'بفصل واحد' }).total, 0, 'ولا في البحث');
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: co.id, p_decision: 'approved' });
eq(rpc(null, 'search_manga', { p_q: 'بفصل واحد' }).total, 1, 'تظهر بعد نشر أول فصل فعلي');
expectErr(() => rpc(PUB4, 'pub_submit_chapter', { p_id: co.id }), 'BAD_STATE', 'لا إعادة إرسال فصل منشور');

// ===================================================================
section('18. حذف الحساب من المستخدم نفسه');
expectErr(() => rpc(null, 'delete_my_account'), 'permission denied', 'الزائر لا يحذف حساباً');
expectErr(() => rpc(OWNER, 'delete_my_account'), 'OWNER_CANNOT_DELETE', 'المالك لا يحذف حسابه من هنا');
expectErr(() => rpc(PUB, 'delete_my_account'), 'HAS_WORKS', 'ناشر لديه أعمال لا يحذف قبل أن تتولى الإدارة أعماله');
ok(admin(`select count(*) from auth.users where id='${PUB}'`) === '1', 'حساب الناشر ما زال موجوداً');
const DEL = signup('del@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'قارئ سيغادر', username: 'leaver' });
const votes0 = +admin(`select rating_count from public.mangas where id='${m3.id}'`);
rpc(DEL, 'rate_manga', { p_manga: m3.id, p_stars: 3 });
eq(+admin(`select rating_count from public.mangas where id='${m3.id}'`), votes0 + 1, 'تقييمه محسوب قبل الحذف');
const cdel = rpc(DEL, 'add_comment', { p_manga: m3.id, p_chapter: null, p_parent: null, p_body: 'تعليق سيُحذف مع الحساب' });
rpc(DEL, 'lib_set', { p_manga: m3.id, p_patch: { favorite: true } });
ok(admin(`select count(*) from public.profiles where id='${DEL}'`) === '1', 'الحساب موجود قبل الحذف');
r = rpc(DEL, 'delete_my_account'); eq(r.ok, true, 'الحذف الذاتي ينجح');
ok(admin(`select count(*) from auth.users where id='${DEL}'`) === '0', 'اختفى من المصادقة (البريد وكلمة المرور)');
ok(admin(`select count(*) from public.profiles where id='${DEL}'`) === '0', 'واختفى الملف الشخصي');
ok(admin(`select count(*) from public.comments where id='${cdel.id}'`) === '0', 'وتعليقاته');
ok(admin(`select count(*) from public.ratings where user_id='${DEL}'`) === '0', 'وتقييماته');
ok(admin(`select count(*) from public.library where user_id='${DEL}'`) === '0', 'ومكتبته');
ok(admin(`select count(*) from public.audit_log where action='account.self_delete' and target_id='${DEL}'`) === '1', 'الحذف مسجّل في سجل الإدارة');
eq(+admin(`select rating_count from public.mangas where id='${m3.id}'`), votes0, 'عدّاد التقييمات رجع كما كان (يُحدَّث تلقائياً)');
eq(rpc(DEL, 'my_profile'), null, 'الهوية القديمة لا تُرجع ملفاً بعد الحذف');
let stillWorks = true; try { rpc(DEL, 'rate_manga', { p_manga: m3.id, p_stars: 5 }); } catch (e) { stillWorks = false; }
ok(!stillWorks, 'ولا تستطيع الهوية القديمة التقييم أو الكتابة');
ok(admin(`select count(*) from public.profiles where role='owner'`) === '1', 'المالك لم يتأثر');

{
// ===================================================================
section('19. المراسلة الخاصة (4.1)');
const MA = signup('ma@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'مراسل أ', username: 'dm_a' });
const MB = signup('mb@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'مراسل ب', username: 'dm_b' });
const MC = signup('mc@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'مراسل ج', username: 'dm_c' });
expectErr(() => rpc(null, 'dm_start', { p_user: MB }), 'permission denied', 'الزائر لا يراسل');
expectErr(() => rpc(MA, 'dm_start', { p_user: MA }), 'SELF', 'لا مراسلة للنفس');
expectErr(() => rpc(MA, 'dm_start', { p_user: uuid() }), 'NOT_FOUND', 'مستخدم غير موجود');
const th = rpc(MA, 'dm_start', { p_user: MB });
eq(rpc(MA, 'dm_start', { p_user: MB }).id, th.id, 'فتح المحادثة مرتين يعطي نفس المحادثة');
eq(rpc(MB, 'dm_start', { p_user: MA }).id, th.id, 'والطرف الآخر يصل لنفس المحادثة');
eq(th.other.id, MB, 'المحادثة تعرّف الطرف الآخر');
ok(!('email' in th.other), 'لا بريد للطرف الآخر');
expectErr(() => rpc(MC, 'dm_send', { p_thread: th.id, p_body: 'تطفل' }), 'NOT_FOUND', 'طرف ثالث لا يكتب في محادثة غيره');
expectErr(() => rpc(MC, 'dm_messages', { p_thread: th.id }), 'NOT_FOUND', 'ولا يقرأها');
expectErr(() => rpc(MA, 'dm_send', { p_thread: th.id, p_body: '   ' }), 'EMPTY', 'رسالة فارغة مرفوضة');
expectErr(() => rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'ط'.repeat(2001) }), 'TOO_LONG', 'رسالة أطول من 2000 مرفوضة');
const m1 = rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'مرحباً، هل ترجمت الفصل الأخير؟' });
eq([m1.mine, m1.body], [true, 'مرحباً، هل ترجمت الفصل الأخير؟'], 'إرسال رسالة');
expectErr(() => rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'مرحباً، هل ترجمت الفصل الأخير؟' }), 'DUPLICATE', 'نفس الرسالة خلال 30 ثانية مرفوضة');
eq(rpc(MB, 'my_profile').unread_dm, 1, 'الشارة: رسالة واحدة غير مقروءة عند المستلم');
eq(rpc(MA, 'my_profile').unread_dm, 0, 'ولا شارة عند المرسل');
let inbox = rpc(MB, 'dm_list', {});
eq([inbox.items.length, inbox.items[0].unread, inbox.items[0].last.mine, inbox.items[0].other.id], [1, 1, false, MA], 'صندوق الوارد: محادثة وغير مقروء');
let mm1 = rpc(MB, 'dm_messages', { p_thread: th.id });
eq([mm1.messages.length, mm1.messages[0].mine, mm1.thread.can_send, mm1.unread], [1, false, true, 0], 'فتح المحادثة يعرض الرسالة ويُعلّمها مقروءة');
eq(rpc(MB, 'my_profile').unread_dm, 0, 'وتختفي الشارة بعد القراءة');
const m2 = rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'نعم، الفصل 12 جاهز.' });
const poll = rpc(MA, 'dm_messages', { p_thread: th.id, p_after: m1.seq });
eq(poll.messages.map(x => x.body), ['نعم، الفصل 12 جاهز.'], 'الاستعلام الدوري يرجع الجديد فقط');
expectErr(() => rpc(MA, 'dm_delete_message', { p_id: m2.id }), 'FORBIDDEN', 'لا تحذف رسالة غيرك');
rpc(MA, 'dm_delete_message', { p_id: m1.id });
let afterDel = rpc(MB, 'dm_messages', { p_thread: th.id });
eq(afterDel.messages.find(x => x.id === m1.id), { id: m1.id, seq: m1.seq, mine: false, body: null, deleted: true, edited: false, seen: false, reply: null, at: afterDel.messages.find(x => x.id === m1.id).at }, 'الرسالة المحذوفة تظهر للطرف الآخر محذوفة بلا نص');
// تقسيم الصفحات
for (let i = 0; i < 5; i++) rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'رسالة رقم ' + i });
const pg = rpc(MA, 'dm_messages', { p_thread: th.id, p_limit: 3 });
eq([pg.messages.length, pg.has_more], [3, true], 'عرض آخر 3 رسائل مع وجود أقدم');
const older = rpc(MA, 'dm_messages', { p_thread: th.id, p_limit: 50, p_before: pg.messages[0].seq });
ok(older.messages.length >= 3 && older.has_more === false, 'تحميل الأقدم');
// إخفاء المحادثة من عندي فقط
rpc(MA, 'dm_clear', { p_thread: th.id });
eq(rpc(MA, 'dm_list', {}).items.length, 0, 'بعد المسح لا تظهر المحادثة في صندوقي');
ok(rpc(MB, 'dm_list', {}).items.length === 1, 'وتبقى عند الطرف الآخر');
eq(rpc(MA, 'dm_messages', { p_thread: th.id }).messages.length, 0, 'ولا أرى الرسائل القديمة');
rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'رسالة بعد المسح' });
eq(rpc(MA, 'dm_messages', { p_thread: th.id }).messages.map(x => x.body), ['رسالة بعد المسح'], 'الرسالة الجديدة فقط تظهر بعد المسح');
// الحظر
expectErr(() => rpc(MA, 'user_block', { p_user: MA }), 'SELF', 'لا حظر للنفس');
rpc(MA, 'user_block', { p_user: MB });
eq(rpc(MA, 'block_list').map(u => u.id), [MB], 'قائمة المحظورين');
expectErr(() => rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'هل ما زلت تقرأ؟' }), 'BLOCKED', 'المحظور لا يرسل');
expectErr(() => rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'وأنا أيضاً لا أرسل' }), 'BLOCKED', 'والحاظر لا يرسل أثناء الحظر');
expectErr(() => rpc(MB, 'dm_start', { p_user: MA }), 'BLOCKED', 'ولا يبدأ محادثة');
eq(rpc(MB, 'dm_messages', { p_thread: th.id }).thread.can_send, false, 'الواجهة تعرف أن الإرسال متوقف');
rpc(MA, 'user_block', { p_user: MB, p_block: false });
ok(rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'عدنا' }).mine, 'بعد رفع الحظر يعود الإرسال');
// خصوصية: إغلاق الرسائل الجديدة
rpc(MB, 'update_profile', { p: { privacy: { favorites: false, activity: false, stats: true, dm: false } } });
expectErr(() => rpc(MC, 'dm_start', { p_user: MB }), 'DM_CLOSED', 'من أغلق الرسائل لا تُفتح له محادثة جديدة');
ok(rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'محادثة قديمة تستمر' }).mine, 'لكن المحادثة القائمة التي بدأها هو تستمر');
rpc(MB, 'update_profile', { p: { bio: 'سيرة جديدة' } });
eq(rpc(MB, 'my_profile').privacy.dm, false, 'تعديل بيانات أخرى لا يعيد فتح الرسائل');
rpc(MB, 'update_profile', { p: { privacy: { favorites: false, activity: false, stats: true, dm: true } } });
ok(rpc(MC, 'dm_start', { p_user: MB }).id, 'وبعد إعادة الفتح تعمل');
// إيقاف الميزة من المالك
rpc(OWNER, 'settings_set', { p_key: 'messages_enabled', p_value: false });
expectErr(() => rpc(MA, 'dm_send', { p_thread: th.id, p_body: 'أثناء الإيقاف' }), 'MESSAGES_OFF', 'المالك يوقف المراسلة');
ok(rpc(MA, 'dm_messages', { p_thread: th.id }).messages.length > 0, 'والقراءة تبقى متاحة');
rpc(OWNER, 'settings_set', { p_key: 'messages_enabled', p_value: true });
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'messages_enabled', p_value: 'yes' }), 'BAD_VALUE', 'قيمة إعداد غير منطقية مرفوضة');
// لا وصول مباشر للجداول
for (const t of ['dm_messages', 'dm_threads', 'dm_state', 'user_blocks']) expectErr(() => sqlAs(MA, `select * from public.${t}`), 'permission denied', `لا وصول مباشر لجدول ${t}`);
expectErr(() => sqlAs(null, `select * from public.dm_messages`), 'permission denied', 'ولا للزائر');
// البلاغ عن رسالة
const last = rpc(MB, 'dm_send', { p_thread: th.id, p_body: 'نص مسيء جداً للتجربة' });
expectErr(() => rpc(MB, 'submit_report', { p_type: 'message', p_target: last.id, p_reason: 'abusive_comment' }), 'NOT_FOUND', 'لا تبلّغ عن رسالتك أنت');
expectErr(() => rpc(MC, 'submit_report', { p_type: 'message', p_target: last.id, p_reason: 'abusive_comment' }), 'NOT_FOUND', 'ولا طرف خارج المحادثة');
expectErr(() => rpc(null, 'submit_report', { p_type: 'message', p_target: last.id, p_reason: 'abusive_comment' }), 'AUTH_REQUIRED', 'ولا الزائر');
const repM = rpc(MA, 'submit_report', { p_type: 'message', p_target: last.id, p_reason: 'abusive_comment', p_evidence: 'نص مزيف من المبلّغ' });
eq(repM.ok, true, 'المستلم يبلّغ عن الرسالة');
const mrep = rpc(REV, 'report_list', { p_status: 'open' }).items.find(x => x.id === repM.id);
ok(mrep && mrep.type === 'message', 'البلاغ يصل للمراجعين بنوع رسالة');
eq(admin(`select evidence from public.reports where id='${repM.id}'`), 'نص مسيء جداً للتجربة', 'الدليل هو نص الرسالة الفعلي لا ما كتبه المبلّغ');
eq(admin(`select coalesce(publisher_id::text,'-') from public.reports where id='${repM.id}'`), '-', 'ولا يُحتسب ضد موثوقية أي ناشر');
// حدّ المعدّل
let limited = false;
for (let i = 0; i < 45 && !limited; i++) { try { rpc(MC, 'dm_send', { p_thread: rpc(MC, 'dm_start', { p_user: MB }).id, p_body: 'ضغط ' + i }); } catch (e) { limited = e.hint === 'RATE_LIMITED'; } }
ok(limited, 'حد المعدّل يمنع الإغراق (40 رسالة بالدقيقة)');

{
}
// ===================================================================
section('20. الريلز (4.1)');
const RA = signup('ra@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'صاحب ريل', username: 'reel_a' });
const RB = signup('rb@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'قارئ ريل', username: 'reel_b' });
const mkReel = (uid, n = 4, tag = 'r') => { const id = uuid(); const pages = []; for (let i = 1; i <= n; i++) { const path = `${uid}/${id}-${tag}${i}.webp`; obj('reels', path, uid); pages.push({ path, w: 1080, h: 1500, bytes: 120000 }); } return { id, pages }; };
let rl1 = mkReel(RA, 4);
expectErr(() => rpc(null, 'reel_publish', { p: { id: rl1.id, title: 'ريل زائر', pages: rl1.pages } }), 'permission denied', 'الزائر لا ينشر');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'x', pages: rl1.pages } }), 'BAD_TITLE', 'عنوان قصير مرفوض');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'ريل قصير', pages: rl1.pages.slice(0, 3) } }), 'BAD_PAGES', '3 صفحات مرفوضة');
const six = mkReel(RA, 6);
expectErr(() => rpc(RA, 'reel_publish', { p: { id: six.id, title: 'ريل طويل', pages: six.pages } }), 'BAD_PAGES', '6 صفحات مرفوضة');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'ريل سرقة', pages: rl1.pages.map((p, i) => i === 0 ? { ...p, path: `${RB}/${rl1.id}-x.webp` } : p) } }), 'BAD_PATH', 'صورة من مجلد مستخدم آخر مرفوضة');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'ريل ناقص', pages: rl1.pages.map((p, i) => i === 0 ? { ...p, path: `${RA}/${rl1.id}-ghost.webp` } : p) } }), 'MISSING_FILE', 'صورة لم تُرفع فعلياً مرفوضة');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'ريل مكرر', pages: [rl1.pages[0], rl1.pages[0], rl1.pages[1], rl1.pages[2]] } }), 'BAD_PATH', 'صورة مكررة داخل الريل مرفوضة');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: 'not-a-uuid', title: 'معرف سيئ', pages: rl1.pages } }), 'BAD_ID', 'معرف غير صالح');
const pub1 = rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'قصة الغروب', caption: 'قصة قصيرة عن رحلة', pages: rl1.pages } });
eq([pub1.id, pub1.pages, pub1.status, pub1.mine, pub1.author.id], [rl1.id, 4, 'published', true, RA], 'نشر ريل من 4 صفحات فوراً بلا مراجعة');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl1.id, title: 'قصة الغروب', pages: rl1.pages } }), 'DUPLICATE', 'لا ينشر نفس المعرف مرتين');
const reuse = mkReel(RA, 4, 'q');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: reuse.id, title: 'إعادة استعمال', pages: [rl1.pages[0], ...reuse.pages.slice(1)] } }), 'BAD_PATH', 'صورة ريل منشور لا تُستعمل في ريل آخر (مسار غير مطابق)');
const five = mkReel(RB, 5);
ok(rpc(RB, 'reel_publish', { p: { id: five.id, title: 'ريل من خمس', pages: five.pages } }).pages === 5, 'ريل من 5 صفحات');
// القوائم للجميع
let lst = rpc(null, 'reel_list', {});
eq([lst.total, lst.items.length, lst.enabled], [2, 2, true], 'الزائر يرى الريلز');
ok(lst.items.every(x => x.thumb && x.author && x.liked === false && x.mine === false), 'بطاقات الريلز: صورة غلاف ومؤلف');
eq(rpc(null, 'reel_list', { p_author: RB }).items.map(x => x.id), [five.id], 'تصفية بالمؤلف');
const gt = rpc(null, 'reel_get', { p_id: rl1.id });
eq(gt.pages_list.map(x => x.path), rl1.pages.map(x => x.path), 'صفحات الريل بترتيبها');
eq(rpc(null, 'reel_get', { p_id: uuid() }), null, 'ريل غير موجود يرجع null');
expectErr(() => rpc(null, 'reel_list', { p_mine: true }), 'AUTH_REQUIRED', 'ريلاتي تتطلب تسجيل الدخول');
eq(rpc(RA, 'reel_list', { p_mine: true }).items.map(x => x.id), [rl1.id], 'ريلاتي');
// إعجاب
expectErr(() => rpc(null, 'reel_like', { p_id: rl1.id }), 'permission denied', 'الزائر لا يعجب');
eq(rpc(RB, 'reel_like', { p_id: rl1.id }), { liked: true, likes: 1 }, 'إعجاب');
eq(rpc(RB, 'reel_like', { p_id: rl1.id }), { liked: true, likes: 1 }, 'لا يتضاعف الإعجاب');
eq(rpc(RA, 'reel_like', { p_id: rl1.id }).likes, 2, 'إعجاب آخر');
eq(rpc(RB, 'reel_like', { p_id: rl1.id, p_like: false }), { liked: false, likes: 1 }, 'إلغاء الإعجاب');
eq(rpc(null, 'reel_list', { p_sort: 'popular' }).items[0].id, rl1.id, 'الترتيب بالأكثر إعجاباً');
// مشاهدات: مرة واحدة لكل زائر خلال نصف ساعة
rpc(null, 'reel_view', { p_id: rl1.id }); rpc(null, 'reel_view', { p_id: rl1.id });
eq(+admin(`select views from public.reels where id='${rl1.id}'`), 1, 'المشاهدة تُحتسب مرة واحدة خلال نصف ساعة');
// البلاغ والإخفاء
const rr = rpc(RB, 'submit_report', { p_type: 'reel', p_target: rl1.id, p_reason: 'violation', p_details: 'محتوى غير مناسب' });
ok(rr.ok && rpc(REV, 'report_list', { p_status: 'open' }).items.some(x => x.id === rr.id && x.type === 'reel'), 'بلاغ عن ريل يصل للمراجعين');
expectErr(() => rpc(RB, 'reel_hide', { p_id: rl1.id, p_reason: 'سبب كافٍ جداً' }), 'FORBIDDEN', 'المستخدم لا يخفي');
expectErr(() => rpc(REV, 'reel_hide', { p_id: rl1.id, p_reason: 'قصير' }), 'REASON_REQUIRED', 'الإخفاء بسبب إلزامي');
rpc(REV, 'reel_hide', { p_id: rl1.id, p_reason: 'يخالف قواعد المحتوى' });
eq(rpc(null, 'reel_list', {}).items.map(x => x.id), [five.id], 'المخفي لا يظهر للعامة');
eq(rpc(null, 'reel_get', { p_id: rl1.id }), null, 'ولا بالرابط المباشر');
expectErr(() => rpc(RB, 'reel_like', { p_id: rl1.id }), 'NOT_FOUND', 'ولا يُعجب به');
expectErr(() => rpc(RB, 'submit_report', { p_type: 'reel', p_target: rl1.id, p_reason: 'violation' }), 'NOT_FOUND', 'ولا يُبلَّغ عنه وهو مخفي');
const own = rpc(RA, 'reel_get', { p_id: rl1.id });
eq([own.status, own.hidden_reason], ['hidden', 'يخالف قواعد المحتوى'], 'صاحبه يراه مع سبب الإخفاء');
ok(rpc(RA, 'notif_list', {}).items.some(n => n.title.includes('أُخفي')), 'ويصله تنبيه');
rpc(REV, 'reel_unhide', { p_id: rl1.id });
ok(rpc(null, 'reel_get', { p_id: rl1.id }) !== null, 'الإظهار يعيده');
// الحد اليومي
rpc(OWNER, 'settings_set', { p_key: 'reels_per_day', p_value: 2 });
let rl2 = mkReel(RA, 4, 'b'); rpc(RA, 'reel_publish', { p: { id: rl2.id, title: 'الريل الثاني', pages: rl2.pages } });
let rl3 = mkReel(RA, 4, 'c');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rl3.id, title: 'الريل الثالث', pages: rl3.pages } }), 'DAILY_LIMIT', 'الحد اليومي للنشر');
rpc(OWNER, 'settings_set', { p_key: 'reels_per_day', p_value: 5 });
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'reels_per_day', p_value: 0 }), 'BAD_VALUE', 'حد يومي صفر مرفوض');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'reels_who', p_value: 'nobody' }), 'BAD_VALUE', 'قيمة reels_who خاطئة مرفوضة');
// سياسة التخزين للريلز
const rIns = (uid, name) => sqlAs(uid, `insert into storage.objects(bucket_id,name,owner_id) values ('reels','${name}','${uid}')`);
rIns(RA, `${RA}/${uuid()}-up.webp`); H.ok(true, 'رفع لمجلدي مسموح');
expectErr(() => rIns(RA, `${RB}/${uuid()}-x.webp`), 'row-level security', 'الرفع لمجلد غيري ممنوع');
expectErr(() => rIns(RA, `${RA}/sub/${uuid()}-x.webp`), 'row-level security', 'ولا مجلدات متداخلة');
expectErr(() => rIns(null, `${RA}/${uuid()}-x.webp`), null, 'الزائر لا يرفع');
ok(+sqlAs(null, `select count(*) from storage.objects where bucket_id='reels'`) > 0, 'الزائر يقرأ ملفات الريلز (مخزن عام)');
const RC = signup('rc@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'مكثّر رفع', username: 'reel_c' });
for (let i = 0; i < 40; i++) obj('reels', `${RC}/${uuid()}-f.webp`, RC);
expectErr(() => rIns(RC, `${RC}/${uuid()}-z.webp`), 'row-level security', 'سقف 40 ملفاً يتيماً لكل عضو');
// الملفات المرتبطة بريل منشور لا تُحسب ضمن سقف الملفات اليتيمة
{
  const rcr = admin(`insert into reels(id, author_id, title, pages_count) values ('${uuid()}', '${RC}', 'ريل للسقف', 4) returning id`);
  const rid2 = rcr.trim ? rcr.trim() : rcr;
  const orphans = admin(`select name from storage.objects where bucket_id='reels' and left(name,37)='${RC}/' limit 4`).trim().split('\n');
  orphans.forEach((n, i) => admin(`insert into reel_pages(reel_id, position, path) values ('${rid2}', ${i + 1}, '${n}')`));
  rIns(RC, `${RC}/${uuid()}-after.webp`); H.ok(true, 'ربط 4 ملفات بريل منشور يحرّر مكاناً في سقف اليتيمة');
  admin(`delete from reels where id = '${rid2}'`);
}
// سقف عدد الريلات المنشورة لكل عضو (60)
{
  const RD = signup('reelcap@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'مكثّر ريلات', username: 'reel_cap' });
  admin(`insert into reels(id, author_id, title, pages_count, created_at) select gen_random_uuid(), '${RD}', 'ريل ' || g, 4, now() - interval '3 days' from generate_series(1, 60) g`);
  rpc(OWNER, 'settings_set', { p_key: 'reels_per_day', p_value: 50 });
  const rcap = mkReel(RD, 4, 'cap');
  expectErr(() => rpc(RD, 'reel_publish', { p: { id: rcap.id, title: 'فوق السقف', pages: rcap.pages } }), 'REEL_CAP', 'سقف 60 ريلاً لكل عضو');
  admin(`delete from reels where author_id = '${RD}' and title = 'ريل 1'`);
  rpc(RD, 'reel_publish', { p: { id: rcap.id, title: 'بعد الحذف يُقبل', pages: rcap.pages } }); H.ok(true, 'بعد حذف ريل يعود النشر مسموحاً');
  rpc(OWNER, 'settings_set', { p_key: 'reels_per_day', p_value: 5 });
}
// من يحق له النشر: الجميع أو الناشرون فقط
rpc(OWNER, 'settings_set', { p_key: 'reels_who', p_value: 'publishers' });
const rpu = mkReel(RA, 4, 'p');
expectErr(() => rpc(RA, 'reel_publish', { p: { id: rpu.id, title: 'للناشرين فقط', pages: rpu.pages } }), 'REELS_OFF', 'عضو عادي لا ينشر عندما يقتصر على الناشرين');
expectErr(() => rIns(RA, `${RA}/${uuid()}-n.webp`), 'row-level security', 'ولا يرفع الملفات');
eq(rpc(RA, 'my_profile').can_post_reels, false, 'والواجهة تعرف ذلك');
const pubReel = mkReel(PUB, 4, 'pp'); ok(rpc(PUB, 'reel_publish', { p: { id: pubReel.id, title: 'ريل ناشر', pages: pubReel.pages } }).pages === 4, 'الناشر ينشر');
rpc(OWNER, 'settings_set', { p_key: 'reels_who', p_value: 'everyone' });
// إيقاف الميزة
rpc(OWNER, 'settings_set', { p_key: 'reels_enabled', p_value: false });
eq(rpc(null, 'reel_list', {}), { items: [], total: 0, enabled: false }, 'عند الإيقاف لا تظهر قائمة عامة');
eq(rpc(null, 'reel_get', { p_id: pubReel.id }), null, 'ولا ريل بالرابط');
expectErr(() => rpc(RB, 'reel_publish', { p: { id: uuid(), title: 'أثناء الإيقاف', pages: [] } }), 'REELS_OFF', 'ولا نشر');
rpc(OWNER, 'settings_set', { p_key: 'reels_enabled', p_value: true });
// حذف الريل
expectErr(() => rpc(RB, 'reel_delete', { p_id: rl2.id }), 'FORBIDDEN', 'لا تحذف ريل غيرك');
const delF = (uid, like) => sqlAs(uid, `with d as (delete from storage.objects where bucket_id='reels' and name like '${like}' returning 1) select count(*) from d`);
eq(delF(RA, `${RA}/${rl2.id}-%`), '0', 'لا أحذف ملفات ريل منشور مباشرة من التخزين');
const dres = rpc(RA, 'reel_delete', { p_id: rl2.id });
eq([dres.ok, dres.paths.length], [true, 4], 'حذف الريل يرجع مسارات صوره');
eq(delF(RA, `${RA}/${rl2.id}-%`), '4', 'وبعدها أحذف ملفاته');
eq(rpc(null, 'reel_get', { p_id: rl2.id }), null, 'اختفى الريل');
ok(rpc(OWNER, 'reel_delete', { p_id: pubReel.id }).ok && admin(`select count(*) from public.audit_log where action='reel.delete'`) === '1', 'المالك يحذف أي ريل ويُسجَّل');
// حذف الحساب مع ريلاته
const RD = signup('rd@x.com', { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: 'سيغادر بريله', username: 'reel_d' });
const rd1 = mkReel(RD, 4, 'd'); rpc(RD, 'reel_publish', { p: { id: rd1.id, title: 'ريل سيُحذف', pages: rd1.pages } });
obj('avatars', `${RD}/me.webp`, RD);
const prep = rpc(RD, 'delete_my_account', { p_prepare: true });
eq([prep.prepared, prep.reels.length, prep.avatars.length], [true, 4, 1], 'التمهيد يرجع مسارات الريلز والصورة');
eq(admin(`select count(*) from public.reels where author_id='${RD}'`), '0', 'ويحذف ريلاته');
ok(admin(`select count(*) from auth.users where id='${RD}'`) === '1', 'لكن الحساب نفسه باقٍ حتى الحذف الفعلي');
eq(delF(RD, `${RD}/%`), '4', 'والمتصفح يحذف ملفات الريلز');
eq(rpc(RD, 'delete_my_account', {}).ok, true, 'الحذف الفعلي');

{
}
// ===================================================================
section('21. فحص الذكاء الاصطناعي للمانجا (4.1)');
const newPub = name => signup(`${name}@x.com`, { invite_code: rpc(OWNER, 'invite_create', { p_role: 'publisher' }).code, name, username: name });
const PA = newPub('ai_pub_a');
function mkWork(pub, title, nch = 1, pagesPer = 2, tag = 'w') {
  const mg = rpc(pub, 'pub_save_manga', { p: { title, description: 'وصف طويل كفاية لإرسال هذه المانجا للمراجعة الآلية.', genres: ['دراما'] } });
  obj('covers', `${mg.id}/c.webp`, pub); rpc(pub, 'pub_save_manga', { p: { id: mg.id, cover: `${mg.id}/c.webp` } });
  const chs = [];
  for (let i = 1; i <= nch; i++) { const c = rpc(pub, 'pub_save_chapter', { p: { manga_id: mg.id, number: i } }); rpc(pub, 'pub_set_pages', { p_chapter: c.id, p_pages: mkPages(c.id, pagesPer, tag + i) }); chs.push(c); }
  return { id: mg.id, chs };
}
const okRes = (n, notes = []) => ({ total: n, flagged: 0, notes, reasons: [], pages: Array.from({ length: n }, (_, i) => ({ i: i + 1, cat: 'manga', flag: false, note: i === 0 && notes.length ? notes[0] : null })) });
const badRes = (n, bad, why) => ({ total: n, flagged: bad.length, notes: [], reasons: [why], pages: Array.from({ length: n }, (_, i) => ({ i: i + 1, cat: bad.includes(i + 1) ? 'photo' : 'manga', flag: bad.includes(i + 1), note: bad.includes(i + 1) ? why : null })) });
const fin = (id, state, res, sum = 'ملخص') => svc('ai_finish', { p_check: id, p_state: state, p_result: res, p_summary: sum, p_model: 'test-model' });
const mstat = id => admin(`select status from public.mangas where id='${id}'`);
const cstat = id => admin(`select status from public.chapters where id='${id}'`);
const nAuto = id => +admin(`select count(*) from public.review_log where manga_id='${id}' and event='auto_approved'`);

// --- الصلاحيات: دوال الفحص الداخلية لا يستدعيها أحد من المتصفح ---
const wa = mkWork(PA, 'مانجا الفحص الآلي', 1, 3, 'a');
let r21 = rpc(PA, 'pub_submit_manga', { p_id: wa.id });
eq([r21.status, r21.ai.length], ['pending', 2], 'إرسال المانجا يضيف فحصين: الغلاف والفصل');
const [aM, aC] = r21.ai;
expectErr(() => rpc(PA, 'ai_claim', { p_check: aM, p_caller: PA }), 'permission denied', 'المتصفح لا يستدعي ai_claim');
expectErr(() => rpc(PA, 'ai_progress', { p_check: aM, p_pages: [] }), 'permission denied', 'ولا ai_progress');
expectErr(() => rpc(PA, 'ai_finish', { p_check: aM, p_state: 'passed', p_result: {}, p_summary: 'x' }), 'permission denied', 'ولا ai_finish (لا يقبّل نفسه)');
expectErr(() => rpc(PA, 'ai_caller', { p_uid: PA }), 'permission denied', 'ولا ai_caller');
expectErr(() => rpc(PA, 'ai_record_test', { p_ok: true, p_model: 'm', p_msg: 'x' }), 'permission denied', 'ولا ai_record_test');
expectErr(() => rpc(null, 'ai_finish', { p_check: aM, p_state: 'passed', p_result: {}, p_summary: 'x' }), 'permission denied', 'والزائر');
expectErr(() => rpc(null, 'ai_todo'), 'permission denied', 'الزائر لا يرى الطابور');
expectErr(() => admin(`select public.ai_finish('${aM}', 'passed', '{}', 'x')`), 'FORBIDDEN', 'حتى بلا دور service_role الدالة ترفض');
expectErr(() => sqlAs(PA, `select * from public.ai_checks`), 'permission denied', 'لا وصول مباشر لجدول الفحوص');
eq(rpc(PA, 'ai_status', { p_ids: r21.ai }).map(x => [x.state, x.summary]), [['queued', null], ['queued', null]], 'الناشر يرى الحالة فقط بلا أسباب');
eq(rpc(PA, 'pub_manga_detail', { p_id: wa.id }).ai_busy, true, 'الناشر يعرف أن الفحص جارٍ');
eq(rpc(PA, 'ai_todo').length, 2, 'ai_todo يعيد فحوص الناشر المنتظرة');
eq(rpc(newPub('ai_pub_none'), 'ai_todo').length, 0, 'ولا يرى ناشر آخر فحوص غيره');
ok(rpc(REV, 'ai_todo').length >= 2, 'والمراجع يرى الكل');
// --- الحجز والاستكمال ---
expectErr(() => svc('ai_claim', { p_check: aM, p_caller: USR }), 'FORBIDDEN', 'مستخدم عادي لا يشغّل فحص غيره');
expectErr(() => svc('ai_claim', { p_check: aM, p_caller: PUB }), 'FORBIDDEN', 'ولا ناشر آخر');
let cl = svc('ai_claim', { p_check: aC, p_caller: PA });
eq([cl.type, cl.bucket, cl.items.length, cl.done.length], ['chapter', 'pages', 3, 0], 'الحجز يعيد صور الفصل بالترتيب');
eq(cl.items.map(x => x.i), [1, 2, 3], 'أرقام الصفحات من 1');
eq(svc('ai_claim', { p_check: aC, p_caller: REV }).busy, true, 'فحص محجوز لا يحجزه غيره');
svc('ai_progress', { p_check: aC, p_pages: [{ i: 1, cat: 'manga', flag: false }, { i: 2, cat: 'manga', flag: false }], p_release: true, p_model: 'm' });
cl = svc('ai_claim', { p_check: aC, p_caller: REV });
eq(cl.done.length, 2, 'بعد الإفراج يستكمل المراجع من حيث توقف الفحص (صفحتان منجزتان)');
eq(+admin(`select pages_done from public.ai_checks where id='${aC}'`), 2, 'التقدم محفوظ');
// حجز قديم (علق الفحص) يعاد حجزه
admin(`update public.ai_checks set claimed_at = now() - interval '5 minutes' where id='${aC}'`);
ok(rpc(PA, 'ai_todo').some(x => x.id === aC), 'الحجز الميت يظهر في ai_todo');
cl = svc('ai_claim', { p_check: aC, p_caller: PA }); ok(cl.id === aC, 'ويُعاد حجزه');
// --- نتيجة سليمة: لا تقبل المانجا حتى ينتهي فحص الفصل أيضاً ---
let f1 = fin(aM, 'passed', okRes(1));
eq(mstat(wa.id), 'pending', 'الغلاف سليم لكن الفصل لم يُفحص بعد: تبقى المانجا بانتظار المراجعة');
expectErr(() => svc('ai_finish', { p_check: aM, p_state: 'weird', p_result: {}, p_summary: '' }), null, 'حالة غير معروفة مرفوضة');
eq(fin(aM, 'flagged', badRes(1, [1], 'x')).already, true, 'ختم الفحص مرتين لا يغيّر شيئاً');
eq(admin(`select state from public.ai_checks where id='${aM}'`), 'passed', 'النتيجة الأولى باقية');
f1 = fin(aC, 'passed', okRes(3), 'كل الصفحات مانجا');
eq([mstat(wa.id), cstat(wa.chs[0].id), nAuto(wa.id)], ['approved', 'published', 2], 'سليم كله: تُقبل المانجا ويُنشر الفصل تلقائياً مع سجل');
ok(rpc(null, 'get_manga', { p_id: wa.id }) !== null && rpc(null, 'get_chapter', { p_id: wa.chs[0].id }) !== null, 'ويظهران للقرّاء');
ok(rpc(PA, 'notif_list', {}).items.some(n => n.body.includes('تلقائياً بعد فحص الذكاء')), 'الناشر يُبلَّغ أن النشر تلقائي بعد الفحص');
eq(rpc(PA, 'pub_manga_detail', { p_id: wa.id }).ai_busy, false, 'انتهى الفحص عند الناشر');
eq(rpc(REV, 'ai_note_list', {}).items.length, 0, 'لا ملاحظات (لا شيء لاحظه الذكاء)');
// --- فصل جديد مشتبه به داخل مانجا منشورة ---
const c2a = rpc(PA, 'pub_save_chapter', { p: { manga_id: wa.id, number: 2 } }); rpc(PA, 'pub_set_pages', { p_chapter: c2a.id, p_pages: mkPages(c2a.id, 4, 'a2') });
r21 = rpc(PA, 'pub_submit_chapter', { p_id: c2a.id });
eq([r21.status, r21.ai.length], ['pending', 1], 'فصل جديد: بانتظار الفحص');
const aC2 = r21.ai[0];
fin(aC2, 'flagged', badRes(4, [3], 'الصفحة 3 صورة فوتوغرافية حقيقية وليست مانجا'), 'الصفحة 3 تبدو صورة حقيقية');
eq(cstat(c2a.id), 'pending', 'المشتبه به لا يُنشر');
ok(rpc(REV, 'notif_list', {}).items.some(n => n.title.includes('احتجز') && n.link === `#/review/chapter/${c2a.id}`), 'المراجع يُنبَّه برابط العمل');
let q = rpc(REV, 'rev_queue', { p_ai: 'flagged' });
eq([q.items.length, q.items[0].id, q.items[0].ai.state, q.ai_flagged], [1, c2a.id, 'flagged', 1], 'الطابور يصفّي حسب ما احتجزه الذكاء');
eq(rpc(REV, 'rev_queue', { p_ai: 'clean' }).items.length, 0, 'ولا سليم الآن');
let dt = rpc(REV, 'rev_detail', { p_type: 'chapter', p_id: c2a.id });
eq([dt.ai.state, dt.ai.reasons[0].includes('فوتوغرافية'), dt.ai.pages.length, dt.ai.pages[0].path], ['flagged', true, 1, dt.pages[2].path], 'تفاصيل المراجعة: السبب والصفحة المعلّمة ومسارها');
eq(rpc(PA, 'pub_get_chapter', { p_id: c2a.id }).chapter.ai_busy, false, 'الناشر لا يرى أسباب الفحص (فقط busy)');
ok(!JSON.stringify(rpc(PA, 'pub_get_chapter', { p_id: c2a.id })).includes('فوتوغرافية'), 'ولا يتسرب السبب في أي حقل عنده');
expectErr(() => rpc(PA, 'rev_detail', { p_type: 'chapter', p_id: c2a.id }), 'FORBIDDEN', 'الناشر لا يفتح تفاصيل المراجعة');
r21 = rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: c2a.id, p_decision: 'approved' });
eq([r21.resolved, cstat(c2a.id)], [true, 'published'], 'المراجع يقدر يوافق على ما احتجزه الذكاء');
// --- مانجا بفصلين: أحدهما مشتبه ---
const wb = mkWork(PA, 'مانجا فيها فصل مشتبه', 2, 2, 'b');
r21 = rpc(PA, 'pub_submit_manga', { p_id: wb.id }); eq(r21.ai.length, 3, 'ثلاثة فحوص');
fin(r21.ai[0], 'passed', okRes(1)); fin(r21.ai[2], 'flagged', badRes(2, [2], 'الصفحة 2 لقطة شاشة من هاتف'), 'لقطة شاشة'); 
eq(mstat(wb.id), 'pending', 'ما زال فصل لم يُفحص: المانجا تنتظر');
fin(r21.ai[1], 'passed', okRes(2));
eq([mstat(wb.id), cstat(wb.chs[0].id), cstat(wb.chs[1].id)], ['approved', 'published', 'pending'], 'تُقبل المانجا وينشر الفصل السليم ويبقى المشتبه بانتظار المراجعين');
eq(rpc(REV, 'rev_queue', { p_ai: 'flagged' }).items.map(x => x.id), [wb.chs[1].id], 'المشتبه به في الطابور كفصل مستقل');
// --- غلاف مشتبه: المانجا كلها تنتظر ---
const wc = mkWork(PA, 'مانجا بغلاف مشتبه', 2, 2, 'c');
r21 = rpc(PA, 'pub_submit_manga', { p_id: wc.id });
fin(r21.ai[0], 'flagged', badRes(1, [1], 'الغلاف صورة حقيقية'), 'غلاف غير مانجا'); fin(r21.ai[1], 'passed', okRes(2)); fin(r21.ai[2], 'flagged', badRes(2, [1], 'إعلان تجاري'), 'إعلان');
eq([mstat(wc.id), cstat(wc.chs[0].id)], ['pending', 'pending'], 'غلاف مشتبه: لا قبول تلقائي');
q = rpc(REV, 'rev_queue', { p_ai: 'flagged', p_type: 'manga' });
eq([q.items.length, q.items[0].ai.state, q.items[0].ai.flagged_chapters], [1, 'flagged', 1], 'عنصر المانجا يُظهر أن غلافها وفصلاً منها مشتبه');
dt = rpc(REV, 'rev_detail', { p_type: 'manga', p_id: wc.id });
eq([dt.ai.state, dt.chapters.map(c => c.ai.state)], ['flagged', ['passed', 'flagged']], 'تفاصيل المانجا: فحص الغلاف وفحص كل فصل');
r21 = rpc(REV, 'rev_decide', { p_type: 'manga', p_id: wc.id, p_decision: 'approved' });
eq([mstat(wc.id), cstat(wc.chs[0].id), cstat(wc.chs[1].id)], ['approved', 'published', 'pending'], 'قبول المراجع للمانجا ينشر الفصل السليم ويتجاوز المشتبه');
// --- ملاحظات تصل للمراجعين حتى مع النشر ---
const wd = mkWork(PA, 'مانجا بملاحظات', 2, 3, 'd');
r21 = rpc(PA, 'pub_submit_manga', { p_id: wd.id });
fin(r21.ai[0], 'passed', okRes(1)); fin(r21.ai[1], 'passed', okRes(3, ['الصفحة 1: علامة مائية لموقع آخر'])); fin(r21.ai[2], 'passed', okRes(3, ['الصفحة 3: صفحة شبه فارغة']));
eq([mstat(wd.id), cstat(wd.chs[0].id), cstat(wd.chs[1].id)], ['approved', 'published', 'published'], 'نُشرت كاملة تلقائياً رغم الملاحظات');
let nl = rpc(REV, 'ai_note_list', {});
eq([nl.items.length, nl.open], [2, 2], 'الملاحظتان وصلتا للمراجعين');
ok(nl.items.every(x => x.target_status === 'published' && x.notes.length === 1 && x.label.includes('مانجا بملاحظات')), 'تفاصيلها: العمل وحالته والملاحظة');
eq(rpc(REV, 'my_profile').ai_notes, 2, 'شارة الملاحظات عند المراجع');
eq(rpc(PA, 'my_profile').ai_notes, 0, 'ولا شارة عند الناشر');
expectErr(() => rpc(PA, 'ai_note_list', {}), 'FORBIDDEN', 'الناشر لا يرى الملاحظات');
expectErr(() => rpc(PA, 'ai_note_action', { p_check: nl.items[0].id, p_action: 'seen' }), 'FORBIDDEN', 'ولا يتعامل معها');
const nSeen = nl.items.find(x => x.label.includes('الفصل 1')), nTake = nl.items.find(x => x.label.includes('الفصل 2'));
eq(rpc(REV, 'ai_note_action', { p_check: nSeen.id, p_action: 'seen', p_reason: 'تأكدت: علامة مائية بريئة' }).notes_state, 'seen', 'اطّلعت');
expectErr(() => rpc(REV, 'ai_note_action', { p_check: nSeen.id, p_action: 'seen' }), 'BAD_STATE', 'لا يُعالج مرتين');
expectErr(() => rpc(REV, 'ai_note_action', { p_check: nTake.id, p_action: 'takedown', p_reason: 'قصير' }), 'REASON_REQUIRED', 'سحب العمل يتطلب سبباً');
expectErr(() => rpc(REV, 'ai_note_action', { p_check: nTake.id, p_action: 'takedown', p_reason: 'سبب كافٍ جداً', p_category: 'zzz' }), 'BAD_CATEGORY', 'تصنيف غير صالح مرفوض');
eq(rpc(REV, 'ai_note_action', { p_check: nTake.id, p_action: 'takedown', p_reason: 'صفحات شبه فارغة تخل بالفصل' }).notes_state, 'taken_down', 'سحب الفصل المنشور');
eq([cstat(wd.chs[1].id), rpc(null, 'get_chapter', { p_id: wd.chs[1].id })], ['rejected', null], 'اختفى عن القرّاء وصار مرفوضاً');
ok(rpc(PA, 'notif_list', {}).items.some(n => n.title.includes('سُحب') && n.body.includes('صفحات شبه فارغة')), 'الناشر يعرف السبب');
eq(admin(`select count(*) from public.audit_log where action='ai.takedown'`), '1', 'ويُسجَّل في سجل العمليات');
eq([rpc(REV, 'ai_note_list', {}).items.length, rpc(REV, 'ai_note_list', { p_filter: 'done' }).items.length], [0, 2], 'تنتقل المعالجة إلى "تم"');
eq(rpc(PA, 'pub_get_chapter', { p_id: wd.chs[1].id }).chapter.status, 'rejected', 'الناشر يرى الفصل مرفوضاً ويستطيع تعديله');
// --- قرار بشري سابق: الذكاء لا ينشر لوحده عند إعادة الإرسال ---
const pgNew = mkPages(wd.chs[1].id, 3, 'dfix');
rpc(PA, 'pub_set_pages', { p_chapter: wd.chs[1].id, p_pages: pgNew });
r21 = rpc(PA, 'pub_submit_chapter', { p_id: wd.chs[1].id });
fin(r21.ai[0], 'passed', okRes(3));
eq(cstat(wd.chs[1].id), 'pending', 'بعد رفض بشري: حتى لو سلم الفحص تبقى للمراجعة البشرية');
eq(rpc(REV, 'rev_queue', { p_ai: 'clean' }).items.map(x => x.id), [wd.chs[1].id], 'وتظهر في تصنيف "سليم" ليوافق عليها بسرعة');
rpc(REV, 'rev_decide', { p_type: 'chapter', p_id: wd.chs[1].id, p_decision: 'approved' });
// --- إعادة إرسال مشتبه به دون تغيير: النتيجة نفسها لا تُعاد عشوائياً ---
const we = mkWork(PA, 'إعادة إرسال', 1, 2, 'e');
const re1 = rpc(PA, 'pub_submit_manga', { p_id: we.id });
fin(re1.ai[0], 'passed', okRes(1)); fin(re1.ai[1], 'flagged', badRes(2, [1], 'صورة حقيقية'), 'صورة حقيقية');
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: we.id, p_decision: 'changes_requested', p_reason: 'استبدل الصفحة الأولى بصفحة مانجا' });
rpc(PA, 'pub_save_manga', { p: { id: we.id, description: 'وصف معدّل طويل كفاية لإعادة الإرسال بعد الطلب.' } });
const re2 = rpc(PA, 'pub_submit_manga', { p_id: we.id });
eq(re2.ai, re1.ai, 'نفس الغلاف ونفس صفحات الفصل: يعاد نفس الفحصين (لا إعادة رمي النرد)');
eq(admin(`select count(*) from public.ai_checks where manga_id='${we.id}'`), '2', 'ولا فحوص جديدة');
eq(mstat(we.id), 'pending', 'ولا نشر تلقائي بعد قرار بشري سابق');
// --- إعادة الفحص: للطاقم فقط ---
expectErr(() => rpc(PA, 'ai_requeue', { p_type: 'chapter', p_id: we.chs[0].id }), 'FORBIDDEN', 'الناشر لا يعيد الفحص');
const rq = rpc(REV, 'ai_requeue', { p_type: 'chapter', p_id: we.chs[0].id });
ok(rq.check && rq.check !== re1.ai[1], 'المراجع يطلب فحصاً جديداً');
eq(rpc(REV, 'ai_requeue', { p_type: 'chapter', p_id: we.chs[0].id }), { check: rq.check, reused: true }, 'وإن كان هناك فحص جارٍ لا يتكرر');
const cDraftAi = rpc(PA, 'pub_save_chapter', { p: { manga_id: wa.id, number: 9 } });
expectErr(() => rpc(REV, 'ai_requeue', { p_type: 'chapter', p_id: cDraftAi.id }), 'BAD_STATE', 'لا فحص لمسودة');
expectErr(() => rpc(REV, 'ai_requeue', { p_type: 'zzz', p_id: cDraftAi.id }), 'BAD_TYPE', 'نوع غير صالح');
// فحص جديد يلغي العالق: الفحص القديم المنتهي لا يتأثر
fin(rq.check, 'passed', okRes(2));
eq(admin(`select state from public.ai_checks where id='${re1.ai[1]}'`), 'flagged', 'الفحص القديم محفوظ كما هو للسجل');
eq(rpc(REV, 'rev_detail', { p_type: 'chapter', p_id: we.chs[0].id }).ai.state, 'passed', 'والمراجع يرى أحدث فحص');

// --- حالات التعذّر: الفحص الفاشل أو المتخطى يرجع للمراجعة البشرية كما كانت ---
const wf = mkWork(PA, 'تعذر الفحص', 1, 2, 'f');
const rf = rpc(PA, 'pub_submit_manga', { p_id: wf.id });
fin(rf.ai[0], 'error', { total: 1, flagged: 0 }, 'تعذّر الاتصال بخدمة الذكاء الاصطناعي');
fin(rf.ai[1], 'skipped', { total: 2, flagged: 0 }, 'لا يوجد مفتاح');
eq([mstat(wf.id), cstat(wf.chs[0].id)], ['pending', 'pending'], 'خطأ/تخطي: لا نشر تلقائي');
ok(rpc(REV, 'rev_queue', { p_ai: 'manual' }).items.some(x => x.id === wf.id), 'يظهر تحت "مراجعة يدوية"');
eq(rpc(REV, 'rev_decide', { p_type: 'manga', p_id: wf.id, p_decision: 'approved' }).resolved, true, 'والمراجع يقرر كما في النسخة السابقة');
eq(cstat(wf.chs[0].id), 'published', 'وتُنشر فصولها (لم يحتجزها أحد)');
ok(!rpc(REV, 'ai_note_list', {}).items.some(x => x.state === 'error'), 'الأخطاء ليست ملاحظات');

// --- إيقاف النشر التلقائي ---
rpc(OWNER, 'settings_set', { p_key: 'ai_autopublish', p_value: false });
const wg = mkWork(PA, 'نشر تلقائي متوقف', 1, 2, 'g');
const rg = rpc(PA, 'pub_submit_manga', { p_id: wg.id });
fin(rg.ai[0], 'passed', okRes(1)); fin(rg.ai[1], 'passed', okRes(2));
eq([mstat(wg.id), nAuto(wg.id)], ['pending', 0], 'النشر التلقائي موقوف: لا نشر');
ok(rpc(REV, 'rev_queue', { p_ai: 'clean' }).items.some(x => x.id === wg.id), 'لكنها معلّمة "سليمة" لتسهيل قرار المراجع');
rpc(OWNER, 'settings_set', { p_key: 'ai_autopublish', p_value: true });
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: wg.id, p_decision: 'approved' });
eq(cstat(wg.chs[0].id), 'published', 'والقبول اليدوي ينشر فصلها');

// --- ناشر "أحمر" أو موقوف: لا نشر تلقائي أبداً ---
const PR = newPub('ai_pub_red');
rpc(OWNER, 'trust_override', { p_user: PR, p_level: 'red', p_reason: 'سوابق مخالفات للتجربة' });
const wr = mkWork(PR, 'ناشر أحمر', 1, 2, 'r');
const rr2 = rpc(PR, 'pub_submit_manga', { p_id: wr.id });
fin(rr2.ai[0], 'passed', okRes(1)); fin(rr2.ai[1], 'passed', okRes(2));
eq(mstat(wr.id), 'pending', 'ناشر أحمر: يبقى للمراجعة البشرية مهما كانت النتيجة');
eq(rpc(REV, 'rev_queue', { p_ai: 'clean' }).items.some(x => x.id === wr.id), true, 'مع إظهار أن الذكاء رآه سليماً');
// --- الناشر الأخضر ينشر مباشرة، والفحص يلحقه بملاحظات بعد النشر ---
rpc(OWNER, 'settings_set', { p_key: 'review_chapters', p_value: 'new_only' });
rpc(OWNER, 'trust_override', { p_user: PA, p_level: 'green', p_reason: 'ناشر موثوق للتجربة' });
const c3a = rpc(PA, 'pub_save_chapter', { p: { manga_id: wa.id, number: 3 } }); rpc(PA, 'pub_set_pages', { p_chapter: c3a.id, p_pages: mkPages(c3a.id, 3, 'a3') });
r21 = rpc(PA, 'pub_submit_chapter', { p_id: c3a.id });
eq([r21.status, r21.ai.length, cstat(c3a.id)], ['published', 1, 'published'], 'الأخضر ينشر مباشرة ويُفحص بعد النشر');
rpc(OWNER, 'settings_set', { p_key: 'review_chapters', p_value: 'all' });
fin(r21.ai[0], 'flagged', badRes(3, [2], 'الصفحة 2 إعلان تجاري'), 'إعلان');
eq(cstat(c3a.id), 'published', 'الذكاء لا يسحب بنفسه');
const lateNote = rpc(REV, 'ai_note_list', {}).items.find(x => x.target_id === c3a.id);
ok(lateNote && lateNote.state === 'flagged' && lateNote.target_status === 'published', 'لكن ملاحظة "مشتبه بعد النشر" تصل للمراجعين');
ok(rpc(REV, 'notif_list', {}).items.some(n => n.link === '#/review/notes' && n.title.includes('منشور')), 'مع تنبيه برابط صفحة الملاحظات');
eq(rpc(REV, 'ai_note_action', { p_check: lateNote.id, p_action: 'takedown', p_reason: 'إعلان مدسوس داخل الفصل' }).notes_state, 'taken_down', 'المراجع يسحبه بنقرة');
eq(cstat(c3a.id), 'rejected', 'وصار مرفوضاً');
rpc(OWNER, 'trust_override', { p_user: PA, p_level: 'white', p_reason: 'إعادة للوضع العادي' });

// --- الفحص موقوف من الإعدادات ---
rpc(OWNER, 'settings_set', { p_key: 'ai_review', p_value: 'off' });
const wh = mkWork(PA, 'الفحص موقوف', 1, 2, 'h');
const rh = rpc(PA, 'pub_submit_manga', { p_id: wh.id });
eq([rh.ai, rh.status], [[], 'pending'], 'الفحص موقوف: لا فحوص ويرجع الأمر كله للمراجعين');
eq(rpc(PA, 'ai_todo'), [], 'ولا مهام');
expectErr(() => rpc(REV, 'ai_requeue', { p_type: 'manga', p_id: wh.id }), 'AI_OFF', 'ولا إعادة فحص');
rpc(OWNER, 'settings_set', { p_key: 'ai_review', p_value: 'on' });
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: wh.id, p_decision: 'rejected', p_reason: 'إيقاف تجريبي للفحص', p_category: 'other' });
// --- الحد اليومي ---
const used = +admin(`select coalesce(sum(pages_total),0) from public.ai_checks where state in ('passed','flagged') and finished_at > now() - interval '24 hours'`);
rpc(OWNER, 'settings_set', { p_key: 'ai_daily_pages', p_value: Math.max(50, used) });
const wi = mkWork(PA, 'تجاوز الحد اليومي', 1, 60, 'i');
const ri = rpc(PA, 'pub_submit_manga', { p_id: wi.id });
const cli = svc('ai_claim', { p_check: ri.ai[1], p_caller: PA });
eq([cli.finished, cli.state], [true, 'skipped'], 'تجاوز الحد اليومي: يُتخطى الفحص ويُراجع يدوياً');
ok(cli.summary.includes('الحد اليومي'), 'مع السبب');
rpc(OWNER, 'settings_set', { p_key: 'ai_daily_pages', p_value: 1500 });
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'ai_daily_pages', p_value: 10 }), 'BAD_VALUE', 'حد يومي صغير جداً مرفوض');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'ai_review', p_value: 'maybe' }), 'BAD_VALUE', 'قيمة ai_review غير صالحة');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'ai_autopublish', p_value: 'yes' }), 'BAD_VALUE', 'وقيمة ai_autopublish');
expectErr(() => rpc(REV, 'settings_set', { p_key: 'ai_review', p_value: 'off' }), 'FORBIDDEN', 'المراجع لا يغيّر إعدادات الفحص');
// --- عمل لم يعد بانتظار المراجعة: يُتخطى ---
const wj = mkWork(PA, 'يُحذف أثناء الفحص', 1, 2, 'j');
const rj = rpc(PA, 'pub_submit_manga', { p_id: wj.id });
rpc(REV, 'rev_decide', { p_type: 'manga', p_id: wj.id, p_decision: 'rejected', p_reason: 'رفض قبل اكتمال الفحص', p_category: 'other' });
eq(svc('ai_claim', { p_check: rj.ai[0], p_caller: PA }).state, 'skipped', 'العمل المرفوض أثناء الفحص يُتخطى');
// --- التقدم والإلغاء ---
const wk = mkWork(PA, 'تقدم الفحص', 1, 2, 'k');
const rk = rpc(PA, 'pub_submit_manga', { p_id: wk.id });
eq(svc('ai_progress', { p_check: rk.ai[1], p_pages: [] }).cancelled, true, 'لا تقدم لفحص لم يُحجز');
svc('ai_claim', { p_check: rk.ai[1], p_caller: PA });
expectErr(() => svc('ai_progress', { p_check: rk.ai[1], p_pages: { a: 1 } }), 'BAD_VALUE', 'نتائج غير صالحة مرفوضة');
eq(svc('ai_progress', { p_check: rk.ai[1], p_pages: [{ i: 1, cat: 'manga', flag: false }] }).ok, true, 'حفظ تقدم');
eq(svc('ai_caller', { p_uid: OWNER }), { id: OWNER, role: 'owner', suspended: false }, 'ai_caller يعرّف المستدعي (لاختبار الاتصال للمالك فقط)');
svc('ai_record_test', { p_ok: true, p_model: 'gemini-test', p_msg: 'تم' });
const hl = rpc(OWNER, 'admin_health', {});
eq([hl.version, hl.ai.on, hl.ai.last_test.ok, hl.ai.last_test.model], ['4.1', true, true, 'gemini-test'], 'لوحة المالك: حالة الفحص وآخر اختبار');
ok(hl.ai.today.passed > 0 && hl.ai.today.flagged > 0 && hl.ai.open_notes === rpc(REV, 'ai_note_list', {}).open, 'وإحصاءات اليوم');
eq(rpc(null, 'site_info').version, '4.7', 'نسخة الموقع 4.7');
eq(rpc(null, 'site_info').skin_picker_all, false, 'تبديل الشكل مغلق للجميع افتراضياً');
eq(rpc(OWNER, 'settings_get', {}).ai_last_test.ok, true, 'والمالك يقرأ آخر اختبار من الإعدادات');
// --- حذف المانجا يحذف فحوصها (لا يتامى) ---
const wl = mkWork(PA, 'مسودة تُحذف', 1, 2, 'l');
ok(+admin(`select count(*) from public.ai_checks where manga_id='${wl.id}'`) === 0, 'المسودة بلا فحوص');

section('22. بوابة التسجيل signup_gate (لدالة Edge «signup» فقط)');
expectErr(() => rpc(null, 'signup_gate', { p_ip: '1.1.1.1' }), 'permission denied', 'المتصفح (anon) لا يستدعي بوابة التسجيل');
expectErr(() => rpc(OWNER, 'signup_gate', { p_ip: '1.1.1.1' }), 'permission denied', 'ولا العضو المسجّل (حتى المالك)');
expectErr(() => admin("select public.signup_gate('1.1.1.1', '')"), 'FORBIDDEN', 'حتى postgres بلا دور service_role مرفوض');
const privs = admin(`select string_agg(r||'.'||f||'='||has_function_privilege(r, 'public.'||f, 'execute')::text, ',' order by r, f) from unnest(array['anon','authenticated','service_role']) r, unnest(array['signup_gate(text,text)','ai_claim(uuid,uuid)']) f`);
ok(privs.includes('service_role.signup_gate(text,text)=true') && privs.includes('service_role.ai_claim(uuid,uuid)=true'), 'service_role يملك تنفيذ دوال الخدمة صراحةً (كما يلزم في Supabase الحقيقي): ' + privs);
ok(!/(anon|authenticated)\.(signup_gate|ai_claim)[^,]*=true/.test(privs), 'anon و authenticated لا يملكان تنفيذ دوال الخدمة');
admin("update public.site_settings set value='true' where key='open_signup'");
eq(svc('signup_gate', { p_ip: '10.0.0.1', p_code: '' }), { ok: true }, 'التسجيل مفتوح: يمر بلا دعوة');
admin("update public.site_settings set value='false' where key='open_signup'");
eq(svc('signup_gate', { p_ip: '10.0.0.1', p_code: '' }).code, 'SIGNUP_CLOSED', 'عند الإغلاق: SIGNUP_CLOSED (ويرجع ok:false فتُحسب المحاولة)');
eq(svc('signup_gate', { p_ip: '10.0.0.1', p_code: 'AAAAA-BBBBB-CCCCC-DDDDD' }).code, 'INVITE_INVALID', 'رمز دعوة مزيف: INVITE_INVALID');
const gi = rpc(OWNER, 'invite_create', { p_role: 'publisher', p_note: 'بوابة', p_days: 7 });
eq(svc('signup_gate', { p_ip: '10.0.0.1', p_code: gi.code }), { ok: true }, 'دعوة صالحة تمر حتى والتسجيل مغلق');
ok(+admin("select count(*) from public.invites where used_at is not null and note = 'بوابة'") === 0, 'والبوابة لا تستهلك الدعوة (المشغّل وحده يستهلكها)');
ok(+admin("select count(*) from public.rate_events where action = 'signup' and key like '%10.0.0.1%'") === 0, 'العنوان لا يُخزَّن خاماً (يُخزَّن مجزَّأً بملح)');
for (let i = 0; i < 26; i++) svc('signup_gate', { p_ip: '10.0.0.1', p_code: '' });
expectErr(() => svc('signup_gate', { p_ip: '10.0.0.1', p_code: '' }), 'RATE_LIMITED', 'بعد 30 محاولة بالساعة من الشبكة نفسها: حد');
eq(svc('signup_gate', { p_ip: '10.0.0.2', p_code: gi.code }).ok, true, 'شبكة أخرى غير متأثرة بالحد');
eq(svc('signup_gate', { p_ip: '', p_code: '' }).ok === false, true, 'عنوان فارغ يُعامل كمجهول (ولا يكسر شيئاً)');
admin("update public.rate_events set at = now() - interval '2 hours' where action = 'signup'");
eq(svc('signup_gate', { p_ip: '10.0.0.1', p_code: gi.code }).ok, true, 'يتجدد الحد بعد ساعة');

section('23. مفتاح Gemini المحفوظ من صفحة الإدارة (private_secrets)');
const K1 = 'AQ.TestSQLTESTKEYabcdefghijklmnopqrstuv1234';
const K2 = 'AIzaSyTESTKEY0123456789abcdefghijklmnopq';
// صلاحيات: المتصفح لا يقرأ ولا يكتب مباشرة
expectErr(() => rpc(null, 'ai_key_get', {}), 'permission denied', 'anon لا يقرأ المفتاح');
expectErr(() => rpc(OWNER, 'ai_key_get', {}), 'permission denied', 'ولا حتى المالك من المتصفح (لدالة Edge فقط)');
expectErr(() => admin('select public.ai_key_get()'), 'FORBIDDEN', 'postgres بلا دور الخدمة مرفوض');
expectErr(() => rpc(null, 'ai_key_set', { p_value: K1 }), 'permission denied', 'الزائر لا يحفظ مفتاحاً');
for (const [who, nm] of [[PUB, 'الناشر'], [REV, 'المراجع']]) {
  expectErr(() => rpc(who, 'ai_key_set', { p_value: K1 }), 'FORBIDDEN', nm + ' لا يحفظ مفتاحاً');
  expectErr(() => rpc(who, 'ai_key_status', {}), 'FORBIDDEN', nm + ' لا يرى حالة المفتاح');
  expectErr(() => rpc(who, 'ai_key_clear', {}), 'FORBIDDEN', nm + ' لا يحذف المفتاح');
}
expectErr(() => sqlAs(OWNER, 'select * from public.private_secrets'), 'permission denied', 'الجدول مغلق حتى على المالك');
expectErr(() => sqlAs(null, 'select * from public.private_secrets'), 'permission denied', 'ومغلق على الزائر');
expectErr(() => sqlAs(OWNER, "insert into public.private_secrets(key, value) values ('x', 'yyyyyyyyyyyyyyyyyyyyyyyy')"), 'permission denied', 'ولا كتابة مباشرة');
eq(rpc(OWNER, 'ai_key_status', {}), { set: false }, 'لا مفتاح في البداية');
eq(svc('ai_key_get', {}), null, 'الخدمة ترى لا مفتاح');
// الحفظ والاستخراج
let r = rpc(OWNER, 'ai_key_set', { p_value: '  ' + K1 + '\n' }); eq(r, { ok: true, set: true, tail: K1.slice(-4) }, 'حفظ مفتاح بمسافات');
eq(svc('ai_key_get', {}), K1, 'الخدمة تقرأ المفتاح نظيفاً');
const st = rpc(OWNER, 'ai_key_status', {}); eq(st.set, true, 'الحالة: محفوظ'); eq(st.tail, K1.slice(-4), 'آخر 4 رموز'); ok(!JSON.stringify(st).includes(K1), 'الحالة لا تكشف المفتاح');
r = rpc(OWNER, 'ai_key_set', { p_value: `curl "https://generativelanguage.googleapis.com/v1beta/interactions" -H 'x-goog-api-key: ${K2}' -X POST -d '{"model":"x"}'` });
eq(svc('ai_key_get', {}), K2, 'يستخرج المفتاح من أمر curl كامل'); eq(+admin("select count(*) from public.private_secrets"), 1, 'سطر واحد فقط (يُستبدل)');
rpc(OWNER, 'ai_key_set', { p_value: `"${K1}"` }); eq(svc('ai_key_get', {}), K1, 'يزيل علامات الاقتباس');
for (const [bad, nm] of [['hello world', 'كلام عادي'], ['', 'فارغ'], ['abc', 'قصير'], ['AQ.SyntheticTruncatedKeyAbcdefghij...', 'مقطوع بنقاط'], ['AQ.SyntheticTruncatedKeyAbcdefghij…', 'مقطوع بعلامة …'], ['x'.repeat(6000), 'طويل جداً']]) {
  expectErr(() => rpc(OWNER, 'ai_key_set', { p_value: bad }), 'BAD_KEY', 'يرفض: ' + nm);
}
eq(svc('ai_key_get', {}), K1, 'الرفض لا يمس المفتاح المحفوظ');
// لا تسريب
ok(!JSON.stringify(rpc(OWNER, 'settings_get', {})).includes('AQ.TestSQL'), 'settings_get لا تحمل المفتاح');
ok(!JSON.stringify(rpc(null, 'site_info', {})).includes('AQ.TestSQL'), 'site_info لا تحمله');
ok(!JSON.stringify(rpc(OWNER, 'audit_list', { p_page: 1, p_action: 'ai.key' })).includes(K1.slice(0, 20)), 'سجل الإدارة لا يحمله');
eq(+admin(`select count(*) from public.audit_log where action = 'ai.key_set' and (after::text like '%' || '${K1}' || '%' or coalesce(reason,'') like '%AQ.%')`), 0, 'جدول السجل لا يحوي المفتاح');
ok(+admin("select count(*) from public.audit_log where action = 'ai.key_set'") >= 3, 'عمليات الحفظ مسجّلة (بدون القيمة)');
// الحذف
eq(rpc(OWNER, 'ai_key_clear', {}), { ok: true, set: false }, 'حذف'); eq(svc('ai_key_get', {}), null, 'بعد الحذف لا مفتاح'); eq(rpc(OWNER, 'ai_key_status', {}), { set: false }, 'الحالة بعد الحذف');
// حد المعدل
admin("delete from public.rate_events where action = 'ai_key_set'");
for (let i = 0; i < 20; i++) rpc(OWNER, 'ai_key_set', { p_value: K1 });
expectErr(() => rpc(OWNER, 'ai_key_set', { p_value: K1 }), 'RATE_LIMITED', 'حد 20 حفظاً بالساعة');

}

{ // كل أقسام 4.2 داخل نطاق واحد لتفادي تعارض أسماء المتغيرات
// ===================================================================
section('24. ريلز 4.2: مستويات الحدود والفيديو');
const mkUser = (nm, role = 'user') => signup(`${nm}@x.com`, { invite_code: rpc(OWNER, 'invite_create', { p_role: role }).code, name: nm, username: nm });
const mkReel = (uid, n = 4, tag = 'r') => { const id = uuid(); const pages = []; for (let i = 1; i <= n; i++) { const path = `${uid}/${id}-${tag}${i}.webp`; obj('reels', path, uid); pages.push({ path, w: 1080, h: 1500, bytes: 120000 }); } return { id, pages }; };
const RA = mkUser('lim_a');
const setTrust = lvl => rpc(OWNER, 'trust_override', { p_user: PUB, p_level: lvl, p_reason: 'اختبار حدود الريلز' });
const lim = u => rpc(u, 'reel_limits', {});
let L = lim(RA);
eq([L.pages, L.video_sec, L.pages_tier, L.video_tier, L.video_mb, L.can_post], [5, 180, 'user', 'user', 45, true], 'عضو عادي: 5 صفحات و3 دقائق وحجم 45');
eq([lim(PUB).pages, lim(PUB).video_sec, lim(PUB).pages_tier], [15, 180, 'pub'], 'ناشر أبيض: 15 صفحة و3 دقائق');
setTrust('purple');
eq([lim(PUB).pages, lim(PUB).video_sec, lim(PUB).video_tier], [15, 300, 'mid'], 'ناشر بنفسجي (متوسط): 15 صفحة و5 دقائق');
setTrust('green');
eq([lim(PUB).pages, lim(PUB).video_sec, lim(PUB).video_tier], [25, 900, 'top'], 'ناشر أخضر (الأقوى): 25 صفحة و15 دقيقة');
setTrust('red');
eq([lim(PUB).pages, lim(PUB).video_sec], [5, 180], 'ناشر أحمر يعامل كعضو عادي');
setTrust(null);
eq([lim(REV).pages, lim(REV).video_sec, lim(OWNER).pages, lim(OWNER).video_sec], [25, 900, 25, 900], 'المراجع والمالك: الأقوى');
eq(my_prof_limits(RA), true, 'my_profile يحمل reel_limits');
function my_prof_limits(u) { const p = rpc(u, 'my_profile', {}); return !!p.reel_limits && p.reel_limits.pages === 5; }
// حدود الصفحات عند النشر
const mk = (uid, n, tag) => mkReel(uid, n, tag);
{
  const six2 = mk(RA, 6, 's'); expectErr(() => rpc(RA, 'reel_publish', { p: { id: six2.id, title: 'سادسة', pages: six2.pages } }), 'BAD_PAGES', 'عضو: 6 صفحات مرفوضة (الحد 5)');
  const fifteen = mk(PUB, 15, 'f'); eq(rpc(PUB, 'reel_publish', { p: { id: fifteen.id, title: 'خمس عشرة', pages: fifteen.pages } }).pages, 15, 'ناشر: 15 صفحة مقبولة');
  const sixteen = mk(PUB, 16, 'g'); expectErr(() => rpc(PUB, 'reel_publish', { p: { id: sixteen.id, title: 'ست عشرة', pages: sixteen.pages } }), 'BAD_PAGES', 'ناشر أبيض: 16 مرفوضة');
  setTrust('green');
  const t25 = mk(PUB, 25, 'h'); eq(rpc(PUB, 'reel_publish', { p: { id: t25.id, title: 'خمس وعشرون', pages: t25.pages } }).pages, 25, 'أخضر: 25 مقبولة');
  const t26 = mk(PUB, 26, 'i'); expectErr(() => rpc(PUB, 'reel_publish', { p: { id: t26.id, title: 'ست وعشرون', pages: t26.pages } }), 'BAD_PAGES', 'أخضر: 26 مرفوضة');
  setTrust(null);
}
// الإعدادات: حدود صالحة فقط
for (const [k, v] of [['reel_pages_user', 3], ['reel_pages_pub', 51], ['reel_video_user', 5], ['reel_video_top', 1801], ['reel_video_mb', 60], ['reel_video_mb', 4], ['reel_videos_per_day', 0], ['owner_team_name', 'x']])
  expectErr(() => rpc(OWNER, 'settings_set', { p_key: k, p_value: v }), 'BAD_VALUE', `إعداد ${k}=${v} مرفوض`);
rpc(OWNER, 'settings_set', { p_key: 'owner_team_name', p_value: 'فريق المالك الذهبي' });
eq(rpc(null, 'site_info').owner_team_name, 'فريق المالك الذهبي', 'اسم فريق المالك يظهر في site_info');
rpc(OWNER, 'settings_set', { p_key: 'owner_team_name', p_value: 'فريق المالك' });
expectErr(() => rpc(RA, 'settings_set', { p_key: 'reel_video_mb', p_value: 30 }), 'FORBIDDEN', 'العضو لا يغيّر الإعدادات');
// الفيديو
const VU = mkUser('vid_u');
const mkVideo = (uid, { sec = 120, bytes = 5000000, ext = 'webm', tag = '' } = {}) => {
  const id = uuid(), poster = `${uid}/${id}-poster.webp`, vp = `${uid}/${id}-video.${ext}`;
  obj('reels', poster, uid);
  admin(`insert into storage.objects(bucket_id,name,owner_id,metadata) values ('reelvideos','${vp}','${uid}','${JSON.stringify({ size: bytes, mimetype: 'video/' + ext })}'::jsonb)`);
  return { id, poster, vp, p: { id, kind: 'video', title: 'فيديو ' + (tag || 'تجريبي'), caption: 'وصف', pages: [{ path: poster, w: 720, h: 405, bytes: 40000 }], video: { path: vp, seconds: sec } } };
};
const bk = admin(`select file_size_limit || '|' || public || '|' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'reelvideos'`);
eq(bk, '50000000|true|video/mp4,video/webm', 'دلو reelvideos: عام و50 ميغابايت و mp4/webm');
let v1 = mkVideo(VU, { sec: 150 });
expectErr(() => rpc(null, 'reel_publish', { p: v1.p }), 'permission denied', 'الزائر لا ينشر فيديو');
const pv = rpc(VU, 'reel_publish', { p: v1.p });
eq([pv.kind, pv.seconds, pv.pages, pv.status], ['video', 150, 0, 'published'], 'نشر فيديو 150 ثانية (عضو عادي)');
const gv = rpc(null, 'reel_get', { p_id: v1.id });
eq([gv.kind, gv.video.path, gv.video.seconds, gv.pages_list.length], ['video', v1.vp, 150, 1], 'reel_get: مسار الفيديو والمدة وصورة الغلاف');
expectErr(() => rpc(VU, 'reel_publish', { p: mkVideo(VU, { sec: 200 }).p }), 'VIDEO_TOO_LONG', 'عضو: 200 ثانية أطول من الحد (180)');
expectErr(() => rpc(VU, 'reel_publish', { p: mkVideo(VU, { bytes: 47000000 }).p }), 'VIDEO_TOO_BIG', 'فيديو أكبر من 45 ميغابايت مرفوض');
{
  const a = mkVideo(VU); a.p.video.path = `${RA}/${a.id}-video.webm`; expectErr(() => rpc(VU, 'reel_publish', { p: a.p }), 'BAD_PATH', 'فيديو من مجلد غيري');
  const b = mkVideo(VU); b.p.video.path = `${VU}/${b.id}-video.mov`; expectErr(() => rpc(VU, 'reel_publish', { p: b.p }), 'BAD_PATH', 'امتداد mov مرفوض');
  const c = mkVideo(VU); admin(`delete from storage.objects where bucket_id='reelvideos' and name='${c.vp}'`); expectErr(() => rpc(VU, 'reel_publish', { p: c.p }), 'MISSING_FILE', 'فيديو غير مرفوع فعلياً');
  const d = mkVideo(VU); d.p.pages = [...d.p.pages, d.p.pages[0]]; expectErr(() => rpc(VU, 'reel_publish', { p: d.p }), 'BAD_PAGES', 'فيديو بصورتي غلاف مرفوض');
  const e = mkVideo(VU); e.p.video.seconds = 0; expectErr(() => rpc(VU, 'reel_publish', { p: e.p }), 'BAD_DURATION', 'مدة صفر مرفوضة');
  const f = mkVideo(VU); expectErr(() => rpc(VU, 'reel_publish', { p: { ...f.p, video: { path: f.vp, seconds: 100 }, kind: 'oops' } }), 'BAD_KIND', 'نوع ريل غير معروف');
  eq(rpc(VU, 'reel_publish', { p: { ...f.p, video: { path: f.vp, seconds: 182 } } }).seconds, 182, 'تسامح +2 ثانية في المدة');
}
// الأقوى يرفع الحد
setTrust('purple');
let pm = mkVideo(PUB, { sec: 290 }); eq(rpc(PUB, 'reel_publish', { p: pm.p }).seconds, 290, 'بنفسجي: 290 ثانية مقبولة');
expectErr(() => rpc(PUB, 'reel_publish', { p: mkVideo(PUB, { sec: 400 }).p }), 'VIDEO_TOO_LONG', 'بنفسجي: 400 ثانية مرفوضة');
setTrust('green');
eq(rpc(PUB, 'reel_publish', { p: mkVideo(PUB, { sec: 890, bytes: 44000000 }).p }).seconds, 890, 'أخضر: 890 ثانية مقبولة');
expectErr(() => rpc(PUB, 'reel_publish', { p: mkVideo(PUB, { sec: 1000 }).p }), 'VIDEO_TOO_LONG', 'أخضر: 1000 ثانية مرفوضة');
setTrust(null);
// حد الفيديوهات اليومي (3)
admin(`delete from public.rate_events where true`);
{
  const W = mkUser('vid_w'); const outs = [];
  for (let i = 0; i < 3; i++) outs.push(rpc(W, 'reel_publish', { p: mkVideo(W, { tag: 'يومي ' + i }).p }).id);
  expectErr(() => rpc(W, 'reel_publish', { p: mkVideo(W, { tag: 'رابع' }).p }), 'DAILY_LIMIT', 'الحد اليومي للفيديو (3)');
  eq(lim(W).videos_today, 3, 'reel_limits.videos_today');
  const wp = mk(W, 4, 'w1'); eq(rpc(W, 'reel_publish', { p: { id: wp.id, title: 'صور بعد الحد', pages: wp.pages } }).kind, 'pages', 'الحد اليومي للفيديو لا يمنع المانجا السريعة');
}
// القوائم حسب النوع
const kv = rpc(null, 'reel_list', { p_kind: 'video' }), kp = rpc(null, 'reel_list', { p_kind: 'pages' }), ka = rpc(null, 'reel_list', {});
ok(kv.items.length > 0 && kv.items.every(x => x.kind === 'video' && x.seconds > 0 && x.pages === 0 || x.kind === 'video'), 'قائمة الفيديو: كلها فيديو');
ok(kp.items.length > 0 && kp.items.every(x => x.kind === 'pages'), 'قائمة المانجا السريعة: كلها صفحات');
eq(ka.total, kv.total + kp.total, 'بلا فلتر = الاثنان معاً');
// سياسة التخزين للفيديو
const vIns = (uid, name) => sqlAs(uid, `insert into storage.objects(bucket_id,name,owner_id) values ('reelvideos','${name}','${uid}')`);
{
  const Z = mkUser('vid_z');
  vIns(Z, `${Z}/${uuid()}-video.mp4`); H.ok(true, 'رفع فيديو لمجلدي مسموح');
  expectErr(() => vIns(Z, `${RA}/${uuid()}-video.mp4`), 'row-level security', 'رفع لمجلد غيري ممنوع');
  expectErr(() => vIns(null, `${Z}/${uuid()}-video.mp4`), null, 'الزائر لا يرفع فيديو');
  for (let i = 0; i < 3; i++) vIns(Z, `${Z}/${uuid()}-video.mp4`);
  expectErr(() => vIns(Z, `${Z}/${uuid()}-video.mp4`), 'row-level security', 'سقف 4 فيديوهات يتيمة');
  ok(+sqlAs(null, `select count(*) from storage.objects where bucket_id='reelvideos'`) > 0, 'الزائر يقرأ ملفات الفيديو (دلو عام)');
  // حذف: الملف المرتبط بريل منشور لا يُحذف مباشرة
  const mine = sqlAs(VU, `with d as (delete from storage.objects where bucket_id='reelvideos' and name='${v1.vp}' returning 1) select count(*) from d`);
  eq(+mine, 0, 'لا يُحذف ملف فيديو مرتبط بريل منشور مباشرة');
}
// حذف الريل يعيد مسار الفيديو
{
  const del = rpc(VU, 'reel_delete', { p_id: v1.id });
  eq(del.video, v1.vp, 'reel_delete يرجع مسار الفيديو للتنظيف');
  eq(+sqlAs(VU, `with d as (delete from storage.objects where bucket_id='reelvideos' and name='${v1.vp}' returning 1) select count(*) from d`), 1, 'بعد الحذف يستطيع صاحبه تنظيف الملف');
}
// المالك: ريلاته لا تُخفى
{
  const orl = mk(OWNER, 4, 'ow'); rpc(OWNER, 'reel_publish', { p: { id: orl.id, title: 'ريل المالك', pages: orl.pages } });
  expectErr(() => rpc(REV, 'reel_hide', { p_id: orl.id, p_reason: 'سبب طويل كفاية' }), 'FORBIDDEN', 'المراجع لا يخفي ريل المالك');
}

// ===================================================================
section('25. التعليقات على الريلز والفيديوهات (4.2)');
admin(`delete from public.rate_events where true`);
const RV = mkUser('cm_a'), RW = mkUser('cm_b');
const MCOUNT0 = +admin(`select count(*) from public.comments where manga_id is not null`);
const rc = mk(RV, 4, 'cm'); rpc(RV, 'reel_publish', { p: { id: rc.id, title: 'ريل للتعليقات', pages: rc.pages } });
const vc = mkVideo(RV, { tag: 'للتعليقات' }); rpc(RV, 'reel_publish', { p: vc.p });
eq(rpc(null, 'reel_comments', { p_reel: rc.id }), { items: [], total: 0, page: 1, per: 20 }, 'لا تعليقات في البداية (قراءة الزائر)');
expectErr(() => rpc(null, 'reel_comment_add', { p_reel: rc.id, p_body: 'زائر' }), 'permission denied', 'الزائر لا يعلّق');
const c1 = rpc(RW, 'reel_comment_add', { p_reel: rc.id, p_body: 'ريل جميل!' });
eq([c1.reel_id, c1.manga_id ?? null, c1.mine, c1.depth], [rc.id, null, true, 0], 'تعليق على ريل (reel_id بلا manga_id)');
expectErr(() => rpc(RW, 'reel_comment_add', { p_reel: rc.id, p_body: 'ريل جميل!' }), 'DUPLICATE', 'تعليق مكرر مرفوض');
expectErr(() => rpc(RW, 'reel_comment_add', { p_reel: rc.id, p_body: '   ' }), 'BAD_COMMENT', 'تعليق فارغ مرفوض');
expectErr(() => rpc(RW, 'reel_comment_add', { p_reel: uuid(), p_body: 'لا ريل' }), 'NOT_FOUND', 'ريل غير موجود');
const c2 = rpc(RV, 'reel_comment_add', { p_reel: rc.id, p_body: 'شكراً لك', p_parent: c1.id });
eq(c2.depth, 1, 'رد على تعليق بعمق 1');
expectErr(() => rpc(RV, 'reel_comment_add', { p_reel: vc.id, p_body: 'رد في ريل آخر', p_parent: c1.id }), 'BAD_PARENT', 'لا رد على تعليق من ريل آخر');
const cl2 = rpc(null, 'reel_comments', { p_reel: rc.id });
eq([cl2.total, cl2.items.length], [1, 2], 'الزائر يقرأ التعليق والرد');
ok(rpc(RW, 'notif_list', {}).items.some(n => n.type === 'comment_reply' && n.link === '#/reel/' + rc.id), 'تنبيه بالرد برابط الريل');
ok(rpc(RV, 'notif_list', {}).items.some(n => n.title.includes('تعليق جديد على ريلك')), 'صاحب الريل يُنبَّه بالتعليق');
const cv1 = rpc(RW, 'reel_comment_add', { p_reel: vc.id, p_body: 'فيديو ممتاز' });
eq(rpc(null, 'reel_comments', { p_reel: vc.id }).total, 1, 'تعليق على فيديو');
eq(rpc(null, 'reel_get', { p_id: rc.id }).comments, 2, 'reel_get: عدد التعليقات');
eq(rpc(null, 'reel_list', { p_author: RV }).items.map(x => x.comments).sort(), [1, 2], 'بطاقات القائمة تحمل عدد التعليقات');
// الإعجاب والتعديل والحذف بنفس دوال التعليقات
eq(rpc(RV, 'like_comment', { p_id: c1.id }).likes, 1, 'إعجاب بتعليق على ريل');
const ed = rpc(RW, 'edit_comment', { p_id: c1.id, p_body: 'ريل جميل جداً!' }); eq(ed.body, 'ريل جميل جداً!', 'تعديل تعليقي على ريل');
expectErr(() => rpc(RV, 'edit_comment', { p_id: c1.id, p_body: 'تعديل غيري' }), 'FORBIDDEN', 'لا أعدل تعليق غيري');
// الإخفاء
const hid = rpc(REV, 'comment_hide', { p_id: cv1.id, p_reason: 'تعليق مسيء للاختبار' });
{ const hv = rpc(null, 'reel_comments', { p_reel: vc.id }).items[0], hs = rpc(REV, 'reel_comments', { p_reel: vc.id }).items[0];
  ok(hv.hidden === true && hv.body === null, 'التعليق المخفي يظهر للزائر بلا نص');
  ok(hs.hidden === true && hs.body === 'فيديو ممتاز', 'المراجع يرى نصه'); }
const mq = rpc(REV, 'comment_mod_list', { p_filter: 'hidden' }); ok(mq.items.some(x => x.id === cv1.id && /ريل/.test(x.manga_title || '')), 'قائمة الإشراف تعرض «ريل: …»');
rpc(REV, 'comment_unhide', { p_id: cv1.id });
// الحذف
rpc(RW, 'delete_comment', { p_id: cv1.id }); eq(rpc(null, 'reel_get', { p_id: vc.id }).comments, 0, 'حذف تعليق ينقص العداد');
// ريل مخفي: لا تعليق ولا قراءة للعامة
rpc(REV, 'reel_hide', { p_id: rc.id, p_reason: 'مخفي لتجربة التعليقات' });
expectErr(() => rpc(RW, 'reel_comment_add', { p_reel: rc.id, p_body: 'على مخفي' }), 'NOT_FOUND', 'لا تعليق على ريل مخفي');
eq(rpc(null, 'reel_comments', { p_reel: rc.id }).items.length, 0, 'ولا قراءة للعامة');
rpc(REV, 'reel_unhide', { p_id: rc.id });
// حذف الريل يحذف تعليقاته
rpc(RV, 'reel_delete', { p_id: rc.id }); eq(+admin(`select count(*) from public.comments where reel_id='${rc.id}'`), 0, 'حذف الريل يحذف تعليقاته');
eq(+admin(`select count(*) from public.comments where manga_id is not null`), MCOUNT0, 'تعليقات المانجا لم تتأثر');
// تعليقات المالك محمية من الإخفاء
{
  const rv2 = mk(RV, 4, 'cm2'); rpc(RV, 'reel_publish', { p: { id: rv2.id, title: 'ريل آخر', pages: rv2.pages } });
  const oc = rpc(OWNER, 'reel_comment_add', { p_reel: rv2.id, p_body: 'تعليق المالك' });
  expectErr(() => rpc(REV, 'comment_hide', { p_id: oc.id, p_reason: 'سبب طويل كفاية' }), 'FORBIDDEN', 'المراجع لا يخفي تعليق المالك');
  rpc(OWNER, 'comment_hide', { p_id: oc.id, p_reason: 'المالك يخفي تعليقه' }); H.ok(true, 'المالك يستطيع');
}

// ===================================================================
section('26. المراسلة 4.2 وحساب الدعم (المالك)');
admin(`delete from public.rate_events where true`);
const MA = mkUser('dm_a'), MB = mkUser('dm_b'), MC = mkUser('dm_c');
// المالك لا يُحظر ولا يُبلَّغ عنه
expectErr(() => rpc(MA, 'user_block', { p_user: OWNER, p_block: true }), 'OWNER_NO_BLOCK', 'لا يمكن حظر المالك');
for (const [t, id] of [['publisher', OWNER], ['message', null], ['comment', null], ['reel', null]]) { /* تُغطّى بالأسفل */ }
expectErr(() => rpc(MA, 'submit_report', { p_type: 'publisher', p_target: OWNER, p_reason: 'violation' }), 'OWNER_PROTECTED', 'لا بلاغ عن حساب المالك');
// الدعم: صف مثبّت لكل عضو
let dl = rpc(MA, 'dm_list', {});
eq([dl.support.user.id, dl.support.thread, dl.is_owner], [OWNER, null, false], 'العضو يرى الدعم مثبّتاً (بلا محادثة بعد)');
eq(rpc(OWNER, 'dm_list', {}).support ?? null, null, 'المالك لا يرى صف الدعم');
eq(rpc(OWNER, 'dm_list', {}).is_owner, true, 'is_owner للمالك');
// الدعم يقبل الرسائل حتى لو أغلق خصوصيته وحتى لو كان العضو الآخر حاظراً
admin(`update public.profiles set privacy = jsonb_set(coalesce(privacy,'{}'::jsonb), '{dm}', 'false') where id='${OWNER}'`);
const ts = rpc(MA, 'dm_start', { p_user: OWNER }); ok(ts.id, 'العضو يفتح محادثة مع المالك رغم إغلاق خصوصيته');
const sm = rpc(MA, 'dm_send', { p_thread: ts.id, p_body: 'عندي مشكلة في الموقع' }); eq([sm.mine, sm.body], [true, 'عندي مشكلة في الموقع'], 'رسالة للدعم');
admin(`update public.profiles set privacy = jsonb_set(coalesce(privacy,'{}'::jsonb), '{dm}', 'true') where id='${OWNER}'`);
eq(rpc(MA, 'dm_list', {}).support.thread, ts.id, 'بعد المحادثة يشير صف الدعم إليها');
const ol = rpc(OWNER, 'dm_list', {}); ok(ol.items.some(t => t.id === ts.id && t.unread === 1), 'المالك يرى المحادثة غير مقروءة');
eq(rpc(OWNER, 'dm_list', { p_filter: 'unread' }).items.length, 1, 'فلتر غير المقروءة');
eq(rpc(MA, 'dm_list', { p_filter: 'unread' }).items.length, 0, 'ولا غير مقروء عند العضو');
// رد المالك: علامة القراءة
const rr1 = rpc(OWNER, 'dm_send', { p_thread: ts.id, p_body: 'أهلاً، نعمل على حلها', p_reply: sm.id });
eq([rr1.reply.id, rr1.reply.body, rr1.reply.mine], [sm.id, 'عندي مشكلة في الموقع', false], 'الرد على رسالة يحمل الاقتباس');
let msgsA = rpc(MA, 'dm_messages', { p_thread: ts.id });
eq(msgsA.messages.find(x => x.id === sm.id).seen, true, 'رسالتي مقروءة بعد فتح المالك للمحادثة');
eq(msgsA.thread.other.id, OWNER, 'الطرف الآخر هو المالك'); eq(msgsA.thread.can_send, true, 'can_send');
expectErr(() => rpc(MA, 'dm_send', { p_thread: ts.id, p_body: 'ردّ على رسالة وهمية', p_reply: uuid() }), 'BAD_REPLY', 'الرد على رسالة غير موجودة');
// تعديل الرسالة
const ed1 = rpc(MA, 'dm_edit_message', { p_id: sm.id, p_body: 'عندي مشكلة في الموقع (تحديث)' });
eq([ed1.body, ed1.edited], ['عندي مشكلة في الموقع (تحديث)', true], 'تعديل رسالتي');
expectErr(() => rpc(OWNER, 'dm_edit_message', { p_id: sm.id, p_body: 'تعديل غيري' }), 'FORBIDDEN', 'لا أعدّل رسالة غيري');
expectErr(() => rpc(MA, 'dm_edit_message', { p_id: sm.id, p_body: '' }), 'BAD_BODY', 'نص فارغ مرفوض');
admin(`update public.dm_messages set created_at = now() - interval '16 minutes' where id='${sm.id}'`);
expectErr(() => rpc(MA, 'dm_edit_message', { p_id: sm.id, p_body: 'متأخر' }), 'EDIT_EXPIRED', 'التعديل بعد 15 دقيقة مرفوض');
expectErr(() => rpc(MA, 'dm_delete_message', { p_id: rr1.id }), 'FORBIDDEN', 'لا أحذف رسالة غيري');
// البحث عن أعضاء
const sr = rpc(MA, 'dm_search', { p_q: 'dm_' });
ok(sr.items.length >= 2 && sr.items.every(u => u.id !== MA), 'البحث يجد الأعضاء ولا يُرجع نفسي');
eq(rpc(MA, 'dm_search', { p_q: 'd' }), { items: [], total: 0, need_more: true, owner: false }, 'العضو العادي: حرفان على الأقل');
ok(rpc(MA, 'dm_search', { p_q: 'المالك' }).items.some(u => u.id === OWNER && u.dm_open === true), 'العضو يجد المالك ومفتوح للمراسلة');
const osr = rpc(OWNER, 'dm_search', { p_q: '' });
ok(osr.owner === true && osr.total >= 5, 'المالك يعرض كل الأعضاء ببحث فارغ');
// المالك يراسل أي عضو حتى لو أغلق خصوصيته
admin(`update public.profiles set privacy = jsonb_set(coalesce(privacy,'{}'::jsonb), '{dm}', 'false') where id='${MB}'`);
expectErr(() => rpc(MC, 'dm_start', { p_user: MB }), null, 'عضو عادي لا يراسل من أغلق رسائله');
ok(rpc(OWNER, 'dm_search', { p_q: '' }).items.find(u => u.id === MB).dm_open === true, 'بحث المالك: «مفتوح للمراسلة» حتى لمن أغلق الرسائل');
const ob = rpc(OWNER, 'dm_start', { p_user: MB }); ok(ob.id, 'المالك يراسل من أغلق رسائله');
ok(rpc(OWNER, 'dm_send', { p_thread: ob.id, p_body: 'مرحباً من المالك' }).mine, 'والرسالة تُرسل');
ok(rpc(MB, 'dm_messages', { p_thread: ob.id }).messages.length === 1, 'ويقرؤها العضو');
// المالك لا يتأثر بالحظر
admin(`update public.profiles set privacy = jsonb_set(coalesce(privacy,'{}'::jsonb), '{dm}', 'true') where id='${MB}'`);
admin(`insert into public.user_blocks(blocker_id, blocked_id) values ('${MA}', '${OWNER}') on conflict do nothing`);
ok(rpc(OWNER, 'dm_send', { p_thread: ts.id, p_body: 'ما زلت أستطيع المراسلة' }).mine, 'حتى لو وُجد سجل حظر قديم، المالك يراسل');
ok(rpc(MA, 'dm_send', { p_thread: ts.id, p_body: 'وأنا أيضاً أستطيع مراسلة الدعم' }).mine, 'والعضو يراسل الدعم');
admin(`delete from public.user_blocks where blocked_id='${OWNER}'`);
// حظر عضو لعضو يبقى كما هو
rpc(MA, 'user_block', { p_user: MC, p_block: true });
expectErr(() => rpc(MC, 'dm_start', { p_user: MA }), null, 'محظور لا يراسل');
rpc(MA, 'user_block', { p_user: MC, p_block: false });
// بلاغات: المالك محمي بكل الأنواع
{
  const t2 = rpc(MB, 'dm_start', { p_user: OWNER }); const om = rpc(OWNER, 'dm_send', { p_thread: t2.id, p_body: 'رسالة من المالك' });
  expectErr(() => rpc(MB, 'submit_report', { p_type: 'message', p_target: om.id, p_reason: 'violation' }), 'OWNER_PROTECTED', 'لا بلاغ عن رسالة المالك');
  const orl2 = mk(OWNER, 4, 'orp'); rpc(OWNER, 'reel_publish', { p: { id: orl2.id, title: 'ريل المالك للبلاغ', pages: orl2.pages } });
  expectErr(() => rpc(MB, 'submit_report', { p_type: 'reel', p_target: orl2.id, p_reason: 'violation' }), 'OWNER_PROTECTED', 'لا بلاغ عن ريل المالك');
  const occ = rpc(OWNER, 'reel_comment_add', { p_reel: orl2.id, p_body: 'تعليق للمالك' });
  expectErr(() => rpc(MB, 'submit_report', { p_type: 'comment', p_target: occ.id, p_reason: 'violation' }), 'OWNER_PROTECTED', 'لا بلاغ عن تعليق المالك');
}
// الأخطاء الخاصة بالمراسلة القديمة ما زالت تعمل (توافق)
eq(rpc(MA, 'dm_messages', { p_thread: ts.id, p_limit: 1 }).messages.length, 1, 'p_limit');

// ===================================================================
section('27. إضافة مانجا بالروابط (owner_import_manga)');
const IMGS = n => Array.from({ length: n }, (_, i) => `https://cdn.example.org/ep/${String(i + 1).padStart(2, '0')}.jpg`);
const baseImp = (over = {}) => ({ title: 'قصة مستوردة', description: 'وصف طويل بما يكفي للاختبار', author: 'مؤلف', artist: 'رسام', genres: ['أكشن'], work_status: 'ongoing', language: 'ar', cover_url: 'https://cdn.example.org/cover.jpg', source: 'Test — CC BY 4.0', credit: 'owner', chapters: [{ number: 1, title: 'الفصل 1', pages: IMGS(3) }, { number: 2, title: '', pages: IMGS(2) }], ...over });
const gname = rpc(null, 'site_info').genres[0];
const bi = (over = {}) => baseImp({ genres: [gname], ...over });
const nM0 = +admin('select count(*) from public.mangas'), nA0 = +admin("select count(*) from public.audit_log where action = 'manga.import'");
for (const [u, nm] of [[null, 'زائر'], [USR, 'عضو'], [PUB, 'ناشر'], [REV, 'مراجع']]) expectErr(() => rpc(u, 'owner_import_manga', { p: bi() }), u ? 'FORBIDDEN' : 'permission denied', `${nm} لا يستورد`);
const imp1 = rpc(OWNER, 'owner_import_manga', { p: bi() });
eq([imp1.ok, imp1.created, imp1.chapters_added, imp1.pages_added, imp1.skipped], [true, true, 2, 5, []], 'استيراد مانجا جديدة بفصلين و5 صفحات');
const IM = imp1.manga_id;
const mrow = JSON.parse(admin(`select row_to_json(m)::text from public.mangas m where id='${IM}'`));
eq([mrow.status, mrow.publisher_id, mrow.team_name || '', mrow.cover_path], ['approved', OWNER, '', 'https://cdn.example.org/cover.jpg'], 'منشورة فوراً باسم المالك والغلاف رابط');
eq(mrow.extra.source, 'Test — CC BY 4.0', 'المصدر محفوظ في extra.source');
eq(+admin(`select count(*) from public.chapters where manga_id='${IM}' and status='published'`), 2, 'الفصلان منشوران');
eq(admin(`select count(*) from public.chapter_pages cp join public.chapters c on c.id=cp.chapter_id where c.manga_id='${IM}' and cp.path like 'ext/%' and cp.url like 'https://%'`), '5', 'مسارات ext/ مع الرابط');
const gm = rpc(null, 'get_manga', { p_id: IM }); ok(gm && gm.manga.title === 'قصة مستوردة', 'الزائر يفتح المانجا');
eq(gm.manga.extra.source, 'Test — CC BY 4.0', 'get_manga يرجع المصدر'); eq(gm.manga.cover, 'https://cdn.example.org/cover.jpg', 'الغلاف رابط خارجي');
eq(gm.chapters.length, 2, 'الفصول ظاهرة للزائر'); eq(gm.publisher.id, OWNER, 'الناشر المالك');
const chId = gm.chapters.find(c => +c.number === 1).id;
const gc = rpc(null, 'get_chapter', { p_id: chId });
eq(gc.pages.map(p => p.url), IMGS(3), 'get_chapter يرجع روابط الصفحات للزائر');
ok(+admin(`select count(*) from public.audit_log where action = 'manga.import'`) === nA0 + 1, 'العملية مسجلة في سجل الإدارة');
// الإضافة لمانجا موجودة
const imp2 = rpc(OWNER, 'owner_import_manga', { p: { manga_id: IM, chapters: [{ number: 2, pages: IMGS(2) }, { number: 3, title: 'ثلاثة', pages: IMGS(4) }] } });
eq([imp2.created, imp2.chapters_added, imp2.pages_added, imp2.skipped.length], [false, 1, 4, 1], 'إضافة فصل جديد وتجاوز الموجود');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: { manga_id: IM, chapters: [{ number: 1, pages: IMGS(2) }] } }), 'NOTHING_ADDED', 'كلها موجودة = لا شيء');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: { manga_id: uuid(), chapters: [{ number: 1, pages: IMGS(2) }] } }), 'NOT_FOUND', 'مانجا غير موجودة');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: { manga_id: 'xx', chapters: [{ number: 1, pages: IMGS(2) }] } }), 'BAD_ID', 'معرّف سيئ');
// النسب: فريق المالك ومخصص
const imp3 = rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'قصة الفريق', credit: 'team' }) });
eq(JSON.parse(admin(`select team_name from public.mangas where id='${imp3.manga_id}'`) === '' ? '""' : JSON.stringify(admin(`select team_name from public.mangas where id='${imp3.manga_id}'`))), 'فريق المالك', 'credit=team يستعمل اسم فريق المالك');
const imp4 = rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'قصة مخصصة', credit: 'custom', team: 'فريق آخر' }) });
eq(admin(`select team_name from public.mangas where id='${imp4.manga_id}'`), 'فريق آخر', 'credit=custom باسم مخصص');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'بلا فريق', credit: 'custom', team: '' }) }), 'BAD_TEAM', 'اسم الفريق مطلوب');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'نسبة غلط', credit: 'zzz' }) }), 'BAD_CREDIT', 'جهة نشر غير صالحة');
// التحقق من المدخلات (ذرّي: لا شيء يُنشأ)
const nM1 = +admin('select count(*) from public.mangas');
const badUrls = ['http://cdn.example.org/a.jpg', 'https://localhost/a.jpg', 'https://127.0.0.1/a.jpg', 'https://10.0.0.5/a.jpg', 'https://cdn.example.org/a b.jpg', 'javascript:alert(1)', 'https://nodot/a.jpg', 'ftp://x.org/a.jpg', 'https://' + 'a'.repeat(700) + '.org/x.jpg'];
for (const u of badUrls) expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'رابط سيء', chapters: [{ number: 1, pages: [u] }] }) }), 'BAD_URL', 'رابط مرفوض: ' + u.slice(0, 30));
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'غلاف سيء', cover_url: 'http://x.org/c.jpg' }) }), 'BAD_URL', 'غلاف http مرفوض');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'فصل ثان سيء', chapters: [{ number: 1, pages: IMGS(2) }, { number: 2, pages: ['http://bad.org/x.jpg'] }] }) }), 'BAD_URL', 'خطأ في الفصل الثاني');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'مكرر', chapters: [{ number: 1, pages: IMGS(1) }, { number: 1, pages: IMGS(1) }] }) }), 'DUP_NUMBER', 'رقم فصل مكرر');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'بلا فصول', chapters: [] }) }), 'NO_CHAPTERS', 'بلا فصول');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'فصل فارغ', chapters: [{ number: 1, pages: [] }] }) }), 'BAD_PAGES', 'فصل بلا صفحات');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'رقم سيء', chapters: [{ number: -1, pages: IMGS(1) }] }) }), 'BAD_NUMBER', 'رقم فصل سالب');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'تصنيف سيء', genres: ['لا_يوجد'] }) }), 'BAD_GENRE', 'تصنيف مجهول');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'x' }) }), 'BAD_TITLE', 'عنوان قصير');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'وصف قصير', description: 'قصير' }) }), 'BAD_DESC', 'وصف قصير');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: bi({ title: 'كثير', chapters: Array.from({ length: 301 }, (_, i) => ({ number: i + 1, pages: IMGS(1) })) }) }), 'TOO_MANY', '301 فصل مرفوض');
eq(+admin('select count(*) from public.mangas'), nM1, 'كل المحاولات الفاشلة لم تنشئ شيئاً (ذرّية)');
// ظهور المانجا المستوردة في القوائم العامة
ok(rpc(null, 'search_manga', { p_q: 'قصة مستوردة' }).items.some(x => x.id === IM && x.cover === 'https://cdn.example.org/cover.jpg'), 'تظهر في قائمة المانجا للزائر بغلافها');
ok(+admin('select count(*) from public.mangas') === nM0 + 3, 'عدد المانجا زاد 3 فقط');

// ===================================================================
section('28. صلاحيات الدوال بعد 4.2');
eq(+admin("select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('anon', p.oid, 'execute')"), 22, 'دوال anon: 22 (أضيفت reel_comments ثم pro_info ثم _pre_request لقفل المالك)');
ok(admin("select has_function_privilege('anon', 'public.reel_comments(uuid,int,text)', 'execute')") === 't', 'الزائر يقرأ تعليقات الريل');
for (const f of ['reel_comment_add(uuid,text,uuid)', 'dm_edit_message(uuid,text)', 'dm_search(text,int)', 'owner_import_manga(jsonb)', 'reel_limits()'])
  ok(admin(`select has_function_privilege('anon', 'public.${f}', 'execute')`) === 'f' && admin(`select has_function_privilege('authenticated', 'public.${f}', 'execute')`) === 't', `${f}: للمسجلين فقط`);
eq(admin("select count(*) from information_schema.table_privileges where table_schema='public' and grantee in ('anon','authenticated') and table_name in ('comments','reels','reel_pages','dm_messages')"), '0', 'لا صلاحيات مباشرة على جداول 4.2');
}

{ // 4.3: الطبقات والفئات العمرية — نطاق مستقل
// ===================================================================
section('29. الفئات العمرية والعلامة المائية وتغطية الشتائم (4.3)');
admin(`delete from public.rate_events where true`);
const mkU = nm => signup(`${nm}@x.com`, { invite_code: rpc(OWNER, 'invite_create', { p_role: 'user' }).code, name: nm, username: nm });
const setBand = (u, b) => rpc(OWNER, 'admin_set_age', { p_user: u, p_band: b });
const IMG3 = t => [1, 2, 3].map(i => `https://cdn.example.org/${t}/${i}.jpg`);
const mkM = (title, age) => rpc(OWNER, 'owner_import_manga', { p: { title, description: 'وصف طويل بما يكفي للاختبار هنا', author: 'مؤلف', genres: ['أكشن'], language: 'ar', credit: 'owner', age_rating: age, chapters: [{ number: 1, title: 'الأول', pages: IMG3('t' + age + title.length) }] } }).manga_id;
const chOf = mid => admin(`select id from public.chapters where manga_id='${mid}' order by number limit 1`);
const titles = (u, q) => rpc(u, 'search_manga', { p_q: q }).items.map(x => x.title).sort();

// --- العلامة المائية: إعدادات وتحقق ---
const wm0 = rpc(null, 'site_info').wm;
eq([wm0.on, wm0.scope, wm0.pos, wm0.size, wm0.text, wm0.image], [true, 'all', 'br', 20, '', ''], 'الافتراضي: علامة مفعلة أسفل اليمين بلا نص');
for (const [k, v] of [['wm_pos', 'zz'], ['wm_opacity', 2], ['wm_opacity', 0.01], ['wm_size', 1], ['wm_size', 61], ['wm_scope', 'x'], ['wm_image', 'http://a.org/l.png'], ['wm_image', 'javascript:1'], ['wm_text', 'x'.repeat(41)], ['wm_on', 'yes'],
  ['age_unverified_level', 2], ['age_gate_on', 1], ['profanity_words', 'كلمة'], ['profanity_words', ['a']], ['profanity_words', [5]]])
  expectErr(() => rpc(OWNER, 'settings_set', { p_key: k, p_value: v }), 'BAD_VALUE', `إعداد ${k}=${JSON.stringify(v).slice(0, 20)} مرفوض`);
for (const who of [USR, PUB, REV]) expectErr(() => rpc(who, 'settings_set', { p_key: 'wm_text', p_value: 'x' }), 'FORBIDDEN', 'غير المالك لا يغيّر العلامة');
rpc(OWNER, 'settings_set', { p_key: 'wm_text', p_value: 'علامتي' });
rpc(OWNER, 'settings_set', { p_key: 'wm_image', p_value: 'https://cdn.example.org/logo.png' });
rpc(OWNER, 'settings_set', { p_key: 'wm_pos', p_value: 'tile' });
rpc(OWNER, 'settings_set', { p_key: 'wm_opacity', p_value: 0.5 });
const wm1 = rpc(null, 'site_info').wm;
eq([wm1.text, wm1.image, wm1.pos, wm1.opacity], ['علامتي', 'https://cdn.example.org/logo.png', 'tile', 0.5], 'تغيير الإعدادات يصل للزائر من مكان واحد');
for (const [k, v] of [['wm_text', ''], ['wm_image', ''], ['wm_pos', 'br'], ['wm_opacity', 0.35]]) rpc(OWNER, 'settings_set', { p_key: k, p_value: v });

// --- الفئات العمرية ---
const MC0 = mkM('زيتون نظيفة اختبار', 0), MT1 = mkM('زيتون مراهق اختبار', 1), MA2 = mkM('زيتون كبار اختبار', 2);
eq(+admin(`select age_rating from public.mangas where id='${MA2}'`), 2, 'age_rating يُحفظ عند الاستيراد');
expectErr(() => rpc(OWNER, 'owner_import_manga', { p: { title: 'زيتون غلط اختبار', description: 'وصف طويل بما يكفي للاختبار هنا', genres: ['أكشن'], age_rating: 3, chapters: [{ number: 1, pages: IMG3('z') }] } }), 'BAD_RATING', 'فئة 3 مرفوضة في الاستيراد');
const U1 = mkU('age_u1'), U2 = mkU('age_u2');
eq(rpc(U1, 'my_profile', {}).age_band, 'unknown', 'الحساب الجديد: غير موثّق');
eq(rpc(U1, 'my_profile', {}).age_level, 0, 'غير الموثّق مستواه 0');
eq(titles(null, 'زيتون'), ['زيتون نظيفة اختبار'], 'الزائر: النظيف فقط في البحث');
eq(titles(U1, 'زيتون'), ['زيتون نظيفة اختبار'], 'عضو غير موثّق: النظيف فقط');
ok(!JSON.stringify(rpc(null, 'home_data', {})).includes('زيتون مراهق') && !JSON.stringify(rpc(null, 'home_data', {})).includes('زيتون كبار'), 'الرئيسية للزائر بلا محتوى مقيّد');
ok(JSON.stringify(rpc(null, 'home_data', {})).includes('زيتون نظيفة'), 'والنظيف يظهر');
eq(rpc(null, 'get_manga', { p_id: MT1 }), { locked: true, need: 1 }, 'مانجا 16+ للزائر: مقفلة بلا عنوان');
eq(rpc(U1, 'get_manga', { p_id: MA2 }), { locked: true, need: 2 }, 'مانجا 18+ للمستخدم: مقفلة');
eq(rpc(null, 'get_chapter', { p_id: chOf(MT1) }), { locked: true, need: 1 }, 'فصل 16+ مقفل أيضاً');
ok(rpc(null, 'get_manga', { p_id: MC0 }).manga.title === 'زيتون نظيفة اختبار', 'النظيفة تُقرأ');
eq(rpc(null, 'list_comments', { p_manga: MA2 }).items, [], 'تعليقات مانجا مقفلة لا تظهر');
expectErr(() => rpc(U1, 'rate_manga', { p_manga: MT1, p_stars: 5 }), 'NOT_FOUND', 'لا تقييم لمانجا مقفلة');
// الأعمار
expectErr(() => rpc(U1, 'admin_set_age', { p_user: U2, p_band: 'adult' }), 'FORBIDDEN', 'العضو لا يغيّر الفئات');
expectErr(() => rpc(REV, 'admin_set_age', { p_user: U2, p_band: 'adult' }), 'FORBIDDEN', 'المراجع لا يغيّر فئة الحسابات');
expectErr(() => rpc(OWNER, 'admin_set_age', { p_user: U1, p_band: 'old' }), 'BAD_BAND', 'فئة حساب غير صالحة');
expectErr(() => rpc(OWNER, 'admin_set_age', { p_user: uuid(), p_band: 'teen' }), 'NOT_FOUND', 'حساب غير موجود');
setBand(U1, 'under16');
eq(titles(U1, 'زيتون'), ['زيتون نظيفة اختبار'], 'تحت 16: نظيف فقط');
setBand(U1, 'teen');
eq([rpc(U1, 'my_profile', {}).age_band, rpc(U1, 'my_profile', {}).age_level, rpc(U1, 'my_profile', {}).age_method], ['teen', 1, 'owner'], '16-17: مستوى 1 والطريقة owner');
eq(titles(U1, 'زيتون'), ['زيتون مراهق اختبار', 'زيتون نظيفة اختبار'], '16-17: النظيف والمراهق');
ok(rpc(U1, 'get_manga', { p_id: MT1 }).manga.title === 'زيتون مراهق اختبار', '16-17 تقرأ مانجا 16+');
eq(rpc(U1, 'get_manga', { p_id: MA2 }), { locked: true, need: 2 }, '16-17 لا تقرأ 18+');
setBand(U1, 'adult');
eq(titles(U1, 'زيتون'), ['زيتون كبار اختبار', 'زيتون مراهق اختبار', 'زيتون نظيفة اختبار'], '18+: كل شيء');
eq(titles(REV, 'زيتون').length, 3, 'المراجع يرى كل شيء');
eq(titles(OWNER, 'زيتون').length, 3, 'المالك يرى كل شيء');
ok(+admin(`select count(*) from public.audit_log where action='user.age'`) >= 3, 'تغيير الفئة يُسجَّل بسجل الإدارة');
// إعدادات البوابة
rpc(OWNER, 'settings_set', { p_key: 'age_unverified_level', p_value: 1 });
eq(titles(null, 'زيتون'), ['زيتون مراهق اختبار', 'زيتون نظيفة اختبار'], 'age_unverified_level=1: الزائر يرى حتى 16+');
eq(titles(U2, 'زيتون').length, 2, 'وغير الموثّق كذلك');
setBand(U2, 'under16');
eq(titles(U2, 'زيتون').length, 1, 'لكن من وُثّق أنه تحت 16 يبقى بالنظيف');
rpc(OWNER, 'settings_set', { p_key: 'age_unverified_level', p_value: 0 });
rpc(OWNER, 'settings_set', { p_key: 'age_gate_on', p_value: false });
eq(titles(null, 'زيتون').length, 3, 'إيقاف البوابة: الكل يرى كل شيء');
rpc(OWNER, 'settings_set', { p_key: 'age_gate_on', p_value: true });
eq(titles(null, 'زيتون').length, 1, 'وإعادتها تعيد الحجب');
// تغيير الفئة من الطاقم
expectErr(() => rpc(PUB, 'manga_set_rating', { p_id: MC0, p_rating: 2 }), 'FORBIDDEN', 'الناشر لا يغيّر فئة مانجا عبر دالة الطاقم');
expectErr(() => rpc(USR, 'manga_set_rating', { p_id: MC0, p_rating: 2 }), 'FORBIDDEN', 'العضو لا يغيّر');
expectErr(() => rpc(REV, 'manga_set_rating', { p_id: MC0, p_rating: 5 }), 'BAD_RATING', 'فئة غير صالحة');
expectErr(() => rpc(REV, 'manga_set_rating', { p_id: uuid(), p_rating: 1 }), 'NOT_FOUND', 'مانجا غير موجودة');
rpc(REV, 'manga_set_rating', { p_id: MC0, p_rating: 1, p_reason: 'مشاهد عنف' });
eq(titles(null, 'زيتون'), [], 'رفع الفئة يخفيها فوراً عن الزائر');
ok(+admin(`select count(*) from public.audit_log where action='manga.rating' and target_id='${MC0}'`) === 1, 'تغيير فئة مانجا مسجَّل');
rpc(OWNER, 'manga_set_rating', { p_id: MC0, p_rating: 0 });
// الصفحات داخل فصل متاح
const CH = chOf(MC0);
admin(`update public.chapter_pages set age_rating=2 where chapter_id='${CH}' and position=2`);
{
  const g = rpc(null, 'get_chapter', { p_id: CH }).pages;
  eq([g.length, !!g[0].url, g[1].locked, g[1].need, g[1].url ?? null, g[1].path, !!g[2].url], [3, true, true, 2, null, 'locked/2', true], 'الزائر: الصفحة 2 محجوبة بلا رابط ولا مسار حقيقي');
  const a = rpc(U1, 'get_chapter', { p_id: CH }).pages;
  ok(a.every(p => p.url && !p.locked), '18+ يرى كل الصفحات');
  setBand(U1, 'teen');
  ok(rpc(U1, 'get_chapter', { p_id: CH }).pages[1].locked === true, '16-17 لا ترى صفحة 18+ داخل الفصل');
  setBand(U1, 'adult');
}
// التخزين: الصفحة الخاصة المحجوبة لا تُقرأ حتى بمعرفة مسارها
{
  const pid = admin(`select publisher_id from public.mangas where id='${MC0}'`);
  const sm = uuid(), sc = uuid();
  admin(`insert into public.mangas(id,publisher_id,title,description,genres,status,chapters_count,age_rating,published_at) values ('${sm}','${pid}','تخزين فئة','وصف',array['أكشن'],'approved',1,0,now())`);
  admin(`insert into public.chapters(id,manga_id,number,title,status,pages_count,published_at) values ('${sc}','${sm}',1,'ف','published',2,now())`);
  for (const [i, a] of [[1, 0], [2, 2]]) { obj('pages', `${sc}/s${i}.webp`, null); admin(`insert into public.chapter_pages(chapter_id,position,path,hash,age_rating) values ('${sc}',${i},'${sc}/s${i}.webp','${sha('st' + i)}',${a})`); }
  const can = (u, n) => sqlAs(u, `select public._st_can_read('pages','${sc}/${n}.webp')`);
  eq([can(null, 's1'), can(null, 's2')], ['t', 'f'], 'التخزين: الزائر يقرأ النظيفة ولا يقرأ المحجوبة');
  eq([can(U1, 's2'), can(OWNER, 's2')], ['t', 't'], 'والبالغ والمالك يقرؤون');
  setBand(U1, 'teen'); eq(can(U1, 's2'), 'f', 'و16-17 لا تقرأ صفحة 18+'); setBand(U1, 'adult');
  admin(`update public.mangas set age_rating=1 where id='${sm}'`);
  eq(can(null, 's1'), 'f', 'مانجا 16+ كلها لا تُقرأ للزائر');
}
// ناشر: يختار الفئة، ولا يخفضها بعد النشر
{
  const mm = rpc(PUB, 'pub_save_manga', { p: { title: 'مانجا الناشر للفئات', description: 'وصف طويل بما يكفي للاختبار هنا', genres: ['أكشن'], age_rating: 1 } });
  eq(mm.age, 1, 'الناشر يحدد الفئة عند الإنشاء');
  expectErr(() => rpc(PUB, 'pub_save_manga', { p: { id: mm.id, age_rating: 3 } }), 'BAD_RATING', 'فئة غير صالحة');
  eq(rpc(PUB, 'pub_save_manga', { p: { id: mm.id, age_rating: 2 } }).age, 2, 'ويرفعها');
  const chp = rpc(PUB, 'pub_save_chapter', { p: { manga_id: mm.id, number: 1 } });
  const pgs = mkPages(chp.id, 3, 'ag');
  rpc(PUB, 'pub_set_pages', { p_chapter: chp.id, p_pages: pgs.map((x, i) => ({ ...x, age: [0, 2, 1][i] })) });
  eq(rpc(PUB, 'pub_get_chapter', { p_id: chp.id }).pages.map(x => x.age), [0, 2, 1], 'فئة كل صفحة تُحفظ وتُعاد');
  rpc(PUB, 'pub_set_pages', { p_chapter: chp.id, p_pages: pgs.map(x => ({ ...x, age: 9 })) });
  eq(rpc(PUB, 'pub_get_chapter', { p_id: chp.id }).pages.map(x => x.age), [0, 0, 0], 'قيمة غير صالحة تصير 0');
  admin(`update public.mangas set status='approved', chapters_count=1 where id='${mm.id}'`);
  expectErr(() => rpc(PUB, 'pub_save_manga', { p: { id: mm.id, age_rating: 0 } }), 'RATING_LOCKED', 'بعد النشر لا يخفّض الناشر الفئة');
  eq(rpc(PUB, 'pub_save_manga', { p: { id: mm.id, age_rating: 2 } }).age, 2, 'لكن يرفعها');
  eq(rpc(PUB, 'get_manga', { p_id: mm.id }).manga.title, 'مانجا الناشر للفئات', 'الناشر يرى عمله 18+ رغم أن مستواه 0');
  eq(rpc(null, 'get_manga', { p_id: mm.id }), { locked: true, need: 2 }, 'والزائر لا');
  eq(rpc(OWNER, 'manga_set_rating', { p_id: mm.id, p_rating: 0 }).rating, 0, 'والمالك يخفّض');
}

// --- تغطية الشتائم ---
const PW = rpc(OWNER, 'settings_get', {}).profanity_words;
const CM = mkU('age_cm');
const swear = 'انت شرموط وكلام عادي fuck والشرموطة منيوك شـــرموط كسول نيكولا';
const cmt = rpc(CM, 'add_comment', { p_manga: MC0, p_body: swear });
const bodyOf = u => rpc(u, 'list_comments', { p_manga: MC0 }).items.find(x => x.id === cmt.id).body;
{
  const g = bodyOf(null);
  ok(g.includes('█') && !g.includes('شرموط') && !g.includes('fuck') && !g.includes('منيوك'), 'الزائر: الشتائم مغطاة بأسود');
  ok(g.includes('كلام عادي') && g.includes('كسول') && g.includes('نيكولا'), 'والكلام العادي وأشباه الكلمات (كسول، نيكولا) تبقى');
  ok(!g.includes('شـــرموط') && !g.includes('والشرموطة'), 'التطويل والسوابق (و، ال) لا تهرّب الشتيمة');
  eq(g.length, swear.length, 'التغطية بنفس طول الكلمة');
  eq(bodyOf(U2), g, 'عضو تحت 16: مغطاة');
  eq(bodyOf(U1), swear, '18+: النص كما هو');
  setBand(U1, 'teen'); eq(bodyOf(U1), swear, '16-17: الشتائم عادية');
  eq(bodyOf(OWNER), swear, 'المالك يرى الأصل');
  eq(bodyOf(REV), swear, 'المراجع يرى الأصل (للمراجعة)');
  eq(admin(`select body from public.comments where id='${cmt.id}'`), swear, 'النص الأصلي محفوظ في القاعدة كما كتبه صاحبه');
  rpc(OWNER, 'settings_set', { p_key: 'profanity_words', p_value: ['عادي'] });
  ok(bodyOf(null).includes('كلام ████') && bodyOf(null).includes('شرموط'), 'القائمة قابلة للتعديل من المالك');
  rpc(OWNER, 'settings_set', { p_key: 'profanity_words', p_value: [] });
  eq(bodyOf(null), swear, 'قائمة فارغة: لا تغطية');
  admin(`delete from public.site_settings where key='profanity_words'`);
  eq(bodyOf(null), swear, 'بلا إعداد: لا تغطية ولا خطأ');
  rpc(OWNER, 'settings_set', { p_key: 'profanity_words', p_value: PW });
  ok(rpc(OWNER, 'settings_get', {}).profanity_words.length > 30, 'القائمة الافتراضية تعود');
}
setBand(U1, 'adult');
// الرسائل
{
  const th = rpc(CM, 'dm_start', { p_user: U1 });
  rpc(CM, 'dm_send', { p_thread: th.id, p_body: 'يا عاهرة شكراً' });
  const rcv = u => rpc(u, 'dm_messages', { p_thread: th.id }).messages.map(m => m.body).join('|');
  eq(rcv(U1), 'يا عاهرة شكراً', 'رسالة لبالغ: النص كما هو');
  setBand(U1, 'under16');
  eq(rcv(U1), 'يا █████ شكراً', 'رسالة لمن هو تحت 16: الشتيمة مغطاة');
  ok(rpc(U1, 'dm_list', {}).items.every(t => !(t.last && t.last.body && t.last.body.includes('عاهرة'))), 'ومعاينة الصندوق مغطاة أيضاً');
  eq(rpc(OWNER, 'dm_messages', { p_thread: rpc(OWNER, 'dm_start', { p_user: CM }).id }).messages.length, 0, 'المالك يفتح محادثاته بلا تأثر');
  setBand(U1, 'adult');
  eq(admin(`select body from public.dm_messages where thread_id='${th.id}'`), 'يا عاهرة شكراً', 'الأصل محفوظ في القاعدة');
}
}

section('30. الرفع السريع (4.4)');
admin(`delete from public.rate_events where true`);
{
  const Q = { title: 'ليمون سريع', genres: ['أكشن'], source: 'عملي', chapters: [{ number: 1 }, { number: 2 }] };
  for (const who of [null, USR, PUB, REV]) expectErr(() => rpc(who, 'owner_quick_start', { p: Q }), null, 'غير المالك لا يستعمل الرفع السريع');
  expectErr(() => rpc(OWNER, 'owner_quick_start', { p: { ...Q, title: 'س' } }), 'BAD_TITLE', 'اسم قصير');
  expectErr(() => rpc(OWNER, 'owner_quick_start', { p: { ...Q, genres: [] } }), 'NO_GENRE', 'بلا تصنيف');
  expectErr(() => rpc(OWNER, 'owner_quick_start', { p: { ...Q, age_rating: 5 } }), 'BAD_RATING', 'فئة غير صالحة');
  expectErr(() => rpc(OWNER, 'owner_quick_start', { p: { ...Q, chapters: [] } }), 'NO_CHAPTERS', 'بلا فصول');
  expectErr(() => rpc(OWNER, 'owner_quick_start', { p: { ...Q, chapters: [{ number: 1 }, { number: 1 }] } }), 'DUP_NUMBER', 'رقم مكرر');
  eq(admin(`select count(*) from public.mangas where title='ليمون سريع'`), '0', 'الأخطاء لا تترك أعمالاً ناقصة');
  const a = rpc(OWNER, 'owner_quick_start', { p: Q });
  eq([a.created, a.status, a.chapters.map(c => c.state), a.has_cover], [true, 'draft', ['new', 'new'], false], 'إنشاء مسودة بفصلين');
  eq(rpc(null, 'search_manga', { p_q: 'ليمون' }).items.length, 0, 'المسودة لا تظهر للقرّاء');
  const b = rpc(OWNER, 'owner_quick_start', { p: Q });
  eq([b.created, b.manga_id, b.chapters.map(c => c.id)], [false, a.manga_id, a.chapters.map(c => c.id)], 'إعادة المحاولة تكمل نفس العمل ونفس الفصول');
  expectErr(() => rpc(OWNER, 'owner_quick_finish', { p_manga: a.manga_id, p_chapters: a.chapters.map(c => c.id) }), 'NOTHING_ADDED', 'لا نشر بلا صفحات');
  const put = (bucket, name) => sqlAs(OWNER, `insert into storage.objects(bucket_id,name,owner) values ('${bucket}','${name}','${OWNER}')`);
  const hex = t => crypto.createHash('sha256').update(t).digest('hex');
  const fill = cid => { const pages = [1, 2].map(i => { const path = `${cid}/p${i}.webp`; put('pages', path); return { path, w: 800, h: 1200, bytes: 100, hash: hex(cid + i) }; }); rpc(OWNER, 'pub_set_pages', { p_chapter: cid, p_pages: pages }); };
  fill(a.chapters[0].id);
  const cover = `${a.manga_id}/c.webp`; put('covers', cover);
  expectErr(() => rpc(OWNER, 'owner_quick_finish', { p_manga: a.manga_id, p_chapters: [a.chapters[0].id], p_cover: a.manga_id + '/no.webp' }), 'BAD_COVER', 'غلاف غير مرفوع');
  for (const who of [USR, PUB, REV]) expectErr(() => rpc(who, 'owner_quick_finish', { p_manga: a.manga_id, p_chapters: [a.chapters[0].id] }), null, 'غير المالك لا ينشر');
  const f = rpc(OWNER, 'owner_quick_finish', { p_manga: a.manga_id, p_chapters: a.chapters.map(c => c.id), p_cover: cover });
  eq(f.published, 1, 'يُنشر المكتمل فقط');
  const g = rpc(null, 'get_manga', { p_id: a.manga_id });
  eq([g.manga.status, g.chapters.length], ['approved', 1], 'العمل منشور بفصل واحد للزائر');
  ok(rpc(null, 'get_chapter', { p_id: a.chapters[0].id }).pages.length === 2, 'الزائر يقرأ الفصل');
  const c2 = rpc(OWNER, 'owner_quick_start', { p: Q });
  eq(c2.chapters.map(c => c.state), ['exists', 'new'], 'المنشور يُتخطّى والناقص يُكمل');
  fill(c2.chapters[1].id);
  eq(rpc(OWNER, 'owner_quick_finish', { p_manga: a.manga_id, p_chapters: [c2.chapters[0].id, c2.chapters[1].id] }).published, 1, 'الفصل المنشور لا يُنشر مرتين');
  eq(rpc(null, 'get_manga', { p_id: a.manga_id }).chapters.length, 2, 'صار فصلان');
  const hi = rpc(OWNER, 'owner_quick_start', { p: { ...Q, age_rating: 2, chapters: [{ number: 3 }] } });
  eq(admin(`select age_rating from public.mangas where id='${a.manga_id}'`), '2', 'الفئة ترتفع عند الإضافة');
  rpc(OWNER, 'owner_quick_start', { p: { ...Q, age_rating: 0, chapters: [{ number: 3 }] } });
  eq(admin(`select age_rating from public.mangas where id='${a.manga_id}'`), '2', 'ولا تنخفض');
  ok(hi.chapters[0].state === 'new' && typeof hi.used_bytes === 'number', 'يرجع المساحة المستعملة');
  ok(Number(admin(`select count(*) from public.audit_log where action='manga.quick'`)) === 2, 'يُسجَّل في سجل الإدارة');
}


section('31. اشتراك Pro (4.7)');
rpc(OWNER, 'settings_set', { p_key: 'open_signup', p_value: true });
const PSUB = signup('prosub@x.com', { name: 'مشترك' }), PFREE = signup('profree@x.com', { name: 'بلا اشتراك' }), PPUB = signup('propub@x.com', { name: 'ناشر برو', username: 'propub' });
rpc(OWNER, 'admin_set_role', { p_user: PPUB, p_role: 'publisher' });
admin(`update public.profiles set username='prosubuser' where id='${PSUB}'`);
const pw = mkWork(PPUB, 'عمل مدفوع', 1, 2, 'pro');
const pch = pw.chs[0].id;
admin(`update public.mangas set status='approved', chapters_count=1, published_at=now(), last_chapter_at=now() where id='${pw.id}'`);
admin(`update public.chapters set status='published', published_at=now() where id='${pch}'`);
const ppath = admin(`select path from public.chapter_pages where chapter_id='${pch}' order by position limit 1`);
const canRead2 = who => { const r = sqlAs(who, `select public._st_can_read('pages', '${ppath}')`); return String(r.out ?? r).trim().split('\n').filter(x => x === 't' || x === 'f').pop(); };
eq(rpc(PFREE, 'get_chapter', { p_id: pch }).pages.length, 2, 'قبل التفعيل: المانجا العادية تُقرأ');
expectErr(() => rpc(PFREE, 'manga_set_pro', { p_manga: pw.id, p_on: true }), 'FORBIDDEN', 'العضو لا يجعل مانجا Pro');
expectErr(() => rpc(PPUB, 'manga_set_pro', { p_manga: pw.id, p_on: true }), 'FORBIDDEN', 'ولا الناشر');
expectErr(() => rpc(null, 'manga_set_pro', { p_manga: pw.id, p_on: true }), 'permission denied', 'ولا الزائر');
rpc(OWNER, 'manga_set_pro', { p_manga: pw.id, p_on: true });
eq(rpc(PFREE, 'get_chapter', { p_id: pch }).pages.length, 2, 'الاشتراك متوقف: تبقى مفتوحة للجميع');
eq(rpc(PFREE, 'get_manga', { p_id: pw.id }).manga.pro, false, 'وبلا شارة');
expectErr(() => rpc(PFREE, 'pro_request', { p_method: 'x', p_ref: '12345' }), 'PRO_OFF', 'ولا طلبات اشتراك وهو متوقف');
expectErr(() => rpc(PFREE, 'settings_set', { p_key: 'pro_on', p_value: true }), 'FORBIDDEN', 'العضو لا يفعّل الاشتراك');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'pro_on', p_value: 'yes' }), 'BAD_VALUE', 'قيمة غير صالحة مرفوضة');
expectErr(() => rpc(OWNER, 'settings_set', { p_key: 'pro_price', p_value: 'x'.repeat(41) }), 'BAD_VALUE', 'سعر طويل مرفوض');
rpc(OWNER, 'settings_set', { p_key: 'pro_on', p_value: true });
rpc(OWNER, 'settings_set', { p_key: 'pro_price', p_value: '5000 دينار' });
rpc(OWNER, 'settings_set', { p_key: 'pro_howto', p_value: 'حوّل على الرقم 0700' });
eq(rpc(null, 'site_info').pro_on, true, 'site_info يعرف أن الاشتراك مفعّل');
for (const [who, label] of [[PFREE, 'بلا اشتراك'], [null, 'زائر']]) {
  const r = rpc(who, 'get_chapter', { p_id: pch });
  eq([r.locked, r.pro, r.pages === undefined], [true, true, true], label + ': الفصل مقفل بلا أي صفحات');
  ok(!JSON.stringify(r).includes('webp'), label + ': لا مسار صورة في الرد');
  eq(canRead2(who), 'f', label + ': والتخزين يرفض قراءة الصورة حتى لو عُرف مسارها');
}
const gm = rpc(PFREE, 'get_manga', { p_id: pw.id });
eq([gm.manga.pro, gm.pro_access], [true, false], 'صفحة المانجا: Pro وبلا صلاحية');
eq(rpc(PPUB, 'get_chapter', { p_id: pch }).pages.length, 2, 'صاحب العمل يقرأ عمله');
eq(rpc(OWNER, 'get_chapter', { p_id: pch }).pages.length, 2, 'والمالك');
eq(rpc(REV, 'get_chapter', { p_id: pch }).pages.length, 2, 'والمراجع');
eq(canRead2(PPUB), 't', 'وصاحب العمل يقرأ الصور');
const pi0 = rpc(null, 'pro_info');
eq([pi0.on, pi0.price, pi0.howto, pi0.active, pi0.items.length >= 1], [true, '5000 دينار', '', false, true], 'الزائر: السعر والأعمال بدون رقم الدفع');
eq(rpc(PFREE, 'pro_info').howto, 'حوّل على الرقم 0700', 'المسجّل يرى طريقة الدفع');
// أكواد التفعيل
expectErr(() => rpc(PFREE, 'pro_codes_create', { p_count: 1 }), 'FORBIDDEN', 'العضو لا يولّد أكواداً');
const cds = rpc(OWNER, 'pro_codes_create', { p_count: 3, p_days: 30, p_note: 'دفعة 1' });
eq([cds.codes.length, new Set(cds.codes).size], [3, 3], 'ثلاثة أكواد مختلفة');
ok(/^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/.test(cds.codes[0]), 'شكل الكود');
ok(+admin(`select count(*) from public.pro_codes where code_hash = '${cds.codes[0]}'`) === 0, 'الكود لا يُخزّن كنص');
expectErr(() => rpc(null, 'pro_redeem', { p_code: cds.codes[0] }), 'permission denied', 'الزائر لا يفعّل');
expectErr(() => rpc(PSUB, 'pro_redeem', { p_code: 'AAAA-BBBB-CCCC-DDDD' }), 'BAD_CODE', 'كود خاطئ');
eq(rpc(PSUB, 'pro_redeem', { p_code: ' ' + cds.codes[0].toLowerCase() + ' ' }).days, 30, 'التفعيل بالكود (حتى بأحرف صغيرة)');
eq(rpc(PSUB, 'get_chapter', { p_id: pch }).pages.length, 2, 'المشترك يقرأ');
eq(canRead2(PSUB), 't', 'ويقرأ الصور');
eq(rpc(PSUB, 'get_manga', { p_id: pw.id }).pro_access, true, 'وصفحة المانجا تعرف');
expectErr(() => rpc(PFREE, 'pro_redeem', { p_code: cds.codes[0] }), 'USED_CODE', 'الكود لمرة واحدة');
const daysLeft = u => Math.round(+admin(`select extract(epoch from (until - now()))/86400 from public.pro_subs where user_id='${u}'`));
rpc(PSUB, 'pro_redeem', { p_code: cds.codes[1] });
eq(daysLeft(PSUB), 60, 'كود ثانٍ يُضاف فوق المدة الباقية');
const pa0 = rpc(OWNER, 'pro_admin');
eq([pa0.codes.length, pa0.subs_count], [1, 1], 'لوحة المالك: كود واحد باقٍ ومشترك واحد');
rpc(OWNER, 'pro_code_revoke', { p_id: pa0.codes[0].id });
expectErr(() => rpc(PFREE, 'pro_redeem', { p_code: cds.codes[2] }), 'BAD_CODE', 'الكود الملغى لا يعمل');
// انتهاء المدة
admin(`update public.pro_subs set until = now() - interval '1 minute' where user_id='${PSUB}'`);
eq(rpc(PSUB, 'get_chapter', { p_id: pch }).locked, true, 'انتهى الاشتراك: يُقفل من جديد');
eq(canRead2(PSUB), 'f', 'والصور كذلك');
// طلب الدفع
expectErr(() => rpc(PFREE, 'pro_request', { p_method: 'x', p_ref: '1' }), 'BAD_REF', 'رقم عملية قصير');
const rq = rpc(PFREE, 'pro_request', { p_method: 'زين كاش', p_ref: 'TX-998877' });
expectErr(() => rpc(PFREE, 'pro_request', { p_method: 'x', p_ref: '555555' }), 'PENDING', 'طلب واحد بالانتظار');
ok(rpc(OWNER, 'notif_list', {}).items.some(n => n.title === 'طلب اشتراك Pro'), 'المالك يصله تنبيه');
eq(rpc(OWNER, 'pro_admin').pending.map(x => x.ref), ['TX-998877'], 'ويظهر في لوحته');
expectErr(() => rpc(PFREE, 'pro_admin'), 'FORBIDDEN', 'العضو لا يرى الطلبات');
expectErr(() => rpc(PFREE, 'pro_decide', { p_id: rq.id, p_approve: true }), 'FORBIDDEN', 'ولا يوافق على نفسه');
rpc(OWNER, 'pro_decide', { p_id: rq.id, p_approve: false, p_reason: 'الرقم غير موجود' });
eq([rpc(PFREE, 'pro_info').request.status, rpc(PFREE, 'pro_info').request.reason, rpc(PFREE, 'pro_info').active], ['rejected', 'الرقم غير موجود', false], 'الرفض يصل مع سببه');
const rq2 = rpc(PFREE, 'pro_request', { p_method: 'زين كاش', p_ref: 'TX-112233' });
rpc(OWNER, 'pro_decide', { p_id: rq2.id, p_approve: true, p_days: 30 });
eq([rpc(PFREE, 'pro_info').active, daysLeft(PFREE)], [true, 30], 'القبول يفعّل 30 يوماً');
expectErr(() => rpc(OWNER, 'pro_decide', { p_id: rq2.id, p_approve: true }), 'DECIDED', 'لا يُقبل الطلب مرتين');
ok(rpc(PFREE, 'notif_list', {}).items.some(n => n.title === 'تفعّل اشتراكك Pro'), 'والمشترك يصله تنبيه');
// منح وإيقاف
expectErr(() => rpc(PFREE, 'pro_grant', { p_username: 'prosubuser', p_days: 30 }), 'FORBIDDEN', 'العضو لا يمنح');
expectErr(() => rpc(OWNER, 'pro_grant', { p_username: 'nobody_here', p_days: 30 }), 'NOT_FOUND', 'اسم غير موجود');
rpc(OWNER, 'pro_grant', { p_username: '@prosubuser', p_days: 7 });
eq(daysLeft(PSUB), 7, 'المنح بعد انتهاء المدة يبدأ من اليوم');
rpc(OWNER, 'pro_grant', { p_username: 'prosubuser', p_days: 0 });
eq(rpc(PSUB, 'pro_info').active, false, 'الإيقاف');
for (const t of ['pro_subs', 'pro_codes', 'pro_requests']) expectErr(() => sqlAs(PFREE, `select * from public.${t}`), 'permission denied', 'الجدول ' + t + ' لا يُقرأ مباشرة');
expectErr(() => sqlAs(PFREE, `insert into public.pro_subs(user_id, until) values ('${PFREE}', now() + interval '9 years')`), 'permission denied', 'ولا يُكتب');
expectErr(() => rpc(PFREE, '_pro_extend', { p_uid: PFREE, p_days: 999 }), 'permission denied', 'ودالة التمديد الداخلية مقفلة');
rpc(OWNER, 'manga_set_pro', { p_manga: pw.id, p_on: false });
eq(rpc(PSUB, 'get_chapter', { p_id: pch }).pages.length, 2, 'إلغاء Pro عن المانجا يفتحها للجميع');
rpc(OWNER, 'settings_set', { p_key: 'pro_on', p_value: false });

H.summary();
