-- ---------- 4.7: اشتراك Pro ----------
alter table public.mangas add column if not exists is_pro boolean not null default false;
create table if not exists public.pro_subs(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  until timestamptz not null,
  updated_at timestamptz not null default now()
);
create table if not exists public.pro_codes(
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  days int not null check (days between 1 and 3660),
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  used_by uuid references public.profiles(id) on delete set null,
  used_at timestamptz,
  revoked_at timestamptz
);
create table if not exists public.pro_requests(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  method text not null default '' check (char_length(method) <= 40),
  ref text not null check (char_length(ref) between 3 and 120),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  days int,
  reason text,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists pro_requests_one_pending on public.pro_requests(user_id) where status = 'pending';

alter table public.pro_subs enable row level security;
revoke all on public.pro_subs from anon, authenticated;
alter table public.pro_codes enable row level security;
revoke all on public.pro_codes from anon, authenticated;
alter table public.pro_requests enable row level security;
revoke all on public.pro_requests from anon, authenticated;

create or replace function public._has_sub(p_uid uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.pro_subs where user_id = p_uid and until > now())
$$;

create or replace function public._pro_ok(m public.mangas) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select not m.is_pro or not public._setting_bool('pro_on', false)
      or (auth.uid() is not null and (m.publisher_id = auth.uid() or public._is_staff() or public._has_sub(auth.uid())))
$$;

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

create or replace function public.get_manga(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; pub public.profiles; uid uuid := auth.uid(); v_role text := public._role();
  v_staff boolean := coalesce(v_role in ('owner', 'reviewer'), false); v_mine boolean; v_vis boolean;
  ch jsonb; dist jsonb; sim jsonb; me jsonb := null; prog jsonb; lib jsonb; v_lvl int := public._viewer_level();
begin
  select * into m from public.mangas where id = p_id;
  if not found then return null; end if;
  v_mine := uid is not null and m.publisher_id = uid;
  v_vis := m.status = 'approved' and m.chapters_count > 0;
  if not v_vis and not v_staff and not v_mine then return null; end if;
  -- 4.3: محتوى أعلى من فئة القارئ: لا عنوان ولا غلاف ولا فصول، فقط إشعار بالمستوى المطلوب
  if m.age_rating > v_lvl and not v_staff and not v_mine then return jsonb_build_object('locked', true, 'need', m.age_rating); end if;
  select * into pub from public.profiles where id = m.publisher_id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'number', c.number, 'title', c.title, 'language', c.language, 'status', c.status,
      'published_at', c.published_at, 'pages', c.pages_count, 'views', c.views,
      'reason', case when v_staff or v_mine then c.reject_reason end) order by c.number desc, c.language), '[]') into ch
    from public.chapters c
   where c.manga_id = m.id and (c.status = 'published' or ((v_staff or v_mine) and c.status <> 'archived'));
  select jsonb_object_agg(s::text, coalesce(n, 0)) into dist
    from generate_series(1, 5) s left join (select stars, count(*) n from public.ratings where manga_id = m.id group by stars) r on r.stars = s;
  select coalesce(jsonb_agg(public._mcard(x)), '[]') into sim from (
    select o.* from public.mangas o
     where o.id <> m.id and o.status = 'approved' and o.chapters_count > 0 and o.age_rating <= v_lvl and o.genres && m.genres
     order by cardinality(array(select unnest(o.genres) intersect select unnest(m.genres))) desc, o.rating_avg desc, o.views desc limit 8) x;
  if uid is not null then
    select jsonb_build_object('chapter_id', rp.chapter_id, 'page', rp.page, 'number', c.number, 'updated_at', rp.updated_at)
      into prog from public.reading_progress rp join public.chapters c on c.id = rp.chapter_id
     where rp.user_id = uid and rp.manga_id = m.id;
    select jsonb_build_object('status', l.status, 'favorite', l.favorite, 'notify', l.notify) into lib
      from public.library l where l.user_id = uid and l.manga_id = m.id;
    me := jsonb_build_object(
      'rating', (select stars from public.ratings where manga_id = m.id and user_id = uid),
      'library', coalesce(lib, jsonb_build_object('status', null, 'favorite', false, 'notify', true)),
      'progress', prog,
      'read', coalesce((select jsonb_agg(chapter_id) from public.read_chapters where user_id = uid and manga_id = m.id), '[]'),
      'follows_publisher', exists (select 1 from public.user_follows where follower_id = uid and followee_id = m.publisher_id),
      'is_mine', v_mine);
  end if;
  return jsonb_build_object(
    'manga', jsonb_build_object(
      'id', m.id, 'title', m.title, 'alt_titles', to_jsonb(m.alt_titles), 'description', m.description,
      'author', m.author, 'artist', m.artist, 'genres', to_jsonb(m.genres), 'work_status', m.work_status,
      'language', m.language, 'team', m.team_name, 'extra', m.extra, 'cover', m.cover_path, 'age', m.age_rating,
      'status', case when v_staff or v_mine then m.status else 'approved' end,
      'archive_kind', case when v_staff or v_mine then m.archive_kind end,
      'archive_reason', case when v_staff or v_mine then m.archive_reason end,
      'rating', m.rating_avg, 'votes', m.rating_count, 'views', m.views, 'chapters', m.chapters_count,
      'last_at', m.last_chapter_at, 'published_at', m.published_at, 'created_at', m.created_at, 'featured', m.featured,
      'pro', m.is_pro and public._setting_bool('pro_on', false), 'is_pro', m.is_pro),
    'pro_access', public._pro_ok(m),
    'publisher', jsonb_build_object('id', pub.id, 'username', pub.username, 'name', pub.display_name, 'avatar', pub.avatar_path,
      'team', pub.team_name, 'verified', public._trust_eff(pub.id) = 'green'),
    'chapters', ch, 'rating_dist', dist, 'similar', sim, 'me', me,
    'private_view', not v_vis, 'can_edit', v_mine or v_role = 'owner', 'is_staff', v_staff);
end $$;

create or replace function public.get_chapter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c public.chapters; m public.mangas; uid uuid := auth.uid(); v_role text := public._role();
  v_staff boolean := coalesce(v_role in ('owner', 'reviewer'), false); v_mine boolean; v_vis boolean;
  pages jsonb; sib jsonb; prog jsonb; v_lvl int := public._viewer_level();
begin
  select * into c from public.chapters where id = p_id;
  if not found then return null; end if;
  select * into m from public.mangas where id = c.manga_id;
  v_mine := uid is not null and m.publisher_id = uid;
  v_vis := c.status = 'published' and m.status = 'approved';
  if not v_vis and not v_staff and not (v_mine and c.status <> 'archived') then return null; end if;
  if v_mine then v_lvl := 2; end if;
  if m.age_rating > v_lvl then return jsonb_build_object('locked', true, 'need', m.age_rating); end if;
  -- 4.7: مانجا Pro بدون اشتراك: لا صفحات ولا روابط
  if not public._pro_ok(m) then
    return jsonb_build_object('locked', true, 'pro', true, 'manga', jsonb_build_object('id', m.id, 'title', m.title),
      'chapter', jsonb_build_object('id', c.id, 'number', c.number));
  end if;
  -- صفحة أعلى من فئة القارئ: تُرسل بلا مسار ولا رابط (ولا يسمح التخزين بقراءتها أصلاً)
  select coalesce(jsonb_agg(case when age_rating > v_lvl then jsonb_build_object('path', 'locked/' || position, 'locked', true, 'need', age_rating, 'w', width, 'h', height)
      else jsonb_build_object('path', path, 'w', width, 'h', height, 'url', url, 'age', age_rating) end order by position), '[]') into pages
    from public.chapter_pages where chapter_id = c.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'title', s.title) order by s.number), '[]') into sib
    from public.chapters s where s.manga_id = m.id and s.language = c.language and (s.status = 'published' or s.id = c.id);
  if uid is not null then
    select jsonb_build_object('chapter_id', chapter_id, 'page', page) into prog from public.reading_progress where user_id = uid and manga_id = m.id and chapter_id = c.id;
  end if;
  return jsonb_build_object(
    'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'language', c.language,
      'status', case when v_staff or v_mine then c.status else 'published' end, 'published_at', c.published_at, 'pages', c.pages_count,
      'reason', case when v_staff or v_mine then c.reject_reason end),
    'manga', jsonb_build_object('id', m.id, 'title', m.title, 'cover', m.cover_path, 'publisher_id', m.publisher_id, 'external', exists (select 1 from public.chapter_pages x where x.chapter_id = c.id and x.url is not null)),
    'pages', pages, 'siblings', sib, 'progress', prog, 'preview', not v_vis);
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
  if public._is_staff() then return true; end if;
  select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = v_chapter and m.publisher_id = auth.uid() and c.status <> 'archived';
  return coalesce(ok, false);
end $$;

-- =====================================================================
--  4.7 — اشتراك Pro الشهري
--  الدفع يصل للمالك مباشرة (محفظة أو كارت)، ثم يفعّل بإحدى طريقتين:
--   1) المشترك يرسل رقم العملية من الموقع، والمالك يقبل أو يرفض.
--   2) المالك يولّد «كود تفعيل» ويبيعه، والمشترك يدخله فيتفعّل فوراً.
--  إضافة فقط: لا يحذف أي بيانات. ولا مانجا تصير Pro إلا إذا حدّدها المالك.
-- =====================================================================

-- يمدّد الاشتراك من نهايته الحالية (أو من الآن إن كان منتهياً)
create or replace function public._pro_extend(p_uid uuid, p_days int) returns timestamptz
language sql security definer set search_path = public, extensions, pg_temp as $$
  insert into public.pro_subs(user_id, until) values (p_uid, now() + make_interval(days => p_days))
  on conflict (user_id) do update set until = greatest(public.pro_subs.until, now()) + make_interval(days => p_days), updated_at = now()
  returning until
$$;

create or replace function public.pro_info() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_on boolean := public._setting_bool('pro_on', false); v_lvl int := public._viewer_level();
  v_until timestamptz; req jsonb;
begin
  if uid is not null then
    select until into v_until from public.pro_subs where user_id = uid;
    select jsonb_build_object('status', status, 'reason', reason, 'created_at', created_at) into req
      from public.pro_requests where user_id = uid order by created_at desc limit 1;
  end if;
  return jsonb_build_object(
    'on', v_on,
    'price', coalesce(public._setting('pro_price') #>> '{}', ''),
    -- رقم الدفع لا يظهر إلا للمسجّلين
    'howto', case when uid is not null then coalesce(public._setting('pro_howto') #>> '{}', '') else '' end,
    'until', v_until,
    'active', coalesce(v_until > now(), false),
    'staff', public._is_staff(),
    'request', req,
    'items', case when v_on then coalesce((select jsonb_agg(public._mcard(x) order by x.last_chapter_at desc nulls last) from (
        select * from public.mangas where is_pro and status = 'approved' and chapters_count > 0 and age_rating <= v_lvl
         order by last_chapter_at desc nulls last limit 60) x), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function public.pro_redeem(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  k public.pro_codes; v_until timestamptz;
begin
  perform public._rate('pro_redeem', 10, 3600);
  select * into k from public.pro_codes where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex') for update;
  if not found or k.revoked_at is not null then perform public._fail('BAD_CODE', 'الكود غير صحيح.'); end if;
  if k.used_at is not null then perform public._fail('USED_CODE', 'هذا الكود مستخدم من قبل.'); end if;
  update public.pro_codes set used_by = uid, used_at = now() where id = k.id;
  v_until := public._pro_extend(uid, k.days);
  return jsonb_build_object('ok', true, 'until', v_until, 'days', k.days);
end $$;

create or replace function public.pro_request(p_method text, p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_ref text := btrim(coalesce(p_ref, '')); v_method text := left(btrim(coalesce(p_method, '')), 40); v_id uuid; who text;
begin
  if not public._setting_bool('pro_on', false) then perform public._fail('PRO_OFF', 'الاشتراك غير مفعّل حالياً.'); end if;
  if char_length(v_ref) < 3 or char_length(v_ref) > 120 then perform public._fail('BAD_REF', 'اكتب رقم العملية أو رقم الهاتف الذي حوّلت منه.'); end if;
  if exists (select 1 from public.pro_requests where user_id = uid and status = 'pending') then
    perform public._fail('PENDING', 'طلبك السابق قيد المراجعة.');
  end if;
  perform public._rate('pro_request', 5, 86400);
  insert into public.pro_requests(user_id, method, ref) values (uid, v_method, v_ref) returning id into v_id;
  select display_name into who from public.profiles where id = uid;
  perform public._notify((select id from public.profiles where role = 'owner'), 'system', 'طلب اشتراك Pro', 'من ' || who, '#/admin?tab=pro');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.pro_admin() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return jsonb_build_object(
    'on', public._setting_bool('pro_on', false),
    'price', coalesce(public._setting('pro_price') #>> '{}', ''),
    'howto', coalesce(public._setting('pro_howto') #>> '{}', ''),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'method', r.method, 'ref', r.ref, 'at', r.created_at, 'user', public._user_brief(p)) order by r.created_at)
        from public.pro_requests r join public.profiles p on p.id = r.user_id where r.status = 'pending'), '[]'::jsonb),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('until', s.until, 'user', public._user_brief(p)) order by s.until)
        from (select * from public.pro_subs where until > now() order by until limit 200) s join public.profiles p on p.id = s.user_id), '[]'::jsonb),
    'subs_count', (select count(*) from public.pro_subs where until > now()),
    'codes', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'days', k.days, 'note', k.note, 'at', k.created_at) order by k.created_at desc)
        from (select * from public.pro_codes where used_at is null and revoked_at is null order by created_at desc limit 100) k), '[]'::jsonb),
    'mangas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'is_pro', x.is_pro) order by x.is_pro desc, x.title)
        from (select id, title, is_pro from public.mangas where status = 'approved' and chapters_count > 0 order by is_pro desc, last_chapter_at desc nulls last limit 300) x), '[]'::jsonb));
end $$;

create or replace function public.pro_decide(p_id uuid, p_approve boolean, p_days int default 30, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); r public.pro_requests; v_days int := least(greatest(coalesce(p_days, 30), 1), 3660);
  v_reason text := left(btrim(coalesce(p_reason, '')), 200);
begin
  select * into r from public.pro_requests where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الطلب غير موجود.'); end if;
  if r.status <> 'pending' then perform public._fail('DECIDED', 'تم البتّ في هذا الطلب سابقاً.'); end if;
  update public.pro_requests set status = case when p_approve then 'approved' else 'rejected' end,
     days = case when p_approve then v_days end, reason = nullif(v_reason, ''), decided_by = uid, decided_at = now() where id = p_id;
  if p_approve then
    perform public._pro_extend(r.user_id, v_days);
    perform public._notify(r.user_id, 'system', 'تفعّل اشتراكك Pro', 'استمتع بالقراءة لمدة ' || v_days || ' يوماً.', '#/pro');
  else
    perform public._notify(r.user_id, 'system', 'لم يُقبل طلب الاشتراك', coalesce(nullif(v_reason, ''), 'تأكد من رقم العملية وأعد الإرسال.'), '#/pro');
  end if;
  perform public._audit(case when p_approve then 'pro.approve' else 'pro.reject' end, 'user', r.user_id::text, null, jsonb_build_object('days', v_days), v_reason);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.pro_codes_create(p_count int default 1, p_days int default 30, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); v_n int := least(greatest(coalesce(p_count, 1), 1), 50);
  v_days int := least(greatest(coalesce(p_days, 30), 1), 3660); v_code text; out text[] := '{}';
begin
  for i in 1..v_n loop
    v_code := upper(encode(extensions.gen_random_bytes(8), 'hex'));
    insert into public.pro_codes(code_hash, days, note, created_by)
    values (encode(extensions.digest(v_code, 'sha256'), 'hex'), v_days, left(btrim(coalesce(p_note, '')), 80), uid);
    out := out || (substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4) || '-' || substr(v_code, 13, 4));
  end loop;
  perform public._audit('pro.codes', 'setting', 'pro', null, jsonb_build_object('count', v_n, 'days', v_days), p_note);
  return jsonb_build_object('codes', to_jsonb(out), 'days', v_days);
end $$;

create or replace function public.pro_code_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  update public.pro_codes set revoked_at = now() where id = p_id and used_at is null and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- منح أو إيقاف اشتراك لعضو باسم المستخدم (days = 0 يوقفه)
create or replace function public.pro_grant(p_username text, p_days int) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare p public.profiles; v_until timestamptz; v_days int := least(greatest(coalesce(p_days, 30), 0), 3660);
begin
  perform public._need_role('owner');
  select * into p from public.profiles where username = lower(btrim(replace(coalesce(p_username, ''), '@', '')));
  if not found then perform public._fail('NOT_FOUND', 'لا يوجد عضو بهذا الاسم.'); end if;
  if v_days = 0 then
    delete from public.pro_subs where user_id = p.id;
  else
    v_until := public._pro_extend(p.id, v_days);
    perform public._notify(p.id, 'system', 'تفعّل اشتراكك Pro', 'استمتع بالقراءة لمدة ' || v_days || ' يوماً.', '#/pro');
  end if;
  perform public._audit(case when v_days = 0 then 'pro.revoke' else 'pro.grant' end, 'user', p.id::text, null, jsonb_build_object('days', v_days), null);
  return jsonb_build_object('ok', true, 'until', v_until, 'name', p.display_name);
end $$;

create or replace function public.manga_set_pro(p_manga uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  update public.mangas set is_pro = coalesce(p_on, false) where id = p_manga;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  perform public._audit(case when p_on then 'manga.pro' else 'manga.unpro' end, 'manga', p_manga::text, null, null, null);
  return jsonb_build_object('ok', true, 'on', coalesce(p_on, false));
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
                           'reel_list','reel_get','reel_view','reel_comments','pro_info'];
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
