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
