-- ترقية 5.0.1: قفل حساب المالك على أجهزته (آمنة على البيانات الموجودة)

-- =====================================================================
--  الجزء 20: قفل حساب المالك على أجهزته المعتمدة فقط
--  • حتى من يعرف الإيميل وكلمة السر لا يستطيع فعل أي شيء بحساب المالك إلا من جهاز معتمد.
--  • الاعتماد بمفتاح سري عشوائي محفوظ على الجهاز نفسه (لا يعتمد على نوع الهاتف لأنه يُزوَّر بسهولة).
--  • الأجهزة الجديدة تحتاج رمزاً لمرة واحدة، يصدره جهاز معتمد (أو من قاعدة البيانات مباشرة).
--  • كلمة سر المالك وإيميله لا يتغيّران إلا من جهاز معتمد.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
create table if not exists public.owner_devices(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  key_hash text not null unique,
  ua text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create table if not exists public.owner_sessions(
  session_id uuid primary key,
  device_id uuid not null references public.owner_devices(id) on delete cascade,
  verified_at timestamptz not null default now()
);
create table if not exists public.owner_codes(
  code_hash text primary key,
  uses_left int not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.owner_devices enable row level security;
alter table public.owner_sessions enable row level security;
alter table public.owner_codes enable row level security;
revoke all on public.owner_devices, public.owner_sessions, public.owner_codes from anon, authenticated;

-- مطفأ في التثبيت الجديد، ويتفعّل تلقائياً مع أول جهاز يُعتمد. لا يوجد مفتاح في لوحة الإعدادات لإطفائه.
insert into public.site_settings(key, value) values ('owner_lock', 'false') on conflict (key) do nothing;

-- ---------- كلمة السر والإيميل: لا يتغيّران من خارج التطبيق ----------
create or replace function public._tg_owner_credentials() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('mw.owner_change', true), '') <> 'ok'
     and public._setting_bool('owner_lock', false)
     and exists (select 1 from public.profiles p where p.id = old.id and p.role = 'owner') then
    new.encrypted_password := old.encrypted_password;
    new.email := old.email;
    new.email_change := old.email_change;
    new.phone := old.phone;
  end if;
  return new;
end $$;
revoke execute on function public._tg_owner_credentials() from public, anon, authenticated;
drop trigger if exists mw_owner_credentials on auth.users;
create trigger mw_owner_credentials before update on auth.users for each row execute function public._tg_owner_credentials();

-- ---------- هل الجلسة الحالية من جهاز معتمد؟ (لغير المالك دائماً نعم) ----------
create or replace function public._owner_ok(p_uid uuid) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare sid text;
begin
  if p_uid is null or not exists (select 1 from public.profiles where id = p_uid and role = 'owner') then return true; end if;
  if not public._setting_bool('owner_lock', false) then return true; end if;
  sid := auth.jwt() ->> 'session_id';
  if sid is null or sid !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return exists (select 1 from public.owner_sessions os join public.owner_devices d on d.id = os.device_id
                  where os.session_id = sid::uuid and d.user_id = p_uid and d.revoked_at is null)
     and exists (select 1 from auth.sessions s where s.id = sid::uuid);
end $$;

-- كل الصلاحيات تمرّ من هنا: المالك من جهاز غير معتمد لا يملك أي صلاحية
create or replace function public._role() returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when role = 'owner' and not public._owner_ok(id) then 'user' else role end from public.profiles
   where id = auth.uid() and (suspended_until is null or suspended_until <= now())
$$;

create or replace function public._need_user() returns uuid
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare u uuid := auth.uid(); p public.profiles;
begin
  if u is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  select * into p from public.profiles where id = u;
  if not found then perform public._fail('NO_PROFILE', 'هذا الحساب غير مفعّل.'); end if;
  if not public._owner_ok(u) then perform public._fail('DEVICE', 'هذا الجهاز غير معتمد لحساب المالك.'); end if;
  if p.suspended_until is not null and p.suspended_until > now() then
    perform public._fail('SUSPENDED', 'حسابك موقوف مؤقتاً' || case when p.suspend_reason is not null and p.suspend_reason <> '' then ': ' || p.suspend_reason else '.' end);
  end if;
  return u;
end $$;

create or replace function public._need_login() returns uuid
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare u uuid := auth.uid();
begin
  if u is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = u) then perform public._fail('NO_PROFILE', 'هذا الحساب غير مفعّل.'); end if;
  if not public._owner_ok(u) then perform public._fail('DEVICE', 'هذا الجهاز غير معتمد لحساب المالك.'); end if;
  return u;
end $$;

-- ---------- الأجهزة ----------
create or replace function public._dev_hash(p text) returns text
language sql immutable as $$ select encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex') $$;
create or replace function public._dev_ua() returns text
language plpgsql stable as $$
declare h jsonb;
begin
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then return null; end;
  return left(h ->> 'user-agent', 200);
end $$;

-- حالة الجلسة الحالية. ودخول من جهاز غير معتمد يُنبَّه به المالك (مرة بالساعة على الأكثر).
create or replace function public.device_status() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); p public.profiles; v_ok boolean;
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  select * into p from public.profiles where id = uid;
  v_ok := public._owner_ok(uid);
  if p.role = 'owner' and not v_ok and public._rate_soft('owner_alert', 1, 3600) then
    perform public._notify(uid, 'system', '⚠️ دخول على حساب المالك من جهاز غير معتمد', 'ما قدر يسوي شي. إذا مو إنت، غيّر كلمة السر من «حماية الحساب».', '#/security');
    perform public._audit('owner.device_blocked', 'user', uid::text, null, jsonb_build_object('ua', public._dev_ua()), null);
  end if;
  return jsonb_build_object('owner', coalesce(p.role = 'owner', false), 'ok', v_ok);
end $$;

-- تأكيد جهاز معتمد من قبل (يُستدعى تلقائياً بعد تسجيل الدخول)
create or replace function public.device_verify(p_key text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); sid text := auth.jwt() ->> 'session_id'; v_id uuid;
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'owner') then return jsonb_build_object('ok', true); end if;
  if sid is null then return jsonb_build_object('ok', false, 'reason', 'SESSION'); end if;
  if not public._rate_soft('device_verify', 40, 3600) then return jsonb_build_object('ok', false, 'reason', 'RATE'); end if;
  select id into v_id from public.owner_devices where user_id = uid and revoked_at is null and key_hash = public._dev_hash(p_key);
  if v_id is null then return jsonb_build_object('ok', false, 'reason', 'UNKNOWN'); end if;
  insert into public.owner_sessions(session_id, device_id) values (sid::uuid, v_id)
    on conflict (session_id) do update set device_id = excluded.device_id, verified_at = now();
  update public.owner_devices set last_used_at = now(), ua = coalesce(public._dev_ua(), ua) where id = v_id;
  return jsonb_build_object('ok', true);
end $$;

-- اعتماد جهاز جديد برمز
create or replace function public.device_enroll(p_code text, p_key text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); sid text := auth.jwt() ->> 'session_id'; v_id uuid; v_left int;
        v_code text := upper(regexp_replace(translate(coalesce(p_code, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^A-Za-z0-9]', '', 'g'));
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'owner') then perform public._fail('FORBIDDEN', 'هذا لحساب المالك فقط.'); end if;
  if sid is null or coalesce(length(p_key), 0) < 32 then perform public._fail('BAD_VALUE', 'سجّل الخروج ثم ادخل من جديد وأعد المحاولة.'); end if;
  if not public._rate_soft('device_enroll', 10, 3600) then return jsonb_build_object('ok', false, 'reason', 'RATE'); end if;
  update public.owner_codes set uses_left = uses_left - 1
   where code_hash = public._dev_hash(v_code) and uses_left > 0 and expires_at > now() returning uses_left into v_left;
  if not found then
    perform public._audit('owner.device_fail', 'user', uid::text, null, jsonb_build_object('ua', public._dev_ua()), null);
    return jsonb_build_object('ok', false, 'reason', 'CODE');
  end if;
  insert into public.owner_devices(user_id, name, key_hash, ua, last_used_at)
    values (uid, left(coalesce(nullif(btrim(p_name), ''), 'جهاز'), 40), public._dev_hash(p_key), public._dev_ua(), now())
    on conflict (key_hash) do update set revoked_at = null, name = excluded.name, last_used_at = now()
    returning id into v_id;
  insert into public.owner_sessions(session_id, device_id) values (sid::uuid, v_id)
    on conflict (session_id) do update set device_id = excluded.device_id, verified_at = now();
  update public.site_settings set value = 'true' where key = 'owner_lock';
  perform public._audit('owner.device_add', 'user', uid::text, null, jsonb_build_object('name', p_name, 'ua', public._dev_ua()), null);
  perform public._notify(uid, 'system', 'تم اعتماد جهاز جديد لحساب المالك', left(coalesce(p_name, 'جهاز'), 40), '#/security');
  return jsonb_build_object('ok', true, 'left', v_left);
end $$;

create or replace function public.device_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); sid text := auth.jwt() ->> 'session_id';
begin
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'ua', d.ua, 'created', d.created_at, 'used', d.last_used_at,
        'current', exists (select 1 from public.owner_sessions os where os.device_id = d.id and os.session_id = sid::uuid)) order by d.created_at)
      from public.owner_devices d where d.user_id = uid and d.revoked_at is null), '[]'::jsonb),
    'pw_changed', (select max(created_at) from public.audit_log where action = 'owner.password' and actor_id = uid));
end $$;

create or replace function public.device_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); sid text := auth.jwt() ->> 'session_id';
begin
  if exists (select 1 from public.owner_sessions where device_id = p_id and session_id = sid::uuid) then
    perform public._fail('BAD_VALUE', 'ما تگدر تلغي الجهاز اللي إنت عليه هسه.');
  end if;
  update public.owner_devices set revoked_at = now() where id = p_id and user_id = uid and revoked_at is null;
  if not found then perform public._fail('NOT_FOUND', 'الجهاز غير موجود.'); end if;
  delete from auth.sessions where user_id = uid and id in (select session_id from public.owner_sessions where device_id = p_id);
  delete from public.owner_sessions where device_id = p_id;
  perform public._audit('owner.device_remove', 'user', uid::text, null, jsonb_build_object('device', p_id), null);
  return jsonb_build_object('ok', true);
end $$;

-- رمز لمرة واحدة (ساعة) لإضافة جهاز آخر
create or replace function public.device_code() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; v text := ''; b bytea := extensions.gen_random_bytes(12);
begin
  perform public._rate('device_code', 10, 86400);
  for i in 0..11 loop v := v || substr(abc, 1 + get_byte(b, i) % length(abc), 1); end loop;
  delete from public.owner_codes where expires_at < now() or uses_left <= 0;
  insert into public.owner_codes(code_hash, uses_left, expires_at) values (public._dev_hash(v), 1, now() + interval '1 hour');
  perform public._audit('owner.device_code', 'user', uid::text, null, null, null);
  return jsonb_build_object('code', substr(v, 1, 4) || '-' || substr(v, 5, 4) || '-' || substr(v, 9, 4));
end $$;

-- تغيير كلمة سر المالك من جهاز معتمد، ويخرج كل الجلسات الأخرى
create or replace function public.owner_set_password(p_new text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); sid text := auth.jwt() ->> 'session_id';
begin
  if coalesce(length(p_new), 0) < 10 then perform public._fail('WEAK', 'كلمة السر لازم ١٠ أحرف على الأقل.'); end if;
  if octet_length(p_new) > 72 then perform public._fail('WEAK', 'كلمة السر طويلة جداً.'); end if;
  perform set_config('mw.owner_change', 'ok', true);
  update auth.users set encrypted_password = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now() where id = uid;
  perform set_config('mw.owner_change', '', true);
  delete from auth.sessions where user_id = uid and id <> sid::uuid;
  delete from public.owner_sessions os using public.owner_devices d where d.id = os.device_id and d.user_id = uid and os.session_id <> sid::uuid;
  perform public._audit('owner.password', 'user', uid::text, null, null, null);
  perform public._notify(uid, 'system', 'تغيّرت كلمة سر حساب المالك', 'كل الأجهزة الثانية خرجت.', '#/security');
  return jsonb_build_object('ok', true);
end $$;

-- ---------- حارس عام: كل طلبات الواجهة من جلسة مالك غير معتمدة تُرفض (عدا طلبات اعتماد الجهاز) ----------
create or replace function public._pre_request() returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or public._owner_ok(uid) then return; end if;
  if coalesce(current_setting('request.path', true), '') ~ '/rpc/(device_status|device_verify|device_enroll)$' then return; end if;
  perform public._fail('DEVICE', 'هذا الجهاز غير معتمد لحساب المالك.');
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public._pre_request';
  end if;
end $$;
notify pgrst, 'reload config';

-- دوال التخزين: جلسة المالك غير المعتمدة لا تقرأ ولا ترفع ولا تحذف
create or replace function public._st_can_read(p_bucket text, p_name text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare seg text; v_chapter uuid; ok boolean := false; v_lvl int := public._viewer_level();
begin
  if p_bucket in ('covers', 'avatars', 'reels', 'reelvideos') then return true; end if;
  if p_bucket <> 'pages' then return false; end if;
  seg := (storage.foldername(p_name))[1];
  begin v_chapter := seg::uuid; exception when others then return false; end;
  select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = v_chapter and c.status = 'published' and m.status = 'approved' and m.age_rating <= v_lvl
     and public._pro_ok(m)  -- 4.7: صفحات Pro لا تُقرأ بلا اشتراك حتى لو عُرف مسارها
     -- 4.3: صفحة بفئة عمرية أعلى من فئة القارئ لا تُقرأ حتى لو عُرف مسارها
     and not exists (select 1 from public.chapter_pages cp where cp.chapter_id = c.id and cp.path = p_name and cp.age_rating > v_lvl);
  if ok then return true; end if;
  if not public._owner_ok(auth.uid()) then return false; end if;
  if public._is_staff() then return true; end if;
  select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = v_chapter and m.publisher_id = auth.uid() and c.status <> 'archived';
  return coalesce(ok, false);
end $$;

create or replace function public._st_can_write(p_bucket text, p_name text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); seg text := (storage.foldername(p_name))[1]; v_role text := public._role(); ok boolean := false;
begin
  if uid is null or v_role is null or not public._owner_ok(uid) then return false; end if;
  if array_length(storage.foldername(p_name), 1) is distinct from 1 then return false; end if;
  if p_bucket = 'avatars' then return seg = uid::text; end if;
  -- الريلز: كل عضو يرفع داخل مجلده فقط، بشرط أن يسمح له إعداد الموقع بالنشر، وبحد أقصى 40 ملفاً «يتيماً» (مرفوعاً وغير مرتبط بريل منشور)
  -- حتى لا تتراكم ملفات الرفع المهجورة. عدد الريلات المنشورة نفسها يحدّه reel_publish (60 ريلاً لكل عضو).
  if p_bucket = 'reels' then
    return seg = uid::text and public._reel_can_post(uid)
       and (select count(*) from storage.objects o where o.bucket_id = 'reels' and left(o.name, 37) = uid::text || '/'
              and not exists (select 1 from public.reel_pages rp where rp.path = o.name)) < 40;
  end if;
  -- فيديوهات الريلز: داخل مجلد العضو فقط، وبحد أقصى 4 ملفات «يتيمة» (مرفوعة وغير مرتبطة بريل منشور)
  if p_bucket = 'reelvideos' then
    return seg = uid::text and public._reel_can_post(uid)
       and (select count(*) from storage.objects o where o.bucket_id = 'reelvideos' and left(o.name, 37) = uid::text || '/'
              and not exists (select 1 from public.reels r where r.video_path = o.name)) < 4;
  end if;
  if v_role not in ('publisher', 'owner') then return false; end if;
  begin
    if p_bucket = 'covers' then
      select true into ok from public.mangas m where m.id = seg::uuid and (m.publisher_id = uid or v_role = 'owner')
         and (m.status in ('draft', 'changes_requested', 'approved') or (m.status = 'archived' and m.archive_kind = 'rejected'));
    elsif p_bucket = 'pages' then
      select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
       where c.id = seg::uuid and (m.publisher_id = uid or v_role = 'owner') and c.status in ('draft', 'changes_requested', 'rejected') and m.status <> 'pending';
      if not coalesce(ok, false) then
        -- فصل مرفوض أو مسودة داخل مانجا قيد المراجعة لا يُعدّل
        return false;
      end if;
    end if;
  exception when others then return false;
  end;
  return coalesce(ok, false);
end $$;

create or replace function public._st_can_delete(p_bucket text, p_name text, p_owner text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public._owner_ok(uid) then return false; end if;
  if public._role() = 'owner' then return true; end if;
  -- ملفات الريلز: لصاحبها فقط وما دامت غير مستخدمة في ريل منشور (حذف الريل نفسه يمرّ عبر reel_delete)
  if p_bucket = 'reels' then return p_owner is not distinct from uid::text and not exists (select 1 from public.reel_pages where path = p_name); end if;
  if p_bucket = 'reelvideos' then return p_owner is not distinct from uid::text and not exists (select 1 from public.reels where video_path = p_name); end if;
  if public._st_can_write(p_bucket, p_name) then return true; end if;
  if p_owner is distinct from uid::text then return false; end if;
  if p_bucket = 'pages' then return not exists (select 1 from public.chapter_pages where path = p_name); end if;
  if p_bucket = 'covers' then return not exists (select 1 from public.mangas where cover_path = p_name); end if;
  return false;
end $$;

-- =====================================================================
--  الجزء 99: الصلاحيات النهائية (يعمل دائماً آخراً، بعد كل ملفات الميزات). الافتراضي: لا أحد يستدعي شيئاً.
--  فقط الدوال المذكورة أدناه تُفتح، والجداول لا يصل إليها المتصفح مباشرة أبداً.
-- =====================================================================
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated;

do $$
declare
  f record;
  v_public text[] := array['home_data','search_manga','get_manga','get_chapter','track_view','list_comments','get_publisher','get_profile',
                           'submit_report','signup_status','site_info','health','continue_reading',
                           'reel_list','reel_get','reel_view','reel_comments','pro_info','_pre_request'];
  v_users text[] := array['my_profile','update_profile','rate_manga','unrate_manga','add_comment','edit_comment','delete_comment','delete_my_account','like_comment',
                          'lib_set','lib_list','progress_save','follow_toggle','notif_list','notif_read','request_publisher',
                          'pub_dashboard','pub_save_manga','pub_submit_manga','pub_delete_manga','pub_manga_detail',
                          'pub_save_chapter','pub_get_chapter','pub_set_pages','pub_submit_chapter','pub_delete_chapter',
                          'rev_queue','rev_detail','rev_decide','rev_history','archive_list','archive_restore','archive_purge',
                          'report_list','report_set_status','comment_mod_list','comment_hide','comment_unhide',
                          'admin_users','admin_set_role','admin_suspend','invite_create','invite_list','invite_revoke',
                          'pubreq_list','pubreq_decide','settings_get','settings_set','genre_set','admin_publishers','trust_override',
                          'admin_manga_list','admin_manga_action','admin_chapter_action','audit_list','admin_stats','admin_health',
                          'dm_start','dm_list','dm_messages','dm_send','dm_delete_message','dm_clear','user_block','block_list',
                          'reel_publish','reel_like','reel_delete','reel_hide','reel_unhide','reel_limits','reel_comment_add',
                          'dm_edit_message','dm_search','owner_import_manga','manga_set_rating','admin_set_age','owner_quick_start','owner_quick_finish',
                          'pro_redeem','pro_request','pro_admin','pro_decide','pro_codes_create','pro_code_revoke','pro_grant','manga_set_pro',
                          'manga_set_rights','manga_rights','rights_list','owner_import_licensed',
                          'device_status','device_verify','device_enroll','device_list','device_revoke','device_code','owner_set_password',
                          'ai_todo','ai_status','ai_note_list','ai_note_action','ai_requeue','ai_key_set','ai_key_clear','ai_key_status'];
  v_storage text[] := array['_st_can_read','_st_can_write','_st_can_delete'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' loop
    if f.proname = any(v_public) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname = any(v_users) then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname = any(v_storage) then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    end if;
  end loop;
end $$;
-- دوال الخدمة (تستدعيها دوال Edge بمفتاح service_role فقط: signup_gate و ai_claim و ai_finish ...). في Supabase لا يحصل service_role
-- تلقائياً على صلاحية تنفيذ دوال أنشأها postgres، فتُمنح له صراحةً (هو أصلاً يتجاوز كل قيود الجداول). المتصفح (anon/authenticated) لا يصله شيء.
grant usage on schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant execute on functions to service_role;
-- دوال التخزين تعمل باسم المستخدم داخل سياسات storage، فتحتاج أن تصل لـ auth.uid()
grant usage on schema extensions to anon, authenticated;

-- أعد تحميل مخطط الواجهة البرمجية حتى تظهر الدوال فوراً
notify pgrst, 'reload schema';
