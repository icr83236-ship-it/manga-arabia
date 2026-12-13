const H = require('./sqlhelp.cjs');
const { admin, rpc, sqlAs, ok, eq, expectErr, uuid, section } = H;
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

H.summary();
