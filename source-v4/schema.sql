-- =====================================================================
--  عالم المانجا v4 — قاعدة البيانات (Supabase / PostgreSQL)
--  الجزء 1: الجداول والفهارس والمشغّلات
--  كل الصلاحيات تُفرض هنا في القاعدة، وليس في المتصفح.
-- =====================================================================
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------- إعدادات الموقع ----------
create table if not exists public.site_settings(
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- ---------- الحسابات ----------
create table if not exists public.profiles(
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_؀-ۿ]{3,24}$'),
  display_name text not null check (char_length(display_name) between 2 and 40),
  bio text not null default '' check (char_length(bio) <= 500),
  avatar_path text,
  team_name text not null default '' check (char_length(team_name) <= 60),
  role text not null default 'user' check (role in ('owner','reviewer','publisher','user')),
  suspended_until timestamptz,
  suspend_reason text,
  trust_auto text not null default 'white' check (trust_auto in ('white','purple','green','red')),
  trust_override text check (trust_override in ('white','purple','green','red')),
  trust_override_reason text,
  trust_override_by uuid,
  trust_override_at timestamptz,
  privacy jsonb not null default '{"favorites":false,"activity":false,"stats":true}',
  notif_prefs jsonb not null default '{}',
  created_at timestamptz not null default now(),
  last_seen timestamptz
);
-- مالك واحد فقط في كل الموقع، مفروض بالقاعدة
-- 4.3: الفئة العمرية للحساب (unknown = لم تُوثَّق بعد، فيرى المحتوى النظيف فقط ما لم يغيّر المالك إعداد age_unverified_level)
alter table public.profiles add column if not exists age_band text not null default 'unknown';
alter table public.profiles add column if not exists age_method text;
alter table public.profiles add column if not exists age_set_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_age_band_chk') then
    alter table public.profiles add constraint profiles_age_band_chk check (age_band in ('unknown','under16','teen','adult'));
  end if;
end $$;
create unique index if not exists profiles_single_owner on public.profiles ((role)) where role = 'owner';
create index if not exists profiles_role_idx on public.profiles(role);
create index if not exists profiles_name_trgm on public.profiles using gin (lower(display_name) extensions.gin_trgm_ops);

-- ---------- دعوات التسجيل (التسجيل مغلق إلا بدعوة أو إذا فتحه المالك) ----------
create table if not exists public.invites(
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  role text not null check (role in ('owner','reviewer','publisher','user')),
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_by uuid,
  used_at timestamptz,
  revoked_at timestamptz
);

create table if not exists public.genres(
  name text primary key,
  sort int not null default 0
);

-- ---------- المانجا ----------
create table if not exists public.mangas(
  id uuid primary key default gen_random_uuid(),
  publisher_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  alt_titles text[] not null default '{}',
  description text not null default '' check (char_length(description) <= 3000),
  author text not null default '' check (char_length(author) <= 80),
  artist text not null default '' check (char_length(artist) <= 80),
  genres text[] not null default '{}',
  work_status text not null default 'ongoing' check (work_status in ('ongoing','completed','hiatus')),
  language text not null default 'ar' check (char_length(language) between 2 and 12),
  team_name text not null default '' check (char_length(team_name) <= 60),
  extra jsonb not null default '{}',
  cover_path text,
  status text not null default 'draft' check (status in ('draft','pending','changes_requested','approved','archived')),
  archive_kind text check (archive_kind in ('rejected','deleted')),
  archive_reason text,
  archived_at timestamptz,
  archived_by uuid,
  submitted_at timestamptz,
  approved_at timestamptz,
  published_at timestamptz,
  featured boolean not null default false,
  views bigint not null default 0,
  chapters_count int not null default 0,
  last_chapter_at timestamptz,
  rating_avg numeric(3,2) not null default 0,
  rating_count int not null default 0,
  search_text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists mangas_pub_idx on public.mangas(publisher_id);
create index if not exists mangas_status_idx on public.mangas(status);
create index if not exists mangas_visible_last on public.mangas(last_chapter_at desc) where status = 'approved' and chapters_count > 0;
create index if not exists mangas_visible_pub on public.mangas(published_at desc) where status = 'approved' and chapters_count > 0;
create index if not exists mangas_genres_gin on public.mangas using gin (genres);
create index if not exists mangas_search_trgm on public.mangas using gin (search_text extensions.gin_trgm_ops);

-- ---------- الفصول ----------
create table if not exists public.chapters(
  id uuid primary key default gen_random_uuid(),
  manga_id uuid not null references public.mangas(id) on delete cascade,
  number numeric(8,2) not null check (number >= 0),
  title text not null default '' check (char_length(title) <= 120),
  language text not null default 'ar' check (char_length(language) between 2 and 12),
  status text not null default 'draft' check (status in ('draft','pending','changes_requested','published','rejected','archived')),
  reject_reason text,
  pages_count int not null default 0,
  pages_digest text,
  submitted_at timestamptz,
  published_at timestamptz,
  views bigint not null default 0,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- منع تكرار رقم الفصل لنفس المانجا واللغة
create unique index if not exists chapters_unique_num on public.chapters(manga_id, language, number) where status <> 'archived';
create index if not exists chapters_manga_idx on public.chapters(manga_id, status);
create index if not exists chapters_pub_idx on public.chapters(published_at desc) where status = 'published';
create index if not exists chapters_status_idx on public.chapters(status, submitted_at);
create index if not exists chapters_digest_idx on public.chapters(pages_digest) where pages_digest is not null;

create table if not exists public.chapter_pages(
  id uuid primary key default gen_random_uuid(),
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  position int not null check (position >= 1),
  path text not null unique,
  width int, height int, bytes int,
  hash text not null,
  url text,   -- 4.2: صفحة مستضافة على سيرفر خارجي (https). عندها path اسم داخلي فقط ولا ملف في التخزين
  unique (chapter_id, position) deferrable initially deferred
);
alter table public.chapter_pages add column if not exists url text;
-- 4.3: الفئة العمرية للمحتوى: 0 للجميع، 1 من 16، 2 من 18. على المانجا كلها وعلى كل صفحة على حدة.
alter table public.mangas add column if not exists age_rating smallint not null default 0;
alter table public.chapter_pages add column if not exists age_rating smallint not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mangas_age_rating_chk') then
    alter table public.mangas add constraint mangas_age_rating_chk check (age_rating between 0 and 2);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'chapter_pages_age_rating_chk') then
    alter table public.chapter_pages add constraint chapter_pages_age_rating_chk check (age_rating between 0 and 2);
  end if;
end $$;
create index if not exists chapter_pages_ch on public.chapter_pages(chapter_id, position);

-- ---------- سجل المراجعة (كل القرارات، لا يُحذف) ----------
create table if not exists public.review_log(
  id bigserial primary key,
  target_type text not null check (target_type in ('manga','chapter')),
  target_id uuid not null,
  target_title text,
  manga_id uuid,
  publisher_id uuid,
  actor_id uuid,
  event text not null check (event in ('submitted','resubmitted','approved','rejected','changes_requested','restored','archived','deleted','auto_approved')),
  reason text,
  category text check (category in ('quality','violation','incomplete','other')),
  final boolean not null default false,
  created_at timestamptz not null default now(),
  constraint reason_required check (event not in ('rejected','changes_requested') or char_length(btrim(coalesce(reason,''))) >= 5)
);
create index if not exists review_log_target on public.review_log(target_type, target_id, created_at);
create index if not exists review_log_pub on public.review_log(publisher_id, created_at desc);

-- ---------- التقييم ----------
create table if not exists public.ratings(
  manga_id uuid not null references public.mangas(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (manga_id, user_id)
);

-- ---------- التعليقات ----------
create table if not exists public.comments(
  id uuid primary key default gen_random_uuid(),
  manga_id uuid references public.mangas(id) on delete cascade,
  reel_id uuid,   -- 4.2: تعليقات الريلز (يُربط بمفتاح أجنبي في ملف الريلز). تعليق المانجا: manga_id، وتعليق الريل: reel_id
  chapter_id uuid references public.chapters(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  parent_id uuid references public.comments(id) on delete cascade,
  root_id uuid references public.comments(id) on delete cascade,
  depth smallint not null default 0 check (depth between 0 and 3),
  body text not null check (char_length(body) between 1 and 2000),
  hidden boolean not null default false,
  hidden_by uuid,
  hidden_reason text,
  hidden_at timestamptz,
  deleted_at timestamptz,
  edited_at timestamptz,
  likes_count int not null default 0,
  created_at timestamptz not null default now()
);
-- ترقية من 4.1: عمود الريل، والمانجا لم تعد إلزامية (إضافات فقط، لا تمس تعليقاً موجوداً)
alter table public.comments add column if not exists reel_id uuid;
alter table public.comments alter column manga_id drop not null;
create index if not exists comments_target on public.comments(manga_id, chapter_id, created_at desc) where root_id is null;
create index if not exists comments_root on public.comments(root_id, created_at);
create index if not exists comments_user on public.comments(user_id, created_at desc);
create table if not exists public.comment_likes(
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

-- ---------- البلاغات ----------
create table if not exists public.reports(
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  target_type text not null check (target_type in ('publisher','manga','chapter','comment')),
  target_id uuid not null,
  target_label text,
  manga_id uuid,
  publisher_id uuid,
  reason text not null check (reason in ('missing_pages','duplicate_pages','bad_translation','violation','abusive_comment','other')),
  details text not null default '' check (char_length(details) <= 1500),
  evidence text not null default '' check (char_length(evidence) <= 600),
  status text not null default 'new' check (status in ('new','reviewing','confirmed','unconfirmed','closed')),
  handled_by uuid,
  handled_note text,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reports_status on public.reports(status, created_at desc);
create index if not exists reports_target on public.reports(target_type, target_id);
create index if not exists reports_pub on public.reports(publisher_id) where status = 'confirmed';

-- ---------- المكتبة والتقدّم ----------
create table if not exists public.library(
  user_id uuid not null references public.profiles(id) on delete cascade,
  manga_id uuid not null references public.mangas(id) on delete cascade,
  status text check (status in ('later','reading','completed','dropped')),
  favorite boolean not null default false,
  notify boolean not null default true,
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, manga_id)
);
create index if not exists library_manga on public.library(manga_id) where notify;
create table if not exists public.reading_progress(
  user_id uuid not null references public.profiles(id) on delete cascade,
  manga_id uuid not null references public.mangas(id) on delete cascade,
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  page int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, manga_id)
);
create table if not exists public.read_chapters(
  user_id uuid not null references public.profiles(id) on delete cascade,
  chapter_id uuid not null references public.chapters(id) on delete cascade,
  manga_id uuid not null,
  read_at timestamptz not null default now(),
  primary key (user_id, chapter_id)
);
create index if not exists read_chapters_manga on public.read_chapters(user_id, manga_id);
create table if not exists public.user_follows(
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index if not exists user_follows_followee on public.user_follows(followee_id);

-- ---------- التنبيهات ----------
create table if not exists public.notifications(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('new_chapter','comment_reply','review_result','publisher_activity','system')),
  title text not null,
  body text not null default '',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications(user_id, created_at desc);

-- ---------- الإحصاءات والحماية من الإساءة ----------
create table if not exists public.daily_views(
  manga_id uuid not null references public.mangas(id) on delete cascade,
  day date not null,
  views int not null default 0,
  primary key (manga_id, day)
);
create table if not exists public.rate_events(
  id bigserial primary key,
  key text not null,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists rate_events_idx on public.rate_events(key, action, at desc);

-- ---------- سجل العمليات الإدارية ----------
create table if not exists public.audit_log(
  id bigserial primary key,
  actor_id uuid,
  actor_name text,
  actor_role text,
  action text not null,
  target_type text,
  target_id text,
  before jsonb,
  after jsonb,
  reason text,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_time on public.audit_log(created_at desc);

create table if not exists public.publisher_requests(
  user_id uuid primary key references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 10 and 800),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now()
);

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

-- ---------- قفل الجداول: لا وصول مباشر أبداً، كل شيء عبر دوال محمية ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;

-- ---------- بيانات أولية ----------
insert into public.site_settings(key, value) values
  ('site_name', '"عالم المانجا"'),
  ('open_signup', 'true'),
  ('review_chapters', '"all"'),
  ('required_approvals', '1'),
  ('min_pages', '1'),
  ('max_pages', '250'),
  ('comments_enabled', 'true'),
  ('trust_purple_min', '7'),
  ('trust_green_min', '20'),
  ('trust_purple_rate', '0.7'),
  ('trust_green_rate', '0.85'),
  ('trust_red_strikes', '3'),
  ('ip_salt', to_jsonb(gen_random_uuid()::text))
on conflict (key) do nothing;

insert into public.genres(name, sort) values
  ('أكشن',1),('مغامرة',2),('كوميديا',3),('دراما',4),('فانتازيا',5),('رومانسي',6),('رعب',7),('غموض',8),
  ('خيال علمي',9),('رياضة',10),('مدرسي',11),('إيسيكاي',12),('تاريخي',13),('شونين',14),('شوجو',15),('سينين',16),
  ('جوسي',17),('سحر',18),('قتال',19),('حياة يومية',20),('نفسي',21),('خارق للطبيعة',22),('ميكا',23),('موسيقى',24),('طبخ',25)
on conflict (name) do nothing;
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
-- =====================================================================
--  الجزء 4: القراءة العامة (الزوار + المسجّلون). لا شيء غير منشور يظهر هنا.
--  شرط الظهور العام للمانجا:  status = 'approved'  و  chapters_count > 0
-- =====================================================================

create or replace function public.home_data() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare feat jsonb; trend jsonb; latest jsonb; newm jsonb; top jsonb; st jsonb; v_lvl int := public._viewer_level();
begin
  select coalesce(jsonb_agg(public._mcard(x) order by x.published_at desc), '[]') into feat from (
    select * from public.mangas where featured and status = 'approved' and chapters_count > 0 and age_rating <= v_lvl order by published_at desc limit 8) x;
  select coalesce(jsonb_agg(public._mcard_id(m.id) order by t desc, m.views desc), '[]') into trend from (
    select m.*, coalesce((select sum(d.views) from public.daily_views d where d.manga_id = m.id and d.day >= current_date - 7), 0) as t
      from public.mangas m where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
     order by t desc, m.views desc limit 12) m;
  select coalesce(jsonb_agg(jsonb_build_object(
      'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'published_at', c.published_at, 'language', c.language),
      'manga', public._mcard(m)) order by c.published_at desc), '[]') into latest from (
    select c.* from public.chapters c join public.mangas mm on mm.id = c.manga_id
     where c.status = 'published' and mm.status = 'approved' and mm.age_rating <= v_lvl order by c.published_at desc limit 24) c
    join public.mangas m on m.id = c.manga_id;
  select coalesce(jsonb_agg(public._mcard(m) order by m.published_at desc), '[]') into newm from (
    select * from public.mangas where status = 'approved' and chapters_count > 0 and age_rating <= v_lvl order by published_at desc limit 12) m;
  select coalesce(jsonb_agg(public._mcard_id(m.id) order by m.bayes desc), '[]') into top from (
    select *, (rating_avg * rating_count + 3.5 * 5) / (rating_count + 5) as bayes from public.mangas
     where status = 'approved' and chapters_count > 0 and rating_count > 0 and age_rating <= v_lvl order by bayes desc limit 12) m;
  select jsonb_build_object(
    'mangas', (select count(*) from public.mangas where status = 'approved' and chapters_count > 0),
    'chapters', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where c.status = 'published' and m.status = 'approved'),
    'publishers', (select count(distinct publisher_id) from public.mangas where status = 'approved' and chapters_count > 0)) into st;
  return jsonb_build_object('featured', feat, 'trending', trend, 'latest', latest, 'new', newm, 'top', top, 'stats', st);
end $$;

create or replace function public.search_manga(
  p_q text default '', p_genres text[] default '{}', p_status text default null, p_lang text default null,
  p_min_chapters int default 0, p_min_rating numeric default 0, p_publisher uuid default null,
  p_sort text default 'updated', p_page int default 1, p_per int default 24) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  v_q text := public._like_esc(public._norm(p_q));
  v_per int := least(greatest(coalesce(p_per, 24), 1), 60);
  v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * v_per;
  v_items jsonb; v_total int; v_lvl int := public._viewer_level();
begin
  select count(*) into v_total
    from public.mangas m left join public.profiles p on p.id = m.publisher_id
   where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
     and (v_q = '' or m.search_text like '%' || v_q || '%' or public._norm(p.display_name) like '%' || v_q || '%')
     and (coalesce(cardinality(p_genres), 0) = 0 or m.genres @> p_genres)
     and (coalesce(p_status, '') = '' or m.work_status = p_status)
     and (coalesce(p_lang, '') = '' or m.language = p_lang)
     and m.chapters_count >= coalesce(p_min_chapters, 0)
     and (coalesce(p_min_rating, 0) = 0 or (m.rating_count > 0 and m.rating_avg >= p_min_rating))
     and (p_publisher is null or m.publisher_id = p_publisher);
  select coalesce(jsonb_agg(public._mcard_id(x.id) order by x.ord), '[]') into v_items from (
    select m.*, row_number() over (order by
        case p_sort when 'rating' then (m.rating_avg * m.rating_count + 17.5) / (m.rating_count + 5) end desc nulls last,
        case p_sort when 'views' then m.views end desc nulls last,
        case p_sort when 'trending' then coalesce((select sum(d.views) from public.daily_views d where d.manga_id = m.id and d.day >= current_date - 7), 0) end desc nulls last,
        case p_sort when 'new' then extract(epoch from m.published_at) end desc nulls last,
        case when p_sort = 'alpha' then m.title end asc,
        m.last_chapter_at desc nulls last, m.id) as ord
      from public.mangas m left join public.profiles p on p.id = m.publisher_id
     where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
       and (v_q = '' or m.search_text like '%' || v_q || '%' or public._norm(p.display_name) like '%' || v_q || '%')
       and (coalesce(cardinality(p_genres), 0) = 0 or m.genres @> p_genres)
       and (coalesce(p_status, '') = '' or m.work_status = p_status)
       and (coalesce(p_lang, '') = '' or m.language = p_lang)
       and m.chapters_count >= coalesce(p_min_chapters, 0)
       and (coalesce(p_min_rating, 0) = 0 or (m.rating_count > 0 and m.rating_avg >= p_min_rating))
       and (p_publisher is null or m.publisher_id = p_publisher)
     order by ord limit v_per offset v_off) x;
  return jsonb_build_object('items', v_items, 'total', v_total, 'page', greatest(coalesce(p_page, 1), 1), 'per', v_per);
end $$;

-- ---------- صفحة المانجا ----------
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

-- ---------- صفحة الفصل (القارئ) ----------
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

-- عدّ المشاهدات (مرة واحدة لكل قارئ/فصل كل نصف ساعة)
create or replace function public.track_view(p_chapter uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare mid uuid;
begin
  select c.manga_id into mid from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = p_chapter and c.status = 'published' and m.status = 'approved';
  if not found then return; end if;
  if not public._rate_soft('view:' || p_chapter::text, 1, 1800) then return; end if;
  update public.chapters set views = views + 1 where id = p_chapter;
  update public.mangas set views = views + 1 where id = mid;
  insert into public.daily_views(manga_id, day, views) values (mid, current_date, 1)
  on conflict (manga_id, day) do update set views = public.daily_views.views + 1;
end $$;

-- ---------- التعليقات ----------
create or replace function public._comment_json(c public.comments, p_uid uuid, p_staff boolean) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'id', c.id, 'parent_id', c.parent_id, 'root_id', c.root_id, 'depth', c.depth,
    'manga_id', c.manga_id, 'reel_id', c.reel_id, 'chapter_id', c.chapter_id,
    'body', case when c.deleted_at is not null then null when c.hidden and not p_staff then null else public._mask_text(c.body, public._viewer_level()) end,
    'hidden', c.hidden, 'hidden_reason', case when p_staff then c.hidden_reason end,
    'deleted', c.deleted_at is not null, 'edited', c.edited_at is not null,
    'likes', c.likes_count, 'created_at', c.created_at,
    'liked', p_uid is not null and exists (select 1 from public.comment_likes l where l.comment_id = c.id and l.user_id = p_uid),
    'mine', p_uid is not null and c.user_id = p_uid,
    'user', (select public._user_brief(u) || jsonb_build_object('is_publisher', u.role = 'publisher') from public.profiles u where u.id = c.user_id))
$$;

create or replace function public.list_comments(p_manga uuid, p_chapter uuid default null, p_page int default 1, p_sort text default 'new') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; uid uuid := auth.uid(); v_staff boolean := public._is_staff(); v_per int := 20;
  v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; tops uuid[]; items jsonb; total int;
begin
  select * into m from public.mangas where id = p_manga;
  if not found then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if;
  if m.age_rating > public._viewer_level() and not v_staff and not (uid is not null and m.publisher_id = uid) then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if;
  if not (m.status = 'approved' and m.chapters_count > 0) and not v_staff and not (uid is not null and m.publisher_id = uid) then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0);
  end if;
  select count(*) into total from public.comments c
   where c.manga_id = p_manga and c.root_id is null and c.chapter_id is not distinct from p_chapter;
  select array_agg(id order by ord) into tops from (
    select c.id, row_number() over (order by case when p_sort = 'top' then c.likes_count end desc nulls last, c.created_at desc) ord
      from public.comments c where c.manga_id = p_manga and c.root_id is null and c.chapter_id is not distinct from p_chapter
     order by ord limit v_per offset v_off) t;
  select coalesce(jsonb_agg(public._comment_json(c, uid, v_staff) order by
      case when c.root_id is null then array_position(tops, c.id) else array_position(tops, c.root_id) end,
      c.root_id nulls first, c.created_at), '[]') into items
    from public.comments c where c.id = any(coalesce(tops, '{}')) or c.root_id = any(coalesce(tops, '{}'));
  return jsonb_build_object('items', items, 'total', total, 'page', greatest(coalesce(p_page, 1), 1), 'per', v_per);
end $$;

-- ---------- صفحة الناشر العامة ----------
create or replace function public.get_publisher(p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  p public.profiles; uid uuid := auth.uid(); v_id uuid; mangas jsonb; latest jsonb; st jsonb; v_lvl int := public._viewer_level();
begin
  begin v_id := p_ref::uuid; exception when others then v_id := null; end;
  select * into p from public.profiles where (v_id is not null and id = v_id) or (v_id is null and username = lower(p_ref));
  if not found then return null; end if;
  select coalesce(jsonb_agg(public._mcard(m) order by m.last_chapter_at desc nulls last), '[]') into mangas
    from public.mangas m where m.publisher_id = p.id and m.status = 'approved' and m.chapters_count > 0 and (m.age_rating <= v_lvl or p.id = uid);
  if jsonb_array_length(mangas) = 0 and p.role not in ('publisher', 'owner', 'reviewer') then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'published_at', c.published_at),
      'manga', public._mcard(m)) order by c.published_at desc), '[]') into latest from (
    select c.* from public.chapters c join public.mangas mm on mm.id = c.manga_id
     where mm.publisher_id = p.id and c.status = 'published' and mm.status = 'approved' and (mm.age_rating <= v_lvl or p.id = uid) order by c.published_at desc limit 8) c
    join public.mangas m on m.id = c.manga_id;
  select jsonb_build_object(
    'mangas', jsonb_array_length(mangas),
    'chapters', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where m.publisher_id = p.id and c.status = 'published' and m.status = 'approved'),
    'views', coalesce((select sum(views) from public.mangas where publisher_id = p.id and status = 'approved'), 0),
    'followers', (select count(*) from public.user_follows where followee_id = p.id),
    'rating', coalesce((select round(avg(rating_avg) filter (where rating_count > 0), 2) from public.mangas where publisher_id = p.id and status = 'approved'), 0)) into st;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_path, 'bio', p.bio,
    'team', p.team_name, 'verified', public._trust_eff(p.id) = 'green', 'joined', p.created_at,
    'stats', st, 'mangas', mangas, 'latest', latest,
    'i_follow', uid is not null and exists (select 1 from public.user_follows where follower_id = uid and followee_id = p.id),
    'role', case when p.role in ('owner', 'reviewer') then p.role end,
    'is_me', uid is not null and uid = p.id);
end $$;

-- ---------- الملف الشخصي (يحترم إعدادات الخصوصية) ----------
create or replace function public.get_profile(p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  p public.profiles; uid uuid := auth.uid(); v_id uuid; v_me boolean; fav jsonb := null; act jsonb := null; st jsonb := null; v_lvl int := public._viewer_level();
begin
  begin v_id := p_ref::uuid; exception when others then v_id := null; end;
  select * into p from public.profiles where (v_id is not null and id = v_id) or (v_id is null and username = lower(p_ref));
  if not found then return null; end if;
  v_me := uid is not null and uid = p.id;
  if v_me or coalesce((p.privacy ->> 'stats')::boolean, true) then
    st := jsonb_build_object(
      'read', (select count(*) from public.read_chapters where user_id = p.id),
      'library', (select count(*) from public.library where user_id = p.id),
      'ratings', (select count(*) from public.ratings where user_id = p.id),
      'comments', (select count(*) from public.comments where user_id = p.id and not hidden and deleted_at is null));
  end if;
  if v_me or coalesce((p.privacy ->> 'favorites')::boolean, false) then
    select coalesce(jsonb_agg(public._mcard(m) order by l.updated_at desc), '[]') into fav
      from public.library l join public.mangas m on m.id = l.manga_id
     where l.user_id = p.id and l.favorite and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl;
  end if;
  if v_me or coalesce((p.privacy ->> 'activity')::boolean, false) then
    select coalesce(jsonb_agg(a order by (a ->> 'at') desc), '[]') into act from (
      select jsonb_build_object('kind', 'rating', 'stars', r.stars, 'manga_id', m.id, 'manga', m.title, 'at', r.updated_at) a
        from public.ratings r join public.mangas m on m.id = r.manga_id
       where r.user_id = p.id and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl order by r.updated_at desc limit 8) q;
  end if;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_path, 'bio', p.bio,
    'role', case when p.role in ('owner', 'reviewer') then p.role end, 'is_publisher', p.role = 'publisher',
    'joined', p.created_at, 'stats', st, 'favorites', fav, 'activity', act,
    'followers', (select count(*) from public.user_follows where followee_id = p.id),
    'following', (select count(*) from public.user_follows where follower_id = p.id),
    'i_follow', uid is not null and exists (select 1 from public.user_follows where follower_id = uid and followee_id = p.id),
    'is_me', v_me, 'privacy', case when v_me then p.privacy end);
end $$;
-- =====================================================================
--  الجزء 5: عمليات المستخدم المسجّل (تقييم، تعليقات، مكتبة، تنبيهات، بلاغات)
-- =====================================================================

-- شرط واحد يتكرر: المانجا ظاهرة للعامة (أو المستخدم من الطاقم)
create or replace function public._manga_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.mangas where id = p_id and status = 'approved' and chapters_count > 0 and age_rating <= public._viewer_level())
$$;

-- ---------- التقييم ----------
create or replace function public.rate_manga(p_manga uuid, p_stars int) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); m public.mangas;
begin
  if p_stars is null or p_stars not between 1 and 5 then perform public._fail('BAD_STARS', 'التقييم من 1 إلى 5 نجوم.'); end if;
  if not public._manga_visible(p_manga) then perform public._fail('NOT_FOUND', 'المانجا غير متاحة.'); end if;
  perform public._rate('rate', 30, 3600);
  insert into public.ratings(manga_id, user_id, stars) values (p_manga, uid, p_stars)
  on conflict (manga_id, user_id) do update set stars = excluded.stars, updated_at = now();
  select * into m from public.mangas where id = p_manga;
  return jsonb_build_object('rating', m.rating_avg, 'votes', m.rating_count, 'mine', p_stars,
    'dist', (select jsonb_object_agg(s::text, coalesce(n, 0)) from generate_series(1, 5) s
             left join (select stars, count(*) n from public.ratings where manga_id = p_manga group by stars) r on r.stars = s));
end $$;

create or replace function public.unrate_manga(p_manga uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); m public.mangas;
begin
  delete from public.ratings where manga_id = p_manga and user_id = uid;
  select * into m from public.mangas where id = p_manga;
  return jsonb_build_object('rating', m.rating_avg, 'votes', m.rating_count, 'mine', null);
end $$;

-- ---------- التعليقات ----------
create or replace function public.add_comment(p_manga uuid, p_body text, p_chapter uuid default null, p_parent uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_user(); v_body text := btrim(coalesce(p_body, '')); par public.comments; v_depth int := 0; v_root uuid; v_parent uuid;
  c public.comments; v_staff boolean := public._is_staff(); mt public.mangas;
begin
  if not public._setting_bool('comments_enabled', true) then perform public._fail('COMMENTS_OFF', 'التعليقات متوقفة حالياً.'); end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then perform public._fail('BAD_COMMENT', 'التعليق من 1 إلى 2000 حرف.'); end if;
  select * into mt from public.mangas where id = p_manga;
  if not found or (not public._manga_visible(p_manga) and not v_staff) then perform public._fail('NOT_FOUND', 'المانجا غير متاحة.'); end if;
  if p_chapter is not null and not exists (select 1 from public.chapters where id = p_chapter and manga_id = p_manga) then
    perform public._fail('NOT_FOUND', 'الفصل غير موجود.');
  end if;
  perform public._rate('comment', 8, 120);
  if exists (select 1 from public.comments where user_id = uid and manga_id = p_manga and chapter_id is not distinct from p_chapter
             and body = v_body and created_at > now() - interval '10 minutes') then
    perform public._fail('DUPLICATE', 'أرسلت نفس التعليق قبل قليل.');
  end if;
  v_parent := p_parent;
  if p_parent is not null then
    select * into par from public.comments where id = p_parent;
    if not found or par.manga_id <> p_manga or par.chapter_id is distinct from p_chapter then perform public._fail('BAD_PARENT', 'التعليق المردود عليه غير موجود.'); end if;
    if par.hidden or par.deleted_at is not null then perform public._fail('BAD_PARENT', 'لا يمكن الرد على هذا التعليق.'); end if;
    v_root := coalesce(par.root_id, par.id);
    if par.depth >= 3 then v_parent := par.parent_id; v_depth := 3; else v_depth := par.depth + 1; end if;
  end if;
  insert into public.comments(manga_id, chapter_id, user_id, parent_id, root_id, depth, body)
  values (p_manga, p_chapter, uid, v_parent, v_root, v_depth, v_body) returning * into c;
  if par.id is not null and par.user_id <> uid then
    perform public._notify(par.user_id, 'comment_reply', 'رد جديد على تعليقك',
      (select display_name from public.profiles where id = uid) || ' ردّ على تعليقك في «' || mt.title || '».',
      case when p_chapter is not null then '#/read/' || p_chapter::text else '#/manga/' || p_manga::text end);
  end if;
  return public._comment_json(c, uid, v_staff);
end $$;

create or replace function public.edit_comment(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_body text := btrim(coalesce(p_body, '')); c public.comments;
begin
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then perform public._fail('BAD_COMMENT', 'التعليق من 1 إلى 2000 حرف.'); end if;
  select * into c from public.comments where id = p_id;
  if not found or c.user_id <> uid then perform public._fail('FORBIDDEN', 'يمكنك تعديل تعليقاتك فقط.'); end if;
  if c.hidden or c.deleted_at is not null then perform public._fail('FORBIDDEN', 'لا يمكن تعديل هذا التعليق.'); end if;
  update public.comments set body = v_body, edited_at = now() where id = p_id returning * into c;
  return public._comment_json(c, uid, false);
end $$;

-- صاحب التعليق يحذف تعليقه (إن كانت له ردود يبقى مكانه محذوفاً حتى لا ينكسر النقاش)
create or replace function public.delete_comment(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); c public.comments;
begin
  select * into c from public.comments where id = p_id;
  if not found then perform public._fail('NOT_FOUND', 'التعليق غير موجود.'); end if;
  if c.user_id <> uid and not public._is_staff() then perform public._fail('FORBIDDEN', 'يمكنك حذف تعليقاتك فقط.'); end if;
  if exists (select 1 from public.comments where parent_id = p_id) then
    update public.comments set deleted_at = now() where id = p_id;
  else
    delete from public.comments where id = p_id;
  end if;
  if c.user_id <> uid then perform public._audit('comment.delete', 'comment', p_id::text, jsonb_build_object('body', left(c.body, 200)), null, 'حذف من الطاقم'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- المستخدم يحذف حسابه نهائياً (البريد والمكتبة والتقييمات والتعليقات والمحادثات والريلز).
-- المالك وأصحاب الأعمال لا يحذفون من هنا.
-- p_prepare = true: مرحلة تمهيد: يتحقق من الشروط، ويحذف ريلات المستخدم من القاعدة، ويعيد مسارات ملفاته (صورة الحساب وصور الريلز) ليحذفها المتصفح من التخزين؛ ثم يُستدعى الحذف الفعلي.
drop function if exists public.delete_my_account();
create or replace function public.delete_my_account(p_prepare boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); p public.profiles; v_reels jsonb; v_avatars jsonb; v_videos jsonb;
begin
  select * into p from public.profiles where id = uid;
  if not found then perform public._fail('NOT_FOUND', 'الحساب غير موجود.'); end if;
  if p.role = 'owner' then perform public._fail('OWNER_CANNOT_DELETE', 'حساب المالك لا يُحذف من هنا.'); end if;
  if exists (select 1 from public.mangas where publisher_id = uid) then
    perform public._fail('HAS_WORKS', 'لديك أعمال على الموقع. تواصل مع الإدارة لحذفها أولاً ثم احذف حسابك.');
  end if;
  if coalesce(p_prepare, false) then
    select coalesce(jsonb_agg(rp.path), '[]') into v_reels from public.reel_pages rp join public.reels r on r.id = rp.reel_id where r.author_id = uid;
    select coalesce(jsonb_agg(o.name), '[]') into v_avatars from storage.objects o where o.bucket_id = 'avatars' and left(o.name, 37) = uid::text || '/';
    select coalesce(jsonb_agg(r.video_path), '[]') into v_videos from public.reels r where r.author_id = uid and r.video_path is not null;
    delete from public.reels where author_id = uid;
    return jsonb_build_object('prepared', true, 'avatars', v_avatars, 'reels', v_reels, 'videos', v_videos);
  end if;
  perform public._audit('account.self_delete', 'user', uid::text, jsonb_build_object('username', p.username, 'role', p.role), null, 'حذف ذاتي');
  delete from auth.users where id = uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.like_comment(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); c public.comments; liked boolean;
begin
  select * into c from public.comments where id = p_id and not hidden and deleted_at is null;
  if not found then perform public._fail('NOT_FOUND', 'التعليق غير موجود.'); end if;
  perform public._rate('like', 60, 600);
  if exists (select 1 from public.comment_likes where comment_id = p_id and user_id = uid) then
    delete from public.comment_likes where comment_id = p_id and user_id = uid; liked := false;
  else
    insert into public.comment_likes(comment_id, user_id) values (p_id, uid); liked := true;
  end if;
  return jsonb_build_object('liked', liked, 'likes', (select likes_count from public.comments where id = p_id));
end $$;

-- ---------- المكتبة ----------
-- p_patch: { "status": "reading"|"later"|"completed"|"dropped"|null, "favorite": bool, "notify": bool }
create or replace function public.lib_set(p_manga uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); l public.library; v_status text; v_fav boolean; v_not boolean; has_status boolean := p_patch ? 'status';
begin
  if not public._manga_visible(p_manga) and not public._is_staff() then perform public._fail('NOT_FOUND', 'المانجا غير متاحة.'); end if;
  if has_status then
    v_status := nullif(p_patch ->> 'status', '');
    if v_status is not null and v_status not in ('later', 'reading', 'completed', 'dropped') then perform public._fail('BAD_STATUS', 'حالة غير صالحة.'); end if;
  end if;
  select * into l from public.library where user_id = uid and manga_id = p_manga;
  v_fav := coalesce((p_patch ->> 'favorite')::boolean, l.favorite, false);
  v_not := coalesce((p_patch ->> 'notify')::boolean, l.notify, true);
  if not has_status then v_status := l.status; end if;
  if v_status is null and not v_fav then
    delete from public.library where user_id = uid and manga_id = p_manga;
    return jsonb_build_object('status', null, 'favorite', false, 'notify', v_not);
  end if;
  insert into public.library(user_id, manga_id, status, favorite, notify) values (uid, p_manga, v_status, v_fav, v_not)
  on conflict (user_id, manga_id) do update set status = excluded.status, favorite = excluded.favorite, notify = excluded.notify, updated_at = now();
  return jsonb_build_object('status', v_status, 'favorite', v_fav, 'notify', v_not);
end $$;

-- p_shelf: all | favorite | later | reading | completed | dropped
create or replace function public.lib_list(p_shelf text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_per int := 40; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 40; items jsonb; total int; counts jsonb; v_lvl int := public._viewer_level();
begin
  select count(*) into total from public.library l join public.mangas m on m.id = l.manga_id
   where l.user_id = uid and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
     and (p_shelf = 'all' or (p_shelf = 'favorite' and l.favorite) or l.status = p_shelf);
  select coalesce(jsonb_agg(x.j order by x.ts desc), '[]') into items from (
    select l.updated_at ts, jsonb_build_object(
      'manga', public._mcard(m), 'status', l.status, 'favorite', l.favorite, 'notify', l.notify,
      'progress', (select jsonb_build_object('chapter_id', rp.chapter_id, 'page', rp.page, 'number', c.number, 'at', rp.updated_at)
                     from public.reading_progress rp join public.chapters c on c.id = rp.chapter_id where rp.user_id = uid and rp.manga_id = m.id),
      'new_count', (select count(*) from public.chapters c2 where c2.manga_id = m.id and c2.status = 'published'
                     and c2.number > coalesce((select c3.number from public.reading_progress rp3 join public.chapters c3 on c3.id = rp3.chapter_id
                                                where rp3.user_id = uid and rp3.manga_id = m.id), -1))) j
      from public.library l join public.mangas m on m.id = l.manga_id
     where l.user_id = uid and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
       and (p_shelf = 'all' or (p_shelf = 'favorite' and l.favorite) or l.status = p_shelf)
     order by l.updated_at desc limit v_per offset v_off) x;
  select jsonb_build_object(
    'all', count(*), 'favorite', count(*) filter (where l.favorite), 'later', count(*) filter (where l.status = 'later'),
    'reading', count(*) filter (where l.status = 'reading'), 'completed', count(*) filter (where l.status = 'completed'),
    'dropped', count(*) filter (where l.status = 'dropped')) into counts
    from public.library l join public.mangas m on m.id = l.manga_id where l.user_id = uid and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl;
  return jsonb_build_object('items', items, 'total', total, 'counts', counts);
end $$;

-- «تابع القراءة»: آخر ما قرأه المستخدم
create or replace function public.continue_reading(p_limit int default 12) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('manga', public._mcard(m), 'chapter_id', rp.chapter_id, 'number', c.number, 'page', rp.page, 'at', rp.updated_at) order by rp.updated_at desc)
    from (select * from public.reading_progress where user_id = uid order by updated_at desc limit least(coalesce(p_limit, 12), 30)) rp
    join public.mangas m on m.id = rp.manga_id and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= public._viewer_level()
    join public.chapters c on c.id = rp.chapter_id and c.status = 'published'), '[]'::jsonb);
end $$;

-- حفظ مكان القراءة (يُزامَن بين الأجهزة لأنه في القاعدة)
create or replace function public.progress_save(p_manga uuid, p_chapter uuid, p_page int, p_done boolean default false) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  if not exists (select 1 from public.chapters c join public.mangas m on m.id = c.manga_id
                  where c.id = p_chapter and c.manga_id = p_manga and c.status = 'published' and m.status = 'approved') then
    return;
  end if;
  perform public._rate('progress', 240, 600);
  insert into public.reading_progress(user_id, manga_id, chapter_id, page) values (uid, p_manga, p_chapter, greatest(coalesce(p_page, 0), 0))
  on conflict (user_id, manga_id) do update set chapter_id = excluded.chapter_id, page = excluded.page, updated_at = now();
  if coalesce(p_done, false) then
    insert into public.read_chapters(user_id, chapter_id, manga_id) values (uid, p_chapter, p_manga) on conflict do nothing;
  end if;
  -- أول قراءة تضع المانجا في «قيد القراءة» إذا لم يصنّفها المستخدم
  insert into public.library(user_id, manga_id, status) values (uid, p_manga, 'reading')
  on conflict (user_id, manga_id) do update set status = 'reading', updated_at = now() where public.library.status is null or public.library.status = 'later';
end $$;

-- ---------- المتابعة ----------
create or replace function public.follow_toggle(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); on_now boolean;
begin
  if p_user = uid then perform public._fail('BAD_FOLLOW', 'لا يمكنك متابعة نفسك.'); end if;
  if not exists (select 1 from public.profiles where id = p_user) then perform public._fail('NOT_FOUND', 'المستخدم غير موجود.'); end if;
  perform public._rate('follow', 40, 600);
  if exists (select 1 from public.user_follows where follower_id = uid and followee_id = p_user) then
    delete from public.user_follows where follower_id = uid and followee_id = p_user; on_now := false;
  else
    insert into public.user_follows(follower_id, followee_id) values (uid, p_user); on_now := true;
  end if;
  return jsonb_build_object('following', on_now, 'followers', (select count(*) from public.user_follows where followee_id = p_user));
end $$;

-- ---------- التنبيهات ----------
create or replace function public.notif_list(p_page int default 1, p_unread boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_per int := 30; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30;
begin
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'type', n.type, 'title', n.title, 'body', n.body, 'link', n.link, 'read', n.read_at is not null, 'at', n.created_at) order by n.created_at desc)
      from (select * from public.notifications where user_id = uid and (not coalesce(p_unread, false) or read_at is null) order by created_at desc limit v_per offset v_off) n), '[]'),
    'unread', (select count(*) from public.notifications where user_id = uid and read_at is null),
    'total', (select count(*) from public.notifications where user_id = uid and (not coalesce(p_unread, false) or read_at is null)));
end $$;

create or replace function public.notif_read(p_ids uuid[] default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  update public.notifications set read_at = now() where user_id = uid and read_at is null and (p_ids is null or id = any(p_ids));
  return jsonb_build_object('unread', (select count(*) from public.notifications where user_id = uid and read_at is null));
end $$;

-- ---------- البلاغات (يسمح بها للزائر والمسجّل) ----------
create or replace function public.submit_report(p_type text, p_target uuid, p_reason text, p_details text default '', p_evidence text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := auth.uid(); v_details text := btrim(coalesce(p_details, '')); v_evid text := btrim(coalesce(p_evidence, ''));
  v_manga uuid; v_pub uuid; v_label text; r_id uuid;
begin
  if uid is not null then perform public._need_user(); end if;
  if p_type not in ('publisher', 'manga', 'chapter', 'comment', 'message', 'reel') then perform public._fail('BAD_TYPE', 'نوع البلاغ غير صالح.'); end if;
  if p_type = 'message' and uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if p_reason not in ('missing_pages', 'duplicate_pages', 'bad_translation', 'violation', 'abusive_comment', 'other') then perform public._fail('BAD_REASON', 'اختر سبب البلاغ.'); end if;
  if p_reason = 'other' and char_length(v_details) < 10 then perform public._fail('DETAILS_REQUIRED', 'اكتب تفاصيل البلاغ (10 أحرف على الأقل).'); end if;
  if char_length(v_details) > 1500 or char_length(v_evid) > 600 then perform public._fail('TOO_LONG', 'النص أطول من المسموح.'); end if;
  if p_type = 'publisher' then
    select id, display_name into v_pub, v_label from public.profiles where id = p_target;
  elsif p_type = 'manga' then
    select id, publisher_id, title into v_manga, v_pub, v_label from public.mangas where id = p_target and status = 'approved';
  elsif p_type = 'chapter' then
    select c.manga_id, m.publisher_id, m.title || ' — الفصل ' || public._num(c.number) into v_manga, v_pub, v_label
      from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = p_target and c.status = 'published';
  elsif p_type = 'comment' then
    select c.manga_id, c.user_id, left(c.body, 80) into v_manga, v_pub, v_label from public.comments c where c.id = p_target and not c.hidden and c.deleted_at is null;
    v_pub := null;
  elsif p_type = 'reel' then
    select left(r.title, 80) into v_label from public.reels r where r.id = p_target and r.status = 'published';
  else
    -- رسالة خاصة: يبلّغ عنها المستلم فقط (عضو بالمحادثة وليس المرسل). نص الرسالة يُحفظ كدليل لأن الطاقم لا يرى المراسلات إلا بالبلاغ.
    select 'رسالة من ' || coalesce((select display_name from public.profiles where id = dm.sender_id), '—'), left(dm.body, 600) into v_label, v_evid
      from public.dm_messages dm join public.dm_threads t on t.id = dm.thread_id
     where dm.id = p_target and dm.deleted_at is null and (t.user_a = uid or t.user_b = uid) and dm.sender_id <> uid;
  end if;
  if v_label is null then perform public._fail('NOT_FOUND', 'العنصر المُبلَّغ عنه غير موجود.'); end if;
  -- 4.2: حساب المالك لا يُبلَّغ عنه ولا عن رسائله وتعليقاته وريلاته (هو قناة الدعم). بلاغات أعمال المانجا والفصول (صفحات ناقصة...) تبقى مقبولة.
  if exists (select 1 from public.profiles pr where pr.role = 'owner' and pr.id = case p_type
       when 'publisher' then p_target
       when 'message' then (select sender_id from public.dm_messages where id = p_target)
       when 'comment' then (select user_id from public.comments where id = p_target)
       when 'reel' then (select author_id from public.reels where id = p_target) end) then
    perform public._fail('OWNER_PROTECTED', 'لا يمكن الإبلاغ عن حساب المالك. إن كانت لديك شكوى أو ملاحظة فراسله مباشرة من صفحة «الرسائل».');
  end if;
  if uid is not null and exists (select 1 from public.reports where reporter_id = uid and target_type = p_type and target_id = p_target and reason = p_reason and status in ('new', 'reviewing')) then
    perform public._fail('DUPLICATE', 'سبق أن أرسلت بلاغاً مشابهاً وهو قيد المراجعة.');
  end if;
  perform public._rate('report', case when uid is null then 5 else 15 end, 3600);
  insert into public.reports(reporter_id, target_type, target_id, target_label, manga_id, publisher_id, reason, details, evidence)
  values (uid, p_type, p_target, v_label, v_manga, v_pub, p_reason, v_details, v_evid) returning id into r_id;
  return jsonb_build_object('ok', true, 'id', r_id, 'message', 'وصل بلاغك للمراجعين. شكراً لمساعدتك في حماية المجتمع. لن يُحذف أي محتوى قبل التحقق منه.');
end $$;

-- ---------- طلب أن أصبح ناشراً ----------
create or replace function public.request_publisher(p_message text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); me public.profiles; v_msg text := btrim(coalesce(p_message, ''));
begin
  select * into me from public.profiles where id = uid;
  if me.role <> 'user' then perform public._fail('ALREADY', 'حسابك ليس بحاجة لهذا الطلب.'); end if;
  if char_length(v_msg) < 10 or char_length(v_msg) > 800 then perform public._fail('BAD_MESSAGE', 'اكتب نبذة عن خبرتك (10 إلى 800 حرف).'); end if;
  if exists (select 1 from public.publisher_requests where user_id = uid and status = 'pending') then perform public._fail('PENDING', 'طلبك السابق ما زال قيد المراجعة.'); end if;
  insert into public.publisher_requests(user_id, message, status) values (uid, v_msg, 'pending')
  on conflict (user_id) do update set message = excluded.message, status = 'pending', decided_by = null, decided_at = null, decision_note = null, created_at = now();
  return jsonb_build_object('ok', true);
end $$;
-- =====================================================================
--  الجزء 6: لوحة الناشر (مانجا، فصول، صفحات، إرسال للمراجعة)
--  الناشر يرى ويعدّل أعماله فقط. كل فحص هنا في القاعدة.
-- =====================================================================

-- يرجع المانجا إذا كانت للمستخدم الحالي (أو كان مالك الموقع)
create or replace function public._own_manga(p_id uuid, p_uid uuid) returns public.mangas
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare m public.mangas;
begin
  select * into m from public.mangas where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  if m.publisher_id <> p_uid and public._role() <> 'owner' then
    perform public._fail('FORBIDDEN', 'هذه المانجا ليست من أعمالك.');
  end if;
  return m;
end $$;

create or replace function public._own_chapter(p_id uuid, p_uid uuid) returns public.chapters
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c public.chapters; m public.mangas;
begin
  select * into c from public.chapters where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الفصل غير موجود.'); end if;
  select * into m from public.mangas where id = c.manga_id;
  if m.publisher_id <> p_uid and public._role() <> 'owner' then
    perform public._fail('FORBIDDEN', 'هذا الفصل ليس من أعمالك.');
  end if;
  return c;
end $$;

-- نشر فصل: يغيّر حالته وينبّه المتابعين
create or replace function public._publish_chapter(p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c public.chapters; m public.mangas; v_label text;
begin
  select * into c from public.chapters where id = p_id;
  select * into m from public.mangas where id = c.manga_id;
  update public.chapters set status = 'published', published_at = now(), reject_reason = null where id = p_id;
  v_label := 'الفصل ' || public._num(c.number) || case when c.title <> '' then ' — ' || c.title else '' end;
  if m.status = 'approved' then
    insert into public.notifications(user_id, type, title, body, link)
    select distinct u.id, 'new_chapter', 'فصل جديد: ' || m.title, v_label, '#/read/' || p_id::text
      from (select user_id from public.library where manga_id = m.id and notify and (favorite or status in ('reading', 'later'))
            union select follower_id from public.user_follows where followee_id = m.publisher_id) f
      join public.profiles u on u.id = f.user_id
     where u.id <> m.publisher_id and coalesce(u.notif_prefs ->> 'new_chapter', 'true') <> 'false';
  end if;
end $$;

-- ---------- لوحة الناشر ----------
create or replace function public.pub_dashboard() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); items jsonb; st jsonb;
begin
  select coalesce(jsonb_agg(j order by (j ->> 'updated_at') desc), '[]') into items from (
    select public._mcard(m) || jsonb_build_object(
        'status', m.status, 'archive_kind', m.archive_kind, 'archive_reason', m.archive_reason, 'updated_at', m.updated_at,
        'counts', (select coalesce(jsonb_object_agg(s, n), '{}') from (select status s, count(*) n from public.chapters where manga_id = m.id and status <> 'archived' group by status) q),
        'last_chapter', (select max(number) from public.chapters where manga_id = m.id and status = 'published'),
        'last_reason', (select reason from public.review_log where target_type = 'manga' and target_id = m.id and event in ('rejected', 'changes_requested') order by id desc limit 1),
        'pending_reason_chapters', (select count(*) from public.chapters where manga_id = m.id and status in ('rejected', 'changes_requested'))) j
      from public.mangas m where m.publisher_id = uid) x;
  select jsonb_build_object(
    'views', coalesce((select sum(views) from public.mangas where publisher_id = uid), 0),
    'chapters_published', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where m.publisher_id = uid and c.status = 'published'),
    'chapters_pending', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where m.publisher_id = uid and c.status = 'pending'),
    'chapters_attention', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where m.publisher_id = uid and c.status in ('rejected', 'changes_requested')),
    'followers', (select count(*) from public.user_follows where followee_id = uid),
    'rating', coalesce((select round(avg(rating_avg) filter (where rating_count > 0), 2) from public.mangas where publisher_id = uid and status = 'approved'), 0),
    'ratings', coalesce((select sum(rating_count) from public.mangas where publisher_id = uid), 0),
    'comments', (select count(*) from public.comments c join public.mangas m on m.id = c.manga_id where m.publisher_id = uid),
    'confirmed_reports', (select count(*) from public.reports where publisher_id = uid and status = 'confirmed')) into st;
  return jsonb_build_object('mangas', items, 'stats', st, 'trust', public._trust_eff(uid), 'review', public._pub_stats(uid) || jsonb_build_object('review_mode', public._setting('review_chapters')));
end $$;

create or replace function public._clean_text_array(p jsonb, p_max int, p_len int) returns text[]
language sql immutable as $$
  select coalesce(array(select distinct left(btrim(x), p_len) from jsonb_array_elements_text(coalesce(p, '[]'::jsonb)) x
                         where btrim(x) <> '' limit p_max), '{}')
$$;

-- إنشاء/تعديل مانجا. p: id?, title, alt_titles[], description, author, artist, genres[], work_status, language, team, extra{}, cover
create or replace function public.pub_save_manga(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); m public.mangas; v_id uuid; v_title text; v_genres text[]; v_alt text[]; v_extra jsonb := '{}';
  v_cover text; k text; v_new boolean := false; v_ws text; v_lang text; bad text; v_age smallint;
begin
  if p ? 'id' and nullif(p ->> 'id', '') is not null then
    m := public._own_manga((p ->> 'id')::uuid, uid);
    if m.status = 'pending' then perform public._fail('UNDER_REVIEW', 'المانجا قيد المراجعة ولا يمكن تعديلها الآن.'); end if;
    if m.status = 'archived' and m.archive_kind is distinct from 'rejected' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  else
    v_new := true;
    perform public._rate('manga_create', 20, 3600);
  end if;
  v_title := btrim(coalesce(p ->> 'title', m.title, ''));
  if char_length(v_title) < 2 or char_length(v_title) > 120 then perform public._fail('BAD_TITLE', 'اسم المانجا من 2 إلى 120 حرفاً.'); end if;
  begin v_age := coalesce(nullif(p ->> 'age_rating', '')::smallint, m.age_rating, 0); exception when others then v_age := -1; end;
  if v_age not between 0 and 2 then perform public._fail('BAD_RATING', 'الفئة العمرية غير صالحة.'); end if;
  -- بعد النشر لا يخفّض الناشر الفئة العمرية (يرفعها فقط)؛ تخفيضها للطاقم
  if not v_new and m.status = 'approved' and v_age < m.age_rating and public._role() <> 'owner' then perform public._fail('RATING_LOCKED', 'لا يمكن تخفيض الفئة العمرية بعد النشر. اطلب ذلك من الإدارة.'); end if;
  if p ? 'genres' then v_genres := public._clean_text_array(p -> 'genres', 6, 40); else v_genres := coalesce(m.genres, '{}'); end if;
  select g into bad from unnest(v_genres) g where g not in (select name from public.genres) limit 1;
  if bad is not null then perform public._fail('BAD_GENRE', 'تصنيف غير معروف: ' || bad); end if;
  v_alt := case when p ? 'alt_titles' then public._clean_text_array(p -> 'alt_titles', 5, 120) else coalesce(m.alt_titles, '{}') end;
  v_ws := coalesce(p ->> 'work_status', m.work_status, 'ongoing');
  if v_ws not in ('ongoing', 'completed', 'hiatus') then perform public._fail('BAD_STATUS', 'حالة المانجا غير صالحة.'); end if;
  v_lang := lower(btrim(coalesce(p ->> 'language', m.language, 'ar')));
  if v_lang !~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$' then perform public._fail('BAD_LANG', 'رمز اللغة غير صالح.'); end if;
  if char_length(coalesce(p ->> 'description', '')) > 3000 then perform public._fail('BAD_DESC', 'الوصف 3000 حرف كحد أقصى.'); end if;
  v_extra := coalesce(m.extra, '{}');
  if p ? 'extra' then
    v_extra := '{}';
    foreach k in array array['original_title', 'year', 'source', 'notes'] loop
      if nullif(btrim(coalesce(p -> 'extra' ->> k, '')), '') is not null then
        v_extra := v_extra || jsonb_build_object(k, left(btrim(p -> 'extra' ->> k), 200));
      end if;
    end loop;
  end if;
  if v_new then
    insert into public.mangas(publisher_id, title, alt_titles, description, author, artist, genres, work_status, language, team_name, extra, age_rating)
    values (uid, v_title, v_alt, btrim(coalesce(p ->> 'description', '')), left(btrim(coalesce(p ->> 'author', '')), 80), left(btrim(coalesce(p ->> 'artist', '')), 80),
            v_genres, v_ws, v_lang,
            left(btrim(coalesce(p ->> 'team', (select team_name from public.profiles where id = uid), '')), 60), v_extra, v_age)
    returning * into m;
  else
    update public.mangas set title = v_title, alt_titles = v_alt,
      description = btrim(coalesce(p ->> 'description', description)), author = left(btrim(coalesce(p ->> 'author', author)), 80),
      artist = left(btrim(coalesce(p ->> 'artist', artist)), 80), genres = v_genres, work_status = v_ws, language = v_lang,
      team_name = left(btrim(coalesce(p ->> 'team', team_name)), 60), extra = v_extra, age_rating = v_age
     where id = m.id returning * into m;
  end if;
  if p ? 'cover' then
    v_cover := nullif(btrim(coalesce(p ->> 'cover', '')), '');
    if v_cover is not null then
      if v_cover not like m.id::text || '/%' or not exists (select 1 from storage.objects where bucket_id = 'covers' and name = v_cover) then
        perform public._fail('BAD_COVER', 'صورة الغلاف غير صالحة أو لم تُرفع.');
      end if;
    end if;
    update public.mangas set cover_path = v_cover where id = m.id returning * into m;
  end if;
  return public._mcard(m) || jsonb_build_object('status', m.status);
end $$;

-- إرسال المانجا للمراجعة: يتطلب غلافاً ووصفاً وتصنيفاً وفصلاً حقيقياً واحداً على الأقل
create or replace function public.pub_submit_manga(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); m public.mangas; v_min int := public._setting_int('min_pages', 1); v_ready int; v_ev text; r record; v_ai jsonb := '[]'::jsonb; v_chk uuid;
begin
  m := public._own_manga(p_id, uid);
  if not (m.status in ('draft', 'changes_requested') or (m.status = 'archived' and m.archive_kind = 'rejected')) then
    perform public._fail('BAD_STATE', 'لا يمكن إرسال المانجا وهي بهذه الحالة.');
  end if;
  if m.cover_path is null then perform public._fail('NO_COVER', 'أضف صورة الغلاف أولاً.'); end if;
  if char_length(btrim(m.description)) < 20 then perform public._fail('NO_DESC', 'اكتب وصفاً للمانجا (20 حرفاً على الأقل).'); end if;
  if cardinality(m.genres) = 0 then perform public._fail('NO_GENRE', 'اختر تصنيفاً واحداً على الأقل.'); end if;
  -- الفصول الجاهزة (مسودات لها صفحات كافية) ترسل مع المانجا
  for r in select * from public.chapters where manga_id = m.id and status in ('draft', 'changes_requested', 'rejected') and pages_count >= v_min loop
    update public.chapters set status = 'pending', submitted_at = now(), reject_reason = null where id = r.id;
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event)
    values ('chapter', r.id, m.title || ' — الفصل ' || public._num(r.number), m.id, m.publisher_id, uid,
            case when exists (select 1 from public.review_log where target_type = 'chapter' and target_id = r.id) then 'resubmitted' else 'submitted' end);
  end loop;
  select count(*) into v_ready from public.chapters where manga_id = m.id and status in ('pending', 'published') and pages_count >= v_min;
  if v_ready = 0 then
    -- التراجع عن أي تغيير: نرمي خطأ فتلغى العملية كلها
    perform public._fail('NO_CHAPTERS', 'لا يمكن إرسال مانجا بدون فصل فعلي. أضف فصلاً برفع صفحاته أولاً.');
  end if;
  v_ev := case when exists (select 1 from public.review_log where target_type = 'manga' and target_id = m.id) then 'resubmitted' else 'submitted' end;
  update public.mangas set status = 'pending', submitted_at = now(), archive_kind = null, archive_reason = null, archived_at = null, archived_by = null where id = m.id;
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event)
  values ('manga', m.id, m.title, m.id, m.publisher_id, uid, v_ev);
  -- فحص الذكاء الاصطناعي: الغلاف + كل فصل بانتظار المراجعة (يتولى المتصفح تشغيله، والنتيجة تصل لاحقاً)
  v_chk := public._ai_queue('manga', m.id);
  if v_chk is not null then v_ai := v_ai || to_jsonb(v_chk); end if;
  for r in select id from public.chapters where manga_id = m.id and status = 'pending' and pages_count > 0 order by number loop
    v_chk := public._ai_queue('chapter', r.id);
    if v_chk is not null then v_ai := v_ai || to_jsonb(v_chk); end if;
  end loop;
  perform public._ai_settle(m.id);   -- فحوص سابقة سليمة لنفس المحتوى قد تكفي للنشر فوراً
  return jsonb_build_object('ok', true, 'status', (select status from public.mangas where id = m.id), 'ai', v_ai);
end $$;

-- حذف المانجا: مسودة بلا سجل مراجعة تُحذف نهائياً، وغير ذلك تنتقل للأرشيف (مخفية عن العامة)
create or replace function public.pub_delete_manga(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); m public.mangas; v_paths jsonb;
begin
  m := public._own_manga(p_id, uid);
  if m.status = 'archived' then perform public._fail('BAD_STATE', 'المانجا في الأرشيف أصلاً.'); end if;
  if m.status = 'draft' and not exists (select 1 from public.review_log where target_type = 'manga' and target_id = m.id)
     and not exists (select 1 from public.chapters where manga_id = m.id and status <> 'draft') then
    select jsonb_build_object('covers', coalesce(jsonb_agg(distinct m.cover_path) filter (where m.cover_path is not null), '[]'),
                              'pages', coalesce((select jsonb_agg(cp.path) from public.chapter_pages cp join public.chapters c on c.id = cp.chapter_id where c.manga_id = m.id), '[]')) into v_paths;
    delete from public.mangas where id = m.id;
    return jsonb_build_object('deleted', true, 'paths', v_paths);
  end if;
  update public.mangas set status = 'archived', archive_kind = 'deleted', archive_reason = 'حذفها الناشر', archived_at = now(), archived_by = uid, featured = false where id = m.id;
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
  values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'deleted', 'حذفها الناشر');
  return jsonb_build_object('deleted', false, 'archived', true);
end $$;

-- تفاصيل مانجا للناشر مع سجل المراجعة
create or replace function public.pub_manga_detail(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); m public.mangas; res jsonb;
begin
  select * into m from public.mangas where id = p_id;
  if not found then return null; end if;
  if m.publisher_id <> uid and not public._is_staff() then perform public._fail('FORBIDDEN', 'هذه المانجا ليست من أعمالك.'); end if;
  res := public.get_manga(p_id);
  return res || jsonb_build_object('ai_busy', public._ai_state('manga', m.id) in ('queued', 'checking')
        or exists (select 1 from public.chapters c where c.manga_id = m.id and c.status = 'pending' and public._ai_state('chapter', c.id) in ('queued', 'checking')),
    'archived_chapters', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'language', c.language, 'status', c.status, 'pages', c.pages_count, 'reason', c.reject_reason) order by c.number)
        from public.chapters c where c.manga_id = m.id and c.status = 'archived'), '[]'),
    'history', coalesce((
    select jsonb_agg(jsonb_build_object('id', l.id, 'type', l.target_type, 'target_id', l.target_id, 'title', l.target_title, 'event', l.event, 'reason', l.reason, 'category', l.category, 'at', l.created_at,
        'by', case when l.actor_id = m.publisher_id then 'publisher' else 'reviewer' end) order by l.id desc)
      from public.review_log l where l.manga_id = m.id), '[]'));
end $$;

-- ---------- الفصول ----------
-- p: id?, manga_id, number, title, language
create or replace function public.pub_save_chapter(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); c public.chapters; m public.mangas; v_num numeric; v_title text; v_lang text;
begin
  if nullif(p ->> 'id', '') is not null then
    c := public._own_chapter((p ->> 'id')::uuid, uid);
    if c.status not in ('draft', 'changes_requested', 'rejected') then perform public._fail('BAD_STATE', 'لا يمكن تعديل فصل قيد المراجعة أو منشور.'); end if;
    select * into m from public.mangas where id = c.manga_id;
  else
    m := public._own_manga((p ->> 'manga_id')::uuid, uid);
    perform public._rate('chapter_create', 60, 3600);
  end if;
  if m.status = 'archived' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  begin v_num := (p ->> 'number')::numeric; exception when others then v_num := null; end;
  if v_num is null or v_num < 0 or v_num > 99999 then perform public._fail('BAD_NUMBER', 'رقم الفصل غير صالح.'); end if;
  v_title := left(btrim(coalesce(p ->> 'title', '')), 120);
  v_lang := lower(btrim(coalesce(p ->> 'language', m.language, 'ar')));
  if v_lang !~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$' then perform public._fail('BAD_LANG', 'رمز اللغة غير صالح.'); end if;
  begin
    if c.id is null then
      insert into public.chapters(manga_id, number, title, language, created_by) values (m.id, v_num, v_title, v_lang, uid) returning * into c;
    else
      update public.chapters set number = v_num, title = v_title, language = v_lang where id = c.id returning * into c;
    end if;
  exception when unique_violation then
    perform public._fail('DUP_NUMBER', 'يوجد فصل بنفس الرقم واللغة في هذه المانجا.');
  end;
  return jsonb_build_object('id', c.id, 'manga_id', c.manga_id, 'number', c.number, 'title', c.title, 'language', c.language, 'status', c.status, 'pages', c.pages_count);
end $$;

create or replace function public.pub_get_chapter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); c public.chapters; m public.mangas;
begin
  select * into c from public.chapters where id = p_id;
  if not found then return null; end if;
  select * into m from public.mangas where id = c.manga_id;
  if m.publisher_id <> uid and not public._is_staff() then perform public._fail('FORBIDDEN', 'هذا الفصل ليس من أعمالك.'); end if;
  return jsonb_build_object(
    'chapter', jsonb_build_object('id', c.id, 'manga_id', c.manga_id, 'number', c.number, 'title', c.title, 'language', c.language,
      'status', c.status, 'reason', c.reject_reason, 'pages', c.pages_count, 'updated_at', c.updated_at,
      'ai_busy', public._ai_state('chapter', c.id) in ('queued', 'checking')),
    'manga', public._mcard(m) || jsonb_build_object('status', m.status),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'w', width, 'h', height, 'bytes', bytes, 'hash', hash, 'url', url, 'age', age_rating) order by position) from public.chapter_pages where chapter_id = c.id), '[]'),
    'history', coalesce((select jsonb_agg(jsonb_build_object('event', l.event, 'reason', l.reason, 'category', l.category, 'at', l.created_at) order by l.id desc)
                           from public.review_log l where l.target_type = 'chapter' and l.target_id = c.id), '[]'));
end $$;

-- حفظ ترتيب الصفحات. p_pages: [{path,w,h,bytes,hash}, ...] بالترتيب النهائي
create or replace function public.pub_set_pages(p_chapter uuid, p_pages jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); c public.chapters; n int; i int := 0; e jsonb; v_hashes text[] := '{}'; v_old text[]; v_new text[] := '{}'; v_path text; v_hash text;
begin
  c := public._own_chapter(p_chapter, uid);
  if c.status not in ('draft', 'changes_requested', 'rejected') then perform public._fail('BAD_STATE', 'لا يمكن تعديل صفحات فصل قيد المراجعة أو منشور.'); end if;
  if jsonb_typeof(p_pages) <> 'array' then perform public._fail('BAD_PAGES', 'قائمة الصفحات غير صالحة.'); end if;
  n := jsonb_array_length(p_pages);
  if n > public._setting_int('max_pages', 250) then perform public._fail('TOO_MANY', 'عدد الصفحات أكبر من المسموح (' || public._setting_int('max_pages', 250) || ').'); end if;
  for e in select * from jsonb_array_elements(p_pages) loop
    v_path := e ->> 'path'; v_hash := lower(coalesce(e ->> 'hash', ''));
    if v_path is null or v_path not like c.id::text || '/%' or char_length(v_path) > 200 or v_path ~ '\.\.' then perform public._fail('BAD_PATH', 'مسار صفحة غير صالح.'); end if;
    if v_hash !~ '^[0-9a-f]{64}$' then perform public._fail('BAD_HASH', 'بيانات صفحة ناقصة.'); end if;
    if not exists (select 1 from storage.objects where bucket_id = 'pages' and name = v_path) then perform public._fail('MISSING_FILE', 'إحدى الصفحات لم تُرفع بنجاح. أعد رفعها.'); end if;
    if v_hash = any(v_hashes) then perform public._fail('DUP_PAGES', 'يوجد صفحتان متطابقتان داخل الفصل. احذف المكرر.'); end if;
    v_hashes := v_hashes || v_hash; v_new := v_new || v_path;
  end loop;
  select coalesce(array_agg(path), '{}') into v_old from public.chapter_pages where chapter_id = c.id;
  delete from public.chapter_pages where chapter_id = c.id;
  for e in select * from jsonb_array_elements(p_pages) loop
    i := i + 1;
    insert into public.chapter_pages(chapter_id, position, path, width, height, bytes, hash, age_rating)
    values (c.id, i, e ->> 'path', nullif(e ->> 'w', '')::int, nullif(e ->> 'h', '')::int, nullif(e ->> 'bytes', '')::int, lower(e ->> 'hash'),
            case when (e ->> 'age') in ('1', '2') then (e ->> 'age')::smallint else 0 end);
  end loop;
  update public.chapters set pages_count = n, pages_digest = case when n = 0 then null else md5(array_to_string(v_hashes, ',')) end where id = c.id;
  return jsonb_build_object('pages', n, 'orphans', to_jsonb(array(select x from unnest(v_old) x where x <> all(v_new))));
end $$;

create or replace function public.pub_submit_chapter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); c public.chapters; m public.mangas; v_min int := public._setting_int('min_pages', 1); v_ev text; v_auto boolean := false; v_chk uuid;
begin
  c := public._own_chapter(p_id, uid);
  select * into m from public.mangas where id = c.manga_id;
  if c.status not in ('draft', 'changes_requested', 'rejected') then perform public._fail('BAD_STATE', 'هذا الفصل أُرسل مسبقاً.'); end if;
  if m.status = 'archived' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  if c.pages_count < v_min or c.pages_count = 0 then perform public._fail('EMPTY_CHAPTER', 'لا يمكن إرسال فصل فارغ. ارفع صفحاته أولاً.'); end if;
  if exists (select 1 from public.chapters x where x.manga_id = c.manga_id and x.id <> c.id and x.status <> 'archived' and x.pages_digest = c.pages_digest) then
    perform public._fail('DUP_CHAPTER', 'هذا الفصل مطابق لفصل آخر في نفس المانجا.');
  end if;
  perform public._rate('chapter_submit', 40, 3600);
  v_ev := case when exists (select 1 from public.review_log where target_type = 'chapter' and target_id = c.id) then 'resubmitted' else 'submitted' end;
  update public.chapters set status = 'pending', submitted_at = now(), reject_reason = null where id = c.id;
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event)
  values ('chapter', c.id, m.title || ' — الفصل ' || public._num(c.number), m.id, m.publisher_id, uid, v_ev);
  -- إعداد الموقع: يمكن للمالك السماح بالنشر المباشر للناشر الموثوق (الأخضر) فقط، وبعد قبول المانجا
  if m.status = 'approved' and public._setting('review_chapters') #>> '{}' = 'new_only' and public._trust_eff(m.publisher_id) = 'green' then
    perform public._publish_chapter(c.id);
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, final)
    values ('chapter', c.id, m.title || ' — الفصل ' || public._num(c.number), m.id, m.publisher_id, null, 'auto_approved', 'نشر مباشر للناشر الموثوق حسب إعدادات الموقع', true);
    perform public._recompute_trust(m.publisher_id);
    v_auto := true;
  end if;
  -- فحص الذكاء الاصطناعي لصفحات الفصل (حتى لو نُشر مباشرة: تصل الملاحظات للمراجعين بعد النشر)
  v_chk := public._ai_queue('chapter', c.id);
  perform public._ai_settle(m.id);
  return jsonb_build_object('ok', true, 'status', (select status from public.chapters where id = c.id),
    'ai', case when v_chk is null then '[]'::jsonb else jsonb_build_array(v_chk) end);
end $$;

-- حذف فصل: المسودة تُحذف نهائياً، وغيرها يُؤرشف
create or replace function public.pub_delete_chapter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); c public.chapters; v_paths jsonb;
begin
  c := public._own_chapter(p_id, uid);
  if c.status = 'archived' then return jsonb_build_object('deleted', false); end if;
  if c.status in ('draft') and not exists (select 1 from public.review_log where target_type = 'chapter' and target_id = c.id) then
    select coalesce(jsonb_agg(path), '[]') into v_paths from public.chapter_pages where chapter_id = c.id;
    delete from public.chapters where id = c.id;
    return jsonb_build_object('deleted', true, 'paths', v_paths);
  end if;
  update public.chapters set status = 'archived' where id = c.id;
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
  select 'chapter', c.id, 'الفصل ' || public._num(c.number), m.id, m.publisher_id, uid, 'deleted', 'حذفه الناشر' from public.mangas m where m.id = c.manga_id;
  return jsonb_build_object('deleted', false, 'archived', true);
end $$;
-- =====================================================================
--  الجزء 7: المراجعة، الأرشيف، البلاغات، الإشراف على التعليقات (للطاقم فقط)
-- =====================================================================

-- أصوات الجولة الحالية: كل شيء بعد آخر (إرسال/إعادة إرسال/استعادة)
create or replace function public._votes(p_type text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with r as (
    select coalesce(max(id), 0) rid from public.review_log
     where target_type = p_type and target_id = p_id and event in ('submitted', 'resubmitted', 'restored'))
  select jsonb_build_object(
    'approvals', count(*) filter (where l.event = 'approved'),
    'negatives', count(*) filter (where l.event in ('rejected', 'changes_requested')),
    'required', public._setting_int('required_approvals', 1),
    'mine', (select l2.event from public.review_log l2 where l2.target_type = p_type and l2.target_id = p_id and l2.id > (select rid from r)
              and l2.actor_id = auth.uid() and l2.event in ('approved', 'rejected', 'changes_requested') limit 1),
    'by', coalesce(jsonb_agg(jsonb_build_object('name', (select display_name from public.profiles where id = l.actor_id), 'event', l.event, 'reason', l.reason)) filter (where l.id is not null), '[]'))
    from r left join public.review_log l on l.target_type = p_type and l.target_id = p_id and l.id > r.rid and l.event in ('approved', 'rejected', 'changes_requested')
$$;

-- ملف الناشر للمراجع: الموثوقية، القبول والرفض، البلاغات المثبتة
create or replace function public._pub_block(p_pub uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'id', p.id, 'name', p.display_name, 'username', p.username, 'avatar', p.avatar_path, 'team', p.team_name,
    'trust', coalesce(p.trust_override, p.trust_auto), 'trust_auto', p.trust_auto, 'trust_override', p.trust_override,
    'trust_override_reason', p.trust_override_reason, 'stats', public._pub_stats(p.id), 'joined', p.created_at,
    'recent', coalesce((select jsonb_agg(jsonb_build_object('type', l.target_type, 'title', l.target_title, 'event', l.event, 'reason', l.reason, 'category', l.category, 'at', l.created_at) order by l.id desc)
                          from (select * from public.review_log where publisher_id = p.id and final order by id desc limit 10) l), '[]'),
    'confirmed_reports', coalesce((select jsonb_agg(jsonb_build_object('label', r.target_label, 'reason', r.reason, 'note', r.handled_note, 'at', r.handled_at) order by r.handled_at desc)
                          from (select * from public.reports where publisher_id = p.id and status = 'confirmed' order by handled_at desc limit 5) r), '[]'))
    from public.profiles p where p.id = p_pub
$$;

-- ---------- طابور المراجعة ----------
-- صفوف الطابور مع حالة فحص الذكاء الاصطناعي لكل عمل (مانجا بانتظار القرار، وفصل بانتظار القرار في مانجا منشورة)
create or replace function public._rev_q() returns table(type text, id uuid, title text, at timestamptz, publisher_id uuid, manga_id uuid, number numeric,
  pend bigint, cover_path text, ai_state text, ai_id uuid, ai_flagged_ch bigint)
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  return query
  select 'manga'::text, m.id, m.title, m.submitted_at, m.publisher_id, m.id, null::numeric,
         (select count(*) from public.chapters c where c.manga_id = m.id and c.status = 'pending'), m.cover_path,
         public._ai_state('manga', m.id), (public._ai_latest('manga', m.id)).id,
         (select count(*) from public.chapters c where c.manga_id = m.id and c.status = 'pending' and public._ai_state('chapter', c.id) = 'flagged')
    from public.mangas m where m.status = 'pending'
  union all
  select 'chapter'::text, c.id, m.title, c.submitted_at, m.publisher_id, m.id, c.number, c.pages_count::bigint, m.cover_path,
         public._ai_state('chapter', c.id), (public._ai_latest('chapter', c.id)).id, 0::bigint
    from public.chapters c join public.mangas m on m.id = c.manga_id where c.status = 'pending' and m.status = 'approved';
end $$;

-- p_ai: all | flagged (احتجزها الذكاء الاصطناعي) | clean (سليمة بنظره) | manual (لم تُفحص أو تعذّر الفحص)
drop function if exists public.rev_queue(text, uuid, timestamptz, timestamptz, int);
create or replace function public.rev_queue(p_type text default 'all', p_publisher uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_page int default 1, p_ai text default 'all') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_per int := 20; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; items jsonb; total int; cm int; cc int; cf int; v_ai text := coalesce(nullif(p_ai, ''), 'all');
begin
  if v_ai not in ('all', 'flagged', 'clean', 'manual') then v_ai := 'all'; end if;
  select count(*) filter (where type = 'manga' and (p_type in ('all', 'manga'))), count(*) filter (where type = 'chapter' and (p_type in ('all', 'chapter'))),
         count(*) filter (where ai_state = 'flagged' or ai_flagged_ch > 0)
    into cm, cc, cf
    from public._rev_q() q
   where (p_publisher is null or publisher_id = p_publisher) and (p_from is null or at >= p_from) and (p_to is null or at <= p_to);
  select count(*) into total from public._rev_q() q
   where (p_type in ('all', type)) and (p_publisher is null or publisher_id = p_publisher) and (p_from is null or at >= p_from) and (p_to is null or at <= p_to)
     and (v_ai = 'all' or (v_ai = 'flagged' and (ai_state = 'flagged' or ai_flagged_ch > 0)) or (v_ai = 'clean' and ai_state = 'passed' and ai_flagged_ch = 0)
          or (v_ai = 'manual' and ai_state not in ('passed', 'flagged') and ai_flagged_ch = 0));
  select coalesce(jsonb_agg(jsonb_build_object(
      'type', z.type, 'id', z.id, 'title', z.title, 'number', z.number, 'at', z.at, 'cover', z.cover_path, 'manga_id', z.manga_id,
      'count', z.pend,
      'publisher', jsonb_build_object('id', p.id, 'name', p.display_name, 'team', p.team_name, 'trust', coalesce(p.trust_override, p.trust_auto)),
      'votes', public._votes(z.type, z.id), 'mine', z.publisher_id = uid,
      'ai', public._ai_brief(z.type, z.id) || jsonb_build_object('flagged_chapters', z.ai_flagged_ch)) order by z.at), '[]') into items from (
    select * from public._rev_q() q
     where (p_type in ('all', type)) and (p_publisher is null or publisher_id = p_publisher) and (p_from is null or at >= p_from) and (p_to is null or at <= p_to)
       and (v_ai = 'all' or (v_ai = 'flagged' and (ai_state = 'flagged' or ai_flagged_ch > 0)) or (v_ai = 'clean' and ai_state = 'passed' and ai_flagged_ch = 0)
            or (v_ai = 'manual' and ai_state not in ('passed', 'flagged') and ai_flagged_ch = 0))
     order by at limit v_per offset v_off) z join public.profiles p on p.id = z.publisher_id;
  return jsonb_build_object('items', items, 'total', total, 'manga', cm, 'chapter', cc, 'ai_flagged', cf);
end $$;

create or replace function public.rev_detail(p_type text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); m public.mangas; ch public.chapters;
begin
  if p_type = 'manga' then
    select * into m from public.mangas where id = p_id;
    if not found then return null; end if;
    return jsonb_build_object('type', 'manga', 'status', m.status,
      'manga', jsonb_build_object('id', m.id, 'title', m.title, 'alt_titles', to_jsonb(m.alt_titles), 'description', m.description, 'author', m.author, 'artist', m.artist,
        'genres', to_jsonb(m.genres), 'work_status', m.work_status, 'language', m.language, 'team', m.team_name, 'extra', m.extra, 'cover', m.cover_path,
        'archive_kind', m.archive_kind, 'archive_reason', m.archive_reason, 'submitted_at', m.submitted_at),
      'ai', public._ai_detail('manga', m.id),
      'chapters', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'status', c.status, 'pages', c.pages_count,
          'ai', public._ai_brief('chapter', c.id),
          'preview', (select coalesce(jsonb_agg(path order by position), '[]') from (select path, position from public.chapter_pages where chapter_id = c.id order by position limit 6) pp))
          order by c.number) from public.chapters c where c.manga_id = m.id and c.status <> 'archived'), '[]'),
      'publisher', public._pub_block(m.publisher_id),
      'votes', public._votes('manga', m.id), 'can_decide', m.status = 'pending' and (m.publisher_id <> uid or public._role() = 'owner'),
      'history', coalesce((select jsonb_agg(jsonb_build_object('type', l.target_type, 'title', l.target_title, 'event', l.event, 'reason', l.reason, 'category', l.category, 'final', l.final, 'at', l.created_at,
          'by', (select display_name from public.profiles where id = l.actor_id)) order by l.id desc) from public.review_log l where l.manga_id = m.id), '[]'),
      'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'status', r.status, 'details', r.details, 'at', r.created_at) order by r.created_at desc)
          from public.reports r where r.manga_id = m.id and r.status in ('new', 'reviewing', 'confirmed')), '[]'));
  elsif p_type = 'chapter' then
    select * into ch from public.chapters where id = p_id;
    if not found then return null; end if;
    select * into m from public.mangas where id = ch.manga_id;
    return jsonb_build_object('type', 'chapter', 'status', ch.status,
      'chapter', jsonb_build_object('id', ch.id, 'number', ch.number, 'title', ch.title, 'language', ch.language, 'pages', ch.pages_count, 'submitted_at', ch.submitted_at, 'reason', ch.reject_reason),
      'manga', public._mcard(m) || jsonb_build_object('status', m.status, 'description', m.description),
      'pages', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'w', width, 'h', height) order by position) from public.chapter_pages where chapter_id = ch.id), '[]'),
      'ai', public._ai_detail('chapter', ch.id),
      'duplicates', coalesce((select jsonb_agg(jsonb_build_object('chapter_id', x.id, 'number', x.number, 'manga_id', x.manga_id, 'manga', mm.title))
          from public.chapters x join public.mangas mm on mm.id = x.manga_id where x.id <> ch.id and x.pages_digest = ch.pages_digest and x.status <> 'archived' and ch.pages_digest is not null), '[]'),
      'publisher', public._pub_block(m.publisher_id),
      'votes', public._votes('chapter', ch.id), 'can_decide', ch.status = 'pending' and m.status = 'approved' and (m.publisher_id <> uid or public._role() = 'owner'),
      'history', coalesce((select jsonb_agg(jsonb_build_object('event', l.event, 'reason', l.reason, 'category', l.category, 'final', l.final, 'at', l.created_at,
          'by', (select display_name from public.profiles where id = l.actor_id)) order by l.id desc) from public.review_log l where l.target_type = 'chapter' and l.target_id = ch.id), '[]'),
      'reports', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'reason', r.reason, 'status', r.status, 'details', r.details, 'at', r.created_at) order by r.created_at desc)
          from public.reports r where r.target_type = 'chapter' and r.target_id = ch.id and r.status in ('new', 'reviewing', 'confirmed')), '[]'));
  end if;
  return null;
end $$;

-- ---------- قرار المراجعة ----------
-- p_decision: approved | rejected | changes_requested  (السبب إلزامي للرفض وطلب التعديل)
create or replace function public.rev_decide(p_type text, p_id uuid, p_decision text, p_reason text default null,
  p_category text default null, p_with_chapters boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner', 'reviewer'); v_role text := public._role(); m public.mangas; c public.chapters; v_pub uuid; v_title text; v_status text;
  v_reason text := btrim(coalesce(p_reason, '')); v_cat text := nullif(btrim(coalesce(p_category, '')), ''); v_req int := greatest(public._setting_int('required_approvals', 1), 1);
  v_votes jsonb; v_ap int; v_neg int; v_resolved boolean; ch record; v_min int := public._setting_int('min_pages', 1); v_n int;
begin
  if p_decision not in ('approved', 'rejected', 'changes_requested') then perform public._fail('BAD_DECISION', 'قرار غير صالح.'); end if;
  if p_decision <> 'approved' and char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'سبب الرفض أو طلب التعديل إلزامي (5 أحرف على الأقل).'); end if;
  if v_cat is not null and v_cat not in ('quality', 'violation', 'incomplete', 'other') then perform public._fail('BAD_CATEGORY', 'تصنيف السبب غير صالح.'); end if;
  if p_decision = 'rejected' and v_cat is null then v_cat := 'other'; end if;
  if p_decision <> 'rejected' then v_cat := null; end if;
  if p_type = 'manga' then
    select * into m from public.mangas where id = p_id for update;
    if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
    v_pub := m.publisher_id; v_title := m.title; v_status := m.status;
  elsif p_type = 'chapter' then
    select * into c from public.chapters where id = p_id for update;
    if not found then perform public._fail('NOT_FOUND', 'الفصل غير موجود.'); end if;
    select * into m from public.mangas where id = c.manga_id for update;
    v_pub := m.publisher_id; v_status := c.status;
    v_title := m.title || ' — الفصل ' || public._num(c.number);
    if m.status <> 'approved' then perform public._fail('MANGA_NOT_APPROVED', 'اقبل المانجا أولاً قبل مراجعة فصولها.'); end if;
  else
    perform public._fail('BAD_TYPE', 'نوع غير صالح.');
  end if;
  if v_status <> 'pending' then perform public._fail('BAD_STATE', 'هذا العنصر ليس بانتظار المراجعة.'); end if;
  if v_pub = uid and v_role <> 'owner' then perform public._fail('SELF_REVIEW', 'لا يمكنك مراجعة أعمالك. اترك ذلك لمراجع آخر.'); end if;
  v_votes := public._votes(p_type, p_id);
  if v_votes ->> 'mine' is not null and v_role <> 'owner' then perform public._fail('ALREADY_VOTED', 'سجّلت قرارك على هذا العنصر مسبقاً.'); end if;
  if p_type = 'manga' and p_decision = 'approved' then
    select count(*) into v_n from public.chapters where manga_id = m.id and status in ('pending', 'published') and pages_count >= v_min and pages_count > 0;
    if v_n = 0 then perform public._fail('NO_CONTENT', 'لا يمكن قبول مانجا بدون فصل فعلي يحتوي صفحات.'); end if;
  end if;
  if p_type = 'chapter' and p_decision = 'approved' and c.pages_count = 0 then perform public._fail('NO_CONTENT', 'لا يمكن قبول فصل فارغ.'); end if;

  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, category)
  values (p_type, p_id, v_title, m.id, v_pub, uid, p_decision, nullif(v_reason, ''), v_cat);
  v_votes := public._votes(p_type, p_id);
  v_ap := (v_votes ->> 'approvals')::int; v_neg := (v_votes ->> 'negatives')::int;
  v_resolved := v_role = 'owner' or (p_decision = 'approved' and v_ap >= v_req) or (p_decision <> 'approved' and v_neg >= v_req);
  if not v_resolved then
    return jsonb_build_object('resolved', false, 'votes', v_votes);
  end if;
  update public.review_log set final = true where id = (select max(id) from public.review_log where target_type = p_type and target_id = p_id and actor_id = uid and event = p_decision);

  if p_type = 'manga' then
    if p_decision = 'approved' then
      update public.mangas set status = 'approved', approved_at = now() where id = m.id;
      if p_with_chapters then
        -- الفصول التي احتجزها الذكاء الاصطناعي لا تُنشر مع المانجا؛ تبقى بانتظار قرار منفصل عليها
        for ch in select * from public.chapters where manga_id = m.id and status = 'pending' and pages_count > 0 and public._ai_state('chapter', id) <> 'flagged' loop
          perform public._publish_chapter(ch.id);
          insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, final)
          values ('chapter', ch.id, m.title || ' — الفصل ' || public._num(ch.number), m.id, v_pub, uid, 'approved', true);
        end loop;
      end if;
      perform public._refresh_manga(m.id);
    elsif p_decision = 'rejected' then
      update public.mangas set status = 'archived', archive_kind = 'rejected', archive_reason = v_reason, archived_at = now(), archived_by = uid, featured = false where id = m.id;
      update public.chapters set status = 'rejected', reject_reason = v_reason where manga_id = m.id and status = 'pending';
    else
      update public.mangas set status = 'changes_requested' where id = m.id;
      update public.chapters set status = 'changes_requested', reject_reason = v_reason where manga_id = m.id and status = 'pending';
    end if;
  else
    if p_decision = 'approved' then
      perform public._publish_chapter(c.id);
    elsif p_decision = 'rejected' then
      update public.chapters set status = 'rejected', reject_reason = v_reason where id = c.id;
    else
      update public.chapters set status = 'changes_requested', reject_reason = v_reason where id = c.id;
    end if;
  end if;

  perform public._notify(v_pub, 'review_result',
    case p_decision when 'approved' then 'تم قبول «' || v_title || '»' when 'rejected' then 'تم رفض «' || v_title || '»' else 'مطلوب تعديل على «' || v_title || '»' end,
    case when p_decision = 'approved' then 'أصبح العمل منشوراً.' else 'السبب: ' || v_reason end,
    case when p_type = 'manga' then '#/dash/manga/' || m.id::text else '#/dash/chapter/' || p_id::text end);
  perform public._recompute_trust(v_pub);
  return jsonb_build_object('resolved', true, 'status', case p_decision when 'approved' then 'approved' when 'rejected' then 'rejected' else 'changes_requested' end);
end $$;

-- سجل قرارات المراجعة
create or replace function public.rev_history(p_decision text default 'all', p_publisher uuid default null, p_type text default 'all',
  p_from timestamptz default null, p_to timestamptz default null, p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 30; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int;
begin
  perform public._need_role('owner', 'reviewer');
  select count(*) into total from public.review_log l
   where l.event in ('approved', 'rejected', 'changes_requested', 'auto_approved', 'restored', 'archived', 'deleted')
     and (p_decision = 'all' or l.event = p_decision) and (p_type = 'all' or l.target_type = p_type)
     and (p_publisher is null or l.publisher_id = p_publisher) and (p_from is null or l.created_at >= p_from) and (p_to is null or l.created_at <= p_to);
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'type', l.target_type, 'target_id', l.target_id, 'title', l.target_title, 'manga_id', l.manga_id,
      'event', l.event, 'reason', l.reason, 'category', l.category, 'final', l.final, 'at', l.created_at,
      'publisher', (select display_name from public.profiles where id = l.publisher_id), 'publisher_id', l.publisher_id,
      'by', (select display_name from public.profiles where id = l.actor_id)) order by l.id desc), '[]') into items from (
    select * from public.review_log l
     where l.event in ('approved', 'rejected', 'changes_requested', 'auto_approved', 'restored', 'archived', 'deleted')
       and (p_decision = 'all' or l.event = p_decision) and (p_type = 'all' or l.target_type = p_type)
       and (p_publisher is null or l.publisher_id = p_publisher) and (p_from is null or l.created_at >= p_from) and (p_to is null or l.created_at <= p_to)
     order by l.id desc limit v_per offset v_off) l;
  return jsonb_build_object('items', items, 'total', total);
end $$;

-- ---------- الأرشيف ----------
create or replace function public.archive_list(p_q text default '', p_kind text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 20; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; items jsonb; total int; v_q text := public._like_esc(public._norm(p_q));
begin
  perform public._need_role('owner', 'reviewer');
  select count(*) into total from public.mangas m where m.status = 'archived' and (p_kind = 'all' or m.archive_kind = p_kind) and (v_q = '' or m.search_text like '%' || v_q || '%');
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'title', m.title, 'cover', m.cover_path, 'kind', m.archive_kind, 'reason', m.archive_reason, 'archived_at', m.archived_at,
      'archived_by', (select display_name from public.profiles where id = m.archived_by),
      'publisher', jsonb_build_object('id', p.id, 'name', p.display_name, 'team', p.team_name, 'trust', coalesce(p.trust_override, p.trust_auto)),
      'chapters', (select count(*) from public.chapters c where c.manga_id = m.id and c.status <> 'archived'),
      'history', coalesce((select jsonb_agg(jsonb_build_object('event', l.event, 'reason', l.reason, 'category', l.category, 'at', l.created_at, 'by', (select display_name from public.profiles where id = l.actor_id)) order by l.id desc)
                           from public.review_log l where l.manga_id = m.id and l.target_type = 'manga'), '[]')) order by m.archived_at desc), '[]') into items from (
    select * from public.mangas m where m.status = 'archived' and (p_kind = 'all' or m.archive_kind = p_kind) and (v_q = '' or m.search_text like '%' || v_q || '%')
     order by archived_at desc limit v_per offset v_off) m join public.profiles p on p.id = m.publisher_id;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.archive_restore(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); m public.mangas; v_n int; v_min int := public._setting_int('min_pages', 1);
begin
  select * into m from public.mangas where id = p_id for update;
  if not found or m.status <> 'archived' then perform public._fail('NOT_FOUND', 'المانجا ليست في الأرشيف.'); end if;
  select count(*) into v_n from public.chapters where manga_id = m.id and status <> 'archived' and pages_count >= v_min and pages_count > 0;
  if v_n = 0 then perform public._fail('NO_CONTENT', 'لا يمكن إعادتها للمراجعة: ليس فيها فصل فعلي.'); end if;
  update public.chapters set status = 'pending', submitted_at = now(), reject_reason = null
   where manga_id = m.id and status in ('rejected', 'changes_requested', 'draft') and pages_count >= v_min and pages_count > 0;
  update public.mangas set status = 'pending', submitted_at = now(), archive_kind = null, archive_reason = null, archived_at = null, archived_by = null where id = m.id;
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
  values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'restored', 'أُعيدت من الأرشيف للمراجعة');
  perform public._audit('archive.restore', 'manga', m.id::text, jsonb_build_object('status', 'archived'), jsonb_build_object('status', 'pending'), null);
  perform public._notify(m.publisher_id, 'review_result', 'أُعيدت «' || m.title || '» للمراجعة', 'أعادها الطاقم من الأرشيف إلى طابور المراجعة.', '#/dash/manga/' || m.id::text);
  return jsonb_build_object('ok', true);
end $$;

-- الحذف النهائي: للمالك فقط، ويرجع مسارات الملفات لحذفها من التخزين
create or replace function public.archive_purge(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); m public.mangas; v_paths jsonb;
begin
  select * into m from public.mangas where id = p_id for update;
  if not found or m.status <> 'archived' then perform public._fail('NOT_FOUND', 'يمكن حذف المانجا نهائياً من الأرشيف فقط.'); end if;
  select jsonb_build_object('covers', coalesce(jsonb_agg(distinct m.cover_path) filter (where m.cover_path is not null), '[]'),
    'pages', coalesce((select jsonb_agg(cp.path) from public.chapter_pages cp join public.chapters c on c.id = cp.chapter_id where c.manga_id = m.id), '[]')) into v_paths;
  perform public._audit('manga.purge', 'manga', m.id::text, jsonb_build_object('title', m.title, 'publisher_id', m.publisher_id, 'reason', m.archive_reason), null, 'حذف نهائي من الأرشيف');
  insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason)
  values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'deleted', 'حذف نهائي من الأرشيف');
  delete from public.mangas where id = m.id;
  return jsonb_build_object('ok', true, 'paths', v_paths);
end $$;

-- ---------- البلاغات ----------
create or replace function public.report_list(p_status text default 'open', p_type text default 'all', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_per int := 25; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 25; items jsonb; total int;
begin
  perform public._need_role('owner', 'reviewer');
  select count(*) into total from public.reports r
   where (p_status = 'all' or (p_status = 'open' and r.status in ('new', 'reviewing')) or r.status = p_status) and (p_type = 'all' or r.target_type = p_type);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', r.id, 'type', r.target_type, 'target_id', r.target_id, 'label', r.target_label, 'manga_id', r.manga_id, 'reason', r.reason, 'details', r.details, 'evidence', r.evidence,
      'status', r.status, 'at', r.created_at, 'handled_note', r.handled_note, 'handled_at', r.handled_at,
      'handled_by', (select display_name from public.profiles where id = r.handled_by),
      'reporter', case when r.reporter_id is null then null else (select jsonb_build_object('id', u.id, 'name', u.display_name) from public.profiles u where u.id = r.reporter_id) end,
      'publisher', (select jsonb_build_object('id', u.id, 'name', u.display_name) from public.profiles u where u.id = r.publisher_id),
      'same_target', (select count(*) from public.reports r2 where r2.target_type = r.target_type and r2.target_id = r.target_id)) order by r.created_at desc), '[]') into items from (
    select * from public.reports r
     where (p_status = 'all' or (p_status = 'open' and r.status in ('new', 'reviewing')) or r.status = p_status) and (p_type = 'all' or r.target_type = p_type)
     order by r.created_at desc limit v_per offset v_off) r;
  return jsonb_build_object('items', items, 'total', total);
end $$;

-- تغيير حالة البلاغ. لا يوجد حذف تلقائي: التثبيت يسجّل فقط ويؤثر على موثوقية الناشر
create or replace function public.report_set_status(p_id uuid, p_status text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); r public.reports; v_note text := btrim(coalesce(p_note, ''));
begin
  if p_status not in ('reviewing', 'confirmed', 'unconfirmed', 'closed') then perform public._fail('BAD_STATUS', 'حالة بلاغ غير صالحة.'); end if;
  if p_status in ('confirmed', 'unconfirmed') and char_length(v_note) < 5 then perform public._fail('NOTE_REQUIRED', 'اكتب ملاحظة التحقق (5 أحرف على الأقل).'); end if;
  select * into r from public.reports where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'البلاغ غير موجود.'); end if;
  update public.reports set status = p_status, handled_by = uid, handled_at = now(), handled_note = nullif(v_note, '') where id = p_id;
  perform public._audit('report.' || p_status, 'report', p_id::text, jsonb_build_object('status', r.status), jsonb_build_object('status', p_status, 'target', r.target_type || ':' || r.target_id::text), v_note);
  if p_status = 'confirmed' and r.publisher_id is not null then
    perform public._notify(r.publisher_id, 'publisher_activity', 'تم التحقق من بلاغ يخص أحد أعمالك', 'بخصوص «' || coalesce(r.target_label, '') || '». تواصل مع الإدارة إن أردت التوضيح.', '#/dash');
    perform public._recompute_trust(r.publisher_id);
  elsif r.publisher_id is not null then
    perform public._recompute_trust(r.publisher_id);
  end if;
  if r.reporter_id is not null and p_status in ('confirmed', 'unconfirmed', 'closed') then
    perform public._notify(r.reporter_id, 'system', 'تمت معالجة بلاغك', 'بلاغك بخصوص «' || coalesce(r.target_label, '') || '» ' ||
      case p_status when 'confirmed' then 'تم التحقق منه. شكراً لك.' when 'unconfirmed' then 'لم نتمكن من تثبيته بعد الفحص.' else 'أُغلق.' end, null);
  end if;
  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

-- ---------- الإشراف على التعليقات ----------
create or replace function public.comment_mod_list(p_filter text default 'reported', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_per int := 25; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 25; items jsonb; total int;
begin
  select count(*) into total from public.comments c
   where case p_filter when 'hidden' then c.hidden
           when 'reported' then exists (select 1 from public.reports r where r.target_type = 'comment' and r.target_id = c.id and r.status in ('new', 'reviewing'))
           else true end;
  select coalesce(jsonb_agg(public._comment_json(c, uid, true) || jsonb_build_object(
      'manga_title', coalesce((select title from public.mangas where id = c.manga_id), (select 'ريل: ' || title from public.reels where id = c.reel_id)),
      'reports', (select count(*) from public.reports r where r.target_type = 'comment' and r.target_id = c.id and r.status in ('new', 'reviewing'))) order by c.created_at desc), '[]') into items from (
    select * from public.comments c
     where case p_filter when 'hidden' then c.hidden
             when 'reported' then exists (select 1 from public.reports r where r.target_type = 'comment' and r.target_id = c.id and r.status in ('new', 'reviewing'))
             else true end
     order by c.created_at desc limit v_per offset v_off) c;
  return jsonb_build_object('items', items, 'total', total);
end $$;

create or replace function public.comment_hide(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); c public.comments; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) < 3 then perform public._fail('REASON_REQUIRED', 'اكتب سبب الإخفاء.'); end if;
  select * into c from public.comments where id = p_id;
  if not found then perform public._fail('NOT_FOUND', 'التعليق غير موجود.'); end if;
  if public._role() <> 'owner' and exists (select 1 from public.profiles where id = c.user_id and role = 'owner') then
    perform public._fail('FORBIDDEN', 'لا يمكن إخفاء تعليق المالك.');
  end if;
  update public.comments set hidden = true, hidden_by = uid, hidden_reason = v_reason, hidden_at = now() where id = p_id;
  perform public._audit('comment.hide', 'comment', p_id::text, jsonb_build_object('body', left(c.body, 200)), null, v_reason);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.comment_unhide(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer');
begin
  update public.comments set hidden = false, hidden_by = null, hidden_reason = null, hidden_at = null where id = p_id;
  perform public._audit('comment.unhide', 'comment', p_id::text, null, null, null);
  return jsonb_build_object('ok', true);
end $$;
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
-- =====================================================================
--  الجزء 9: التخزين (الصور). الأغلفة والصور الشخصية عامة، وصفحات الفصول خاصة
--  ولا تُقرأ إلا بروابط موقّعة مؤقتة، والقاعدة تقرر من يقرأ ومن يكتب.
-- =====================================================================
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
  ('covers',  'covers',  true,  1500000, array['image/webp', 'image/jpeg', 'image/png']),
  ('avatars', 'avatars', true,   500000, array['image/webp', 'image/jpeg', 'image/png']),
  ('pages',   'pages',   false, 3000000, array['image/webp', 'image/jpeg', 'image/png']),
  ('reels',   'reels',   true,  1000000, array['image/webp', 'image/jpeg', 'image/png']),
  -- 4.2: فيديوهات الريلز. الحد 50 ميغابايت للملف هو سقف الخطة المجانية في Supabase؛ الواجهة تضغط الفيديو قبل رفعه لتناسبه.
  ('reelvideos', 'reelvideos', true, 50000000, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- من يقرأ؟ الأغلفة والصور الشخصية للجميع. الصفحات: للقراء فقط إذا كان الفصل والمانجا منشورين،
-- وللطاقم، وللناشر صاحب العمل.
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

-- من يرفع؟ الناشر لأعماله فقط وبالحالات القابلة للتعديل فقط.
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

-- الحذف: الناشر يحذف ملفاته غير المستخدمة (يتامى) أو ما يسمح به التعديل، والمالك يحذف أي شيء.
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

drop policy if exists mw_read on storage.objects;
drop policy if exists mw_insert on storage.objects;
drop policy if exists mw_update on storage.objects;
drop policy if exists mw_delete on storage.objects;
create policy mw_read   on storage.objects for select to anon, authenticated using (public._st_can_read(bucket_id, name));
create policy mw_insert on storage.objects for insert to authenticated with check (public._st_can_write(bucket_id, name));
create policy mw_update on storage.objects for update to authenticated using (public._st_can_write(bucket_id, name)) with check (public._st_can_write(bucket_id, name));
create policy mw_delete on storage.objects for delete to authenticated using (public._st_can_delete(bucket_id, name, owner_id));
-- =====================================================================
--  الجزء 11 (الإصدار 4.1): المراسلة الخاصة بين الأعضاء
--  إضافات فقط: لا يحذف هذا الملف ولا يغيّر أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

-- إعدادات جديدة بقيم افتراضية (لا تمس إعدادات موجودة)
insert into public.site_settings(key, value) values
  ('messages_enabled', 'true'),
  ('reels_enabled', 'true'),
  ('reels_who', '"everyone"'),
  ('reels_per_day', '5'),
  ('ai_review', '"on"'),
  ('ai_autopublish', 'true')
on conflict (key) do nothing;

-- البلاغات تقبل الآن رسائل وريلز أيضاً (توسيع القائمة المسموحة فقط)
do $$
begin
  alter table public.reports drop constraint if exists reports_target_type_check;
  alter table public.reports add constraint reports_target_type_check
    check (target_type in ('publisher', 'manga', 'chapter', 'comment', 'message', 'reel'));
end $$;

-- ---------- الحظر ----------
create table if not exists public.user_blocks(
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index if not exists user_blocks_blocked on public.user_blocks(blocked_id);

-- ---------- المحادثات (اثنان فقط في كل محادثة، والزوج فريد) ----------
create table if not exists public.dm_threads(
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references public.profiles(id) on delete cascade,
  user_b uuid not null references public.profiles(id) on delete cascade,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  check (user_a < user_b),
  unique (user_a, user_b)
);
create index if not exists dm_threads_a on public.dm_threads(user_a, last_message_at desc);
create index if not exists dm_threads_b on public.dm_threads(user_b, last_message_at desc);

create table if not exists public.dm_messages(
  id uuid primary key default gen_random_uuid(),
  seq bigserial not null,
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
-- 4.2: الرد على رسالة وتعديل الرسالة (إضافات فقط)
alter table public.dm_messages add column if not exists reply_to uuid references public.dm_messages(id) on delete set null;
alter table public.dm_messages add column if not exists edited_at timestamptz;
create unique index if not exists dm_messages_seq on public.dm_messages(seq);
create index if not exists dm_messages_thread on public.dm_messages(thread_id, seq desc);

-- حالة كل طرف في المحادثة: آخر ما قرأه، وما أخفاه من عنده
create table if not exists public.dm_state(
  thread_id uuid not null references public.dm_threads(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_seq bigint not null default 0,
  hidden_before_seq bigint not null default 0,
  primary key (thread_id, user_id)
);

-- ---------- دوال مساعدة ----------
-- 4.2: حساب المالك قناة الدعم للجميع، فلا يُحظر ولا يحظر أحداً بحيث تنقطع المراسلة معه
create or replace function public._blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select not exists (select 1 from public.profiles where id in (a, b) and role = 'owner')
     and exists (select 1 from public.user_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

-- حساب المالك الأساسي (قناة الدعم والشكاوى)
create or replace function public._support_id() returns uuid
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select id from public.profiles where role = 'owner' order by created_at limit 1
$$;

-- رسالة بصيغة JSON (مع الرد والتعديل وحالة «تمت القراءة»)
create or replace function public._dm_msg_json(m public.dm_messages, p_uid uuid, p_other_read bigint) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', m.id, 'seq', m.seq, 'mine', m.sender_id = p_uid, 'body', case when m.deleted_at is null then public._mask_text(m.body, public._viewer_level()) end,
    'deleted', m.deleted_at is not null, 'at', m.created_at, 'edited', m.edited_at is not null and m.deleted_at is null,
    'seen', m.sender_id = p_uid and m.seq <= coalesce(p_other_read, 0),
    'reply', case when m.reply_to is null then null else (select jsonb_build_object('id', r.id, 'mine', r.sender_id = p_uid,
        'body', case when r.deleted_at is null then public._mask_text(left(r.body, 140), public._viewer_level()) end, 'deleted', r.deleted_at is not null)
        from public.dm_messages r where r.id = m.reply_to) end)
$$;

create or replace function public._dm_thread(p_thread uuid, p_uid uuid) returns public.dm_threads
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare t public.dm_threads;
begin
  select * into t from public.dm_threads where id = p_thread and (user_a = p_uid or user_b = p_uid);
  if not found then perform public._fail('NOT_FOUND', 'المحادثة غير موجودة.'); end if;
  return t;
end $$;

create or replace function public._dm_enabled() returns void
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  if not public._setting_bool('messages_enabled', true) then perform public._fail('MESSAGES_OFF', 'المراسلة متوقفة حالياً من إدارة الموقع.'); end if;
end $$;

-- عدد الرسائل غير المقروءة لي (للشارة بجانب الأيقونة)
create or replace function public._dm_unread(p_uid uuid) returns int
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select count(*)::int from public.dm_messages m
    join public.dm_threads t on t.id = m.thread_id
    join public.dm_state s on s.thread_id = t.id and s.user_id = p_uid
   where (t.user_a = p_uid or t.user_b = p_uid) and m.sender_id <> p_uid and m.deleted_at is null
     and m.seq > greatest(s.last_read_seq, s.hidden_before_seq)
$$;

-- ---------- بدء محادثة (أو فتح الموجودة) ----------
create or replace function public.dm_start(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); o public.profiles; t public.dm_threads; v_a uuid; v_b uuid;
begin
  perform public._dm_enabled();
  if p_user is null or p_user = uid then perform public._fail('SELF', 'لا يمكنك مراسلة نفسك.'); end if;
  select * into o from public.profiles where id = p_user;
  if not found then perform public._fail('NOT_FOUND', 'المستخدم غير موجود.'); end if;
  if public._blocked(uid, p_user) then perform public._fail('BLOCKED', 'لا يمكنك مراسلة هذا المستخدم.'); end if;
  v_a := least(uid, p_user); v_b := greatest(uid, p_user);
  select * into t from public.dm_threads where user_a = v_a and user_b = v_b;
  if not found then
    if coalesce((o.privacy ->> 'dm')::boolean, true) = false and o.role <> 'owner' and public._role() <> 'owner' then perform public._fail('DM_CLOSED', 'هذا المستخدم لا يستقبل رسائل جديدة.'); end if;
    perform public._rate('dm_new', 20, 3600);
    insert into public.dm_threads(user_a, user_b) values (v_a, v_b) returning * into t;
  end if;
  insert into public.dm_state(thread_id, user_id) values (t.id, uid), (t.id, p_user) on conflict do nothing;
  return jsonb_build_object('id', t.id, 'other', public._user_brief(o));
end $$;

-- ---------- صندوق الوارد ----------
-- p_filter: 'all' | 'unread'. يعيد أيضاً «الدعم» (المالك) ليظهر للجميع في أعلى القائمة حتى قبل أي محادثة.
drop function if exists public.dm_list(int);
create or replace function public.dm_list(p_page int default 1, p_filter text default 'all') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int; v_unread boolean := coalesce(p_filter, 'all') = 'unread'; v_sup jsonb := null; v_sid uuid := public._support_id();
begin
  select count(*) into total from public.dm_threads t join public.dm_state s on s.thread_id = t.id and s.user_id = uid
   where (t.user_a = uid or t.user_b = uid) and exists (select 1 from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq)
     and (not v_unread or exists (select 1 from public.dm_messages m where m.thread_id = t.id and m.sender_id <> uid and m.deleted_at is null and m.seq > greatest(s.last_read_seq, s.hidden_before_seq)));
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', z.id, 'other', public._user_brief(o), 'at', z.last_message_at,
      'last', jsonb_build_object('mine', z.l_sender = uid, 'body', case when z.l_deleted then null else public._mask_text(left(z.l_body, 120), public._viewer_level()) end, 'deleted', z.l_deleted),
      'unread', z.unread, 'blocked', exists (select 1 from public.user_blocks b where b.blocker_id = uid and b.blocked_id = o.id)
    ) order by z.last_message_at desc nulls last), '[]'::jsonb) into items from (
    select t.id, t.last_message_at, case when t.user_a = uid then t.user_b else t.user_a end as other_id,
           lm.sender_id as l_sender, lm.body as l_body, (lm.deleted_at is not null) as l_deleted, un.unread
      from public.dm_threads t
      join public.dm_state s on s.thread_id = t.id and s.user_id = uid
      join lateral (select * from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq order by m.seq desc limit 1) lm on true
      cross join lateral (select count(*)::int as unread from public.dm_messages m where m.thread_id = t.id and m.sender_id <> uid and m.deleted_at is null and m.seq > greatest(s.last_read_seq, s.hidden_before_seq)) un
     where (t.user_a = uid or t.user_b = uid) and (not v_unread or un.unread > 0)
     order by t.last_message_at desc nulls last limit 30 offset v_off) z
    join public.profiles o on o.id = z.other_id;
  if v_sid is not null and v_sid <> uid then
    select jsonb_build_object('user', public._user_brief(p), 'thread', (select t.id from public.dm_threads t where t.user_a = least(uid, p.id) and t.user_b = greatest(uid, p.id)))
      into v_sup from public.profiles p where p.id = v_sid;
  end if;
  return jsonb_build_object('items', items, 'total', total, 'unread', public._dm_unread(uid), 'support', v_sup, 'is_owner', coalesce(public._role() = 'owner', false));
end $$;

-- ---------- رسائل محادثة ----------
-- p_after: للاستعلام الدوري عن الجديد فقط. بدونه: آخر p_limit رسالة (أو الأقدم من p_before).
create or replace function public.dm_messages(p_thread uuid, p_after bigint default null, p_before bigint default null, p_limit int default 40, p_mark boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); t public.dm_threads; s public.dm_state; o public.profiles; v_lim int := least(greatest(coalesce(p_limit, 40), 1), 100);
        items jsonb; v_more boolean := false; v_last bigint; v_blocked_me boolean; v_blocked_other boolean; v_oread bigint;
begin
  t := public._dm_thread(p_thread, uid);
  select * into s from public.dm_state where thread_id = t.id and user_id = uid;
  if not found then insert into public.dm_state(thread_id, user_id) values (t.id, uid) returning * into s; end if;
  select * into o from public.profiles where id = case when t.user_a = uid then t.user_b else t.user_a end;
  select last_read_seq into v_oread from public.dm_state where thread_id = t.id and user_id = o.id;
  if p_after is not null then
    select coalesce(jsonb_agg(public._dm_msg_json(m, uid, v_oread) order by m.seq), '[]'::jsonb) into items
      from public.dm_messages m where m.thread_id = t.id and m.seq > greatest(p_after, s.hidden_before_seq);
  else
    select coalesce(jsonb_agg(public._dm_msg_json(x, uid, v_oread) order by x.seq), '[]'::jsonb) into items
      from (select * from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq and (p_before is null or m.seq < p_before) order by m.seq desc limit v_lim) x;
    v_more := exists (select 1 from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq
                        and m.seq < coalesce((select min((e ->> 'seq')::bigint) from jsonb_array_elements(items) e), 0));
  end if;
  select max(seq) into v_last from public.dm_messages where thread_id = t.id;
  if p_mark and coalesce(v_last, 0) > s.last_read_seq then update public.dm_state set last_read_seq = v_last where thread_id = t.id and user_id = uid; end if;
  v_blocked_other := exists (select 1 from public.user_blocks b where b.blocker_id = uid and b.blocked_id = o.id) and o.role <> 'owner';
  v_blocked_me := public._blocked(uid, o.id) and not v_blocked_other;
  return jsonb_build_object('thread', jsonb_build_object('id', t.id, 'other', public._user_brief(o), 'other_read', coalesce(v_oread, 0),
      'blocked_by_me', v_blocked_other, 'can_send', not (v_blocked_other or v_blocked_me) and public._setting_bool('messages_enabled', true)),
    'messages', items, 'has_more', v_more, 'last_seq', coalesce(v_last, 0), 'unread', public._dm_unread(uid));
end $$;

-- ---------- إرسال ----------
drop function if exists public.dm_send(uuid, text);
create or replace function public.dm_send(p_thread uuid, p_body text, p_reply uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); t public.dm_threads; v_other uuid; o public.profiles; v_body text := btrim(coalesce(p_body, '')); m public.dm_messages;
begin
  perform public._dm_enabled();
  t := public._dm_thread(p_thread, uid);
  v_other := case when t.user_a = uid then t.user_b else t.user_a end;
  select * into o from public.profiles where id = v_other;
  if public._blocked(uid, v_other) then perform public._fail('BLOCKED', 'لا يمكنك مراسلة هذا المستخدم.'); end if;
  if char_length(v_body) = 0 then perform public._fail('EMPTY', 'اكتب رسالتك أولاً.'); end if;
  if char_length(v_body) > 2000 then perform public._fail('TOO_LONG', 'الرسالة أطول من 2000 حرف.'); end if;
  if p_reply is not null and not exists (select 1 from public.dm_messages x where x.id = p_reply and x.thread_id = t.id) then
    perform public._fail('BAD_REPLY', 'الرسالة التي تردّ عليها غير موجودة.');
  end if;
  if coalesce((o.privacy ->> 'dm')::boolean, true) = false and o.role <> 'owner' and public._role() <> 'owner'
     and not exists (select 1 from public.dm_messages x where x.thread_id = t.id and x.sender_id = v_other) then
    perform public._fail('DM_CLOSED', 'هذا المستخدم لا يستقبل رسائل جديدة.');
  end if;
  if exists (select 1 from public.dm_messages x where x.thread_id = t.id and x.sender_id = uid and x.body = v_body and x.created_at > now() - interval '30 seconds') then
    perform public._fail('DUPLICATE', 'أرسلت هذه الرسالة للتو.');
  end if;
  perform public._rate('dm_send', 40, 60);
  insert into public.dm_messages(thread_id, sender_id, body, reply_to) values (t.id, uid, v_body, p_reply) returning * into m;
  update public.dm_threads set last_message_at = m.created_at where id = t.id;
  insert into public.dm_state(thread_id, user_id, last_read_seq) values (t.id, uid, m.seq)
    on conflict (thread_id, user_id) do update set last_read_seq = greatest(public.dm_state.last_read_seq, excluded.last_read_seq);
  insert into public.dm_state(thread_id, user_id) values (t.id, v_other) on conflict do nothing;
  return public._dm_msg_json(m, uid, 0);
end $$;

-- ---------- تعديل رسالتي (خلال 15 دقيقة من إرسالها) ----------
create or replace function public.dm_edit_message(p_id uuid, p_body text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); m public.dm_messages; t public.dm_threads; v_body text := btrim(coalesce(p_body, '')); v_other uuid;
begin
  perform public._dm_enabled();
  select * into m from public.dm_messages where id = p_id;
  if not found or m.sender_id <> uid or m.deleted_at is not null then perform public._fail('FORBIDDEN', 'يمكنك تعديل رسائلك فقط.'); end if;
  if m.created_at < now() - interval '15 minutes' then perform public._fail('EDIT_EXPIRED', 'يمكن تعديل الرسالة خلال 15 دقيقة من إرسالها فقط.'); end if;
  if char_length(v_body) = 0 or char_length(v_body) > 2000 then perform public._fail('BAD_BODY', 'الرسالة من 1 إلى 2000 حرف.'); end if;
  select * into t from public.dm_threads where id = m.thread_id;
  v_other := case when t.user_a = uid then t.user_b else t.user_a end;
  if public._blocked(uid, v_other) then perform public._fail('BLOCKED', 'لا يمكنك مراسلة هذا المستخدم.'); end if;
  perform public._rate('dm_edit', 30, 600);
  update public.dm_messages set body = v_body, edited_at = now() where id = p_id returning * into m;
  return public._dm_msg_json(m, uid, (select last_read_seq from public.dm_state where thread_id = m.thread_id and user_id = v_other));
end $$;

-- ---------- بحث عن عضو لبدء محادثة ----------
-- العضو العادي يبحث باسم من حرفين فأكثر. المالك يرى كل الأعضاء حتى بلا بحث (الأحدث أولاً).
create or replace function public.dm_search(p_q text default '', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_q text := public._norm(btrim(coalesce(p_q, ''))); v_owner boolean := public._role() = 'owner';
        v_per int := 20; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; items jsonb; total int; v_like text;
begin
  if not v_owner and char_length(v_q) < 2 then return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'need_more', true, 'owner', false); end if;
  perform public._rate('dm_search', 60, 600);
  v_like := '%' || public._like_esc(v_q) || '%';
  select count(*) into total from public.profiles p
   where p.id <> uid and (p.suspended_until is null or p.suspended_until <= now()) and not public._blocked(uid, p.id)
     and (v_q = '' or public._norm(p.display_name) like v_like or public._norm(p.username) like v_like);
  select coalesce(jsonb_agg(public._user_brief(pr) || jsonb_build_object(
      'dm_open', (coalesce((pr.privacy ->> 'dm')::boolean, true) or pr.role = 'owner' or public._role() = 'owner' or th.id is not null), 'thread', th.id) order by z.rk), '[]'::jsonb) into items from (
    select p.id, row_number() over (order by case when p.role = 'owner' then 0 else 1 end, p.created_at desc) as rk
      from public.profiles p
     where p.id <> uid and (p.suspended_until is null or p.suspended_until <= now()) and not public._blocked(uid, p.id)
       and (v_q = '' or public._norm(p.display_name) like v_like or public._norm(p.username) like v_like)
     order by rk limit v_per offset v_off) z
    join public.profiles pr on pr.id = z.id
    left join public.dm_threads th on th.user_a = least(uid, z.id) and th.user_b = greatest(uid, z.id);
  return jsonb_build_object('items', items, 'total', total, 'owner', v_owner);
end $$;

-- ---------- حذف رسالتي ----------
create or replace function public.dm_delete_message(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); m public.dm_messages;
begin
  select * into m from public.dm_messages where id = p_id;
  if not found or m.sender_id <> uid then perform public._fail('FORBIDDEN', 'يمكنك حذف رسائلك فقط.'); end if;
  update public.dm_messages set deleted_at = coalesce(deleted_at, now()) where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- إخفاء المحادثة من عندي (لا يمس نسخة الطرف الآخر) ----------
create or replace function public.dm_clear(p_thread uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); t public.dm_threads; v_last bigint;
begin
  t := public._dm_thread(p_thread, uid);
  select coalesce(max(seq), 0) into v_last from public.dm_messages where thread_id = t.id;
  insert into public.dm_state(thread_id, user_id, last_read_seq, hidden_before_seq) values (t.id, uid, v_last, v_last)
    on conflict (thread_id, user_id) do update set hidden_before_seq = v_last, last_read_seq = greatest(public.dm_state.last_read_seq, v_last);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- حظر ----------
create or replace function public.user_block(p_user uuid, p_block boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  if p_user is null or p_user = uid then perform public._fail('SELF', 'لا يمكنك حظر نفسك.'); end if;
  if not exists (select 1 from public.profiles where id = p_user) then perform public._fail('NOT_FOUND', 'المستخدم غير موجود.'); end if;
  if coalesce(p_block, true) and exists (select 1 from public.profiles where id = p_user and role = 'owner') then
    perform public._fail('OWNER_NO_BLOCK', 'لا يمكن حظر حساب المالك: هو قناة الدعم والشكاوى للجميع.');
  end if;
  if coalesce(p_block, true) then
    perform public._rate('block', 60, 3600);
    insert into public.user_blocks(blocker_id, blocked_id) values (uid, p_user) on conflict do nothing;
  else
    delete from public.user_blocks where blocker_id = uid and blocked_id = p_user;
  end if;
  return jsonb_build_object('blocked', coalesce(p_block, true));
end $$;

create or replace function public.block_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  return coalesce((select jsonb_agg(public._user_brief(p) order by b.created_at desc)
    from public.user_blocks b join public.profiles p on p.id = b.blocked_id where b.blocker_id = uid), '[]'::jsonb);
end $$;

-- ---------- قفل الجداول الجديدة: لا وصول مباشر أبداً ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
-- =====================================================================
--  الجزء 12 (4.1 ثم 4.2): الريلز — «مانجا سريعة» (صفحات تُقلَّب) و«فيديوهات قصيرة» ينشرها الأعضاء بأنفسهم
--  بلا ذكاء اصطناعي. تُنشر فوراً، وللطاقم إخفاؤها، وللجميع الإبلاغ عنها والتعليق عليها.
--  حدود النشر (عدد الصفحات ومدة الفيديو) تتبع مستوى الثقة وتُضبط من إعدادات المالك.
--  إضافات فقط: لا يمس أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

create table if not exists public.reels(
  id uuid primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 80),
  caption text not null default '' check (char_length(caption) <= 300),
  pages_count smallint not null default 0,
  status text not null default 'published' check (status in ('published', 'hidden')),
  hidden_by uuid,
  hidden_reason text,
  hidden_at timestamptz,
  views bigint not null default 0,
  likes_count int not null default 0,
  created_at timestamptz not null default now()
);
-- 4.2: نوع الريل (صفحات أو فيديو) وبيانات الفيديو. إضافات فقط: كل ريل قديم يبقى «صفحات».
alter table public.reels add column if not exists kind text not null default 'pages';
alter table public.reels add column if not exists video_path text;
alter table public.reels add column if not exists video_sec int;
alter table public.reels add column if not exists video_bytes bigint;
alter table public.reels add column if not exists video_mime text;
do $$ begin
  alter table public.reels drop constraint if exists reels_pages_count_check;
  alter table public.reels drop constraint if exists reels_kind_check;
  alter table public.reels drop constraint if exists reels_shape_check;
  alter table public.reels add constraint reels_kind_check check (kind in ('pages', 'video'));
  alter table public.reels add constraint reels_shape_check check (
    (kind = 'pages' and pages_count between 4 and 50 and video_path is null)
    or (kind = 'video' and pages_count = 0 and video_path is not null and video_sec between 1 and 1800));
end $$;
create unique index if not exists reels_video_path on public.reels(video_path) where video_path is not null;
create index if not exists reels_new on public.reels(created_at desc) where status = 'published';
create index if not exists reels_popular on public.reels(likes_count desc, created_at desc) where status = 'published';
create index if not exists reels_author on public.reels(author_id, created_at desc);

create table if not exists public.reel_pages(
  reel_id uuid not null references public.reels(id) on delete cascade,
  position smallint not null,
  path text not null unique,
  width int, height int, bytes int,
  primary key (reel_id, position)
);

do $$ begin
  alter table public.reel_pages drop constraint if exists reel_pages_position_check;
  alter table public.reel_pages add constraint reel_pages_position_check check (position between 1 and 50);
end $$;

-- تعليقات الريلز: مفتاح أجنبي (العمود نفسه في جدول التعليقات منذ الجزء 1) وقيد «هدف واحد»: مانجا أو ريل
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'comments_reel_fk') then
    alter table public.comments add constraint comments_reel_fk foreign key (reel_id) references public.reels(id) on delete cascade;
  end if;
  alter table public.comments drop constraint if exists comments_target_chk;
  alter table public.comments add constraint comments_target_chk check ((manga_id is not null) <> (reel_id is not null));
end $$;
create index if not exists comments_reel on public.comments(reel_id, created_at desc) where root_id is null;
create index if not exists comments_reel_all on public.comments(reel_id) where reel_id is not null;

-- إعدادات الحدود (قابلة للتعديل من الإعدادات؛ لا تمس قيماً سبق ضبطها)
insert into public.site_settings(key, value) values
  ('reel_pages_user', '5'), ('reel_pages_pub', '15'), ('reel_pages_top', '25'),
  ('reel_video_user', '180'), ('reel_video_mid', '300'), ('reel_video_top', '900'),
  ('reel_video_mb', '45'), ('reel_videos_per_day', '3'),
  ('owner_team_name', '"فريق المالك"')
on conflict (key) do nothing;

create table if not exists public.reel_likes(
  reel_id uuid not null references public.reels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reel_id, user_id)
);
create index if not exists reel_likes_user on public.reel_likes(user_id);

create or replace function public._tg_reel_like_after() returns trigger
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare rid uuid := coalesce(new.reel_id, old.reel_id);
begin
  update public.reels set likes_count = (select count(*) from public.reel_likes where reel_id = rid) where id = rid;
  return null;
end $$;
drop trigger if exists tg_reel_like_after on public.reel_likes;
create trigger tg_reel_like_after after insert or delete on public.reel_likes for each row execute function public._tg_reel_like_after();

-- من يحق له النشر؟ حسب إعداد المالك: الجميع (الافتراضي) أو الناشرون والطاقم فقط
create or replace function public._reel_can_post(p_uid uuid) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare v_role text;
begin
  if p_uid is null or not public._setting_bool('reels_enabled', true) then return false; end if;
  select role into v_role from public.profiles where id = p_uid;
  if v_role is null then return false; end if;
  if (public._setting('reels_who') #>> '{}') = 'publishers' then return v_role in ('publisher', 'reviewer', 'owner'); end if;
  return true;
end $$;

-- حدود النشر لهذا العضو حسب مستوى الثقة (الدائرة الملوّنة في لوحة الناشر):
--   عدد صفحات المانجا السريعة: عضو عادي = reel_pages_user، ناشر = reel_pages_pub، ناشر موثوق (أخضر)/مراجع/مالك = reel_pages_top
--   مدة الفيديو: عضو عادي أو ناشر جديد = reel_video_user، ناشر نشط (بنفسجي) = reel_video_mid، أخضر/مراجع/مالك = reel_video_top
--   الناشر «غير الموثوق» (أحمر) يعامل كعضو عادي.
create or replace function public._reel_limits(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare v_role text; v_trust text; v_ptier text; v_vtier text; v_pages int; v_sec int;
begin
  select role, coalesce(trust_override, trust_auto) into v_role, v_trust from public.profiles where id = p_uid;
  if v_role is null then return null; end if;
  v_ptier := case when v_role in ('owner', 'reviewer') or (v_role = 'publisher' and v_trust = 'green') then 'top'
                  when v_role = 'publisher' and v_trust <> 'red' then 'pub' else 'user' end;
  v_vtier := case when v_ptier = 'top' then 'top' when v_role = 'publisher' and v_trust = 'purple' then 'mid' else 'user' end;
  v_pages := case v_ptier when 'top' then public._setting_int('reel_pages_top', 25) when 'pub' then public._setting_int('reel_pages_pub', 15) else public._setting_int('reel_pages_user', 5) end;
  v_sec := case v_vtier when 'top' then public._setting_int('reel_video_top', 900) when 'mid' then public._setting_int('reel_video_mid', 300) else public._setting_int('reel_video_user', 180) end;
  return jsonb_build_object('pages', greatest(v_pages, 4), 'video_sec', greatest(v_sec, 10), 'pages_tier', v_ptier, 'video_tier', v_vtier,
    'video_mb', least(greatest(public._setting_int('reel_video_mb', 45), 5), 50),
    'per_day', public._setting_int('reels_per_day', 5), 'videos_per_day', public._setting_int('reel_videos_per_day', 3),
    'used_today', (select count(*) from public.reels where author_id = p_uid and created_at > now() - interval '24 hours'),
    'videos_today', (select count(*) from public.reels where author_id = p_uid and kind = 'video' and created_at > now() - interval '24 hours'));
end $$;

create or replace function public._reel_card(r public.reels, p_uid uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', r.id, 'title', r.title, 'caption', r.caption, 'pages', r.pages_count, 'status', r.status,
    'kind', r.kind, 'seconds', r.video_sec,
    'views', r.views, 'likes', r.likes_count, 'at', r.created_at,
    'comments', (select count(*)::int from public.comments c where c.reel_id = r.id and c.deleted_at is null and not c.hidden),
    'thumb', (select path from public.reel_pages where reel_id = r.id and position = 1),
    'author', (select public._user_brief(a) from public.profiles a where a.id = r.author_id),
    'liked', p_uid is not null and exists (select 1 from public.reel_likes l where l.reel_id = r.id and l.user_id = p_uid),
    'mine', p_uid is not null and r.author_id = p_uid)
$$;

-- ---------- النشر ----------
-- يرفع المتصفح الملفات أولاً (صور: مخزن reels، فيديو: مخزن reelvideos) داخل مجلد العضو ثم يستدعي هذه الدالة.
-- p = { id, kind: 'pages'|'video', title, caption, pages: [{path,w,h,bytes}]  (صفحات: 4..الحد، فيديو: صورة الغلاف فقط)
--       video: { path, seconds, mime }  (للفيديو فقط) }
create or replace function public.reel_publish(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_user(); v_id uuid; v_title text := btrim(coalesce(p ->> 'title', '')); v_cap text := btrim(coalesce(p ->> 'caption', ''));
  v_kind text := coalesce(nullif(p ->> 'kind', ''), 'pages'); pg jsonb; v_n int; i int := 0; v_path text; v_per int := public._setting_int('reels_per_day', 5);
  r public.reels; lim jsonb := public._reel_limits(uid); v_vpath text; v_sec int; v_bytes bigint; v_mime text; v_maxb bigint;
begin
  if not public._reel_can_post(uid) then perform public._fail('REELS_OFF', case when public._setting_bool('reels_enabled', true) then 'نشر الريلز متاح للناشرين فقط حالياً.' else 'الريلز متوقفة حالياً من إدارة الموقع.' end); end if;
  begin v_id := (p ->> 'id')::uuid; exception when others then perform public._fail('BAD_ID', 'معرّف الريل غير صالح.'); end;
  if v_kind not in ('pages', 'video') then perform public._fail('BAD_KIND', 'نوع الريل غير صالح.'); end if;
  if char_length(v_title) < 2 or char_length(v_title) > 80 then perform public._fail('BAD_TITLE', 'عنوان الريل من 2 إلى 80 حرفاً.'); end if;
  if char_length(v_cap) > 300 then perform public._fail('BAD_CAPTION', 'الوصف 300 حرف كحد أقصى.'); end if;
  if jsonb_typeof(p -> 'pages') is distinct from 'array' then perform public._fail('BAD_PAGES', case when v_kind = 'video' then 'تعذّر إنشاء صورة الغلاف للفيديو.' else 'أضف صفحات الريل.' end); end if;
  v_n := jsonb_array_length(p -> 'pages');
  if v_kind = 'pages' and (v_n < 4 or v_n > (lim ->> 'pages')::int) then
    perform public._fail('BAD_PAGES', 'المانجا السريعة من 4 إلى ' || (lim ->> 'pages') || ' صفحة لحسابك.');
  end if;
  if v_kind = 'video' and v_n <> 1 then perform public._fail('BAD_PAGES', 'تعذّر إنشاء صورة الغلاف للفيديو.'); end if;
  if exists (select 1 from public.reels where id = v_id) then perform public._fail('DUPLICATE', 'نُشر هذا الريل مسبقاً.'); end if;
  if (select count(*) from public.reels where author_id = uid and created_at > now() - interval '24 hours') >= greatest(v_per, 1) then
    perform public._fail('DAILY_LIMIT', 'وصلت للحد اليومي من الريلز (' || v_per || '). حاول غداً.');
  end if;
  if v_kind = 'video' and (select count(*) from public.reels where author_id = uid and kind = 'video' and created_at > now() - interval '24 hours') >= greatest(public._setting_int('reel_videos_per_day', 3), 1) then
    perform public._fail('DAILY_LIMIT', 'وصلت للحد اليومي من الفيديوهات (' || public._setting_int('reel_videos_per_day', 3) || '). حاول غداً.');
  end if;
  if (select count(*) from public.reels where author_id = uid) >= 60 then
    perform public._fail('REEL_CAP', 'وصلت للحد الأقصى (60 ريلاً). احذف بعض ريلاتك القديمة لتنشر الجديد.');
  end if;
  perform public._rate('reel_publish', 20, 3600);
  for pg in select * from jsonb_array_elements(p -> 'pages') loop
    i := i + 1; v_path := pg ->> 'path';
    if v_path is null or left(v_path, 74) is distinct from uid::text || '/' || v_id::text || '-'
       or v_path !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}-[A-Za-z0-9._-]{1,60}$' then perform public._fail('BAD_PATH', 'مسار صورة غير صالح.'); end if;
    if not exists (select 1 from storage.objects where bucket_id = 'reels' and name = v_path) then perform public._fail('MISSING_FILE', 'لم تكتمل إحدى الصور. أعد المحاولة.'); end if;
    if exists (select 1 from public.reel_pages where path = v_path) then perform public._fail('DUPLICATE', 'صورة مستعملة في ريل آخر.'); end if;
  end loop;
  if (select count(distinct x ->> 'path') from jsonb_array_elements(p -> 'pages') x) <> v_n then perform public._fail('BAD_PATH', 'صور مكررة.'); end if;
  if v_kind = 'video' then
    v_vpath := p -> 'video' ->> 'path';
    if v_vpath is null or v_vpath !~ ('^' || uid::text || '/' || v_id::text || '-video\.(mp4|webm)$') then perform public._fail('BAD_PATH', 'مسار الفيديو غير صالح.'); end if;
    select coalesce(nullif(o.metadata ->> 'size', '')::bigint, 0) into v_bytes from storage.objects o where o.bucket_id = 'reelvideos' and o.name = v_vpath;
    if not found then perform public._fail('MISSING_FILE', 'لم يكتمل رفع الفيديو. أعد المحاولة.'); end if;
    if exists (select 1 from public.reels where video_path = v_vpath) then perform public._fail('DUPLICATE', 'فيديو مستعمل في ريل آخر.'); end if;
    begin v_sec := round((p -> 'video' ->> 'seconds')::numeric)::int; exception when others then v_sec := null; end;
    if v_sec is null or v_sec < 1 then perform public._fail('BAD_DURATION', 'تعذّر قراءة مدة الفيديو.'); end if;
    if v_sec > (lim ->> 'video_sec')::int + 2 then
      perform public._fail('VIDEO_TOO_LONG', 'أطول مدة مسموحة لحسابك هي ' || public._fmt_dur((lim ->> 'video_sec')::int) || '، وفيديوك ' || public._fmt_dur(v_sec) || '.');
    end if;
    v_maxb := (lim ->> 'video_mb')::bigint * 1000000;
    if v_bytes > v_maxb + 1000000 then perform public._fail('VIDEO_TOO_BIG', 'حجم الفيديو أكبر من الحد المسموح (' || (lim ->> 'video_mb') || ' ميغابايت).'); end if;
    v_mime := case when v_vpath like '%.webm' then 'video/webm' else 'video/mp4' end;
    insert into public.reels(id, author_id, title, caption, kind, pages_count, video_path, video_sec, video_bytes, video_mime)
    values (v_id, uid, v_title, v_cap, 'video', 0, v_vpath, v_sec, v_bytes, v_mime) returning * into r;
  else
    insert into public.reels(id, author_id, title, caption, kind, pages_count) values (v_id, uid, v_title, v_cap, 'pages', v_n) returning * into r;
  end if;
  i := 0;
  for pg in select * from jsonb_array_elements(p -> 'pages') loop
    i := i + 1;
    insert into public.reel_pages(reel_id, position, path, width, height, bytes)
    values (v_id, i, pg ->> 'path', nullif(pg ->> 'w', '')::int, nullif(pg ->> 'h', '')::int, nullif(pg ->> 'bytes', '')::int);
  end loop;
  return public._reel_card(r, uid);
end $$;

-- عرض مدة بالعربية (للرسائل): 180 → «3 دقائق»
create or replace function public._fmt_dur(p_sec int) returns text
language sql immutable as $$
  select case when p_sec < 60 then p_sec::text || ' ثانية'
              when p_sec % 60 = 0 then (p_sec / 60)::text || ' دقيقة'
              else (p_sec / 60)::text || ' دقيقة و' || (p_sec % 60)::text || ' ثانية' end
$$;

-- حدودي الحالية (للواجهة: تعرضها قبل النشر)
create or replace function public.reel_limits() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login();
begin
  return public._reel_limits(uid) || jsonb_build_object('can_post', public._reel_can_post(uid));
end $$;

-- ---------- القوائم والعرض (للجميع، بما فيهم الزوار) ----------
-- p_kind: null = الكل، 'pages' = مانجا سريعة، 'video' = فيديوهات
drop function if exists public.reel_list(text, uuid, int, boolean);
create or replace function public.reel_list(p_sort text default 'new', p_author uuid default null, p_page int default 1, p_mine boolean default false, p_kind text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_per int := 24; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 24; items jsonb; total int; v_mine boolean := coalesce(p_mine, false);
        v_kind text := case when p_kind in ('pages', 'video') then p_kind end;
begin
  if v_mine and uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not v_mine and not public._setting_bool('reels_enabled', true) then return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'enabled', false); end if;
  select count(*) into total from public.reels r
   where ((v_mine and r.author_id = uid) or (not v_mine and r.status = 'published' and (p_author is null or r.author_id = p_author))) and (v_kind is null or r.kind = v_kind);
  select coalesce(jsonb_agg(public._reel_card(z.r, uid) order by z.n), '[]'::jsonb) into items from (
    select r, row_number() over (order by case when not v_mine and p_sort = 'popular' then r.likes_count end desc nulls last, r.created_at desc) as n
      from public.reels r
     where ((v_mine and r.author_id = uid) or (not v_mine and r.status = 'published' and (p_author is null or r.author_id = p_author))) and (v_kind is null or r.kind = v_kind)
     order by n limit v_per offset v_off) z;
  return jsonb_build_object('items', items, 'total', total, 'enabled', true, 'can_post', public._reel_can_post(uid));
end $$;

create or replace function public.reel_get(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); r public.reels; v_staff boolean := public._is_staff();
begin
  select * into r from public.reels where id = p_id;
  if not found then return null; end if;
  if r.status <> 'published' and not (v_staff or (uid is not null and r.author_id = uid)) then return null; end if;
  if not public._setting_bool('reels_enabled', true) and not (v_staff or (uid is not null and r.author_id = uid)) then return null; end if;
  return public._reel_card(r, uid) || jsonb_build_object(
    'pages_list', coalesce((select jsonb_agg(jsonb_build_object('path', path, 'w', width, 'h', height) order by position) from public.reel_pages where reel_id = r.id), '[]'::jsonb),
    'video', case when r.kind = 'video' then jsonb_build_object('path', r.video_path, 'seconds', r.video_sec, 'mime', r.video_mime, 'bytes', r.video_bytes) end,
    'hidden_reason', case when r.status = 'hidden' then r.hidden_reason end,
    'can_moderate', v_staff);
end $$;

create or replace function public.reel_view(p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  -- مشاهدة صاحب الريل لريله لا تُحتسب
  if not exists (select 1 from public.reels where id = p_id and status = 'published' and author_id is distinct from (select auth.uid())) then return; end if;
  if not public._rate_soft('rview:' || p_id::text, 1, 1800) then return; end if;
  update public.reels set views = views + 1 where id = p_id;
end $$;

-- ---------- إعجاب ----------
create or replace function public.reel_like(p_id uuid, p_like boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); r public.reels;
begin
  select * into r from public.reels where id = p_id and status = 'published';
  if not found then perform public._fail('NOT_FOUND', 'الريل غير موجود.'); end if;
  perform public._rate('reel_like', 120, 3600);
  if coalesce(p_like, true) then insert into public.reel_likes(reel_id, user_id) values (p_id, uid) on conflict do nothing;
  else delete from public.reel_likes where reel_id = p_id and user_id = uid; end if;
  return jsonb_build_object('liked', coalesce(p_like, true), 'likes', (select likes_count from public.reels where id = p_id));
end $$;

-- ---------- حذف الريل (صاحبه) ----------
-- يرجع مسارات الصور ليحذفها المتصفح من المخزن
create or replace function public.reel_delete(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); r public.reels; v_paths jsonb;
begin
  select * into r from public.reels where id = p_id;
  if not found then perform public._fail('NOT_FOUND', 'الريل غير موجود.'); end if;
  if r.author_id <> uid and coalesce(public._role(), '') <> 'owner' then perform public._fail('FORBIDDEN', 'يمكنك حذف ريلاتك فقط.'); end if;
  select coalesce(jsonb_agg(path order by position), '[]'::jsonb) into v_paths from public.reel_pages where reel_id = p_id;
  if r.author_id <> uid then perform public._audit('reel.delete', 'reel', p_id::text, jsonb_build_object('title', r.title, 'author', r.author_id), null, 'حذف من المالك'); end if;
  delete from public.reels where id = p_id;
  return jsonb_build_object('ok', true, 'paths', v_paths, 'video', r.video_path);
end $$;

-- ---------- الإشراف (المراجع والمالك) ----------
create or replace function public.reel_hide(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); r public.reels; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'اكتب سبب الإخفاء (5 أحرف على الأقل).'); end if;
  select * into r from public.reels where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الريل غير موجود.'); end if;
  if public._role() <> 'owner' and exists (select 1 from public.profiles where id = r.author_id and role = 'owner') then
    perform public._fail('FORBIDDEN', 'لا يمكن إخفاء ريل المالك.');
  end if;
  update public.reels set status = 'hidden', hidden_by = uid, hidden_reason = v_reason, hidden_at = now() where id = p_id;
  perform public._audit('reel.hide', 'reel', p_id::text, jsonb_build_object('title', r.title), null, v_reason);
  perform public._notify(r.author_id, 'system', 'أُخفي أحد ريلاتك', 'العنوان: «' || r.title || '». السبب: ' || v_reason, '#/reels?mine=1');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.reel_unhide(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); r public.reels;
begin
  select * into r from public.reels where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الريل غير موجود.'); end if;
  update public.reels set status = 'published', hidden_by = null, hidden_reason = null, hidden_at = null where id = p_id;
  perform public._audit('reel.unhide', 'reel', p_id::text, jsonb_build_object('title', r.title), null, null);
  perform public._notify(r.author_id, 'system', 'أُعيد نشر ريلك', 'العنوان: «' || r.title || '».', '#/reel/' || p_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- ---------- تعليقات الريلز (4.2) ----------
-- القراءة للجميع (حتى الزوار)، والكتابة للأعضاء. تعديل التعليق وحذفه وإعجابه وإخفاؤه بنفس دوال تعليقات المانجا (edit_comment ...).
create or replace function public.reel_comments(p_reel uuid, p_page int default 1, p_sort text default 'new') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  r public.reels; uid uuid := auth.uid(); v_staff boolean := public._is_staff(); v_per int := 20;
  v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; tops uuid[]; items jsonb; total int;
begin
  select * into r from public.reels where id = p_reel;
  if not found then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if;
  if (r.status <> 'published' or not public._setting_bool('reels_enabled', true)) and not v_staff and not (uid is not null and r.author_id = uid) then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0);
  end if;
  select count(*) into total from public.comments c where c.reel_id = p_reel and c.root_id is null;
  select array_agg(id order by ord) into tops from (
    select c.id, row_number() over (order by case when p_sort = 'top' then c.likes_count end desc nulls last, c.created_at desc) ord
      from public.comments c where c.reel_id = p_reel and c.root_id is null
     order by ord limit v_per offset v_off) t;
  select coalesce(jsonb_agg(public._comment_json(c, uid, v_staff) order by
      case when c.root_id is null then array_position(tops, c.id) else array_position(tops, c.root_id) end,
      c.root_id nulls first, c.created_at), '[]') into items
    from public.comments c where c.id = any(coalesce(tops, '{}')) or c.root_id = any(coalesce(tops, '{}'));
  return jsonb_build_object('items', items, 'total', total, 'page', greatest(coalesce(p_page, 1), 1), 'per', v_per);
end $$;

create or replace function public.reel_comment_add(p_reel uuid, p_body text, p_parent uuid default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_user(); v_body text := btrim(coalesce(p_body, '')); par public.comments; v_depth int := 0; v_root uuid; v_parent uuid;
  c public.comments; v_staff boolean := public._is_staff(); r public.reels; v_name text;
begin
  if not public._setting_bool('comments_enabled', true) then perform public._fail('COMMENTS_OFF', 'التعليقات متوقفة حالياً.'); end if;
  if char_length(v_body) < 1 or char_length(v_body) > 2000 then perform public._fail('BAD_COMMENT', 'التعليق من 1 إلى 2000 حرف.'); end if;
  select * into r from public.reels where id = p_reel;
  if not found or (r.status <> 'published' and not v_staff) or (not public._setting_bool('reels_enabled', true) and not v_staff) then perform public._fail('NOT_FOUND', 'الريل غير متاح.'); end if;
  perform public._rate('comment', 8, 120);
  if exists (select 1 from public.comments where user_id = uid and reel_id = p_reel and body = v_body and created_at > now() - interval '10 minutes') then
    perform public._fail('DUPLICATE', 'أرسلت نفس التعليق قبل قليل.');
  end if;
  v_parent := p_parent;
  if p_parent is not null then
    select * into par from public.comments where id = p_parent;
    if not found or par.reel_id is distinct from p_reel then perform public._fail('BAD_PARENT', 'التعليق المردود عليه غير موجود.'); end if;
    if par.hidden or par.deleted_at is not null then perform public._fail('BAD_PARENT', 'لا يمكن الرد على هذا التعليق.'); end if;
    v_root := coalesce(par.root_id, par.id);
    if par.depth >= 3 then v_parent := par.parent_id; v_depth := 3; else v_depth := par.depth + 1; end if;
  end if;
  insert into public.comments(reel_id, user_id, parent_id, root_id, depth, body) values (p_reel, uid, v_parent, v_root, v_depth, v_body) returning * into c;
  select display_name into v_name from public.profiles where id = uid;
  if par.id is not null and par.user_id <> uid then
    perform public._notify(par.user_id, 'comment_reply', 'رد جديد على تعليقك', v_name || ' ردّ على تعليقك في ريل «' || r.title || '».', '#/reel/' || p_reel::text);
  elsif par.id is null and r.author_id <> uid then
    perform public._notify(r.author_id, 'comment_reply', 'تعليق جديد على ريلك', v_name || ' علّق على «' || r.title || '».', '#/reel/' || p_reel::text);
  end if;
  return public._comment_json(c, uid, v_staff);
end $$;

-- ---------- قفل الجداول الجديدة ----------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
-- =====================================================================
--  الجزء 13 (الإصدار 4.1): فحص الذكاء الاصطناعي للمانجا (ليس للريلز)
--  قبل النشر: يفحص الذكاء الاصطناعي الغلاف وصفحات الفصول (هل هي مانجا فعلاً؟ أم صورة حقيقية/لقطة شاشة/إعلان...).
--    • سليم  → يُنشر تلقائياً (إن فُعّل النشر التلقائي ولم يكن الناشر "أحمر")، وتصل ملاحظاته للمراجعين.
--    • مشتبه → يبقى بانتظار المراجعة مع السبب، ويصل المراجعين تنبيه.
--    • تعذّر الفحص (لا مفتاح/خطأ/حد يومي) → مراجعة بشرية كما كانت تماماً.
--  الفحص نفسه يجري في دالة Edge باسم ai-check؛ هذا الملف هو جانب القاعدة فقط.
--  إضافات فقط: لا يحذف ولا يغيّر أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

insert into public.site_settings(key, value) values ('ai_daily_pages', '1500') on conflict (key) do nothing;

create table if not exists public.ai_checks(
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('manga', 'chapter')),
  target_id uuid not null,
  manga_id uuid not null references public.mangas(id) on delete cascade,
  publisher_id uuid,
  digest text,
  state text not null default 'queued' check (state in ('queued', 'checking', 'passed', 'flagged', 'error', 'skipped')),
  result jsonb not null default '{}'::jsonb,
  summary text,
  pages_total int not null default 0,
  pages_done int not null default 0,
  pages_flagged int not null default 0,
  notes_state text not null default 'none' check (notes_state in ('none', 'open', 'seen', 'taken_down')),
  model text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text
);
create unique index if not exists ai_checks_active on public.ai_checks(target_type, target_id) where state in ('queued', 'checking');
create index if not exists ai_checks_target on public.ai_checks(target_type, target_id, created_at desc);
create index if not exists ai_checks_notes on public.ai_checks(created_at desc) where notes_state = 'open';
create index if not exists ai_checks_manga on public.ai_checks(manga_id);
create index if not exists ai_checks_day on public.ai_checks(finished_at) where state in ('passed', 'flagged');

-- ---------- مساعدات داخلية ----------
create or replace function public._ai_latest(p_type text, p_id uuid) returns public.ai_checks
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select a from public.ai_checks a where a.target_type = p_type and a.target_id = p_id order by a.created_at desc limit 1
$$;

create or replace function public._ai_state(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select a.state from public.ai_checks a where a.target_type = p_type and a.target_id = p_id order by a.created_at desc limit 1), 'none')
$$;

create or replace function public._ai_label(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when p_type = 'manga' then coalesce((select title from public.mangas where id = p_id), '—')
    else coalesce((select m.title || ' — الفصل ' || public._num(c.number) from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = p_id), '—') end
$$;

create or replace function public._ai_on() returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(public._setting('ai_review') #>> '{}', 'on') = 'on'
$$;

-- يضيف عملاً لطابور الفحص. يعيد معرّف الفحص (قد يكون فحصاً سابقاً لنفس المحتوى فلا يُعاد)، أو null إن كان الفحص معطّلاً.
create or replace function public._ai_queue(p_type text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_manga uuid; v_pub uuid; v_digest text; v_new uuid; prev public.ai_checks;
begin
  if not public._ai_on() then return null; end if;
  if p_type = 'manga' then
    select m.id, m.publisher_id, m.cover_path into v_manga, v_pub, v_digest from public.mangas m where m.id = p_id;
  else
    select m.id, m.publisher_id, c.pages_digest into v_manga, v_pub, v_digest from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = p_id;
  end if;
  if v_manga is null then return null; end if;
  prev := public._ai_latest(p_type, p_id);
  -- نفس المحتوى فُحص سابقاً بنتيجة نهائية (سليم/مشتبه): لا نعيد الفحص، حتى لا يُعاد "رمي النرد"
  if prev.id is not null and prev.state in ('passed', 'flagged') and prev.digest is not distinct from v_digest and v_digest is not null then
    return prev.id;
  end if;
  -- إلغاء أي فحص عالق لنفس العمل (محتواه تغيّر أو أُعيد إرساله)
  update public.ai_checks set state = 'skipped', summary = 'أُلغي الفحص لأن العمل أُعيد إرساله.', finished_at = now(), claimed_at = null
   where target_type = p_type and target_id = p_id and state in ('queued', 'checking');
  insert into public.ai_checks(target_type, target_id, manga_id, publisher_id, digest) values (p_type, p_id, v_manga, v_pub, v_digest) returning id into v_new;
  return v_new;
end $$;

-- هل سبق أن رفض مراجع بشري هذا العمل أو طلب تعديله؟ عندها لا ينشره الذكاء الاصطناعي من تلقاء نفسه عند إعادة الإرسال: القرار البشري يحتاج نظرة بشرية.
create or replace function public._ai_human_negative(p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.review_log l where l.target_type = p_type and l.target_id = p_id and l.actor_id is not null and l.event in ('rejected', 'changes_requested'))
$$;

-- ينفّذ ما يترتب على نتائج الفحص لمانجا واحدة: قبول المانجا تلقائياً ونشر فصولها السليمة.
-- لا يلمس أي عمل مشتبه به، ولا أي عمل لم يُفحص، ولا ناشراً "أحمر" أو موقوفاً.
create or replace function public._ai_settle(p_manga uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; mc public.ai_checks; ch record; v_ok boolean; n_open int; n_pass int; v_out jsonb := jsonb_build_object('manga', false, 'chapters', 0); v_cnt int := 0;
begin
  select * into m from public.mangas where id = p_manga for update;
  if not found then return null; end if;
  v_ok := public._setting_bool('ai_autopublish', true)
          and public._trust_eff(m.publisher_id) <> 'red'
          and not exists (select 1 from public.profiles p where p.id = m.publisher_id and p.suspended_until is not null and p.suspended_until > now());
  if not v_ok then return v_out; end if;

  if m.status = 'pending' then
    mc := public._ai_latest('manga', m.id);
    if mc.id is not null and mc.state = 'passed' and not public._ai_human_negative('manga', m.id) and coalesce((public._votes('manga', m.id) ->> 'negatives')::int, 0) = 0 then
      select count(*) filter (where public._ai_state('chapter', c.id) in ('queued', 'checking')),
             count(*) filter (where public._ai_state('chapter', c.id) = 'passed' and not public._ai_human_negative('chapter', c.id))
        into n_open, n_pass
        from public.chapters c where c.manga_id = m.id and c.status = 'pending' and c.pages_count > 0;
      if n_open = 0 and n_pass > 0 then
        update public.mangas set status = 'approved', approved_at = now() where id = m.id;
        insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, final)
        values ('manga', m.id, m.title, m.id, m.publisher_id, null, 'auto_approved', 'فحص الذكاء الاصطناعي: لا مخالفات ظاهرة في الغلاف والفصول.', true);
        perform public._notify(m.publisher_id, 'review_result', 'تم قبول «' || m.title || '»', 'نُشرت تلقائياً بعد فحص الذكاء الاصطناعي.', '#/dash/manga/' || m.id::text);
        m.status := 'approved'; v_out := jsonb_set(v_out, '{manga}', 'true');
      end if;
    end if;
  end if;

  if m.status = 'approved' then
    for ch in select c.* from public.chapters c where c.manga_id = m.id and c.status = 'pending' and c.pages_count > 0 order by c.number loop
      if public._ai_state('chapter', ch.id) = 'passed' and not public._ai_human_negative('chapter', ch.id) and coalesce((public._votes('chapter', ch.id) ->> 'negatives')::int, 0) = 0 then
        perform public._publish_chapter(ch.id);
        insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, final)
        values ('chapter', ch.id, m.title || ' — الفصل ' || public._num(ch.number), m.id, m.publisher_id, null, 'auto_approved', 'فحص الذكاء الاصطناعي: لا مخالفات ظاهرة.', true);
        perform public._notify(m.publisher_id, 'review_result', 'تم قبول «' || m.title || ' — الفصل ' || public._num(ch.number) || '»', 'نُشر تلقائياً بعد فحص الذكاء الاصطناعي.', '#/dash/chapter/' || ch.id::text);
        v_cnt := v_cnt + 1;
      end if;
    end loop;
    v_out := jsonb_set(v_out, '{chapters}', to_jsonb(v_cnt));
  end if;

  if (v_out ->> 'manga')::boolean or v_cnt > 0 then
    perform public._refresh_manga(m.id);
    perform public._recompute_trust(m.publisher_id);
  end if;
  return v_out;
end $$;

-- ---------- دوال الخدمة (تستدعيها دالة Edge بمفتاح الخدمة فقط؛ لا تُمنح لأحد من المتصفح) ----------
create or replace function public._ai_service_only() returns void
language plpgsql stable as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform public._fail('FORBIDDEN', 'هذه الدالة داخلية.');
  end if;
end $$;

-- من هو المستدعي؟ (لدالة Edge: تتحقق من الدور قبل اختبار الاتصال)
create or replace function public.ai_caller(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  return (select jsonb_build_object('id', id, 'role', role, 'suspended', suspended_until is not null and suspended_until > now()) from public.profiles where id = p_uid);
end $$;

-- يحجز فحصاً للعمل عليه. يعيد قائمة الصور ونتائج الصفحات المنجزة سابقاً (للاستكمال).
create or replace function public.ai_claim(p_check uuid, p_caller uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.ai_checks; v_role text; v_susp boolean; v_items jsonb; v_bucket text; v_day int; v_limit int := public._setting_int('ai_daily_pages', 1500); v_exists boolean;
begin
  perform public._ai_service_only();
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  select role, suspended_until is not null and suspended_until > now() into v_role, v_susp from public.profiles where id = p_caller;
  if v_role is null or v_susp or not (p_caller = a.publisher_id or v_role in ('owner', 'reviewer')) then
    perform public._fail('FORBIDDEN', 'لا تملك صلاحية تشغيل هذا الفحص.');
  end if;
  if a.state not in ('queued', 'checking') then
    return jsonb_build_object('finished', true, 'state', a.state, 'summary', a.summary, 'staff', v_role in ('owner', 'reviewer'));
  end if;
  if a.state = 'checking' and a.claimed_at is not null and a.claimed_at > now() - interval '3 minutes' then
    return jsonb_build_object('busy', true);
  end if;

  -- العمل ما زال موجوداً وبانتظار المراجعة/منشور؟
  if a.target_type = 'manga' then
    select exists (select 1 from public.mangas where id = a.target_id and status in ('pending', 'approved')) into v_exists;
  else
    select exists (select 1 from public.chapters where id = a.target_id and status in ('pending', 'published')) into v_exists;
  end if;
  if not v_exists then
    update public.ai_checks set state = 'skipped', summary = 'لم يعد العمل بانتظار المراجعة.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'لم يعد العمل بانتظار المراجعة.');
  end if;

  if a.target_type = 'manga' then
    v_bucket := 'covers';
    select coalesce(jsonb_agg(jsonb_build_object('i', 1, 'path', m.cover_path)), '[]') into v_items from public.mangas m where m.id = a.target_id and m.cover_path is not null;
  else
    v_bucket := 'pages';
    select coalesce(jsonb_agg(jsonb_build_object('i', position, 'path', path) order by position), '[]') into v_items from public.chapter_pages where chapter_id = a.target_id;
  end if;
  if jsonb_array_length(v_items) = 0 then
    update public.ai_checks set state = 'skipped', summary = 'لا توجد صور للفحص.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'لا توجد صور للفحص.');
  end if;

  -- حد يومي لحماية الحصة المجانية
  select coalesce(sum(pages_total), 0) into v_day from public.ai_checks where finished_at > now() - interval '24 hours' and state in ('passed', 'flagged');
  if v_day + jsonb_array_length(v_items) > v_limit and a.pages_done = 0 then
    update public.ai_checks set state = 'skipped', summary = 'تجاوز الحد اليومي لفحص الذكاء الاصطناعي؛ تُراجع يدوياً.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'تجاوز الحد اليومي لفحص الذكاء الاصطناعي؛ تُراجع يدوياً.');
  end if;
  if a.attempts >= 15 then
    update public.ai_checks set state = 'error', summary = 'تعذّر إكمال الفحص بعد محاولات كثيرة.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'error', 'summary', 'تعذّر إكمال الفحص بعد محاولات كثيرة.');
  end if;

  update public.ai_checks set state = 'checking', claimed_at = now(), attempts = attempts + 1, pages_total = jsonb_array_length(v_items) where id = a.id;
  return jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'bucket', v_bucket, 'items', v_items,
    'done', coalesce(a.result -> 'pages', '[]'::jsonb), 'label', public._ai_label(a.target_type, a.target_id), 'staff', v_role in ('owner', 'reviewer'));
end $$;

-- حفظ التقدّم أثناء الفحص (وتجديد الحجز). p_release = أنهيت هذه الجولة وسأستكمل لاحقاً.
create or replace function public.ai_progress(p_check uuid, p_pages jsonb, p_release boolean default false, p_model text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.ai_checks;
begin
  perform public._ai_service_only();
  if jsonb_typeof(p_pages) is distinct from 'array' then perform public._fail('BAD_VALUE', 'نتائج غير صالحة.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  if a.state <> 'checking' then return jsonb_build_object('cancelled', true, 'state', a.state); end if;
  update public.ai_checks set result = jsonb_build_object('pages', p_pages), pages_done = jsonb_array_length(p_pages),
         model = coalesce(p_model, model),
         state = case when p_release then 'queued' else 'checking' end,
         claimed_at = case when p_release then null else now() end
   where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

-- ختم الفحص بنتيجة نهائية، وتنفيذ ما يترتب عليها
create or replace function public.ai_finish(p_check uuid, p_state text, p_result jsonb, p_summary text, p_model text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.ai_checks; v_tstatus text; v_notes boolean; v_ns text := 'none'; u record; v_settle jsonb; v_flagged int; v_total int; v_label text; v_res jsonb := coalesce(p_result, '{}'::jsonb);
begin
  perform public._ai_service_only();
  if p_state not in ('passed', 'flagged', 'error', 'skipped') then perform public._fail('BAD_VALUE', 'حالة غير صالحة.'); end if;
  if jsonb_typeof(v_res) <> 'object' or length(v_res::text) > 300000 then perform public._fail('BAD_VALUE', 'نتيجة غير صالحة.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  if a.state not in ('queued', 'checking') then return jsonb_build_object('already', true, 'state', a.state); end if;

  v_total := coalesce(nullif(v_res ->> 'total', '')::int, a.pages_total);
  v_flagged := coalesce(nullif(v_res ->> 'flagged', '')::int, 0);
  if a.target_type = 'manga' then select status into v_tstatus from public.mangas where id = a.target_id;
  else select status into v_tstatus from public.chapters where id = a.target_id; end if;
  v_notes := jsonb_typeof(v_res -> 'notes') = 'array' and jsonb_array_length(v_res -> 'notes') > 0;
  if p_state = 'passed' and v_notes then v_ns := 'open';
  elsif p_state = 'flagged' and v_tstatus in ('approved', 'published') then v_ns := 'open'; end if;

  update public.ai_checks set state = p_state, result = v_res, summary = left(coalesce(p_summary, ''), 600), model = coalesce(p_model, model),
         pages_total = v_total, pages_done = v_total, pages_flagged = v_flagged, notes_state = v_ns, finished_at = now(), claimed_at = null
   where id = a.id;

  if p_state = 'flagged' then
    v_label := public._ai_label(a.target_type, a.target_id);
    for u in select id from public.profiles where role in ('owner', 'reviewer') and id is distinct from a.publisher_id and (suspended_until is null or suspended_until <= now()) loop
      perform public._notify(u.id, 'system',
        case when v_tstatus in ('approved', 'published') then 'الذكاء الاصطناعي لاحظ مشكلة في عمل منشور' else 'الذكاء الاصطناعي احتجز عملاً للمراجعة' end,
        v_label || ' — ' || left(coalesce(p_summary, ''), 200),
        case when v_tstatus in ('approved', 'published') then '#/review/notes' else '#/review/' || a.target_type || '/' || a.target_id::text end);
    end loop;
  end if;

  v_settle := public._ai_settle(a.manga_id);
  return jsonb_build_object('state', p_state, 'settled', v_settle);
end $$;

-- آخر اختبار اتصال أجراه المالك (يظهر في لوحته)
create or replace function public.ai_record_test(p_ok boolean, p_model text, p_msg text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  insert into public.site_settings(key, value) values ('ai_last_test', jsonb_build_object('at', now(), 'ok', p_ok, 'model', p_model, 'msg', left(coalesce(p_msg, ''), 300)))
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ---------- دوال المتصفح ----------
-- فحوص تنتظر من يشغّلها (للناشر: أعماله؛ للطاقم: الكل). يستدعيها المتصفح ليستكمل ما انقطع.
create or replace function public.ai_todo() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_staff boolean := public._is_staff();
begin
  if not public._ai_on() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'label', public._ai_label(a.target_type, a.target_id)) order by a.created_at)
    from (select * from public.ai_checks x
           where (x.state = 'queued' or (x.state = 'checking' and x.claimed_at < now() - interval '3 minutes'))
             and (v_staff or x.publisher_id = uid) and x.created_at > now() - interval '14 days'
           order by x.created_at limit 8) a), '[]'::jsonb);
end $$;

-- حالة فحوص معيّنة (لشريط التقدّم). الناشر لا يرى أسباب الفحص، فقط هل انتهى.
create or replace function public.ai_status(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_staff boolean := public._is_staff();
begin
  if p_ids is null or cardinality(p_ids) = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'state', a.state,
      'done', a.pages_done, 'total', a.pages_total,
      'busy', a.state in ('queued', 'checking'),
      'outcome', case when a.target_type = 'manga' then (select status from public.mangas where id = a.target_id) else (select status from public.chapters where id = a.target_id) end,
      'summary', case when v_staff then a.summary end))
    from public.ai_checks a where a.id = any(p_ids[1:20]) and (v_staff or a.publisher_id = uid)), '[]'::jsonb);
end $$;

-- ملخص فحص لعمل (للمراجعين فقط)
create or replace function public._ai_brief(p_type text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when a.id is null then jsonb_build_object('state', 'none')
    else jsonb_build_object('id', a.id, 'state', a.state, 'summary', a.summary, 'pages', a.pages_total, 'flagged', a.pages_flagged,
         'notes', case when jsonb_typeof(a.result -> 'notes') = 'array' then jsonb_array_length(a.result -> 'notes') else 0 end,
         'notes_state', a.notes_state, 'at', a.finished_at) end
  from (select (public._ai_latest(p_type, p_id)).*) a
$$;

-- تفاصيل الفحص الكاملة لصفحة المراجعة: الأسباب، الملاحظات، والصفحات المعلّمة مع مساراتها
create or replace function public._ai_detail(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare a public.ai_checks;
begin
  a := public._ai_latest(p_type, p_id);
  if a.id is null then return jsonb_build_object('state', 'none'); end if;
  return jsonb_build_object('id', a.id, 'state', a.state, 'summary', a.summary, 'model', a.model, 'at', a.finished_at, 'attempts', a.attempts,
    'total', a.pages_total, 'flagged', a.pages_flagged, 'notes_state', a.notes_state,
    'reasons', coalesce(a.result -> 'reasons', '[]'::jsonb), 'notes', coalesce(a.result -> 'notes', '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('i', (e ->> 'i')::int, 'cat', e ->> 'cat', 'flag', coalesce((e ->> 'flag')::boolean, false), 'note', e ->> 'note',
        'path', case when p_type = 'chapter' then (select path from public.chapter_pages where chapter_id = p_id and position = (e ->> 'i')::int)
                     else (select cover_path from public.mangas where id = p_id) end) order by (e ->> 'i')::int)
        from jsonb_array_elements(coalesce(a.result -> 'pages', '[]'::jsonb)) e
       where coalesce((e ->> 'flag')::boolean, false) or nullif(e ->> 'note', '') is not null), '[]'::jsonb));
end $$;

-- ---------- ملاحظات الذكاء الاصطناعي للمراجعين ----------
create or replace function public.ai_note_list(p_filter text default 'open', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_per int := 20; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; items jsonb; total int; v_open int;
begin
  select count(*) into v_open from public.ai_checks where notes_state = 'open';
  select count(*) into total from public.ai_checks a
   where case p_filter when 'open' then a.notes_state = 'open' when 'done' then a.notes_state in ('seen', 'taken_down') else a.notes_state <> 'none' end;
  select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'type', z.target_type, 'target_id', z.target_id, 'manga_id', z.manga_id, 'label', public._ai_label(z.target_type, z.target_id),
      'state', z.state, 'summary', z.summary, 'notes', coalesce(z.result -> 'notes', '[]'::jsonb), 'reasons', coalesce(z.result -> 'reasons', '[]'::jsonb),
      'notes_state', z.notes_state, 'at', z.finished_at, 'pages', z.pages_total, 'flagged', z.pages_flagged,
      'target_status', case when z.target_type = 'manga' then (select status from public.mangas where id = z.target_id) else (select status from public.chapters where id = z.target_id) end,
      'cover', (select cover_path from public.mangas where id = z.manga_id),
      'publisher', (select display_name from public.profiles where id = z.publisher_id),
      'reviewed_by', (select display_name from public.profiles where id = z.reviewed_by), 'review_note', z.review_note) order by z.finished_at desc), '[]'::jsonb) into items from (
    select * from public.ai_checks a
     where case p_filter when 'open' then a.notes_state = 'open' when 'done' then a.notes_state in ('seen', 'taken_down') else a.notes_state <> 'none' end
     order by a.finished_at desc limit v_per offset v_off) z;
  return jsonb_build_object('items', items, 'total', total, 'open', v_open);
end $$;

-- p_action: seen (اطلعت) | takedown (سحب العمل من النشر مع سبب)
create or replace function public.ai_note_action(p_check uuid, p_action text, p_reason text default null, p_category text default 'violation') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner', 'reviewer'); a public.ai_checks; m public.mangas; c public.chapters; v_reason text := btrim(coalesce(p_reason, '')); v_cat text := coalesce(nullif(btrim(p_category), ''), 'violation'); v_title text;
begin
  if p_action not in ('seen', 'takedown') then perform public._fail('BAD_ACTION', 'إجراء غير معروف.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الملاحظة غير موجودة.'); end if;
  if a.notes_state <> 'open' then perform public._fail('BAD_STATE', 'سبق التعامل مع هذه الملاحظة.'); end if;
  if p_action = 'seen' then
    update public.ai_checks set notes_state = 'seen', reviewed_by = uid, reviewed_at = now(), review_note = nullif(v_reason, '') where id = a.id;
    return jsonb_build_object('ok', true, 'notes_state', 'seen');
  end if;
  if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'اكتب سبب سحب العمل (5 أحرف على الأقل).'); end if;
  if v_cat not in ('quality', 'violation', 'incomplete', 'other') then perform public._fail('BAD_CATEGORY', 'تصنيف السبب غير صالح.'); end if;
  if a.target_type = 'chapter' then
    select * into c from public.chapters where id = a.target_id for update;
    if not found then perform public._fail('NOT_FOUND', 'الفصل غير موجود.'); end if;
    if c.status not in ('published', 'pending') then perform public._fail('BAD_STATE', 'هذا الفصل ليس منشوراً ولا بانتظار المراجعة.'); end if;
    select * into m from public.mangas where id = c.manga_id;
    if m.publisher_id = uid and public._role() <> 'owner' then perform public._fail('SELF_REVIEW', 'لا يمكنك سحب أعمالك بهذه الطريقة.'); end if;
    v_title := m.title || ' — الفصل ' || public._num(c.number);
    update public.chapters set status = 'rejected', reject_reason = v_reason where id = c.id;
    perform public._refresh_manga(m.id);
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, category, final)
    values ('chapter', c.id, v_title, m.id, m.publisher_id, uid, 'rejected', v_reason, v_cat, true);
    perform public._notify(m.publisher_id, 'review_result', 'سُحب «' || v_title || '» من النشر', 'السبب: ' || v_reason, '#/dash/chapter/' || c.id::text);
  else
    select * into m from public.mangas where id = a.target_id for update;
    if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
    if m.status not in ('approved', 'pending') then perform public._fail('BAD_STATE', 'هذه المانجا ليست منشورة ولا بانتظار المراجعة.'); end if;
    if m.publisher_id = uid and public._role() <> 'owner' then perform public._fail('SELF_REVIEW', 'لا يمكنك سحب أعمالك بهذه الطريقة.'); end if;
    v_title := m.title;
    update public.mangas set status = 'archived', archive_kind = 'rejected', archive_reason = v_reason, archived_at = now(), archived_by = uid, featured = false where id = m.id;
    update public.chapters set status = 'rejected', reject_reason = v_reason where manga_id = m.id and status = 'pending';
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, category, final)
    values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'rejected', v_reason, v_cat, true);
    perform public._notify(m.publisher_id, 'review_result', 'سُحبت «' || m.title || '» من النشر', 'السبب: ' || v_reason, '#/dash/manga/' || m.id::text);
  end if;
  update public.ai_checks set notes_state = 'taken_down', reviewed_by = uid, reviewed_at = now(), review_note = v_reason where id = a.id;
  perform public._audit('ai.takedown', a.target_type, a.target_id::text, null, jsonb_build_object('check', a.id), v_reason);
  perform public._recompute_trust(m.publisher_id);
  return jsonb_build_object('ok', true, 'notes_state', 'taken_down');
end $$;

-- إعادة الفحص (للطاقم فقط، حتى لا يعيد الناشر "رمي النرد"): لعمل بانتظار المراجعة أو منشور
create or replace function public.ai_requeue(p_type text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_ok boolean; v_id uuid; prev public.ai_checks;
begin
  if p_type not in ('manga', 'chapter') then perform public._fail('BAD_TYPE', 'نوع غير صالح.'); end if;
  if not public._ai_on() then perform public._fail('AI_OFF', 'فحص الذكاء الاصطناعي متوقف من الإعدادات.'); end if;
  if p_type = 'manga' then select exists (select 1 from public.mangas where id = p_id and status in ('pending', 'approved')) into v_ok;
  else select exists (select 1 from public.chapters where id = p_id and status in ('pending', 'published')) into v_ok; end if;
  if not v_ok then perform public._fail('BAD_STATE', 'لا يمكن فحص هذا العمل بحالته الحالية.'); end if;
  perform public._rate('ai_requeue', 60, 3600);
  prev := public._ai_latest(p_type, p_id);
  if prev.id is not null and prev.state in ('queued', 'checking') then return jsonb_build_object('check', prev.id, 'reused', true); end if;
  -- إعادة الفحص تتجاوز قاعدة "نفس المحتوى": نمسح بصمة السابق ليُنشأ فحص جديد
  update public.ai_checks set digest = null where id = prev.id;
  v_id := public._ai_queue(p_type, p_id);
  return jsonb_build_object('check', v_id);
end $$;

-- إحصاءات للمالك
create or replace function public._ai_stats() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'on', public._ai_on(), 'autopublish', public._setting_bool('ai_autopublish', true), 'daily_limit', public._setting_int('ai_daily_pages', 1500),
    'today', jsonb_build_object(
      'passed', (select count(*) from public.ai_checks where state = 'passed' and finished_at > now() - interval '24 hours'),
      'flagged', (select count(*) from public.ai_checks where state = 'flagged' and finished_at > now() - interval '24 hours'),
      'error', (select count(*) from public.ai_checks where state = 'error' and finished_at > now() - interval '24 hours'),
      'skipped', (select count(*) from public.ai_checks where state = 'skipped' and finished_at > now() - interval '24 hours'),
      'pages', (select coalesce(sum(pages_total), 0) from public.ai_checks where state in ('passed', 'flagged') and finished_at > now() - interval '24 hours')),
    'waiting', (select count(*) from public.ai_checks where state in ('queued', 'checking')),
    'open_notes', (select count(*) from public.ai_checks where notes_state = 'open'),
    'last_test', public._setting('ai_last_test'))
$$;

-- ---------- قفل الجداول الجديدة ----------
-- ---------- مفتاح Gemini يحفظه المالك من صفحة الإدارة (بديل أسهل من أسرار Supabase) ----------
-- جدول مغلق تماماً: لا صلاحية لأحد من المتصفح عليه، ولا تقرأه إلا دالة Edge بمفتاح الخدمة. لا يُعاد المفتاح للمتصفح أبداً (آخر 4 رموز فقط).
create table if not exists public.private_secrets(
  key text primary key,
  value text not null check (char_length(value) between 20 and 300),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- يستخرج المفتاح من أي نص لصقه المالك (حتى لو لصق أمر curl كاملاً أو وضع مسافات/علامات اقتباس)
create or replace function public._ai_extract_key(p_text text) returns text
language plpgsql immutable set search_path = public, extensions, pg_temp as $$
declare m text[]; t text;
begin
  m := regexp_match(coalesce(p_text, ''), '(AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_.-]{20,})');
  if m is not null then
    -- المفتاح الذي تعرضه Google مقطوعاً بنقاط (...) ليس مفتاحاً كاملاً
    if m[1] ~ '\.\.$' or position(m[1] || chr(8230) in p_text) > 0 then return null; end if;
    return regexp_replace(m[1], '[.]+$', '');
  end if;
  t := regexp_replace(coalesce(p_text, ''), '[\s"''`]', '', 'g');
  if t ~ '^[A-Za-z0-9_.-]{20,200}$' and t !~ '\.\.$' then return t; end if;
  return null;
end $$;

create or replace function public.ai_key_set(p_value text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); k text;
begin
  perform public._rate('ai_key_set', 20, 3600);
  if char_length(coalesce(p_value, '')) > 5000 then perform public._fail('BAD_KEY', 'النص طويل جداً. الصق المفتاح فقط.'); end if;
  k := public._ai_extract_key(p_value);
  if k is null then perform public._fail('BAD_KEY', 'لم أجد مفتاحاً داخل النص. انسخ المفتاح من Google AI Studio بأيقونة النسخ والصقه هنا.'); end if;
  insert into public.private_secrets(key, value, updated_by) values ('gemini_api_key', k, uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  perform public._audit('ai.key_set', 'setting', 'gemini_api_key', null, jsonb_build_object('tail', right(k, 4)), null);
  return jsonb_build_object('ok', true, 'set', true, 'tail', right(k, 4));
end $$;

create or replace function public.ai_key_clear() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner');
begin
  delete from public.private_secrets where key = 'gemini_api_key';
  perform public._audit('ai.key_clear', 'setting', 'gemini_api_key', null, null, null);
  return jsonb_build_object('ok', true, 'set', false);
end $$;

create or replace function public.ai_key_status() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); r public.private_secrets;
begin
  select * into r from public.private_secrets where key = 'gemini_api_key';
  if not found then return jsonb_build_object('set', false); end if;
  return jsonb_build_object('set', true, 'tail', right(r.value, 4), 'at', r.updated_at);
end $$;

-- لدالة Edge فقط
create or replace function public.ai_key_get() returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  return (select value from public.private_secrets where key = 'gemini_api_key');
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
-- =====================================================================
--  الجزء 14 (الإصدار 4.2): إضافة مانجا «بالروابط» (سيرفرات خارجية) — للمالك فقط
--  الصفحات والغلاف تبقى على السيرفر الذي يحدده المالك ولا تستهلك مساحة التخزين. الموقع يعرضها مباشرة.
--  إضافات فقط: لا يمس أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

-- رابط صورة مقبول: https فقط، اسم نطاق حقيقي (لا عنوان IP ولا localhost)، بلا مسافات أو علامات خطرة
create or replace function public._ext_url_ok(p text) returns boolean
language sql immutable as $$
  select p is not null and char_length(p) between 12 and 600
     and p ~* '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:[0-9]{2,5})?(/[^[:space:]"''<>\\]*)?$'
     and position('.' in split_part(split_part(substr(p, 9), '/', 1), ':', 1)) > 0
     and split_part(split_part(substr(p, 9), '/', 1), ':', 1) ~* '[a-z]'
     and split_part(split_part(substr(p, 9), '/', 1), ':', 1) !~* '(^|\.)(localhost|local|internal|lan|home|invalid)$'
$$;

-- استيراد مانجا (أو فصول جديدة لمانجا سبق استيرادها) بالروابط. كل شيء أو لا شيء: أي خطأ يلغي العملية كلها.
-- p = { manga_id?, title, description, author, artist, genres[], work_status, language, cover_url, source,
--       credit: 'owner' | 'team' | 'custom', team,
--       chapters: [ { number, title, pages: [ https://... ] } ] }
create or replace function public.owner_import_manga(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner'); m public.mangas; v_new boolean := false; v_title text; v_desc text; v_genres text[]; v_alt text[] := '{}'; bad text;
  v_ws text; v_lang text; v_cover text; v_team text; v_credit text; v_extra jsonb := '{}'; v_src text; v_age smallint := 0;
  ch jsonb; v_num numeric; v_ctitle text; v_n int; i int; u text; v_hashes text[]; cid uuid; v_dup boolean;
  v_added int := 0; v_pages int := 0; v_skipped jsonb := '[]'::jsonb; v_max int := public._setting_int('max_pages', 250); v_seen numeric[] := '{}';
begin
  perform public._rate('owner_import', 30, 3600);
  if jsonb_typeof(p -> 'chapters') is distinct from 'array' or jsonb_array_length(p -> 'chapters') = 0 then perform public._fail('NO_CHAPTERS', 'أضف فصلاً واحداً على الأقل.'); end if;
  if jsonb_array_length(p -> 'chapters') > 300 then perform public._fail('TOO_MANY', 'الحد الأقصى 300 فصل في المرة الواحدة.'); end if;

  if nullif(p ->> 'manga_id', '') is not null then
    begin
      select * into m from public.mangas where id = (p ->> 'manga_id')::uuid for update;
    exception when others then perform public._fail('BAD_ID', 'معرّف المانجا غير صالح.');
    end;
    if not found or m.publisher_id <> uid then perform public._fail('NOT_FOUND', 'المانجا غير موجودة بين أعمالك.'); end if;
    if m.status = 'archived' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  else
    v_new := true;
    v_title := btrim(coalesce(p ->> 'title', ''));
    if char_length(v_title) < 2 or char_length(v_title) > 120 then perform public._fail('BAD_TITLE', 'اسم المانجا من 2 إلى 120 حرفاً.'); end if;
    v_desc := btrim(coalesce(p ->> 'description', ''));
    if char_length(v_desc) < 10 or char_length(v_desc) > 3000 then perform public._fail('BAD_DESC', 'اكتب وصفاً للمانجا (10 أحرف على الأقل).'); end if;
    v_genres := public._clean_text_array(coalesce(p -> 'genres', '[]'::jsonb), 6, 40);
    select g into bad from unnest(v_genres) g where g not in (select name from public.genres) limit 1;
    if bad is not null then perform public._fail('BAD_GENRE', 'تصنيف غير معروف: ' || bad); end if;
    if cardinality(v_genres) = 0 then perform public._fail('NO_GENRE', 'اختر تصنيفاً واحداً على الأقل.'); end if;
    v_ws := coalesce(nullif(p ->> 'work_status', ''), 'ongoing');
    if v_ws not in ('ongoing', 'completed', 'hiatus') then perform public._fail('BAD_STATUS', 'حالة المانجا غير صالحة.'); end if;
    v_lang := lower(btrim(coalesce(nullif(p ->> 'language', ''), 'ar')));
    if v_lang !~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$' then perform public._fail('BAD_LANG', 'رمز اللغة غير صالح.'); end if;
    v_cover := nullif(btrim(coalesce(p ->> 'cover_url', '')), '');
    if v_cover is not null and not public._ext_url_ok(v_cover) then perform public._fail('BAD_URL', 'رابط الغلاف غير صالح. يجب أن يبدأ بـ https:// ويكون لموقع حقيقي.'); end if;
    begin v_age := coalesce(nullif(p ->> 'age_rating', '')::smallint, 0); exception when others then v_age := -1; end;
    if v_age not between 0 and 2 then perform public._fail('BAD_RATING', 'الفئة العمرية غير صالحة.'); end if;
    v_credit := coalesce(nullif(p ->> 'credit', ''), 'owner');
    if v_credit not in ('owner', 'team', 'custom') then perform public._fail('BAD_CREDIT', 'جهة النشر غير صالحة.'); end if;
    v_team := case v_credit when 'owner' then '' when 'team' then left(btrim(coalesce(public._setting('owner_team_name') #>> '{}', 'فريق المالك')), 60)
                else left(btrim(coalesce(p ->> 'team', '')), 60) end;
    if v_credit = 'custom' and char_length(v_team) < 2 then perform public._fail('BAD_TEAM', 'اكتب اسم الفريق (حرفان على الأقل).'); end if;
    v_src := left(btrim(coalesce(p ->> 'source', '')), 200);
    if v_src <> '' then v_extra := jsonb_build_object('source', v_src); end if;
    insert into public.mangas(publisher_id, title, alt_titles, description, author, artist, genres, work_status, language, team_name, extra,
                              cover_path, status, approved_at, submitted_at, age_rating)
    values (uid, v_title, v_alt, v_desc, left(btrim(coalesce(p ->> 'author', '')), 80), left(btrim(coalesce(p ->> 'artist', '')), 80),
            v_genres, v_ws, v_lang, v_team, v_extra, v_cover, 'approved', now(), now(), v_age)
    returning * into m;
  end if;

  for ch in select * from jsonb_array_elements(p -> 'chapters') loop
    begin v_num := (ch ->> 'number')::numeric; exception when others then v_num := null; end;
    if v_num is null or v_num < 0 or v_num > 99999 then perform public._fail('BAD_NUMBER', 'رقم فصل غير صالح: ' || coalesce(ch ->> 'number', '؟')); end if;
    v_ctitle := left(btrim(coalesce(ch ->> 'title', '')), 120);
    if jsonb_typeof(ch -> 'pages') is distinct from 'array' then perform public._fail('BAD_PAGES', 'الفصل ' || public._num(v_num) || ': لا توجد صفحات.'); end if;
    v_n := jsonb_array_length(ch -> 'pages');
    if v_n < 1 or v_n > v_max then perform public._fail('BAD_PAGES', 'الفصل ' || public._num(v_num) || ': عدد الصفحات من 1 إلى ' || v_max || '.'); end if;
    if v_num = any(v_seen) then perform public._fail('DUP_NUMBER', 'رقم الفصل ' || public._num(v_num) || ' مكرر في القائمة.'); end if;
    v_seen := v_seen || v_num;
    v_hashes := '{}'; i := 0;
    for u in select jsonb_array_elements_text(ch -> 'pages') loop
      i := i + 1;
      if not public._ext_url_ok(u) then perform public._fail('BAD_URL', 'الفصل ' || public._num(v_num) || '، الصفحة ' || i || ': رابط غير صالح (يجب أن يبدأ بـ https://).'); end if;
      v_hashes := v_hashes || encode(extensions.digest(u, 'sha256'), 'hex');
    end loop;
    v_dup := false;
    begin
      insert into public.chapters(manga_id, number, title, language, status, pages_count, pages_digest, published_at, created_by)
      values (m.id, v_num, v_ctitle, m.language, 'published', v_n, md5(array_to_string(v_hashes, ',')), now(), uid) returning id into cid;
    exception when unique_violation then
      if v_new then perform public._fail('DUP_NUMBER', 'رقم الفصل ' || public._num(v_num) || ' مكرر.'); end if;
      v_dup := true;
    end;
    if v_dup then v_skipped := v_skipped || to_jsonb(v_num);
    else
      i := 0;
      for u in select jsonb_array_elements_text(ch -> 'pages') loop
        i := i + 1;
        insert into public.chapter_pages(chapter_id, position, path, hash, url) values (cid, i, 'ext/' || cid::text || '/' || i::text, v_hashes[i], u);
      end loop;
      v_added := v_added + 1; v_pages := v_pages + v_n;
    end if;
  end loop;
  if v_added = 0 then perform public._fail('NOTHING_ADDED', 'كل الفصول المذكورة موجودة مسبقاً في هذه المانجا.'); end if;
  perform public._audit('manga.import', 'manga', m.id::text, null, jsonb_build_object('title', m.title, 'chapters', v_added, 'pages', v_pages, 'new', v_new), null);
  return jsonb_build_object('ok', true, 'manga_id', m.id, 'created', v_new, 'chapters_added', v_added, 'pages_added', v_pages, 'skipped', v_skipped);
end $$;

-- قفل الجداول (لا وصول مباشر أبداً)
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
-- =====================================================================
--  الجزء 15 (الإصدار 4.3): الطبقات والفئات العمرية
--   • علامة الموقع: طبقة واحدة تُرسم فوق الصور من الإعدادات (لا تُدمج في الصور)، فتغيّرها من مكان واحد
--   • الفئة العمرية للمحتوى (0 للجميع، 1 من 16، 2 من 18) وللحساب (unknown/under16/teen/adult)
--   • تغطية الشتائم بالأسود لغير البالغين
--  إضافات فقط: لا يمس أي بيانات موجودة، ويمكن تشغيله مراراً. كل مانجا موجودة تبقى «للجميع» (0).
-- =====================================================================
insert into public.site_settings(key, value) values
  ('skin_picker_all', 'false'),   -- 4.5: تبديل شكل الواجهة للمالك وحده حتى يفتحه للجميع
  ('age_gate_on', 'true'),
  ('age_unverified_level', '0'),
  ('wm_on', 'true'),
  ('wm_scope', '"all"'),
  ('wm_text', '""'),
  ('wm_image', '""'),
  ('wm_pos', '"br"'),
  ('wm_opacity', '0.35'),
  ('wm_size', '20'),
  ('profanity_words', '["شرموط","شرموطة","عاهرة","عاهر","قحبة","قحاب","كحبة","منيوك","منيك","زانية","ناك","ناكه","نيك","كس","كسم","كسمك","كسختك","كسامك","عيري","زب","زبي","طيز","طيزك","خرا","خرى","خراء","ديوث","ديوس","قواد","لوطي","عرص","عرصة","fuck","fucking","fucker","motherfucker","shit","bullshit","bitch","asshole","dick","pussy","cunt","bastard","whore","slut"]')
on conflict (key) do nothing;

-- الطاقم (المالك والمراجع) يغيّر الفئة العمرية لمانجا. تُسجَّل في سجل الإدارة.
create or replace function public.manga_set_rating(p_id uuid, p_rating int, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); m public.mangas;
begin
  if p_rating is null or p_rating not between 0 and 2 then perform public._fail('BAD_RATING', 'الفئة العمرية غير صالحة.'); end if;
  select * into m from public.mangas where id = p_id;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  update public.mangas set age_rating = p_rating where id = p_id;
  perform public._audit('manga.rating', 'manga', p_id::text, to_jsonb(m.age_rating), to_jsonb(p_rating), nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('ok', true, 'rating', p_rating);
end $$;

-- المالك يحدد الفئة العمرية لحساب (بعد تحقق يدوي). unknown يعيده «غير موثّق».
create or replace function public.admin_set_age(p_user uuid, p_band text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); t public.profiles;
begin
  if p_band is null or p_band not in ('unknown', 'under16', 'teen', 'adult') then perform public._fail('BAD_BAND', 'فئة عمرية غير صالحة.'); end if;
  select * into t from public.profiles where id = p_user;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود.'); end if;
  update public.profiles set age_band = p_band, age_method = case when p_band = 'unknown' then null else 'owner' end, age_set_at = now() where id = p_user;
  perform public._audit('user.age', 'user', p_user::text, to_jsonb(t.age_band), to_jsonb(p_band), nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('ok', true, 'age_band', p_band);
end $$;

-- قفل الجداول (لا وصول مباشر أبداً)
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
-- =====================================================================
--  4.4 — الرفع السريع (للمالك): ملفات مضغوطة أو صور من الهاتف
--  owner_quick_start  : ينشئ العمل وفصوله كمسودة (أو يكمل عملاً بنفس الاسم)
--  (ترفع الصفحات بعدها بالطريقة المعتادة وتُحفظ بـ pub_set_pages)
--  owner_quick_finish : ينشر ما اكتمل رفعه دفعة واحدة
--  إضافة فقط: لا يغيّر أي جدول ولا يحذف أي بيانات.
-- =====================================================================
create or replace function public.owner_quick_start(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner'); m public.mangas; c public.chapters; v_new boolean := false; v_title text; v_desc text; v_genres text[]; bad text;
  v_ws text; v_lang text; v_credit text; v_team text; v_src text; v_age smallint; v_extra jsonb := '{}';
  ch jsonb; v_num numeric; v_seen numeric[] := '{}'; v_out jsonb := '[]'::jsonb; v_state text; v_used bigint;
begin
  perform public._rate('owner_quick', 200, 3600);
  if jsonb_typeof(p -> 'chapters') is distinct from 'array' or jsonb_array_length(p -> 'chapters') = 0 then perform public._fail('NO_CHAPTERS', 'أضف فصلاً واحداً على الأقل.'); end if;
  if jsonb_array_length(p -> 'chapters') > 300 then perform public._fail('TOO_MANY', 'الحد الأقصى 300 فصل في المرة الواحدة.'); end if;
  v_title := btrim(coalesce(p ->> 'title', ''));
  if char_length(v_title) < 2 or char_length(v_title) > 120 then perform public._fail('BAD_TITLE', 'اسم المانجا من 2 إلى 120 حرفاً.'); end if;
  begin v_age := coalesce(nullif(p ->> 'age_rating', '')::smallint, 0); exception when others then v_age := -1; end;
  if v_age not between 0 and 2 then perform public._fail('BAD_RATING', 'الفئة العمرية غير صالحة.'); end if;

  -- عمل عندك بنفس الاسم؟ تُضاف الفصول إليه (وهذا يسمح أيضاً بإكمال رفع انقطع)
  select * into m from public.mangas where publisher_id = uid and lower(btrim(title)) = lower(v_title) and status <> 'archived' order by created_at limit 1 for update;
  if found then
    if m.status = 'pending' then perform public._fail('UNDER_REVIEW', 'العمل «' || m.title || '» قيد المراجعة. اتخذ قرار المراجعة أولاً.'); end if;
    -- الفئة العمرية ترتفع فقط عند الإضافة، ولا تنخفض بالخطأ
    if v_age > m.age_rating then update public.mangas set age_rating = v_age where id = m.id returning * into m; end if;
  else
    v_new := true;
    v_desc := btrim(coalesce(p ->> 'description', ''));
    if char_length(v_desc) < 10 then v_desc := 'مانجا «' || v_title || '» على الموقع.'; end if;
    if char_length(v_desc) > 3000 then perform public._fail('BAD_DESC', 'الوصف 3000 حرف كحد أقصى.'); end if;
    v_genres := public._clean_text_array(coalesce(p -> 'genres', '[]'::jsonb), 6, 40);
    select g into bad from unnest(v_genres) g where g not in (select name from public.genres) limit 1;
    if bad is not null then perform public._fail('BAD_GENRE', 'تصنيف غير معروف: ' || bad); end if;
    if cardinality(v_genres) = 0 then perform public._fail('NO_GENRE', 'اختر تصنيفاً واحداً على الأقل.'); end if;
    v_ws := coalesce(nullif(p ->> 'work_status', ''), 'ongoing');
    if v_ws not in ('ongoing', 'completed', 'hiatus') then perform public._fail('BAD_STATUS', 'حالة المانجا غير صالحة.'); end if;
    v_lang := lower(btrim(coalesce(nullif(p ->> 'language', ''), 'ar')));
    if v_lang !~ '^[a-z]{2,3}(-[a-z0-9]{2,8})?$' then perform public._fail('BAD_LANG', 'رمز اللغة غير صالح.'); end if;
    v_credit := coalesce(nullif(p ->> 'credit', ''), 'owner');
    if v_credit not in ('owner', 'team', 'custom') then perform public._fail('BAD_CREDIT', 'جهة النشر غير صالحة.'); end if;
    v_team := case v_credit when 'owner' then '' when 'team' then left(btrim(coalesce(public._setting('owner_team_name') #>> '{}', 'فريق المالك')), 60)
                else left(btrim(coalesce(p ->> 'team', '')), 60) end;
    if v_credit = 'custom' and char_length(v_team) < 2 then perform public._fail('BAD_TEAM', 'اكتب اسم الفريق (حرفان على الأقل).'); end if;
    v_src := left(btrim(coalesce(p ->> 'source', '')), 200);
    if v_src <> '' then v_extra := jsonb_build_object('source', v_src); end if;
    insert into public.mangas(publisher_id, title, description, genres, work_status, language, team_name, extra, age_rating)
    values (uid, v_title, v_desc, v_genres, v_ws, v_lang, v_team, v_extra, v_age) returning * into m;
  end if;

  for ch in select * from jsonb_array_elements(p -> 'chapters') loop
    begin v_num := (ch ->> 'number')::numeric; exception when others then v_num := null; end;
    if v_num is null or v_num < 0 or v_num > 99999 then perform public._fail('BAD_NUMBER', 'رقم فصل غير صالح: ' || coalesce(ch ->> 'number', '؟')); end if;
    if v_num = any(v_seen) then perform public._fail('DUP_NUMBER', 'رقم الفصل ' || public._num(v_num) || ' مكرر في القائمة.'); end if;
    v_seen := v_seen || v_num;
    select * into c from public.chapters where manga_id = m.id and number = v_num and language = m.language and status <> 'archived' limit 1;
    if not found then
      insert into public.chapters(manga_id, number, title, language, created_by)
      values (m.id, v_num, left(btrim(coalesce(ch ->> 'title', '')), 120), m.language, uid) returning * into c;
      v_state := 'new';
    elsif c.status in ('draft', 'changes_requested', 'rejected') then v_state := 'new';
    else v_state := 'exists';
    end if;
    v_out := v_out || jsonb_build_object('number', v_num, 'id', c.id, 'state', v_state);
  end loop;

  select coalesce(sum(coalesce((to_jsonb(o) -> 'metadata' ->> 'size')::bigint, 0)), 0) into v_used from storage.objects o;
  return jsonb_build_object('manga_id', m.id, 'title', m.title, 'status', m.status, 'created', v_new, 'has_cover', m.cover_path is not null, 'chapters', v_out, 'used_bytes', v_used);
end $$;

create or replace function public.owner_quick_finish(p_manga uuid, p_chapters uuid[], p_cover text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner'); m public.mangas; v_ids uuid[]; v_was_approved boolean; n int;
begin
  select * into m from public.mangas where id = p_manga and publisher_id = uid for update;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة بين أعمالك.'); end if;
  if m.status in ('archived', 'pending') then perform public._fail('BAD_STATE', 'لا يمكن النشر في هذه الحالة.'); end if;
  v_was_approved := m.status = 'approved';
  if p_cover is not null and p_cover <> '' then
    if p_cover not like m.id::text || '/%' or not exists (select 1 from storage.objects where bucket_id = 'covers' and name = p_cover) then
      perform public._fail('BAD_COVER', 'صورة الغلاف غير صالحة أو لم تُرفع.');
    end if;
    if m.cover_path is null then update public.mangas set cover_path = p_cover where id = m.id; end if;
  end if;
  select coalesce(array_agg(id order by number), '{}') into v_ids from public.chapters
   where manga_id = m.id and id = any(coalesce(p_chapters, '{}')) and status in ('draft', 'changes_requested', 'rejected') and pages_count > 0;
  n := cardinality(v_ids);
  if n = 0 then perform public._fail('NOTHING_ADDED', 'لا يوجد فصل مكتمل للنشر.'); end if;
  if not v_was_approved then update public.mangas set status = 'approved', approved_at = now(), submitted_at = now() where id = m.id; end if;
  update public.chapters c set status = 'published', reject_reason = null, published_at = now() + (x.ord * interval '1 millisecond')
    from unnest(v_ids) with ordinality as x(id, ord) where c.id = x.id;
  -- تنبيه واحد للمتابعين مهما كان عدد الفصول
  if v_was_approved then
    insert into public.notifications(user_id, type, title, body, link)
    select distinct u.id, 'new_chapter', 'فصول جديدة: ' || m.title, 'أُضيف ' || n || ' فصل', '#/manga/' || m.id::text
      from (select user_id from public.library where manga_id = m.id and notify and (favorite or status in ('reading', 'later'))
            union select follower_id from public.user_follows where followee_id = m.publisher_id) f
      join public.profiles u on u.id = f.user_id
     where u.id <> m.publisher_id and coalesce(u.notif_prefs ->> 'new_chapter', 'true') <> 'false';
  end if;
  perform public._audit('manga.quick', 'manga', m.id::text, null, jsonb_build_object('title', m.title, 'chapters', n), null);
  return jsonb_build_object('ok', true, 'manga_id', m.id, 'published', n);
end $$;

-- قفل الجداول (لا وصول مباشر أبداً)
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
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
--  الجزء 18 (5.0): مصدر كل مانجا وحالة ترخيصها
--  own = عملي الخاص · permission = عندي إذن من صاحب الحق · open = رخصة تسمح بإعادة النشر
--  waiting = بانتظار الإذن · unset = لم تُحدَّد (أعمال قديمة)
--  المصدر والترخيص اختياريان (5.0.2). المنع الوحيد: ما وسمه صاحبه بنفسه «بانتظار الإذن».
--  البيع (Pro) يبقى للمُعلَن ترخيصه فقط.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
alter table public.mangas add column if not exists rights text not null default 'unset';
alter table public.mangas add column if not exists license text not null default '';
alter table public.mangas add column if not exists rights_note text not null default '';
alter table public.mangas drop constraint if exists mangas_rights_ck;
alter table public.mangas add constraint mangas_rights_ck check (rights in ('unset', 'own', 'permission', 'open', 'waiting'));

create or replace function public._rights_ok(p text) returns boolean
language sql immutable as $$ select coalesce(p, 'unset') <> 'waiting' $$;
-- ترخيص مُعلَن: شرط البيع (Pro)
create or replace function public._rights_declared(p text) returns boolean
language sql immutable as $$ select coalesce(p, '') in ('own', 'permission', 'open') $$;
-- رخص «غير تجاري» (NC) لا يجوز بيعها
create or replace function public._license_nc(p text) returns boolean
language sql immutable as $$ select coalesce(p, '') ~* '(^|[^a-z])nc([^a-z]|$)|noncommercial|non-commercial|غير تجاري' $$;

create or replace function public._rights_guard() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare g jsonb;
begin
  -- الإضافة بالروابط تمرّر الترخيص داخل نفس العملية
  if tg_op = 'INSERT' and new.rights = 'unset' and nullif(current_setting('mw.rights', true), '') is not null then
    g := current_setting('mw.rights', true)::jsonb;
    new.rights := coalesce(nullif(g ->> 'rights', ''), 'unset');
    new.license := left(btrim(coalesce(g ->> 'license', '')), 80);
    new.rights_note := left(btrim(coalesce(g ->> 'note', '')), 300);
    if nullif(btrim(coalesce(g ->> 'source', '')), '') is not null then new.extra := coalesce(new.extra, '{}') || jsonb_build_object('source', left(btrim(g ->> 'source'), 200)); end if;
  end if;
  if new.status in ('pending', 'approved') and (tg_op = 'INSERT' or new.status is distinct from old.status) and not public._rights_ok(new.rights) then
    perform public._fail('NO_LICENSE', '«' || new.title || '» محددة «بانتظار الإذن»، فلا تُنشر. غيّر الحالة من «المصدر والترخيص» حين يصلك الإذن.');
  end if;
  -- رخصة غير تجارية أو ترخيص غير مُعلَن: لا يكون العمل Pro (مدفوعاً)
  if new.is_pro and (public._license_nc(new.license) or not public._rights_declared(new.rights)) then
    if tg_op = 'UPDATE' and (new.license, new.rights) is distinct from (old.license, old.rights) then new.is_pro := false;
    elsif tg_op = 'INSERT' or new.is_pro is distinct from old.is_pro then
      if public._license_nc(new.license) then perform public._fail('NC_LICENSE', 'رخصة هذا العمل تمنع بيعه (NC)، فلا يمكن جعله Pro.'); end if;
      perform public._fail('PRO_NEEDS_RIGHTS', 'حتى يصير العمل Pro (مدفوعاً) حدّد ترخيصه أولاً: عملك، أو بإذن صاحبه، أو رخصة مفتوحة.');
    end if;
  end if;
  -- نسخة ظاهرة للقرّاء من الرخصة (الملاحظة الخاصة لا تُنسخ)
  if new.rights <> 'unset' then
    new.extra := (coalesce(new.extra, '{}') - 'rights' - 'license') || jsonb_build_object('rights', new.rights) ||
                 case when new.license <> '' then jsonb_build_object('license', new.license) else '{}'::jsonb end;
  elsif tg_op = 'UPDATE' and old.rights <> 'unset' then
    new.extra := coalesce(new.extra, '{}') - 'rights' - 'license';
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_guard on public.mangas;
create trigger mw_rights_guard before insert or update on public.mangas for each row execute function public._rights_guard();

create or replace function public._rights_guard_pages() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare r text; t text;
begin
  select m.rights, m.title into r, t from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = new.chapter_id;
  if not public._rights_ok(r) then
    perform public._fail('NO_LICENSE', '«' || coalesce(t, '') || '» محددة «بانتظار الإذن»، فلا تُرفع صفحاتها (صفحة المانجا ← المصدر والترخيص).');
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_pages on public.chapter_pages;
create trigger mw_rights_pages before insert on public.chapter_pages for each row execute function public._rights_guard_pages();

create or replace function public._rights_guard_chapter() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare r text;
begin
  if new.status in ('pending', 'published') and new.status is distinct from old.status then
    select rights into r from public.mangas where id = new.manga_id;
    if not public._rights_ok(r) then perform public._fail('NO_LICENSE', 'العمل محدد «بانتظار الإذن»، فلا يُرسل أو يُنشر أي فصل منه.'); end if;
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_chapter on public.chapters;
create trigger mw_rights_chapter before update of status on public.chapters for each row execute function public._rights_guard_chapter();

create or replace function public._rights_row(m public.mangas) returns jsonb
language sql stable set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'cover', m.cover_path, 'status', m.status, 'is_pro', m.is_pro,
    'rights', m.rights, 'license', m.license, 'note', m.rights_note, 'source', coalesce(m.extra ->> 'source', '')) $$;

-- صاحب الموقع لأي عمل، والناشر لأعماله فقط
create or replace function public.manga_set_rights(p_manga uuid, p_rights text, p_license text default '', p_source text default '', p_note text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); m public.mangas; v_src text := left(btrim(coalesce(p_source, '')), 200);
begin
  select * into m from public.mangas where id = p_manga for update;
  if not found or (m.publisher_id <> uid and public._role() <> 'owner') then perform public._fail('NOT_FOUND', 'المانجا غير موجودة بين أعمالك.'); end if;
  p_rights := coalesce(nullif(p_rights, ''), 'unset');
  if p_rights not in ('unset', 'own', 'permission', 'open', 'waiting') then perform public._fail('BAD_RIGHTS', 'حالة الترخيص غير معروفة.'); end if;
  if p_rights = 'waiting' and m.status in ('approved', 'pending') then perform public._fail('PUBLISHED_WAITING', 'العمل منشور أو قيد المراجعة. انقله للأرشيف أولاً ثم ضعه بانتظار الإذن.'); end if;
  update public.mangas set rights = p_rights,
    license = case when p_rights = 'own' then '' else left(btrim(coalesce(p_license, '')), 80) end,
    rights_note = left(btrim(coalesce(p_note, '')), 300),
    extra = (coalesce(extra, '{}') - 'source') || case when v_src <> '' then jsonb_build_object('source', v_src) else '{}'::jsonb end
   where id = m.id returning * into m;
  if public._role() = 'owner' then perform public._audit('manga.rights', 'manga', m.id::text, null, jsonb_build_object('rights', m.rights, 'license', m.license), null); end if;
  return public._rights_row(m);
end $$;

create or replace function public.manga_rights(p_manga uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); m public.mangas;
begin
  select * into m from public.mangas where id = p_manga;
  if not found or (m.publisher_id <> uid and public._role() <> 'owner') then return null; end if;
  return public._rights_row(m);
end $$;

-- سجلّ مكتبة صاحب الموقع: كل الأعمال ومصادرها (الناقصة أولاً)
create or replace function public.rights_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return coalesce((select jsonb_agg(public._rights_row(m) order by public._rights_declared(m.rights), m.updated_at desc)
    from (select * from public.mangas order by public._rights_declared(rights), updated_at desc limit 500) m), '[]'::jsonb);
end $$;

-- الإضافة بالروابط مع ترخيص العمل الجديد (العمل الموجود يحتفظ بترخيصه)
create or replace function public.owner_import_licensed(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare res jsonb;
begin
  perform public._need_role('owner');
  perform set_config('mw.rights', jsonb_build_object('rights', p ->> 'rights', 'license', p ->> 'license', 'note', p ->> 'rights_note', 'source', p ->> 'source')::text, true);
  res := public.owner_import_manga(p);
  perform set_config('mw.rights', '', true);
  return res;
end $$;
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
-- =====================================================================
--  الجزء 21 (5.0.3): إنشاء عدة فصول دفعة واحدة (لرفع ملف PDF كامل)
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
create or replace function public.pub_add_chapters(p_manga uuid, p_chapters jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); m public.mangas; c public.chapters;
  x jsonb; v_num numeric; v_title text; res jsonb := '[]'::jsonb;
begin
  m := public._own_manga(p_manga, uid);
  if m.status = 'archived' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  if jsonb_typeof(p_chapters) is distinct from 'array' or jsonb_array_length(p_chapters) not between 1 and 200 then
    perform public._fail('BAD_INPUT', 'من فصل واحد إلى 200 فصل في المرة.');
  end if;
  perform public._rate('chapters_bulk', 20, 3600);
  for x in select * from jsonb_array_elements(p_chapters) loop
    begin v_num := (x ->> 'number')::numeric; exception when others then v_num := null; end;
    if v_num is null or v_num < 0 or v_num > 99999 then perform public._fail('BAD_NUMBER', 'رقم فصل غير صالح.'); end if;
    v_title := left(btrim(coalesce(x ->> 'title', '')), 120);
    if v_title = '' then v_title := 'الفصل ' || public._num(v_num); end if;
    select * into c from public.chapters where manga_id = m.id and number = v_num and language = m.language;
    if found then
      -- مسودة فارغة (رفع انقطع سابقاً) تُستعمل من جديد، وغيرها لا يُمسّ
      res := res || jsonb_build_object('number', v_num, 'id', c.id, 'state', case when c.pages_count = 0 and c.status = 'draft' then 'new' else 'exists' end);
    else
      insert into public.chapters(manga_id, number, title, language, created_by) values (m.id, v_num, v_title, m.language, uid) returning * into c;
      res := res || jsonb_build_object('number', v_num, 'id', c.id, 'state', 'new');
    end if;
  end loop;
  return res;
end $$;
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
