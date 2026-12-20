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
