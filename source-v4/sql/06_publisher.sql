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
