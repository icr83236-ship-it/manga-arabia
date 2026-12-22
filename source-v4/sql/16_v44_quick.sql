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
