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
create or replace function public._blocked(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.user_blocks where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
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
    if coalesce((o.privacy ->> 'dm')::boolean, true) = false then perform public._fail('DM_CLOSED', 'هذا المستخدم لا يستقبل رسائل جديدة.'); end if;
    perform public._rate('dm_new', 20, 3600);
    insert into public.dm_threads(user_a, user_b) values (v_a, v_b) returning * into t;
  end if;
  insert into public.dm_state(thread_id, user_id) values (t.id, uid), (t.id, p_user) on conflict do nothing;
  return jsonb_build_object('id', t.id, 'other', public._user_brief(o));
end $$;

-- ---------- صندوق الوارد ----------
create or replace function public.dm_list(p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 30; items jsonb; total int;
begin
  select count(*) into total from public.dm_threads t join public.dm_state s on s.thread_id = t.id and s.user_id = uid
   where (t.user_a = uid or t.user_b = uid) and exists (select 1 from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq);
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', z.id, 'other', public._user_brief(o), 'at', z.last_message_at,
      'last', jsonb_build_object('mine', z.l_sender = uid, 'body', case when z.l_deleted then null else left(z.l_body, 120) end, 'deleted', z.l_deleted),
      'unread', z.unread, 'blocked', exists (select 1 from public.user_blocks b where b.blocker_id = uid and b.blocked_id = o.id)
    ) order by z.last_message_at desc nulls last), '[]'::jsonb) into items from (
    select t.id, t.last_message_at, case when t.user_a = uid then t.user_b else t.user_a end as other_id,
           lm.sender_id as l_sender, lm.body as l_body, (lm.deleted_at is not null) as l_deleted,
           (select count(*)::int from public.dm_messages m where m.thread_id = t.id and m.sender_id <> uid and m.deleted_at is null and m.seq > greatest(s.last_read_seq, s.hidden_before_seq)) as unread
      from public.dm_threads t
      join public.dm_state s on s.thread_id = t.id and s.user_id = uid
      join lateral (select * from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq order by m.seq desc limit 1) lm on true
     where t.user_a = uid or t.user_b = uid
     order by t.last_message_at desc nulls last limit 30 offset v_off) z
    join public.profiles o on o.id = z.other_id;
  return jsonb_build_object('items', items, 'total', total, 'unread', public._dm_unread(uid));
end $$;

-- ---------- رسائل محادثة ----------
-- p_after: للاستعلام الدوري عن الجديد فقط. بدونه: آخر p_limit رسالة (أو الأقدم من p_before).
create or replace function public.dm_messages(p_thread uuid, p_after bigint default null, p_before bigint default null, p_limit int default 40, p_mark boolean default true) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); t public.dm_threads; s public.dm_state; o public.profiles; v_lim int := least(greatest(coalesce(p_limit, 40), 1), 100);
        items jsonb; v_more boolean := false; v_last bigint; v_blocked_me boolean; v_blocked_other boolean;
begin
  t := public._dm_thread(p_thread, uid);
  select * into s from public.dm_state where thread_id = t.id and user_id = uid;
  if not found then insert into public.dm_state(thread_id, user_id) values (t.id, uid) returning * into s; end if;
  select * into o from public.profiles where id = case when t.user_a = uid then t.user_b else t.user_a end;
  if p_after is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'seq', m.seq, 'mine', m.sender_id = uid, 'body', case when m.deleted_at is null then m.body end,
        'deleted', m.deleted_at is not null, 'at', m.created_at) order by m.seq), '[]'::jsonb) into items
      from public.dm_messages m where m.thread_id = t.id and m.seq > greatest(p_after, s.hidden_before_seq);
  else
    select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'seq', x.seq, 'mine', x.sender_id = uid, 'body', case when x.deleted_at is null then x.body end,
        'deleted', x.deleted_at is not null, 'at', x.created_at) order by x.seq), '[]'::jsonb) into items
      from (select * from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq and (p_before is null or m.seq < p_before) order by m.seq desc limit v_lim) x;
    v_more := exists (select 1 from public.dm_messages m where m.thread_id = t.id and m.seq > s.hidden_before_seq
                        and m.seq < coalesce((select min((e ->> 'seq')::bigint) from jsonb_array_elements(items) e), 0));
  end if;
  select max(seq) into v_last from public.dm_messages where thread_id = t.id;
  if p_mark and coalesce(v_last, 0) > s.last_read_seq then update public.dm_state set last_read_seq = v_last where thread_id = t.id and user_id = uid; end if;
  v_blocked_other := exists (select 1 from public.user_blocks b where b.blocker_id = uid and b.blocked_id = o.id);
  v_blocked_me := exists (select 1 from public.user_blocks b where b.blocker_id = o.id and b.blocked_id = uid);
  return jsonb_build_object('thread', jsonb_build_object('id', t.id, 'other', public._user_brief(o),
      'blocked_by_me', v_blocked_other, 'can_send', not (v_blocked_other or v_blocked_me) and public._setting_bool('messages_enabled', true)),
    'messages', items, 'has_more', v_more, 'last_seq', coalesce(v_last, 0), 'unread', public._dm_unread(uid));
end $$;

-- ---------- إرسال ----------
create or replace function public.dm_send(p_thread uuid, p_body text) returns jsonb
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
  if coalesce((o.privacy ->> 'dm')::boolean, true) = false
     and not exists (select 1 from public.dm_messages x where x.thread_id = t.id and x.sender_id = v_other) then
    perform public._fail('DM_CLOSED', 'هذا المستخدم لا يستقبل رسائل جديدة.');
  end if;
  if exists (select 1 from public.dm_messages x where x.thread_id = t.id and x.sender_id = uid and x.body = v_body and x.created_at > now() - interval '30 seconds') then
    perform public._fail('DUPLICATE', 'أرسلت هذه الرسالة للتو.');
  end if;
  perform public._rate('dm_send', 40, 60);
  insert into public.dm_messages(thread_id, sender_id, body) values (t.id, uid, v_body) returning * into m;
  update public.dm_threads set last_message_at = m.created_at where id = t.id;
  insert into public.dm_state(thread_id, user_id, last_read_seq) values (t.id, uid, m.seq)
    on conflict (thread_id, user_id) do update set last_read_seq = greatest(public.dm_state.last_read_seq, excluded.last_read_seq);
  insert into public.dm_state(thread_id, user_id) values (t.id, v_other) on conflict do nothing;
  return jsonb_build_object('id', m.id, 'seq', m.seq, 'mine', true, 'body', m.body, 'deleted', false, 'at', m.created_at);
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
