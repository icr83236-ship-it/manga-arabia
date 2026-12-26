-- =====================================================================
--  الجزء 2: دوال مساعدة داخلية (لا يستطيع أحد استدعاءها من الخارج)
-- =====================================================================

-- رمي خطأ برسالة عربية ورمز برمجي (يقرأه التطبيق من hint)
create or replace function public._fail(p_code text, p_msg text) returns void
language plpgsql as $$
begin
  raise exception '%', p_msg using errcode = 'P0001', hint = p_code;
end $$;

-- تطبيع النص العربي للبحث: توحيد الألف والياء والتاء المربوطة وحذف التشكيل
create or replace function public._norm(t text) returns text
language sql immutable as $$
  select lower(btrim(regexp_replace(
    translate(coalesce(t, ''), 'أإآٱىةؤئ', 'اااايهوي'),
    '[ً-ٰٟـ]', '', 'g')))
$$;

-- يحوّل نص بحث المستخدم إلى نص حرفي داخل LIKE (فلا تعمل % و _ كرموز بحث خاصة)
create or replace function public._like_esc(t text) returns text
language sql immutable as $$
  select replace(replace(replace(coalesce(t, ''), '\', '\\'), '%', '\%'), '_', '\_')
$$;

create or replace function public._setting(p_key text) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select value from public.site_settings where key = p_key
$$;
create or replace function public._setting_int(p_key text, p_def int) returns int
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select (value #>> '{}')::int from public.site_settings where key = p_key), p_def)
$$;
create or replace function public._setting_num(p_key text, p_def numeric) returns numeric
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select (value #>> '{}')::numeric from public.site_settings where key = p_key), p_def)
$$;
create or replace function public._setting_bool(p_key text, p_def boolean) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select (value #>> '{}')::boolean from public.site_settings where key = p_key), p_def)
$$;

-- دور المستخدم الحالي (null للزائر). الموقوف يُعامل كزائر في الصلاحيات الإدارية.
create or replace function public._role() returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select role from public.profiles
   where id = auth.uid() and (suspended_until is null or suspended_until <= now())
$$;
create or replace function public._is_staff() returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(public._role() in ('owner', 'reviewer'), false)
$$;

-- 4.3: مستوى القارئ للمحتوى: 0 نظيف فقط، 1 حتى 16+، 2 كل شيء. الطاقم يرى كل شيء. غير الموثّق يأخذ age_unverified_level.
create or replace function public._viewer_level() returns int
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare p public.profiles; v_def int := least(greatest(public._setting_int('age_unverified_level', 0), 0), 1);
begin
  if not public._setting_bool('age_gate_on', true) then return 2; end if;
  select * into p from public.profiles where id = auth.uid() and (suspended_until is null or suspended_until <= now());
  if found then
    if p.role in ('owner', 'reviewer') or p.age_band = 'adult' then return 2; end if;
    if p.age_band = 'teen' then return 1; end if;
    if p.age_band = 'under16' then return 0; end if;
  end if;
  return v_def;
end $$;

-- 4.3: تغطية الشتائم بالأسود (للقارئ دون 16 أو غير الموثّق). القائمة من إعداد profanity_words ويعدّلها المالك.
create or replace function public._pf_norm(t text) returns text
language sql immutable as $$
  select regexp_replace(lower(regexp_replace(translate(coalesce(t, ''), 'أإآٱىةؤئ', 'اااايهوي'), '[\u064B-\u065F\u0670\u0640]', '', 'g')), '(.)\1+', '\1', 'g')
$$;
create or replace function public._mask_text(p_text text, p_lvl int) returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare words text[]; v_out text := ''; r record; n text; bad boolean; i int;
begin
  if p_text is null or p_text = '' or coalesce(p_lvl, 0) >= 1 then return p_text; end if;
  select coalesce(array_agg(public._pf_norm(btrim(w))), '{}') into words
    from jsonb_array_elements_text(case when jsonb_typeof(public._setting('profanity_words')) = 'array' then public._setting('profanity_words') else '[]'::jsonb end) w
   where btrim(w) <> '';
  if cardinality(words) = 0 then return p_text; end if;
  for r in select m[1] as piece from regexp_matches(p_text, '([A-Za-z0-9\u0600-\u06FF]+|[^A-Za-z0-9\u0600-\u06FF]+)', 'g') as m loop
    n := public._pf_norm(r.piece); bad := false; i := 0;
    -- نجرّب الكلمة كما هي ثم بعد نزع السوابق (و، ف، ب، ل، ك، ال) حتى 3 مرات
    loop
      if n = any(words) then bad := true; exit; end if;
      exit when i >= 3 or char_length(n) <= 2;
      if left(n, 2) = 'ال' then n := substr(n, 3);
      elsif left(n, 1) in ('و', 'ف', 'ب', 'ل', 'ك') then n := substr(n, 2);
      else exit; end if;
      i := i + 1;
    end loop;
    v_out := v_out || case when bad then repeat('█', char_length(r.piece)) else r.piece end;
  end loop;
  return v_out;
end $$;

-- يتأكد أن المستخدم مسجّل وحسابه فعّال وغير موقوف
create or replace function public._need_user() returns uuid
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare u uuid := auth.uid(); p public.profiles;
begin
  if u is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  select * into p from public.profiles where id = u;
  if not found then perform public._fail('NO_PROFILE', 'هذا الحساب غير مفعّل.'); end if;
  if p.suspended_until is not null and p.suspended_until > now() then
    perform public._fail('SUSPENDED', 'حسابك موقوف مؤقتاً' || case when p.suspend_reason is not null and p.suspend_reason <> '' then ': ' || p.suspend_reason else '.' end);
  end if;
  return u;
end $$;

-- مسجَّل الدخول وله ملف شخصي، حتى لو كان موقوفاً (للقراءة وشؤون حسابه الخاصة: مكتبته، موضع قراءته، إشعاراته)
create or replace function public._need_login() returns uuid
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare u uuid := auth.uid();
begin
  if u is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not exists (select 1 from public.profiles where id = u) then perform public._fail('NO_PROFILE', 'هذا الحساب غير مفعّل.'); end if;
  return u;
end $$;

create or replace function public._need_role(variadic p_roles text[]) returns uuid
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare u uuid := public._need_user(); r text;
begin
  select role into r from public.profiles where id = u;
  if not (r = any(p_roles)) then
    perform public._fail('FORBIDDEN', 'ما عندك صلاحية لتنفيذ هذا الإجراء.');
  end if;
  return u;
end $$;

-- بصمة مجهولة للزائر (للحد من الإساءة فقط، لا تُخزَّن عناوين IP)
create or replace function public._ident() returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare h jsonb; ip text;
begin
  if auth.uid() is not null then return 'u:' || auth.uid()::text; end if;
  begin h := nullif(current_setting('request.headers', true), '')::jsonb; exception when others then h := null; end;
  ip := coalesce(split_part(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', h ->> 'x-real-ip', 'unknown'), ',', 1), 'unknown');
  return 'a:' || encode(extensions.digest(btrim(ip) || coalesce(public._setting('ip_salt') #>> '{}', ''), 'sha256'), 'hex');
end $$;

-- حد معدّل: يرمي خطأ إذا تجاوز المستخدم/الزائر العدد المسموح خلال المدة
create or replace function public._rate(p_action text, p_max int, p_secs int) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare k text := public._ident(); n int;
begin
  select count(*) into n from public.rate_events where key = k and action = p_action and at > now() - make_interval(secs => p_secs);
  if n >= p_max then
    perform public._fail('RATE_LIMITED', 'محاولات كثيرة بوقت قصير. انتظر قليلاً وأعد المحاولة.');
  end if;
  insert into public.rate_events(key, action) values (k, p_action);
  if random() < 0.02 then delete from public.rate_events where at < now() - interval '2 days'; end if;
end $$;

-- نسخة لا ترمي خطأ: ترجع false إذا تجاوز الحد (لتتبّع المشاهدات)
create or replace function public._rate_soft(p_action text, p_max int, p_secs int) returns boolean
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare k text := public._ident(); n int;
begin
  select count(*) into n from public.rate_events where key = k and action = p_action and at > now() - make_interval(secs => p_secs);
  if n >= p_max then return false; end if;
  insert into public.rate_events(key, action) values (k, p_action);
  return true;
end $$;

-- سجل العمليات الإدارية
create or replace function public._audit(p_action text, p_type text, p_target text, p_before jsonb, p_after jsonb, p_reason text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = auth.uid();
  insert into public.audit_log(actor_id, actor_name, actor_role, action, target_type, target_id, before, after, reason)
  values (auth.uid(), p.display_name, p.role, p_action, p_type, p_target, p_before, p_after, nullif(btrim(coalesce(p_reason, '')), ''));
end $$;

-- إرسال تنبيه مع احترام تفضيلات المستخدم (النوع المعطّل لا يُرسل)
create or replace function public._notify(p_user uuid, p_type text, p_title text, p_body text, p_link text)
returns void language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare prefs jsonb;
begin
  if p_user is null then return; end if;
  select notif_prefs into prefs from public.profiles where id = p_user;
  if not found then return; end if;
  if coalesce(prefs ->> p_type, 'true') = 'false' and p_type not in ('system') then return; end if;
  insert into public.notifications(user_id, type, title, body, link) values (p_user, p_type, p_title, coalesce(p_body, ''), p_link);
end $$;

-- ---------- 4.7: من يقرأ مانجا Pro؟ ----------
-- الاشتراك متوقف أو المانجا عادية: الكل. وإلا: المالك والمراجعون وصاحب العمل ومن اشتراكه فعّال.
create or replace function public._has_sub(p_uid uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.pro_subs where user_id = p_uid and until > now())
$$;
create or replace function public._pro_ok(m public.mangas) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select not m.is_pro or not public._setting_bool('pro_on', false)
      or (auth.uid() is not null and (m.publisher_id = auth.uid() or public._is_staff() or public._has_sub(auth.uid())))
$$;

-- ---------- بطاقة مانجا مختصرة (JSON) ----------
create or replace function public._mcard(m public.mangas) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'id', m.id, 'title', m.title, 'cover', m.cover_path, 'genres', to_jsonb(m.genres),
    'work_status', m.work_status, 'chapters', m.chapters_count, 'rating', m.rating_avg, 'votes', m.rating_count,
    'views', m.views, 'last_at', m.last_chapter_at, 'publisher_id', m.publisher_id,
    'publisher', (select display_name from public.profiles where id = m.publisher_id),
    'team', m.team_name, 'language', m.language, 'featured', m.featured, 'age', m.age_rating,
    'pro', m.is_pro and public._setting_bool('pro_on', false))
$$;

-- نفس البطاقة لكن من المعرّف (للاستعلامات التي تضيف أعمدة إضافية)
create or replace function public._mcard_id(p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select public._mcard(m) from public.mangas m where m.id = p_id
$$;

create or replace function public._user_brief(u public.profiles) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', u.id, 'username', u.username, 'name', u.display_name, 'avatar', u.avatar_path,
    'role', case when u.role in ('owner','reviewer') then u.role else null end)
$$;

-- ---------- موثوقية الناشر ----------
-- المقاييس تُحسب من سجل المراجعة والبلاغات المثبتة فقط
create or replace function public._pub_stats(p_pub uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare ap int; rj int; vio int; conf int; ch int; mg int; ch_pub int; rate numeric;
begin
  select count(*) filter (where final and event in ('approved','auto_approved') and target_type = 'chapter'),
         count(*) filter (where final and event = 'rejected'),
         count(*) filter (where final and event = 'rejected' and category = 'violation')
    into ap, rj, vio from public.review_log where publisher_id = p_pub;
  select count(*) into conf from public.reports where publisher_id = p_pub and status = 'confirmed';
  select count(*) filter (where status = 'published'), count(*) into ch_pub, ch
    from public.chapters c where c.manga_id in (select id from public.mangas where publisher_id = p_pub);
  select count(*) into mg from public.mangas where publisher_id = p_pub and status = 'approved';
  rate := case when ap + rj = 0 then null else round(ap::numeric / (ap + rj), 3) end;
  return jsonb_build_object('approved', ap, 'rejected', rj, 'violations', vio, 'confirmed_reports', conf,
    'strikes', vio + conf, 'acceptance', rate, 'chapters_published', ch_pub, 'chapters_total', ch, 'mangas_approved', mg);
end $$;

create or replace function public._trust_level(p_pub uuid) returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare s jsonb := public._pub_stats(p_pub); ap int := (s ->> 'approved')::int; st int := (s ->> 'strikes')::int;
        rate numeric := coalesce((s ->> 'acceptance')::numeric, 0);
begin
  if st >= public._setting_int('trust_red_strikes', 3) then return 'red'; end if;
  if ap >= public._setting_int('trust_green_min', 20) and rate >= public._setting_num('trust_green_rate', 0.85) and st = 0 then return 'green'; end if;
  if ap >= public._setting_int('trust_purple_min', 7) and rate >= public._setting_num('trust_purple_rate', 0.7) and st <= 1 then return 'purple'; end if;
  return 'white';
end $$;

create or replace function public._recompute_trust(p_pub uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform set_config('mw.priv', '1', true);
  update public.profiles set trust_auto = public._trust_level(p_pub) where id = p_pub;
  perform set_config('mw.priv', '', true);
end $$;

create or replace function public._trust_eff(p_pub uuid) returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(trust_override, trust_auto) from public.profiles where id = p_pub
$$;

-- ---------- تحديث عدّادات المانجا ----------
create or replace function public._refresh_manga(p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c int; l timestamptz;
begin
  select count(*), max(published_at) into c, l from public.chapters where manga_id = p_id and status = 'published';
  update public.mangas set chapters_count = c, last_chapter_at = l,
         published_at = case when published_at is null and status = 'approved' and c > 0 then now() else published_at end
   where id = p_id;
end $$;

-- ---------- المشغّلات ----------
create or replace function public._tg_manga_before() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  new.search_text := public._norm(new.title || ' ' || array_to_string(new.alt_titles, ' ') || ' ' || new.author || ' ' || new.artist || ' ' || new.team_name);
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists tg_manga_before on public.mangas;
create trigger tg_manga_before before insert or update on public.mangas for each row execute function public._tg_manga_before();

create or replace function public._tg_chapter_after() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if tg_op = 'DELETE' then perform public._refresh_manga(old.manga_id); return old; end if;
  perform public._refresh_manga(new.manga_id);
  return new;
end $$;
drop trigger if exists tg_chapter_after on public.chapters;
create trigger tg_chapter_after after insert or update of status, published_at or delete on public.chapters for each row execute function public._tg_chapter_after();

create or replace function public._tg_chapter_before() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists tg_chapter_before on public.chapters;
create trigger tg_chapter_before before update on public.chapters for each row execute function public._tg_chapter_before();

create or replace function public._tg_rating_after() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare mid uuid := coalesce(new.manga_id, old.manga_id);
begin
  update public.mangas m set
    rating_avg = coalesce((select round(avg(stars)::numeric, 2) from public.ratings where manga_id = mid), 0),
    rating_count = (select count(*) from public.ratings where manga_id = mid)
  where m.id = mid;
  return null;
end $$;
drop trigger if exists tg_rating_after on public.ratings;
create trigger tg_rating_after after insert or update or delete on public.ratings for each row execute function public._tg_rating_after();

create or replace function public._tg_like_after() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare cid uuid := coalesce(new.comment_id, old.comment_id);
begin
  update public.comments set likes_count = (select count(*) from public.comment_likes where comment_id = cid) where id = cid;
  return null;
end $$;
drop trigger if exists tg_like_after on public.comment_likes;
create trigger tg_like_after after insert or delete on public.comment_likes for each row execute function public._tg_like_after();

-- منع أي تغيير للدور أو الموثوقية أو الإيقاف من خارج الدوال الإدارية
-- (حتى لو حصل أحد على صلاحية كتابة بالخطأ، هذا المشغّل يوقفه)
create or replace function public._tg_profile_guard() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if coalesce(current_setting('mw.priv', true), '') <> '1' and (
       new.role is distinct from old.role
    or new.trust_override is distinct from old.trust_override
    or new.trust_auto is distinct from old.trust_auto
    or new.suspended_until is distinct from old.suspended_until) then
    raise exception 'تغيير الدور أو الإيقاف أو الموثوقية مسموح للمالك فقط عبر لوحة الإدارة.' using errcode = 'P0001', hint = 'FORBIDDEN';
  end if;
  return new;
end $$;
drop trigger if exists tg_profile_guard on public.profiles;
create trigger tg_profile_guard before update on public.profiles for each row execute function public._tg_profile_guard();
-- دور المالك لا يمكن تغييره من واجهة التطبيق أبداً
create or replace function public._tg_owner_guard() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if old.role = 'owner' and new.role <> 'owner' then
    raise exception 'دور المالك لا يمكن تغييره.' using errcode = 'P0001', hint = 'FORBIDDEN';
  end if;
  return new;
end $$;
drop trigger if exists tg_owner_guard_u on public.profiles;
create trigger tg_owner_guard_u before update on public.profiles for each row execute function public._tg_owner_guard();

-- عرض رقم الفصل بلا أصفار زائدة (2.00 → 2، 1.50 → 1.5)
create or replace function public._num(n numeric) returns text language sql immutable set search_path = public, pg_temp as $$ select trim_scale(n)::text $$;
