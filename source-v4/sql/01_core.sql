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
