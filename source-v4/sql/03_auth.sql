-- =====================================================================
--  الجزء 3: الحسابات المغلقة، الدعوات، حساب المالك الأول
-- =====================================================================

-- كل حساب جديد في Supabase Auth يمر من هنا. بدون دعوة صالحة (أو تسجيل مفتوح يفعّله المالك)
-- يُرفض الحساب ويتراجع كل شيء. الدور يأتي من الدعوة فقط، ولا يُقرأ أبداً من بيانات المتصفح.
create or replace function public._tg_new_user() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_code text; v_inv public.invites; v_role text := 'user'; v_open boolean;
  v_name text; v_user text; v_base text; v_try int := 0;
begin
  v_code := upper(regexp_replace(coalesce(new.raw_user_meta_data ->> 'invite_code', ''), '[^A-Za-z0-9]', '', 'g'));
  v_open := public._setting_bool('open_signup', true);
  if v_code <> '' then
    select * into v_inv from public.invites
     where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex')
       and used_at is null and revoked_at is null and expires_at > now()
     for update;
    if not found then raise exception 'رمز الدعوة غير صالح أو منتهي.' using errcode = 'P0001', hint = 'INVITE_INVALID'; end if;
    if v_inv.role = 'owner' and exists (select 1 from public.profiles where role = 'owner') then
      raise exception 'حساب المالك موجود مسبقاً.' using errcode = 'P0001', hint = 'INVITE_INVALID';
    end if;
    v_role := v_inv.role;
    update public.invites set used_by = new.id, used_at = now() where id = v_inv.id;
  elsif not v_open then
    raise exception 'التسجيل مغلق. تحتاج رمز دعوة من الإدارة.' using errcode = 'P0001', hint = 'SIGNUP_CLOSED';
  end if;

  v_name := btrim(coalesce(new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, 'user'), '@', 1)));
  if char_length(v_name) < 2 then v_name := 'عضو'; end if;
  v_name := left(v_name, 40);
  v_base := lower(regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, 'user'), '@', 1)), '[^a-zA-Z0-9_؀-ۿ]', '', 'g'));
  if char_length(v_base) < 3 then v_base := 'user' || v_base; end if;
  v_base := left(v_base, 18);
  v_user := v_base;
  while exists (select 1 from public.profiles where username = v_user) loop
    v_try := v_try + 1;
    v_user := left(v_base, 18) || '_' || substr(encode(extensions.gen_random_bytes(3), 'hex'), 1, 4 + least(v_try, 2));
  end loop;

  perform set_config('mw.priv', '1', true);
  insert into public.profiles(id, username, display_name, role) values (new.id, v_user, v_name, v_role);
  if v_role <> 'user' then
    perform public._notify(new.id, 'system', 'مرحباً بك', 'تم إنشاء حسابك برتبة ' || case v_role when 'owner' then 'مالك' when 'reviewer' then 'مراجع' else 'ناشر' end || '.', null);
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public._tg_new_user();

-- ---------- المالك الأول: دعوة لمرة واحدة من إعدادات السيرفر (SQL Editor) ----------
-- شغّلها مرة واحدة: select public.bootstrap_owner_invite();
-- ترجع رمزاً تسجّل به حساب المالك من صفحة الموقع. تعمل فقط إن لم يوجد مالك.
create or replace function public.bootstrap_owner_invite() returns text
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_code text;
begin
  if exists (select 1 from public.profiles where role = 'owner') then
    raise exception 'يوجد مالك للموقع مسبقاً.' using errcode = 'P0001', hint = 'OWNER_EXISTS';
  end if;
  update public.invites set revoked_at = now() where role = 'owner' and used_at is null and revoked_at is null;
  v_code := upper(encode(extensions.gen_random_bytes(10), 'hex'));
  insert into public.invites(code_hash, role, note, expires_at)
  values (encode(extensions.digest(v_code, 'sha256'), 'hex'), 'owner', 'دعوة المالك الأول', now() + interval '3 days');
  return substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5) || '-' || substr(v_code, 11, 5) || '-' || substr(v_code, 16, 5);
end $$;

-- ---------- بوابة التسجيل (تستدعيها دالة Edge «signup» فقط بمفتاح الخدمة، لا المتصفح) ----------
-- تنشئ الدالة الحساب مؤكَّد البريد من جهة السيرفر، فلا يتوقف التسجيل على إعداد «Confirm email».
-- هنا: حد لكل عنوان شبكة (30 محاولة بالساعة) + فحص: التسجيل مفتوح أو الدعوة صالحة (يرجع ok:false بدل الخطأ كي تُحسب المحاولة). المشغّل on_auth_user_created يبقى الحَكَم الأخير.
create or replace function public.signup_gate(p_ip text, p_code text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  k text := 'a:' || encode(extensions.digest(btrim(coalesce(nullif(p_ip, ''), 'unknown')) || coalesce(public._setting('ip_salt') #>> '{}', ''), 'sha256'), 'hex');
  n int; v_inv public.invites;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform public._fail('FORBIDDEN', 'هذه الدالة داخلية.');
  end if;
  select count(*) into n from public.rate_events where key = k and action = 'signup' and at > now() - interval '1 hour';
  if n >= 30 then perform public._fail('RATE_LIMITED', 'محاولات تسجيل كثيرة من نفس الشبكة. حاول بعد قليل.'); end if;
  insert into public.rate_events(key, action) values (k, 'signup');
  if random() < 0.02 then delete from public.rate_events where at < now() - interval '2 days'; end if;
  if v_code <> '' then
    select * into v_inv from public.invites
     where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex') and used_at is null and revoked_at is null and expires_at > now();
    if not found or (v_inv.role = 'owner' and exists (select 1 from public.profiles where role = 'owner')) then
      return jsonb_build_object('ok', false, 'code', 'INVITE_INVALID', 'message', 'رمز الدعوة غير صالح أو مستعمل أو منتهي.');
    end if;
  elsif not public._setting_bool('open_signup', true) then
    return jsonb_build_object('ok', false, 'code', 'SIGNUP_CLOSED', 'message', 'التسجيل مغلق. تحتاج رمز دعوة من الإدارة.');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- معلومات التسجيل للواجهة (تُستدعى قبل التسجيل لإظهار رسالة واضحة) ----------
create or replace function public.signup_status(p_code text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')); v_inv public.invites;
begin
  if v_code = '' then
    return jsonb_build_object('open', public._setting_bool('open_signup', true), 'invite', null);
  end if;
  perform public._rate('invite_check', 15, 600);
  select * into v_inv from public.invites
   where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex')
     and used_at is null and revoked_at is null and expires_at > now();
  if not found or (v_inv.role = 'owner' and exists (select 1 from public.profiles where role = 'owner')) then
    return jsonb_build_object('open', public._setting_bool('open_signup', true), 'invite', jsonb_build_object('valid', false));
  end if;
  return jsonb_build_object('open', public._setting_bool('open_signup', true), 'invite', jsonb_build_object('valid', true, 'role', v_inv.role));
end $$;

-- ---------- معلومات عامة عن الموقع ----------
create or replace function public.site_info() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'name', public._setting('site_name'),
    'open_signup', public._setting_bool('open_signup', true),
    'comments_enabled', public._setting_bool('comments_enabled', true),
    'has_owner', exists (select 1 from public.profiles where role = 'owner'),
    'genres', coalesce((select jsonb_agg(name order by sort, name) from public.genres), '[]'::jsonb),
    'messages_enabled', public._setting_bool('messages_enabled', true),
    'reels_enabled', public._setting_bool('reels_enabled', true),
    'reels_who', coalesce(public._setting('reels_who') #>> '{}', 'everyone'),
    'owner_team_name', coalesce(nullif(public._setting('owner_team_name') #>> '{}', ''), 'فريق المالك'),
    'age_gate', public._setting_bool('age_gate_on', true),
    'wm', jsonb_build_object('on', public._setting_bool('wm_on', true), 'scope', coalesce(public._setting('wm_scope') #>> '{}', 'all'),
        'text', coalesce(public._setting('wm_text') #>> '{}', ''), 'image', coalesce(public._setting('wm_image') #>> '{}', ''),
        'pos', coalesce(public._setting('wm_pos') #>> '{}', 'br'), 'opacity', public._setting_num('wm_opacity', 0.35), 'size', public._setting_num('wm_size', 20)),
    'skin_picker_all', public._setting_bool('skin_picker_all', false),
    'pro_on', public._setting_bool('pro_on', false),
    'version', '4.7')
$$;

create or replace function public.health() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('ok', true, 'time', now(), 'version', '4.7')
$$;

-- ---------- حسابي ----------
create or replace function public.my_profile() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare p public.profiles; uid uuid := auth.uid(); v_pending int := 0; v_open_reports int := 0; v_req text; v_ai_notes int := 0;
begin
  if uid is null then return null; end if;
  select * into p from public.profiles where id = uid;
  if not found then return null; end if;
  update public.profiles set last_seen = now() where id = uid and (last_seen is null or last_seen < now() - interval '10 minutes');
  if p.role in ('owner', 'reviewer') then
    select count(*) into v_pending from (
      select id from public.mangas where status = 'pending'
      union all select id from public.chapters c where c.status = 'pending'
        and exists (select 1 from public.mangas m where m.id = c.manga_id and m.status = 'approved')) q;
    select count(*) into v_open_reports from public.reports where status in ('new', 'reviewing');
    select count(*) into v_ai_notes from public.ai_checks where notes_state = 'open';
  end if;
  select status into v_req from public.publisher_requests where user_id = uid;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'name', p.display_name, 'bio', p.bio, 'avatar', p.avatar_path,
    'team', p.team_name, 'role', p.role, 'privacy', p.privacy, 'notif_prefs', p.notif_prefs,
    'suspended', (p.suspended_until is not null and p.suspended_until > now()),
    'suspended_until', p.suspended_until, 'suspend_reason', p.suspend_reason,
    'unread', (select count(*) from public.notifications where user_id = uid and read_at is null),
    'pending_reviews', v_pending, 'open_reports', v_open_reports, 'ai_notes', v_ai_notes,
    'unread_dm', public._dm_unread(uid), 'can_post_reels', public._reel_can_post(uid), 'reel_limits', public._reel_limits(uid),
    'age_band', p.age_band, 'age_method', p.age_method, 'age_level', public._viewer_level(),
    'publisher_request', v_req, 'created_at', p.created_at,
    'email', (select email from auth.users where id = uid));
end $$;

create or replace function public.update_profile(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_user text; v_name text; v_bio text; v_team text; v_priv jsonb; v_np jsonb; v_av text; me public.profiles;
begin
  select * into me from public.profiles where id = uid;
  if p ? 'username' then
    v_user := lower(btrim(p ->> 'username'));
    if v_user !~ '^[a-z0-9_؀-ۿ]{3,24}$' then
      perform public._fail('BAD_USERNAME', 'اسم المستخدم 3 إلى 24 حرفاً: أحرف وأرقام وشرطة سفلية فقط.');
    end if;
    if exists (select 1 from public.profiles where username = v_user and id <> uid) then
      perform public._fail('USERNAME_TAKEN', 'اسم المستخدم مأخوذ، اختر غيره.');
    end if;
    update public.profiles set username = v_user where id = uid;
  end if;
  if p ? 'name' then
    v_name := btrim(p ->> 'name');
    if char_length(v_name) < 2 or char_length(v_name) > 40 then perform public._fail('BAD_NAME', 'الاسم المعروض من 2 إلى 40 حرفاً.'); end if;
    update public.profiles set display_name = v_name where id = uid;
  end if;
  if p ? 'bio' then
    v_bio := btrim(coalesce(p ->> 'bio', ''));
    if char_length(v_bio) > 500 then perform public._fail('BAD_BIO', 'النبذة 500 حرف كحد أقصى.'); end if;
    update public.profiles set bio = v_bio where id = uid;
  end if;
  if p ? 'team' then
    v_team := btrim(coalesce(p ->> 'team', ''));
    if char_length(v_team) > 60 then perform public._fail('BAD_TEAM', 'اسم الفريق 60 حرفاً كحد أقصى.'); end if;
    update public.profiles set team_name = v_team where id = uid;
  end if;
  if p ? 'avatar' then
    v_av := nullif(btrim(coalesce(p ->> 'avatar', '')), '');
    if v_av is not null and v_av not like uid::text || '/%' then perform public._fail('BAD_AVATAR', 'مسار الصورة غير صالح.'); end if;
    update public.profiles set avatar_path = v_av where id = uid;
  end if;
  if p ? 'privacy' then
    v_priv := jsonb_build_object(
      'favorites', coalesce((p -> 'privacy' ->> 'favorites')::boolean, false),
      'activity', coalesce((p -> 'privacy' ->> 'activity')::boolean, false),
      'stats', coalesce((p -> 'privacy' ->> 'stats')::boolean, true),
      'dm', coalesce((p -> 'privacy' ->> 'dm')::boolean, (select (privacy ->> 'dm')::boolean from public.profiles where id = uid), true));
    update public.profiles set privacy = v_priv where id = uid;
  end if;
  if p ? 'notif_prefs' then
    v_np := jsonb_build_object(
      'new_chapter', coalesce((p -> 'notif_prefs' ->> 'new_chapter')::boolean, true),
      'comment_reply', coalesce((p -> 'notif_prefs' ->> 'comment_reply')::boolean, true),
      'review_result', coalesce((p -> 'notif_prefs' ->> 'review_result')::boolean, true),
      'publisher_activity', coalesce((p -> 'notif_prefs' ->> 'publisher_activity')::boolean, true));
    update public.profiles set notif_prefs = v_np where id = uid;
  end if;
  return public.my_profile();
end $$;
