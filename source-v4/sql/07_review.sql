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
