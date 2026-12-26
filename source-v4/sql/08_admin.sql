-- =====================================================================
--  الجزء 8: لوحة المالك. كل دالة هنا تتحقق من دور المالك داخل القاعدة وتسجّل في سجل العمليات.
-- =====================================================================

create or replace function public.admin_users(p_q text default '', p_role text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 30; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int; v_q text := public._like_esc(lower(btrim(coalesce(p_q, ''))));
begin
  perform public._need_role('owner');
  select count(*) into total from public.profiles p join auth.users u on u.id = p.id
   where (p_role = 'all' or p.role = p_role)
     and (v_q = '' or lower(p.display_name) like '%' || v_q || '%' or p.username like '%' || v_q || '%' or lower(u.email) like '%' || v_q || '%');
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'username', x.username, 'name', x.display_name, 'email', x.email, 'role', x.role, 'created_at', x.created_at, 'last_seen', x.last_seen,
      'suspended', x.suspended_until is not null and x.suspended_until > now(), 'suspended_until', x.suspended_until, 'suspend_reason', x.suspend_reason,
      'age_band', x.age_band, 'age_method', x.age_method,
      'mangas', (select count(*) from public.mangas where publisher_id = x.id),
      'comments', (select count(*) from public.comments where user_id = x.id)) order by x.created_at desc), '[]') into items from (
    select p.*, u.email from public.profiles p join auth.users u on u.id = p.id
     where (p_role = 'all' or p.role = p_role)
       and (v_q = '' or lower(p.display_name) like '%' || v_q || '%' or p.username like '%' || v_q || '%' or lower(u.email) like '%' || v_q || '%')
     order by p.created_at desc limit v_per offset v_off) x;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.admin_set_role(p_user uuid, p_role text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); t public.profiles;
begin
  if p_role not in ('reviewer', 'publisher', 'user') then perform public._fail('BAD_ROLE', 'رتبة غير صالحة. رتبة المالك لا تُمنح.'); end if;
  select * into t from public.profiles where id = p_user for update;
  if not found then perform public._fail('NOT_FOUND', 'المستخدم غير موجود.'); end if;
  if t.role = 'owner' then perform public._fail('FORBIDDEN', 'لا يمكن تغيير رتبة المالك.'); end if;
  perform set_config('mw.priv', '1', true);
  update public.profiles set role = p_role where id = p_user;
  perform public._audit('user.role', 'user', p_user::text, jsonb_build_object('role', t.role), jsonb_build_object('role', p_role), p_reason);
  perform public._notify(p_user, 'system', 'تغيّرت رتبتك', 'رتبتك الآن: ' || case p_role when 'reviewer' then 'مراجع' when 'publisher' then 'ناشر' else 'مستخدم' end, null);
  return jsonb_build_object('ok', true, 'role', p_role);
end $$;

-- p_hours: 0 = رفع الإيقاف، null = إيقاف مفتوح
create or replace function public.admin_suspend(p_user uuid, p_hours int, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); t public.profiles; v_until timestamptz;
begin
  select * into t from public.profiles where id = p_user for update;
  if not found then perform public._fail('NOT_FOUND', 'المستخدم غير موجود.'); end if;
  if t.role = 'owner' then perform public._fail('FORBIDDEN', 'لا يمكن إيقاف المالك.'); end if;
  if coalesce(p_hours, 1) <> 0 and char_length(btrim(coalesce(p_reason, ''))) < 3 then perform public._fail('REASON_REQUIRED', 'اكتب سبب الإيقاف.'); end if;
  v_until := case when p_hours is null then now() + interval '100 years' when p_hours = 0 then null else now() + make_interval(hours => least(p_hours, 24 * 365)) end;
  perform set_config('mw.priv', '1', true);
  update public.profiles set suspended_until = v_until, suspend_reason = case when v_until is null then null else btrim(p_reason) end where id = p_user;
  perform public._audit(case when v_until is null then 'user.unsuspend' else 'user.suspend' end, 'user', p_user::text,
    jsonb_build_object('suspended_until', t.suspended_until), jsonb_build_object('suspended_until', v_until), p_reason);
  return jsonb_build_object('ok', true, 'suspended_until', v_until);
end $$;

-- ---------- الدعوات ----------
create or replace function public.invite_create(p_role text, p_note text default '', p_days int default 7) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); v_code text; v_id uuid; v_exp timestamptz;
begin
  if p_role not in ('reviewer', 'publisher', 'user') then perform public._fail('BAD_ROLE', 'رتبة الدعوة غير صالحة.'); end if;
  v_exp := now() + make_interval(days => least(greatest(coalesce(p_days, 7), 1), 90));
  v_code := upper(encode(extensions.gen_random_bytes(10), 'hex'));
  insert into public.invites(code_hash, role, note, created_by, expires_at)
  values (encode(extensions.digest(v_code, 'sha256'), 'hex'), p_role, left(btrim(coalesce(p_note, '')), 80), uid, v_exp) returning id into v_id;
  perform public._audit('invite.create', 'invite', v_id::text, null, jsonb_build_object('role', p_role), p_note);
  return jsonb_build_object('id', v_id, 'role', p_role, 'expires_at', v_exp,
    'code', substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5) || '-' || substr(v_code, 11, 5) || '-' || substr(v_code, 16, 5));
end $$;

create or replace function public.invite_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'role', i.role, 'note', i.note, 'created_at', i.created_at, 'expires_at', i.expires_at,
      'used', i.used_at is not null, 'used_by', (select display_name from public.profiles where id = i.used_by), 'revoked', i.revoked_at is not null,
      'expired', i.used_at is null and i.revoked_at is null and i.expires_at <= now()) order by i.created_at desc)
    from (select * from public.invites order by created_at desc limit 100) i), '[]'::jsonb);
end $$;

create or replace function public.invite_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  update public.invites set revoked_at = now() where id = p_id and used_at is null and revoked_at is null;
  perform public._audit('invite.revoke', 'invite', p_id::text, null, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- طلبات الانضمام كناشر ----------
create or replace function public.pubreq_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', r.user_id, 'name', p.display_name, 'username', p.username, 'message', r.message, 'status', r.status, 'at', r.created_at, 'note', r.decision_note) order by (r.status = 'pending') desc, r.created_at desc)
    from (select * from public.publisher_requests order by created_at desc limit 100) r join public.profiles p on p.id = r.user_id), '[]'::jsonb);
end $$;

create or replace function public.pubreq_decide(p_user uuid, p_approve boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); r public.publisher_requests;
begin
  select * into r from public.publisher_requests where user_id = p_user for update;
  if not found or r.status <> 'pending' then perform public._fail('NOT_FOUND', 'لا يوجد طلب معلّق لهذا المستخدم.'); end if;
  if not p_approve and char_length(btrim(coalesce(p_note, ''))) < 3 then perform public._fail('REASON_REQUIRED', 'اكتب سبب الرفض.'); end if;
  update public.publisher_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = uid, decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '') where user_id = p_user;
  if p_approve then
    perform set_config('mw.priv', '1', true);
    update public.profiles set role = 'publisher' where id = p_user and role = 'user';
  end if;
  perform public._audit('pubreq.' || case when p_approve then 'approve' else 'reject' end, 'user', p_user::text, null, null, p_note);
  perform public._notify(p_user, 'system', case when p_approve then 'تم قبول طلبك كناشر' else 'لم يُقبل طلب النشر' end,
    case when p_approve then 'يمكنك الآن إضافة مانجا من لوحة الناشر.' else coalesce(nullif(btrim(p_note), ''), '') end, case when p_approve then '#/dash' else null end);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- إعدادات الموقع ----------
create or replace function public.settings_get() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return (select jsonb_object_agg(key, value) from public.site_settings where key <> 'ip_salt');
end $$;

create or replace function public.settings_set(p_key text, p_value jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); old jsonb; v jsonb := p_value;
begin
  if p_key not in ('site_name', 'open_signup', 'review_chapters', 'required_approvals', 'min_pages', 'max_pages', 'comments_enabled',
                   'trust_purple_min', 'trust_green_min', 'trust_purple_rate', 'trust_green_rate', 'trust_red_strikes',
                   'messages_enabled', 'reels_enabled', 'reels_who', 'reels_per_day', 'ai_review', 'ai_autopublish', 'ai_daily_pages',
                   'reel_pages_user', 'reel_pages_pub', 'reel_pages_top', 'reel_video_user', 'reel_video_mid', 'reel_video_top', 'reel_video_mb', 'reel_videos_per_day', 'owner_team_name',
                   'age_gate_on', 'age_unverified_level', 'wm_on', 'wm_scope', 'wm_text', 'wm_image', 'wm_pos', 'wm_opacity', 'wm_size', 'profanity_words', 'skin_picker_all', 'pro_on', 'pro_price', 'pro_howto') then
    perform public._fail('BAD_KEY', 'إعداد غير معروف.');
  end if;
  if p_key in ('open_signup', 'comments_enabled', 'messages_enabled', 'reels_enabled', 'ai_autopublish', 'age_gate_on', 'wm_on', 'skin_picker_all', 'pro_on') and jsonb_typeof(v) <> 'boolean' then perform public._fail('BAD_VALUE', 'القيمة يجب أن تكون تشغيل أو إيقاف.'); end if;
  if p_key = 'review_chapters' and (v #>> '{}') not in ('all', 'new_only') then perform public._fail('BAD_VALUE', 'قيمة غير صالحة.'); end if;
  if p_key = 'reels_who' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('everyone', 'publishers')) then perform public._fail('BAD_VALUE', 'قيمة غير صالحة.'); end if;
  if p_key = 'ai_review' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('on', 'off')) then perform public._fail('BAD_VALUE', 'قيمة غير صالحة.'); end if;
  if p_key = 'reels_per_day' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 50 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 1 إلى 50.'); end if;
  if p_key = 'ai_daily_pages' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 50 and 50000 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 50 إلى 50000.'); end if;
  if p_key in ('reel_pages_user', 'reel_pages_pub', 'reel_pages_top') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 4 and 50 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 4 إلى 50 صفحة.'); end if;
  if p_key in ('reel_video_user', 'reel_video_mid', 'reel_video_top') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 10 and 1800 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 10 ثوانٍ إلى 1800 ثانية (30 دقيقة).'); end if;
  if p_key = 'reel_video_mb' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 5 and 50 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 5 إلى 50 ميغابايت (50 هو سقف الخطة المجانية).'); end if;
  if p_key = 'reel_videos_per_day' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 20 or (v #>> '{}')::numeric <> trunc((v #>> '{}')::numeric)) then perform public._fail('BAD_VALUE', 'من 1 إلى 20.'); end if;
  if p_key = 'owner_team_name' and (jsonb_typeof(v) <> 'string' or char_length(btrim(v #>> '{}')) not between 2 and 40) then perform public._fail('BAD_VALUE', 'الاسم من 2 إلى 40 حرفاً.'); end if;
  if p_key = 'site_name' and (jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') not between 2 and 40) then perform public._fail('BAD_VALUE', 'اسم الموقع من 2 إلى 40 حرفاً.'); end if;
  if p_key in ('required_approvals') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 5) then perform public._fail('BAD_VALUE', 'من 1 إلى 5.'); end if;
  if p_key in ('min_pages') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 50) then perform public._fail('BAD_VALUE', 'من 1 إلى 50.'); end if;
  if p_key in ('max_pages') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 5 and 500) then perform public._fail('BAD_VALUE', 'من 5 إلى 500.'); end if;
  if p_key in ('trust_purple_min', 'trust_green_min', 'trust_red_strikes') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 1 and 500) then perform public._fail('BAD_VALUE', 'قيمة رقمية من 1 إلى 500.'); end if;
  if p_key in ('trust_purple_rate', 'trust_green_rate') and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0.1 and 1) then perform public._fail('BAD_VALUE', 'نسبة من 0.1 إلى 1.'); end if;
  if p_key = 'age_unverified_level' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not in (0, 1)) then perform public._fail('BAD_VALUE', 'القيمة 0 (نظيف فقط) أو 1 (حتى 16+).'); end if;
  if p_key = 'wm_scope' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('all', 'external')) then perform public._fail('BAD_VALUE', 'قيمة غير صالحة.'); end if;
  if p_key = 'wm_pos' and (jsonb_typeof(v) <> 'string' or (v #>> '{}') not in ('br', 'bl', 'tr', 'tl', 'c', 'tile')) then perform public._fail('BAD_VALUE', 'موضع غير صالح.'); end if;
  if p_key = 'wm_text' and (jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 40) then perform public._fail('BAD_VALUE', 'نص العلامة 40 حرفاً كحد أقصى.'); end if;
  if p_key = 'wm_image' and (jsonb_typeof(v) <> 'string' or ((v #>> '{}') <> '' and not public._ext_url_ok(v #>> '{}'))) then perform public._fail('BAD_VALUE', 'رابط الشعار يجب أن يبدأ بـ https:// (أو اتركه فارغاً).'); end if;
  if p_key = 'wm_opacity' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 0.05 and 1) then perform public._fail('BAD_VALUE', 'الشفافية من 0.05 إلى 1.'); end if;
  if p_key = 'wm_size' and (jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric not between 5 and 60) then perform public._fail('BAD_VALUE', 'الحجم من 5 إلى 60.'); end if;
  if p_key = 'profanity_words' and (jsonb_typeof(v) <> 'array' or jsonb_array_length(v) > 500
      or exists (select 1 from jsonb_array_elements(v) e where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 2 and 30)) then
    perform public._fail('BAD_VALUE', 'قائمة كلمات (حتى 500 كلمة، كل كلمة من 2 إلى 30 حرفاً).');
  end if;
  if p_key = 'pro_price' and (jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 40) then perform public._fail('BAD_VALUE', 'السعر 40 حرفاً كحد أقصى.'); end if;
  if p_key = 'pro_howto' and (jsonb_typeof(v) <> 'string' or char_length(v #>> '{}') > 600) then perform public._fail('BAD_VALUE', 'طريقة الدفع 600 حرف كحد أقصى.'); end if;
  select value into old from public.site_settings where key = p_key;
  insert into public.site_settings(key, value, updated_by) values (p_key, v, uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = uid;
  perform public._audit('settings.' || p_key, 'setting', p_key, to_jsonb(old), v, null);
  -- تغيير عتبات الثقة يسري فوراً على كل الناشرين، لا عند قرارهم القادم فقط
  if p_key like 'trust\_%' then perform public._recompute_trust(id) from public.profiles where role = 'publisher'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.genre_set(p_name text, p_remove boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); v_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_name) < 2 or char_length(v_name) > 40 then perform public._fail('BAD_NAME', 'اسم التصنيف من 2 إلى 40 حرفاً.'); end if;
  if p_remove then
    if exists (select 1 from public.mangas where v_name = any(genres)) then perform public._fail('IN_USE', 'التصنيف مستخدم في مانجا موجودة ولا يمكن حذفه.'); end if;
    delete from public.genres where name = v_name;
  else
    insert into public.genres(name, sort) values (v_name, (select coalesce(max(sort), 0) + 1 from public.genres)) on conflict do nothing;
  end if;
  perform public._audit('genre.' || case when p_remove then 'remove' else 'add' end, 'genre', v_name, null, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- الناشرون والموثوقية ----------
create or replace function public.admin_publishers(p_q text default '', p_trust text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 30; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int; v_q text := public._like_esc(lower(btrim(coalesce(p_q, ''))));
begin
  perform public._need_role('owner', 'reviewer');
  select count(*) into total from public.profiles p where p.role = 'publisher' and (p_trust = 'all' or coalesce(p.trust_override, p.trust_auto) = p_trust)
     and (v_q = '' or lower(p.display_name) like '%' || v_q || '%' or p.username like '%' || v_q || '%');
  select coalesce(jsonb_agg(public._pub_block(x.id) || jsonb_build_object('mangas', (select count(*) from public.mangas where publisher_id = x.id)) order by x.created_at desc), '[]') into items from (
    select * from public.profiles p where p.role = 'publisher' and (p_trust = 'all' or coalesce(p.trust_override, p.trust_auto) = p_trust)
       and (v_q = '' or lower(p.display_name) like '%' || v_q || '%' or p.username like '%' || v_q || '%')
     order by p.created_at desc limit v_per offset v_off) x;
  return jsonb_build_object('items', items, 'total', total);
end $$;

-- تعديل الموثوقية يدوياً (المالك فقط، بسبب مكتوب). p_level = null يعيد الحساب التلقائي.
create or replace function public.trust_override(p_user uuid, p_level text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); t public.profiles; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if p_level is not null and p_level not in ('white', 'purple', 'green', 'red') then perform public._fail('BAD_LEVEL', 'مستوى غير صالح.'); end if;
  if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'سبب التعديل إلزامي (5 أحرف على الأقل).'); end if;
  select * into t from public.profiles where id = p_user for update;
  if not found or t.role <> 'publisher' then perform public._fail('NOT_FOUND', 'هذا ليس حساب ناشر.'); end if;
  perform set_config('mw.priv', '1', true);
  update public.profiles set trust_override = p_level, trust_override_reason = case when p_level is null then null else v_reason end,
         trust_override_by = uid, trust_override_at = now() where id = p_user;
  perform public._audit('trust.override', 'user', p_user::text, jsonb_build_object('override', t.trust_override, 'auto', t.trust_auto), jsonb_build_object('override', p_level), v_reason);
  return jsonb_build_object('ok', true, 'trust', coalesce(p_level, t.trust_auto));
end $$;

-- ---------- المانجا والفصول (إدارة) ----------
create or replace function public.admin_manga_list(p_q text default '', p_status text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 30; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int; v_q text := public._like_esc(public._norm(p_q));
begin
  perform public._need_role('owner');
  select count(*) into total from public.mangas m where (p_status = 'all' or m.status = p_status) and (v_q = '' or m.search_text like '%' || v_q || '%');
  select coalesce(jsonb_agg(public._mcard(m) || jsonb_build_object('status', m.status, 'archive_kind', m.archive_kind, 'created_at', m.created_at,
      'pending_chapters', (select count(*) from public.chapters c where c.manga_id = m.id and c.status = 'pending')) order by m.created_at desc), '[]') into items from (
    select * from public.mangas m where (p_status = 'all' or m.status = p_status) and (v_q = '' or m.search_text like '%' || v_q || '%')
     order by m.created_at desc limit v_per offset v_off) m;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.admin_manga_action(p_id uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); m public.mangas; v_reason text := btrim(coalesce(p_reason, ''));
begin
  select * into m from public.mangas where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  if p_action = 'feature' or p_action = 'unfeature' then
    if m.status <> 'approved' then perform public._fail('BAD_STATE', 'يمكن تمييز المانجا المنشورة فقط.'); end if;
    update public.mangas set featured = (p_action = 'feature') where id = p_id;
  elsif p_action = 'archive' then
    if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'سبب الأرشفة إلزامي.'); end if;
    if m.status = 'archived' then perform public._fail('BAD_STATE', 'المانجا في الأرشيف أصلاً.'); end if;
    update public.mangas set status = 'archived', archive_kind = 'deleted', archive_reason = v_reason, archived_at = now(), archived_by = uid, featured = false where id = p_id;
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
    values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'archived', v_reason);
    perform public._notify(m.publisher_id, 'review_result', 'نُقلت «' || m.title || '» للأرشيف', 'السبب: ' || v_reason, '#/dash/manga/' || m.id::text);
  else
    perform public._fail('BAD_ACTION', 'إجراء غير معروف.');
  end if;
  perform public._audit('manga.' || p_action, 'manga', p_id::text, jsonb_build_object('status', m.status, 'featured', m.featured), null, v_reason);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_chapter_action(p_id uuid, p_action text, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); c public.chapters; m public.mangas; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if p_action not in ('archive', 'restore') then perform public._fail('BAD_ACTION', 'إجراء غير معروف.'); end if;
  if p_action = 'archive' and char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'سبب الإجراء إلزامي.'); end if;
  select * into c from public.chapters where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الفصل غير موجود.'); end if;
  select * into m from public.mangas where id = c.manga_id;
  if p_action = 'archive' then
    update public.chapters set status = 'archived', reject_reason = v_reason where id = p_id;
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
    values ('chapter', c.id, m.title || ' — الفصل ' || public._num(c.number), m.id, m.publisher_id, uid, 'archived', v_reason);
    perform public._audit('chapter.archive', 'chapter', p_id::text, jsonb_build_object('status', c.status), jsonb_build_object('status', 'archived'), v_reason);
    perform public._notify(m.publisher_id, 'review_result', 'أُخفي فصل من «' || m.title || '»', 'السبب: ' || v_reason, '#/dash/manga/' || m.id::text);
  else
    if c.status <> 'archived' then perform public._fail('BAD_STATE', 'هذا الفصل ليس في الأرشيف.'); end if;
    if m.status = 'archived' then perform public._fail('BAD_STATE', 'المانجا نفسها مؤرشفة؛ استعدها من الأرشيف أولاً.'); end if;
    if exists (select 1 from public.chapters x where x.manga_id = c.manga_id and x.language = c.language and x.number = c.number and x.status <> 'archived' and x.id <> c.id) then
      perform public._fail('DUP_NUMBER', 'يوجد الآن فصل آخر بنفس الرقم واللغة في هذه المانجا، فلا يمكن استعادة هذا الفصل.');
    end if;
    update public.chapters set status = 'pending', reject_reason = null where id = p_id;
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
    values ('chapter', c.id, m.title || ' — الفصل ' || public._num(c.number), m.id, m.publisher_id, uid, 'restored', 'أُعيد من الأرشيف للمراجعة');
    perform public._audit('chapter.restore', 'chapter', p_id::text, jsonb_build_object('status', 'archived'), jsonb_build_object('status', 'pending'), nullif(v_reason, ''));
    perform public._notify(m.publisher_id, 'review_result', 'أُعيد فصل من «' || m.title || '» إلى المراجعة', 'سيُراجَع الفصل من جديد قبل ظهوره للقرّاء.', '#/dash/manga/' || m.id::text);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- سجل العمليات والإحصاءات ----------
create or replace function public.audit_list(p_page int default 1, p_action text default '', p_actor uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 40; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 40; items jsonb; total int;
begin
  perform public._need_role('owner');
  select count(*) into total from public.audit_log a where (coalesce(p_action, '') = '' or a.action like p_action || '%') and (p_actor is null or a.actor_id = p_actor);
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'actor', a.actor_name, 'actor_id', a.actor_id, 'role', a.actor_role, 'action', a.action, 'target_type', a.target_type, 'target_id', a.target_id,
      'before', a.before, 'after', a.after, 'reason', a.reason, 'at', a.created_at) order by a.id desc), '[]') into items from (
    select * from public.audit_log a where (coalesce(p_action, '') = '' or a.action like p_action || '%') and (p_actor is null or a.actor_id = p_actor)
     order by a.id desc limit v_per offset v_off) a;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return jsonb_build_object(
    'users', (select jsonb_object_agg(role, n) from (select role, count(*) n from public.profiles group by role) q),
    'mangas', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.mangas group by status) q),
    'chapters', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from public.chapters group by status) q),
    'pending_manga', (select count(*) from public.mangas where status = 'pending'),
    'pending_chapters', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where c.status = 'pending' and m.status = 'approved'),
    'open_reports', (select count(*) from public.reports where status in ('new', 'reviewing')),
    'comments', (select count(*) from public.comments),
    'hidden_comments', (select count(*) from public.comments where hidden),
    'ratings', (select count(*) from public.ratings),
    'views_total', (select coalesce(sum(views), 0) from public.mangas),
    'views_7d', (select coalesce(sum(views), 0) from public.daily_views where day >= current_date - 7),
    'signups_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'publisher_requests', (select count(*) from public.publisher_requests where status = 'pending'),
    'trust', (select coalesce(jsonb_object_agg(t, n), '{}') from (select coalesce(trust_override, trust_auto) t, count(*) n from public.profiles where role = 'publisher' group by 1) q));
end $$;

-- حالة الخادم (للمالك): حجم القاعدة والتخزين ونشاط حديث
create or replace function public.admin_health() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_storage bigint := 0;
begin
  perform public._need_role('owner');
  begin
    select coalesce(sum((metadata ->> 'size')::bigint), 0) into v_storage from storage.objects;
  exception when others then v_storage := null;
  end;
  return jsonb_build_object(
    'ok', true, 'time', now(),
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', v_storage,
    'storage_files', (select count(*) from storage.objects),
    'actions_last_hour', (select count(*) from public.rate_events where at > now() - interval '1 hour'),
    'last_audit', (select max(created_at) from public.audit_log),
    'last_signup', (select max(created_at) from public.profiles),
    'ai', public._ai_stats(),
    'reels', (select count(*) from public.reels),
    'messages', (select count(*) from public.dm_messages),
    'version', '4.1');
end $$;
