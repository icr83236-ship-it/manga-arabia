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
