-- =====================================================================
--  الجزء 12 (الإصدار 4.1): الريلز — قصص مصوّرة قصيرة (4 إلى 5 صفحات) ينشرها الأعضاء بأنفسهم
--  بلا ذكاء اصطناعي. تُنشر فوراً، وللطاقم إخفاؤها، وللجميع الإبلاغ عنها.
--  إضافات فقط: لا يمس أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

create table if not exists public.reels(
  id uuid primary key,
  author_id uuid not null references public.profiles(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 80),
  caption text not null default '' check (char_length(caption) <= 300),
  pages_count smallint not null check (pages_count between 4 and 5),
  status text not null default 'published' check (status in ('published', 'hidden')),
  hidden_by uuid,
  hidden_reason text,
  hidden_at timestamptz,
  views bigint not null default 0,
  likes_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists reels_new on public.reels(created_at desc) where status = 'published';
create index if not exists reels_popular on public.reels(likes_count desc, created_at desc) where status = 'published';
create index if not exists reels_author on public.reels(author_id, created_at desc);

create table if not exists public.reel_pages(
  reel_id uuid not null references public.reels(id) on delete cascade,
  position smallint not null check (position between 1 and 5),
  path text not null unique,
  width int, height int, bytes int,
  primary key (reel_id, position)
);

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

create or replace function public._reel_card(r public.reels, p_uid uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', r.id, 'title', r.title, 'caption', r.caption, 'pages', r.pages_count, 'status', r.status,
    'views', r.views, 'likes', r.likes_count, 'at', r.created_at,
    'thumb', (select path from public.reel_pages where reel_id = r.id and position = 1),
    'author', (select public._user_brief(a) from public.profiles a where a.id = r.author_id),
    'liked', p_uid is not null and exists (select 1 from public.reel_likes l where l.reel_id = r.id and l.user_id = p_uid),
    'mine', p_uid is not null and r.author_id = p_uid)
$$;

-- ---------- النشر ----------
-- يرفع المتصفح الصور أولاً إلى مخزن reels/<uid>/<id>-<n>.webp ثم يستدعي هذه الدالة.
-- p = { id, title, caption, pages: [{path,w,h,bytes} × 4..5] }
create or replace function public.reel_publish(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_user(); v_id uuid; v_title text := btrim(coalesce(p ->> 'title', '')); v_cap text := btrim(coalesce(p ->> 'caption', ''));
  pg jsonb; v_n int; i int := 0; v_path text; v_per int := public._setting_int('reels_per_day', 5); r public.reels;
begin
  if not public._reel_can_post(uid) then perform public._fail('REELS_OFF', case when public._setting_bool('reels_enabled', true) then 'نشر الريلز متاح للناشرين فقط حالياً.' else 'الريلز متوقفة حالياً من إدارة الموقع.' end); end if;
  begin v_id := (p ->> 'id')::uuid; exception when others then perform public._fail('BAD_ID', 'معرّف الريل غير صالح.'); end;
  if char_length(v_title) < 2 or char_length(v_title) > 80 then perform public._fail('BAD_TITLE', 'عنوان الريل من 2 إلى 80 حرفاً.'); end if;
  if char_length(v_cap) > 300 then perform public._fail('BAD_CAPTION', 'الوصف 300 حرف كحد أقصى.'); end if;
  if jsonb_typeof(p -> 'pages') is distinct from 'array' then perform public._fail('BAD_PAGES', 'أضف صفحات الريل.'); end if;
  v_n := jsonb_array_length(p -> 'pages');
  if v_n < 4 or v_n > 5 then perform public._fail('BAD_PAGES', 'الريل من 4 إلى 5 صفحات بالضبط.'); end if;
  if exists (select 1 from public.reels where id = v_id) then perform public._fail('DUPLICATE', 'نُشر هذا الريل مسبقاً.'); end if;
  if (select count(*) from public.reels where author_id = uid and created_at > now() - interval '24 hours') >= greatest(v_per, 1) then
    perform public._fail('DAILY_LIMIT', 'وصلت للحد اليومي من الريلز (' || v_per || '). حاول غداً.');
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
  insert into public.reels(id, author_id, title, caption, pages_count) values (v_id, uid, v_title, v_cap, v_n) returning * into r;
  i := 0;
  for pg in select * from jsonb_array_elements(p -> 'pages') loop
    i := i + 1;
    insert into public.reel_pages(reel_id, position, path, width, height, bytes)
    values (v_id, i, pg ->> 'path', nullif(pg ->> 'w', '')::int, nullif(pg ->> 'h', '')::int, nullif(pg ->> 'bytes', '')::int);
  end loop;
  return public._reel_card(r, uid);
end $$;

-- ---------- القوائم والعرض (للجميع، بما فيهم الزوار) ----------
create or replace function public.reel_list(p_sort text default 'new', p_author uuid default null, p_page int default 1, p_mine boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_per int := 24; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 24; items jsonb; total int; v_mine boolean := coalesce(p_mine, false);
begin
  if v_mine and uid is null then perform public._fail('AUTH_REQUIRED', 'سجّل الدخول أولاً.'); end if;
  if not v_mine and not public._setting_bool('reels_enabled', true) then return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'enabled', false); end if;
  select count(*) into total from public.reels r
   where (v_mine and r.author_id = uid) or (not v_mine and r.status = 'published' and (p_author is null or r.author_id = p_author));
  select coalesce(jsonb_agg(public._reel_card(z.r, uid) order by z.n), '[]'::jsonb) into items from (
    select r, row_number() over (order by case when not v_mine and p_sort = 'popular' then r.likes_count end desc nulls last, r.created_at desc) as n
      from public.reels r
     where (v_mine and r.author_id = uid) or (not v_mine and r.status = 'published' and (p_author is null or r.author_id = p_author))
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
  return jsonb_build_object('ok', true, 'paths', v_paths);
end $$;

-- ---------- الإشراف (المراجع والمالك) ----------
create or replace function public.reel_hide(p_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); r public.reels; v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'اكتب سبب الإخفاء (5 أحرف على الأقل).'); end if;
  select * into r from public.reels where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الريل غير موجود.'); end if;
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
