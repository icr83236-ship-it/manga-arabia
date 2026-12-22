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
