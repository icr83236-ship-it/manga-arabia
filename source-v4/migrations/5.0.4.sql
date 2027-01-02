-- تحديث 5.0.4: فتح حساب المالك ببصمة الوجه إذا ضاع رمز الأجهزة
-- =====================================================================
--  الجزء 22 (5.0.4): فتح حساب المالك ببصمة الوجه إذا ضاع رمز الأجهزة
--  • الوجه يُسجَّل من جهاز معتمد فقط. الصورة لا تُرفع ولا تُحفظ: تُحفظ أرقام تصف ملامح الوجه.
--  • من جهاز جديد: كلمة السر + مطابقة الوجه + حركة يختارها الخادم، ثم يتفعّل الجهاز بعد ٢٤ ساعة
--    ويقدر المالك يلغيه من أي جهاز معتمد. ٣ محاولات باليوم فقط.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
alter table public.owner_devices add column if not exists pending_until timestamptz;

create table if not exists public.owner_face(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  descriptors jsonb not null,
  created_at timestamptz not null default now()
);
create table if not exists public.owner_face_challenges(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  gesture text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.owner_face enable row level security;
alter table public.owner_face_challenges enable row level security;
revoke all on public.owner_face, public.owner_face_challenges from anon, authenticated;

-- 128 رقماً منطقياً
create or replace function public._face_ok(p jsonb) returns boolean language sql immutable as $$
  select case when jsonb_typeof(p) is distinct from 'array' then false
              when jsonb_array_length(p) <> 128 then false
              else not exists (select 1 from jsonb_array_elements(p) e
                                where case when jsonb_typeof(e) = 'number' then abs((e #>> '{}')::numeric) > 2 else true end) end
$$;
create or replace function public._face_dist(a jsonb, b jsonb) returns double precision language sql immutable as $$
  select sqrt(sum((x.v::float8 - y.v::float8) ^ 2))
    from jsonb_array_elements_text(a) with ordinality x(v, i)
    join jsonb_array_elements_text(b) with ordinality y(v, i) using (i)
$$;
-- أقرب صورة مسجّلة
create or replace function public._face_best(p jsonb, p_refs jsonb) returns double precision language sql immutable as $$
  select min(public._face_dist(p, r)) from jsonb_array_elements(p_refs) r
$$;

-- ---------- من جهاز معتمد: تسجيل الوجه وحذفه ----------
create or replace function public.face_ref_set(p_descriptors jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); d jsonb;
begin
  if jsonb_typeof(p_descriptors) is distinct from 'array' or jsonb_array_length(p_descriptors) not between 2 and 6 then
    perform public._fail('BAD_INPUT', 'صور الوجه ناقصة. أعد التسجيل.');
  end if;
  for d in select * from jsonb_array_elements(p_descriptors) loop
    if not public._face_ok(d) then perform public._fail('BAD_INPUT', 'صور الوجه غير صالحة. أعد التسجيل.'); end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_descriptors) x where public._face_dist(x, p_descriptors -> 0) > 0.65) then
    perform public._fail('FACE_MIXED', 'اللقطات ما تبين لنفس الوجه. خلي الضوء قدامك وأعد التسجيل.');
  end if;
  perform public._rate('face_set', 10, 86400);
  insert into public.owner_face(user_id, descriptors) values (uid, p_descriptors)
    on conflict (user_id) do update set descriptors = excluded.descriptors, created_at = now();
  perform public._audit('owner.face_set', 'user', uid::text, null, null, null);
  perform public._notify(uid, 'system', 'تسجّلت بصمة وجه المالك', 'تنفع إذا ضاع رمز الأجهزة. إذا مو إنت، احذفها من «حماية الحساب».', '#/security');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.face_ref_delete() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner');
begin
  delete from public.owner_face where user_id = uid;
  delete from public.owner_face_challenges where user_id = uid;
  perform public._audit('owner.face_delete', 'user', uid::text, null, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- من جهاز غير معتمد (بعد تسجيل الدخول بكلمة السر) ----------
create or replace function public.face_challenge() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_id uuid; g text;
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'owner') then perform public._fail('FORBIDDEN', 'هذا لحساب المالك فقط.'); end if;
  if not exists (select 1 from public.owner_face where user_id = uid) then perform public._fail('NO_FACE', 'ما مسجّلة بصمة وجه. استعمل رمز الأجهزة.'); end if;
  if not public._rate_soft('face_challenge', 6, 86400) then return jsonb_build_object('ok', false, 'reason', 'RATE'); end if;
  delete from public.owner_face_challenges where user_id = uid and (expires_at < now() or used_at is not null);
  g := (array['right', 'left', 'mouth'])[1 + floor(random() * 3)::int];
  insert into public.owner_face_challenges(user_id, gesture, expires_at) values (uid, g, now() + interval '3 minutes') returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'gesture', g);
end $$;

create or replace function public.face_recover(p_challenge uuid, p_front jsonb, p_gesture jsonb, p_key text, p_name text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_refs jsonb; d1 float8; d2 float8; v_live float8; v_until timestamptz;
        v_name text := left(coalesce(nullif(btrim(p_name), ''), 'جهاز'), 40);
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'owner') then perform public._fail('FORBIDDEN', 'هذا لحساب المالك فقط.'); end if;
  if coalesce(length(p_key), 0) < 32 then perform public._fail('BAD_VALUE', 'سجّل الخروج ثم ادخل من جديد وأعد المحاولة.'); end if;
  -- التحدي يُستهلك من أول محاولة
  update public.owner_face_challenges set used_at = now() where id = p_challenge and user_id = uid and used_at is null and expires_at > now();
  if not found then return jsonb_build_object('ok', false, 'reason', 'CHALLENGE'); end if;
  if not public._rate_soft('face_try', 3, 86400) then return jsonb_build_object('ok', false, 'reason', 'RATE'); end if;
  select descriptors into v_refs from public.owner_face where user_id = uid;
  if v_refs is null then perform public._fail('NO_FACE', 'ما مسجّلة بصمة وجه.'); end if;
  if not (public._face_ok(p_front) and public._face_ok(p_gesture)) then perform public._fail('BAD_INPUT', 'اللقطات غير صالحة.'); end if;
  d1 := public._face_best(p_front, v_refs);
  d2 := public._face_best(p_gesture, v_refs);
  v_live := public._face_dist(p_front, p_gesture);
  -- التطابق التام يعني إعادة إرسال وليس لقطة حية
  if d1 > 0.5 or d2 > 0.55 or d1 < 0.02 or d2 < 0.02 or v_live > 0.65 or v_live < 0.02 then
    perform public._audit('owner.face_fail', 'user', uid::text, null, jsonb_build_object('ua', public._dev_ua()), null);
    perform public._notify(uid, 'system', '⚠️ محاولة فاشلة لفتح حساب المالك ببصمة الوجه', 'إذا مو إنت، غيّر كلمة السر من «حماية الحساب».', '#/security');
    return jsonb_build_object('ok', false, 'reason', 'FACE');
  end if;
  v_until := now() + interval '24 hours';
  insert into public.owner_devices(user_id, name, key_hash, ua, pending_until)
    values (uid, v_name, public._dev_hash(p_key), public._dev_ua(), v_until)
    on conflict (key_hash) do update set revoked_at = null, name = excluded.name, ua = excluded.ua,
      pending_until = case when owner_devices.revoked_at is null then least(owner_devices.pending_until, excluded.pending_until) else excluded.pending_until end
      where owner_devices.user_id = uid and (owner_devices.revoked_at is not null or owner_devices.pending_until > now());
  select pending_until into v_until from public.owner_devices where key_hash = public._dev_hash(p_key) and user_id = uid;
  perform public._audit('owner.face_recover', 'user', uid::text, null, jsonb_build_object('name', v_name, 'ua', public._dev_ua()), null);
  perform public._notify(uid, 'system', '⚠️ جهاز جديد طلب الدخول ببصمة الوجه', 'يتفعّل بعد ٢٤ ساعة. إذا مو إنت، ألغه هسه من «حماية الحساب» وغيّر كلمة السر.', '#/security');
  return jsonb_build_object('ok', true, 'until', v_until);
end $$;

-- ---------- تعديلات على دوال القفل ----------
-- الجهاز المنتظر لا يملك أي صلاحية قبل موعده
create or replace function public._owner_ok(p_uid uuid) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare sid text;
begin
  if p_uid is null or not exists (select 1 from public.profiles where id = p_uid and role = 'owner') then return true; end if;
  if not public._setting_bool('owner_lock', false) then return true; end if;
  sid := auth.jwt() ->> 'session_id';
  if sid is null or sid !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return exists (select 1 from public.owner_sessions os join public.owner_devices d on d.id = os.device_id
                  where os.session_id = sid::uuid and d.user_id = p_uid and d.revoked_at is null
                    and (d.pending_until is null or d.pending_until <= now()))
     and exists (select 1 from auth.sessions s where s.id = sid::uuid);
end $$;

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
  return jsonb_build_object('owner', coalesce(p.role = 'owner', false), 'ok', v_ok,
    'face', coalesce(p.role = 'owner', false) and exists (select 1 from public.owner_face where user_id = uid));
end $$;

create or replace function public.device_verify(p_key text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); sid text := auth.jwt() ->> 'session_id'; d public.owner_devices;
begin
  if uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = uid and role = 'owner') then return jsonb_build_object('ok', true); end if;
  if sid is null then return jsonb_build_object('ok', false, 'reason', 'SESSION'); end if;
  if not public._rate_soft('device_verify', 40, 3600) then return jsonb_build_object('ok', false, 'reason', 'RATE'); end if;
  select * into d from public.owner_devices where user_id = uid and revoked_at is null and key_hash = public._dev_hash(p_key);
  if d.id is null then return jsonb_build_object('ok', false, 'reason', 'UNKNOWN'); end if;
  if d.pending_until > now() then return jsonb_build_object('ok', false, 'reason', 'PENDING', 'until', d.pending_until); end if;
  insert into public.owner_sessions(session_id, device_id) values (sid::uuid, d.id)
    on conflict (session_id) do update set device_id = excluded.device_id, verified_at = now();
  update public.owner_devices set last_used_at = now(), ua = coalesce(public._dev_ua(), ua), pending_until = null where id = d.id;
  return jsonb_build_object('ok', true);
end $$;

-- الرمز يعتمد الجهاز فوراً حتى لو كان منتظراً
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
    on conflict (key_hash) do update set revoked_at = null, pending_until = null, name = excluded.name, last_used_at = now()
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
        'pending', case when d.pending_until > now() then d.pending_until end,
        'current', exists (select 1 from public.owner_sessions os where os.device_id = d.id and os.session_id = sid::uuid)) order by d.created_at)
      from public.owner_devices d where d.user_id = uid and d.revoked_at is null), '[]'::jsonb),
    'pw_changed', (select max(created_at) from public.audit_log where action = 'owner.password' and actor_id = uid),
    'face', (select created_at from public.owner_face where user_id = uid));
end $$;

-- الجهاز غير المعتمد يصل فقط لطلبات الاعتماد وبصمة الوجه
create or replace function public._pre_request() returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or public._owner_ok(uid) then return; end if;
  if coalesce(current_setting('request.path', true), '') ~ '/rpc/(device_status|device_verify|device_enroll|face_challenge|face_recover)$' then return; end if;
  perform public._fail('DEVICE', 'هذا الجهاز غير معتمد لحساب المالك.');
end $$;

notify pgrst, 'reload config';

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
                          'pub_save_chapter','pub_get_chapter','pub_set_pages','pub_submit_chapter','pub_delete_chapter','pub_add_chapters','face_ref_set','face_ref_delete','face_challenge','face_recover',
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
