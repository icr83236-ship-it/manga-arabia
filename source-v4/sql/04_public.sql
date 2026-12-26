-- =====================================================================
--  الجزء 4: القراءة العامة (الزوار + المسجّلون). لا شيء غير منشور يظهر هنا.
--  شرط الظهور العام للمانجا:  status = 'approved'  و  chapters_count > 0
-- =====================================================================

create or replace function public.home_data() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare feat jsonb; trend jsonb; latest jsonb; newm jsonb; top jsonb; st jsonb; v_lvl int := public._viewer_level();
begin
  select coalesce(jsonb_agg(public._mcard(x) order by x.published_at desc), '[]') into feat from (
    select * from public.mangas where featured and status = 'approved' and chapters_count > 0 and age_rating <= v_lvl order by published_at desc limit 8) x;
  select coalesce(jsonb_agg(public._mcard_id(m.id) order by t desc, m.views desc), '[]') into trend from (
    select m.*, coalesce((select sum(d.views) from public.daily_views d where d.manga_id = m.id and d.day >= current_date - 7), 0) as t
      from public.mangas m where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
     order by t desc, m.views desc limit 12) m;
  select coalesce(jsonb_agg(jsonb_build_object(
      'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'published_at', c.published_at, 'language', c.language),
      'manga', public._mcard(m)) order by c.published_at desc), '[]') into latest from (
    select c.* from public.chapters c join public.mangas mm on mm.id = c.manga_id
     where c.status = 'published' and mm.status = 'approved' and mm.age_rating <= v_lvl order by c.published_at desc limit 24) c
    join public.mangas m on m.id = c.manga_id;
  select coalesce(jsonb_agg(public._mcard(m) order by m.published_at desc), '[]') into newm from (
    select * from public.mangas where status = 'approved' and chapters_count > 0 and age_rating <= v_lvl order by published_at desc limit 12) m;
  select coalesce(jsonb_agg(public._mcard_id(m.id) order by m.bayes desc), '[]') into top from (
    select *, (rating_avg * rating_count + 3.5 * 5) / (rating_count + 5) as bayes from public.mangas
     where status = 'approved' and chapters_count > 0 and rating_count > 0 and age_rating <= v_lvl order by bayes desc limit 12) m;
  select jsonb_build_object(
    'mangas', (select count(*) from public.mangas where status = 'approved' and chapters_count > 0),
    'chapters', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where c.status = 'published' and m.status = 'approved'),
    'publishers', (select count(distinct publisher_id) from public.mangas where status = 'approved' and chapters_count > 0)) into st;
  return jsonb_build_object('featured', feat, 'trending', trend, 'latest', latest, 'new', newm, 'top', top, 'stats', st);
end $$;

create or replace function public.search_manga(
  p_q text default '', p_genres text[] default '{}', p_status text default null, p_lang text default null,
  p_min_chapters int default 0, p_min_rating numeric default 0, p_publisher uuid default null,
  p_sort text default 'updated', p_page int default 1, p_per int default 24) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare
  v_q text := public._like_esc(public._norm(p_q));
  v_per int := least(greatest(coalesce(p_per, 24), 1), 60);
  v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * v_per;
  v_items jsonb; v_total int; v_lvl int := public._viewer_level();
begin
  select count(*) into v_total
    from public.mangas m left join public.profiles p on p.id = m.publisher_id
   where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
     and (v_q = '' or m.search_text like '%' || v_q || '%' or public._norm(p.display_name) like '%' || v_q || '%')
     and (coalesce(cardinality(p_genres), 0) = 0 or m.genres @> p_genres)
     and (coalesce(p_status, '') = '' or m.work_status = p_status)
     and (coalesce(p_lang, '') = '' or m.language = p_lang)
     and m.chapters_count >= coalesce(p_min_chapters, 0)
     and (coalesce(p_min_rating, 0) = 0 or (m.rating_count > 0 and m.rating_avg >= p_min_rating))
     and (p_publisher is null or m.publisher_id = p_publisher);
  select coalesce(jsonb_agg(public._mcard_id(x.id) order by x.ord), '[]') into v_items from (
    select m.*, row_number() over (order by
        case p_sort when 'rating' then (m.rating_avg * m.rating_count + 17.5) / (m.rating_count + 5) end desc nulls last,
        case p_sort when 'views' then m.views end desc nulls last,
        case p_sort when 'trending' then coalesce((select sum(d.views) from public.daily_views d where d.manga_id = m.id and d.day >= current_date - 7), 0) end desc nulls last,
        case p_sort when 'new' then extract(epoch from m.published_at) end desc nulls last,
        case when p_sort = 'alpha' then m.title end asc,
        m.last_chapter_at desc nulls last, m.id) as ord
      from public.mangas m left join public.profiles p on p.id = m.publisher_id
     where m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl
       and (v_q = '' or m.search_text like '%' || v_q || '%' or public._norm(p.display_name) like '%' || v_q || '%')
       and (coalesce(cardinality(p_genres), 0) = 0 or m.genres @> p_genres)
       and (coalesce(p_status, '') = '' or m.work_status = p_status)
       and (coalesce(p_lang, '') = '' or m.language = p_lang)
       and m.chapters_count >= coalesce(p_min_chapters, 0)
       and (coalesce(p_min_rating, 0) = 0 or (m.rating_count > 0 and m.rating_avg >= p_min_rating))
       and (p_publisher is null or m.publisher_id = p_publisher)
     order by ord limit v_per offset v_off) x;
  return jsonb_build_object('items', v_items, 'total', v_total, 'page', greatest(coalesce(p_page, 1), 1), 'per', v_per);
end $$;

-- ---------- صفحة المانجا ----------
create or replace function public.get_manga(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; pub public.profiles; uid uuid := auth.uid(); v_role text := public._role();
  v_staff boolean := coalesce(v_role in ('owner', 'reviewer'), false); v_mine boolean; v_vis boolean;
  ch jsonb; dist jsonb; sim jsonb; me jsonb := null; prog jsonb; lib jsonb; v_lvl int := public._viewer_level();
begin
  select * into m from public.mangas where id = p_id;
  if not found then return null; end if;
  v_mine := uid is not null and m.publisher_id = uid;
  v_vis := m.status = 'approved' and m.chapters_count > 0;
  if not v_vis and not v_staff and not v_mine then return null; end if;
  -- 4.3: محتوى أعلى من فئة القارئ: لا عنوان ولا غلاف ولا فصول، فقط إشعار بالمستوى المطلوب
  if m.age_rating > v_lvl and not v_staff and not v_mine then return jsonb_build_object('locked', true, 'need', m.age_rating); end if;
  select * into pub from public.profiles where id = m.publisher_id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'number', c.number, 'title', c.title, 'language', c.language, 'status', c.status,
      'published_at', c.published_at, 'pages', c.pages_count, 'views', c.views,
      'reason', case when v_staff or v_mine then c.reject_reason end) order by c.number desc, c.language), '[]') into ch
    from public.chapters c
   where c.manga_id = m.id and (c.status = 'published' or ((v_staff or v_mine) and c.status <> 'archived'));
  select jsonb_object_agg(s::text, coalesce(n, 0)) into dist
    from generate_series(1, 5) s left join (select stars, count(*) n from public.ratings where manga_id = m.id group by stars) r on r.stars = s;
  select coalesce(jsonb_agg(public._mcard(x)), '[]') into sim from (
    select o.* from public.mangas o
     where o.id <> m.id and o.status = 'approved' and o.chapters_count > 0 and o.age_rating <= v_lvl and o.genres && m.genres
     order by cardinality(array(select unnest(o.genres) intersect select unnest(m.genres))) desc, o.rating_avg desc, o.views desc limit 8) x;
  if uid is not null then
    select jsonb_build_object('chapter_id', rp.chapter_id, 'page', rp.page, 'number', c.number, 'updated_at', rp.updated_at)
      into prog from public.reading_progress rp join public.chapters c on c.id = rp.chapter_id
     where rp.user_id = uid and rp.manga_id = m.id;
    select jsonb_build_object('status', l.status, 'favorite', l.favorite, 'notify', l.notify) into lib
      from public.library l where l.user_id = uid and l.manga_id = m.id;
    me := jsonb_build_object(
      'rating', (select stars from public.ratings where manga_id = m.id and user_id = uid),
      'library', coalesce(lib, jsonb_build_object('status', null, 'favorite', false, 'notify', true)),
      'progress', prog,
      'read', coalesce((select jsonb_agg(chapter_id) from public.read_chapters where user_id = uid and manga_id = m.id), '[]'),
      'follows_publisher', exists (select 1 from public.user_follows where follower_id = uid and followee_id = m.publisher_id),
      'is_mine', v_mine);
  end if;
  return jsonb_build_object(
    'manga', jsonb_build_object(
      'id', m.id, 'title', m.title, 'alt_titles', to_jsonb(m.alt_titles), 'description', m.description,
      'author', m.author, 'artist', m.artist, 'genres', to_jsonb(m.genres), 'work_status', m.work_status,
      'language', m.language, 'team', m.team_name, 'extra', m.extra, 'cover', m.cover_path, 'age', m.age_rating,
      'status', case when v_staff or v_mine then m.status else 'approved' end,
      'archive_kind', case when v_staff or v_mine then m.archive_kind end,
      'archive_reason', case when v_staff or v_mine then m.archive_reason end,
      'rating', m.rating_avg, 'votes', m.rating_count, 'views', m.views, 'chapters', m.chapters_count,
      'last_at', m.last_chapter_at, 'published_at', m.published_at, 'created_at', m.created_at, 'featured', m.featured,
      'pro', m.is_pro and public._setting_bool('pro_on', false), 'is_pro', m.is_pro),
    'pro_access', public._pro_ok(m),
    'publisher', jsonb_build_object('id', pub.id, 'username', pub.username, 'name', pub.display_name, 'avatar', pub.avatar_path,
      'team', pub.team_name, 'verified', public._trust_eff(pub.id) = 'green'),
    'chapters', ch, 'rating_dist', dist, 'similar', sim, 'me', me,
    'private_view', not v_vis, 'can_edit', v_mine or v_role = 'owner', 'is_staff', v_staff);
end $$;

-- ---------- صفحة الفصل (القارئ) ----------
create or replace function public.get_chapter(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c public.chapters; m public.mangas; uid uuid := auth.uid(); v_role text := public._role();
  v_staff boolean := coalesce(v_role in ('owner', 'reviewer'), false); v_mine boolean; v_vis boolean;
  pages jsonb; sib jsonb; prog jsonb; v_lvl int := public._viewer_level();
begin
  select * into c from public.chapters where id = p_id;
  if not found then return null; end if;
  select * into m from public.mangas where id = c.manga_id;
  v_mine := uid is not null and m.publisher_id = uid;
  v_vis := c.status = 'published' and m.status = 'approved';
  if not v_vis and not v_staff and not (v_mine and c.status <> 'archived') then return null; end if;
  if v_mine then v_lvl := 2; end if;
  if m.age_rating > v_lvl then return jsonb_build_object('locked', true, 'need', m.age_rating); end if;
  -- 4.7: مانجا Pro بدون اشتراك: لا صفحات ولا روابط
  if not public._pro_ok(m) then
    return jsonb_build_object('locked', true, 'pro', true, 'manga', jsonb_build_object('id', m.id, 'title', m.title),
      'chapter', jsonb_build_object('id', c.id, 'number', c.number));
  end if;
  -- صفحة أعلى من فئة القارئ: تُرسل بلا مسار ولا رابط (ولا يسمح التخزين بقراءتها أصلاً)
  select coalesce(jsonb_agg(case when age_rating > v_lvl then jsonb_build_object('path', 'locked/' || position, 'locked', true, 'need', age_rating, 'w', width, 'h', height)
      else jsonb_build_object('path', path, 'w', width, 'h', height, 'url', url, 'age', age_rating) end order by position), '[]') into pages
    from public.chapter_pages where chapter_id = c.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'title', s.title) order by s.number), '[]') into sib
    from public.chapters s where s.manga_id = m.id and s.language = c.language and (s.status = 'published' or s.id = c.id);
  if uid is not null then
    select jsonb_build_object('chapter_id', chapter_id, 'page', page) into prog from public.reading_progress where user_id = uid and manga_id = m.id and chapter_id = c.id;
  end if;
  return jsonb_build_object(
    'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'language', c.language,
      'status', case when v_staff or v_mine then c.status else 'published' end, 'published_at', c.published_at, 'pages', c.pages_count,
      'reason', case when v_staff or v_mine then c.reject_reason end),
    'manga', jsonb_build_object('id', m.id, 'title', m.title, 'cover', m.cover_path, 'publisher_id', m.publisher_id, 'external', exists (select 1 from public.chapter_pages x where x.chapter_id = c.id and x.url is not null)),
    'pages', pages, 'siblings', sib, 'progress', prog, 'preview', not v_vis);
end $$;

-- عدّ المشاهدات (مرة واحدة لكل قارئ/فصل كل نصف ساعة)
create or replace function public.track_view(p_chapter uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare mid uuid;
begin
  select c.manga_id into mid from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = p_chapter and c.status = 'published' and m.status = 'approved';
  if not found then return; end if;
  if not public._rate_soft('view:' || p_chapter::text, 1, 1800) then return; end if;
  update public.chapters set views = views + 1 where id = p_chapter;
  update public.mangas set views = views + 1 where id = mid;
  insert into public.daily_views(manga_id, day, views) values (mid, current_date, 1)
  on conflict (manga_id, day) do update set views = public.daily_views.views + 1;
end $$;

-- ---------- التعليقات ----------
create or replace function public._comment_json(c public.comments, p_uid uuid, p_staff boolean) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'id', c.id, 'parent_id', c.parent_id, 'root_id', c.root_id, 'depth', c.depth,
    'manga_id', c.manga_id, 'reel_id', c.reel_id, 'chapter_id', c.chapter_id,
    'body', case when c.deleted_at is not null then null when c.hidden and not p_staff then null else public._mask_text(c.body, public._viewer_level()) end,
    'hidden', c.hidden, 'hidden_reason', case when p_staff then c.hidden_reason end,
    'deleted', c.deleted_at is not null, 'edited', c.edited_at is not null,
    'likes', c.likes_count, 'created_at', c.created_at,
    'liked', p_uid is not null and exists (select 1 from public.comment_likes l where l.comment_id = c.id and l.user_id = p_uid),
    'mine', p_uid is not null and c.user_id = p_uid,
    'user', (select public._user_brief(u) || jsonb_build_object('is_publisher', u.role = 'publisher') from public.profiles u where u.id = c.user_id))
$$;

create or replace function public.list_comments(p_manga uuid, p_chapter uuid default null, p_page int default 1, p_sort text default 'new') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; uid uuid := auth.uid(); v_staff boolean := public._is_staff(); v_per int := 20;
  v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; tops uuid[]; items jsonb; total int;
begin
  select * into m from public.mangas where id = p_manga;
  if not found then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if;
  if m.age_rating > public._viewer_level() and not v_staff and not (uid is not null and m.publisher_id = uid) then return jsonb_build_object('items', '[]'::jsonb, 'total', 0); end if;
  if not (m.status = 'approved' and m.chapters_count > 0) and not v_staff and not (uid is not null and m.publisher_id = uid) then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0);
  end if;
  select count(*) into total from public.comments c
   where c.manga_id = p_manga and c.root_id is null and c.chapter_id is not distinct from p_chapter;
  select array_agg(id order by ord) into tops from (
    select c.id, row_number() over (order by case when p_sort = 'top' then c.likes_count end desc nulls last, c.created_at desc) ord
      from public.comments c where c.manga_id = p_manga and c.root_id is null and c.chapter_id is not distinct from p_chapter
     order by ord limit v_per offset v_off) t;
  select coalesce(jsonb_agg(public._comment_json(c, uid, v_staff) order by
      case when c.root_id is null then array_position(tops, c.id) else array_position(tops, c.root_id) end,
      c.root_id nulls first, c.created_at), '[]') into items
    from public.comments c where c.id = any(coalesce(tops, '{}')) or c.root_id = any(coalesce(tops, '{}'));
  return jsonb_build_object('items', items, 'total', total, 'page', greatest(coalesce(p_page, 1), 1), 'per', v_per);
end $$;

-- ---------- صفحة الناشر العامة ----------
create or replace function public.get_publisher(p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  p public.profiles; uid uuid := auth.uid(); v_id uuid; mangas jsonb; latest jsonb; st jsonb; v_lvl int := public._viewer_level();
begin
  begin v_id := p_ref::uuid; exception when others then v_id := null; end;
  select * into p from public.profiles where (v_id is not null and id = v_id) or (v_id is null and username = lower(p_ref));
  if not found then return null; end if;
  select coalesce(jsonb_agg(public._mcard(m) order by m.last_chapter_at desc nulls last), '[]') into mangas
    from public.mangas m where m.publisher_id = p.id and m.status = 'approved' and m.chapters_count > 0 and (m.age_rating <= v_lvl or p.id = uid);
  if jsonb_array_length(mangas) = 0 and p.role not in ('publisher', 'owner', 'reviewer') then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'chapter', jsonb_build_object('id', c.id, 'number', c.number, 'title', c.title, 'published_at', c.published_at),
      'manga', public._mcard(m)) order by c.published_at desc), '[]') into latest from (
    select c.* from public.chapters c join public.mangas mm on mm.id = c.manga_id
     where mm.publisher_id = p.id and c.status = 'published' and mm.status = 'approved' and (mm.age_rating <= v_lvl or p.id = uid) order by c.published_at desc limit 8) c
    join public.mangas m on m.id = c.manga_id;
  select jsonb_build_object(
    'mangas', jsonb_array_length(mangas),
    'chapters', (select count(*) from public.chapters c join public.mangas m on m.id = c.manga_id where m.publisher_id = p.id and c.status = 'published' and m.status = 'approved'),
    'views', coalesce((select sum(views) from public.mangas where publisher_id = p.id and status = 'approved'), 0),
    'followers', (select count(*) from public.user_follows where followee_id = p.id),
    'rating', coalesce((select round(avg(rating_avg) filter (where rating_count > 0), 2) from public.mangas where publisher_id = p.id and status = 'approved'), 0)) into st;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_path, 'bio', p.bio,
    'team', p.team_name, 'verified', public._trust_eff(p.id) = 'green', 'joined', p.created_at,
    'stats', st, 'mangas', mangas, 'latest', latest,
    'i_follow', uid is not null and exists (select 1 from public.user_follows where follower_id = uid and followee_id = p.id),
    'role', case when p.role in ('owner', 'reviewer') then p.role end,
    'is_me', uid is not null and uid = p.id);
end $$;

-- ---------- الملف الشخصي (يحترم إعدادات الخصوصية) ----------
create or replace function public.get_profile(p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  p public.profiles; uid uuid := auth.uid(); v_id uuid; v_me boolean; fav jsonb := null; act jsonb := null; st jsonb := null; v_lvl int := public._viewer_level();
begin
  begin v_id := p_ref::uuid; exception when others then v_id := null; end;
  select * into p from public.profiles where (v_id is not null and id = v_id) or (v_id is null and username = lower(p_ref));
  if not found then return null; end if;
  v_me := uid is not null and uid = p.id;
  if v_me or coalesce((p.privacy ->> 'stats')::boolean, true) then
    st := jsonb_build_object(
      'read', (select count(*) from public.read_chapters where user_id = p.id),
      'library', (select count(*) from public.library where user_id = p.id),
      'ratings', (select count(*) from public.ratings where user_id = p.id),
      'comments', (select count(*) from public.comments where user_id = p.id and not hidden and deleted_at is null));
  end if;
  if v_me or coalesce((p.privacy ->> 'favorites')::boolean, false) then
    select coalesce(jsonb_agg(public._mcard(m) order by l.updated_at desc), '[]') into fav
      from public.library l join public.mangas m on m.id = l.manga_id
     where l.user_id = p.id and l.favorite and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl;
  end if;
  if v_me or coalesce((p.privacy ->> 'activity')::boolean, false) then
    select coalesce(jsonb_agg(a order by (a ->> 'at') desc), '[]') into act from (
      select jsonb_build_object('kind', 'rating', 'stars', r.stars, 'manga_id', m.id, 'manga', m.title, 'at', r.updated_at) a
        from public.ratings r join public.mangas m on m.id = r.manga_id
       where r.user_id = p.id and m.status = 'approved' and m.chapters_count > 0 and m.age_rating <= v_lvl order by r.updated_at desc limit 8) q;
  end if;
  return jsonb_build_object(
    'id', p.id, 'username', p.username, 'name', p.display_name, 'avatar', p.avatar_path, 'bio', p.bio,
    'role', case when p.role in ('owner', 'reviewer') then p.role end, 'is_publisher', p.role = 'publisher',
    'joined', p.created_at, 'stats', st, 'favorites', fav, 'activity', act,
    'followers', (select count(*) from public.user_follows where followee_id = p.id),
    'following', (select count(*) from public.user_follows where follower_id = p.id),
    'i_follow', uid is not null and exists (select 1 from public.user_follows where follower_id = uid and followee_id = p.id),
    'is_me', v_me, 'privacy', case when v_me then p.privacy end);
end $$;
