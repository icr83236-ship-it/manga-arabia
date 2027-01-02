-- تحديث 5.1.0: فحص العمر بالكاميرا، وجوائز Pro
-- =====================================================================
--  الجزء 19 (5.1): فحص العمر بالكاميرا، وجوائز Pro
--  • صورة الوجه لا تُرسل ولا تُحفظ: التقدير يحدث داخل الهاتف، ويصل للخادم رقم تقريبي فقط.
--    التقدير متحفظ: أقل من 16 = «أقل من 16» · من 16 إلى 22 = «16 – 17» · 23 فأكثر = «18 فأكثر».
--  • الجوائز: أيام اشتراك Pro (أسبوع / شهر / 5 أشهر / سنة). تُسحب نادراً للحساب الجديد، ويوزعها المالك.
--    إن كان Pro مغلقاً تُحفظ وتتفعّل وحدها عند فتحه.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================

-- ---------- فحص العمر ----------
create or replace function public.age_face_check(p_age numeric, p_frames int default 0) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); p public.profiles; v_band text;
begin
  if not public._setting_bool('age_gate_on', true) then perform public._fail('AGE_OFF', 'الفئات العمرية غير مفعّلة حالياً.'); end if;
  select * into p from public.profiles where id = uid for update;
  if p.role in ('owner', 'reviewer') then return jsonb_build_object('ok', true, 'age_band', p.age_band); end if;
  if p.age_band <> 'unknown' then perform public._fail('AGE_SET', 'فئتك العمرية محددة من قبل. إذا كانت غلط راسل الدعم.'); end if;
  if p_age is null or p_age < 3 or p_age > 100 or coalesce(p_frames, 0) < 8 then
    perform public._fail('BAD_SCAN', 'الفحص ما كمل زين. جرّب مرة ثانية بإضاءة أحسن.');
  end if;
  perform public._rate('age_face', 5, 86400);
  v_band := case when p_age < 16 then 'under16' when p_age < 23 then 'teen' else 'adult' end;
  update public.profiles set age_band = v_band, age_method = 'face', age_set_at = now() where id = uid;
  perform public._audit('user.age_face', 'user', uid::text, to_jsonb(p.age_band), to_jsonb(v_band), null);
  return jsonb_build_object('ok', true, 'age_band', v_band);
end $$;

-- ---------- الجوائز ----------
create table if not exists public.gifts(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  prize text not null check (prize in ('week', 'month', 'five', 'year')),
  source text not null check (source in ('random', 'owner')),
  created_by uuid,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  seen_at timestamptz
);
create index if not exists gifts_user on public.gifts(user_id, created_at desc);
create index if not exists gifts_recent on public.gifts(created_at desc);
alter table public.gifts enable row level security;
revoke all on public.gifts from anon, authenticated;

insert into public.site_settings(key, value) values
  ('gift_on', 'true'),
  -- نسبة كل جائزة من مئة حساب جديد (المجموع 6 من 100)
  ('gift_odds', '{"week": 4, "month": 1.5, "five": 0.4, "year": 0.1}'),
  ('gift_daily_cap', '5')
on conflict (key) do nothing;

create or replace function public._gift_days(p text) returns int
language sql immutable as $$ select case p when 'week' then 7 when 'month' then 30 when 'five' then 150 when 'year' then 365 end $$;
create or replace function public._gift_name(p text) returns text
language sql immutable as $$ select case p when 'week' then 'أسبوع' when 'month' then 'شهر' when 'five' then '5 أشهر' when 'year' then 'سنة' end $$;

-- تفعيل الجوائز المحفوظة لعضو (فقط عندما يكون Pro مفتوحاً)
create or replace function public._gift_apply(p_uid uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare g public.gifts;
begin
  if not public._setting_bool('pro_on', false) then return; end if;
  for g in select * from public.gifts where user_id = p_uid and applied_at is null order by created_at for update loop
    perform public._pro_extend(p_uid, public._gift_days(g.prize));
    update public.gifts set applied_at = now() where id = g.id;
  end loop;
end $$;

create or replace function public._gift_give(p_uid uuid, p_prize text, p_source text, p_by uuid) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_id uuid; v_on boolean := public._setting_bool('pro_on', false);
begin
  insert into public.gifts(user_id, prize, source, created_by) values (p_uid, p_prize, p_source, p_by) returning id into v_id;
  perform public._gift_apply(p_uid);
  perform public._notify(p_uid, 'system', '🎁 ربحت ' || public._gift_name(p_prize) || ' Pro مجاناً',
    case when v_on then 'اشتراكك Pro صار فعّالاً.' else 'محفوظة لك، وتتفعّل وحدها أول ما يفتح قسم Pro.' end,
    case when v_on then '#/pro' else '#/me' end);
  return v_id;
end $$;

-- سحب الحساب الجديد: نادر، وبحد أقصى يومي حتى لا تُستغل بحسابات كثيرة
create or replace function public._gift_draw(p_uid uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare odds jsonb; r numeric; acc numeric := 0; k text;
begin
  if not public._setting_bool('gift_on', true) then return; end if;
  if (select count(*) from public.gifts where source = 'random' and created_at > now() - interval '1 day') >= public._setting_int('gift_daily_cap', 5) then return; end if;
  odds := coalesce(public._setting('gift_odds'), '{"week": 4, "month": 1.5, "five": 0.4, "year": 0.1}'::jsonb);
  r := random() * 100;
  foreach k in array array['year', 'five', 'month', 'week'] loop
    acc := acc + coalesce((odds ->> k)::numeric, 0);
    if r < acc then perform public._gift_give(p_uid, k, 'random', null); return; end if;
  end loop;
end $$;

create or replace function public._tg_gift_new_account() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if new.role = 'user' then
    begin
      perform public._gift_draw(new.id);
    exception when others then null; -- الجائزة لا تمنع التسجيل أبداً
    end;
  end if;
  return new;
end $$;
drop trigger if exists mw_gift_new_account on public.profiles;
create trigger mw_gift_new_account after insert on public.profiles for each row execute function public._tg_gift_new_account();

-- عند فتح Pro تتفعّل كل الجوائز المحفوظة
create or replace function public._tg_gift_pro_on() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare u uuid;
begin
  if new.key = 'pro_on' and new.value = 'true'::jsonb then
    for u in select distinct user_id from public.gifts where applied_at is null loop
      perform public._gift_apply(u);
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists mw_gift_pro_on on public.site_settings;
create trigger mw_gift_pro_on after insert or update on public.site_settings for each row execute function public._tg_gift_pro_on();

-- جوائزي: التي لم تُعرض بعد، والمحفوظة بانتظار فتح Pro
create or replace function public.gift_mine() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  perform public._gift_apply(uid);
  return jsonb_build_object(
    'new', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'prize', prize, 'source', source, 'applied', applied_at is not null) order by created_at)
                       from public.gifts where user_id = uid and seen_at is null), '[]'::jsonb),
    'saved', coalesce((select jsonb_agg(prize order by created_at) from public.gifts where user_id = uid and applied_at is null), '[]'::jsonb));
end $$;

create or replace function public.gift_seen(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  update public.gifts set seen_at = now() where id = p_id and user_id = uid and seen_at is null;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.gift_admin() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return jsonb_build_object(
    'on', public._setting_bool('gift_on', true),
    'odds', coalesce(public._setting('gift_odds'), '{}'::jsonb),
    'cap', public._setting_int('gift_daily_cap', 5),
    'pro_on', public._setting_bool('pro_on', false),
    'total', (select count(*) from public.gifts),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('prize', g.prize, 'source', g.source, 'at', g.created_at, 'applied', g.applied_at is not null, 'user', public._user_brief(p)) order by g.created_at desc)
        from (select * from public.gifts order by created_at desc limit 40) g join public.profiles p on p.id = g.user_id), '[]'::jsonb));
end $$;

create or replace function public.gift_config(p_on boolean, p_week numeric, p_month numeric, p_five numeric, p_year numeric, p_cap int) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); odds jsonb;
begin
  if p_on is null or p_week is null or p_month is null or p_five is null or p_year is null
     or least(p_week, p_month, p_five, p_year) < 0 or p_week + p_month + p_five + p_year > 100 then
    perform public._fail('BAD_VALUE', 'النسب من 0 إلى 100، ومجموعها لا يتجاوز 100.');
  end if;
  if p_cap is null or p_cap < 0 or p_cap > 1000 then perform public._fail('BAD_VALUE', 'الحد اليومي من 0 إلى 1000.'); end if;
  odds := jsonb_build_object('week', p_week, 'month', p_month, 'five', p_five, 'year', p_year);
  insert into public.site_settings(key, value, updated_by) values ('gift_on', to_jsonb(p_on), uid), ('gift_odds', odds, uid), ('gift_daily_cap', to_jsonb(p_cap), uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  perform public._audit('gift.config', 'setting', 'gift', null, jsonb_build_object('on', p_on, 'odds', odds, 'cap', p_cap), null);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.gift_grant(p_username text, p_prize text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); p public.profiles;
begin
  if public._gift_days(p_prize) is null then perform public._fail('BAD_VALUE', 'اختر الجائزة.'); end if;
  select * into p from public.profiles where username = lower(btrim(replace(coalesce(p_username, ''), '@', '')));
  if not found then perform public._fail('NOT_FOUND', 'لا يوجد عضو بهذا الاسم.'); end if;
  perform public._gift_give(p.id, p_prize, 'owner', uid);
  perform public._audit('gift.grant', 'user', p.id::text, null, jsonb_build_object('prize', p_prize), null);
  return jsonb_build_object('ok', true, 'name', p.display_name, 'applied', public._setting_bool('pro_on', false));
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
                          'age_face_check','gift_mine','gift_seen','gift_admin','gift_config','gift_grant',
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
