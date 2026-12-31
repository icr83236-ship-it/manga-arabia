-- =====================================================================
--  الجزء 9: التخزين (الصور). الأغلفة والصور الشخصية عامة، وصفحات الفصول خاصة
--  ولا تُقرأ إلا بروابط موقّعة مؤقتة، والقاعدة تقرر من يقرأ ومن يكتب.
-- =====================================================================
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types) values
  ('covers',  'covers',  true,  1500000, array['image/webp', 'image/jpeg', 'image/png']),
  ('avatars', 'avatars', true,   500000, array['image/webp', 'image/jpeg', 'image/png']),
  ('pages',   'pages',   false, 3000000, array['image/webp', 'image/jpeg', 'image/png']),
  ('reels',   'reels',   true,  1000000, array['image/webp', 'image/jpeg', 'image/png']),
  -- 4.2: فيديوهات الريلز. الحد 50 ميغابايت للملف هو سقف الخطة المجانية في Supabase؛ الواجهة تضغط الفيديو قبل رفعه لتناسبه.
  ('reelvideos', 'reelvideos', true, 50000000, array['video/mp4', 'video/webm'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- من يقرأ؟ الأغلفة والصور الشخصية للجميع. الصفحات: للقراء فقط إذا كان الفصل والمانجا منشورين،
-- وللطاقم، وللناشر صاحب العمل.
create or replace function public._st_can_read(p_bucket text, p_name text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare seg text; v_chapter uuid; ok boolean := false; v_lvl int := public._viewer_level();
begin
  if p_bucket in ('covers', 'avatars', 'reels', 'reelvideos') then return true; end if;
  if p_bucket <> 'pages' then return false; end if;
  seg := (storage.foldername(p_name))[1];
  begin v_chapter := seg::uuid; exception when others then return false; end;
  select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = v_chapter and c.status = 'published' and m.status = 'approved' and m.age_rating <= v_lvl
     and public._pro_ok(m)  -- 4.7: صفحات Pro لا تُقرأ بلا اشتراك حتى لو عُرف مسارها
     -- 4.3: صفحة بفئة عمرية أعلى من فئة القارئ لا تُقرأ حتى لو عُرف مسارها
     and not exists (select 1 from public.chapter_pages cp where cp.chapter_id = c.id and cp.path = p_name and cp.age_rating > v_lvl);
  if ok then return true; end if;
  if not public._owner_ok(auth.uid()) then return false; end if;
  if public._is_staff() then return true; end if;
  select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
   where c.id = v_chapter and m.publisher_id = auth.uid() and c.status <> 'archived';
  return coalesce(ok, false);
end $$;

-- من يرفع؟ الناشر لأعماله فقط وبالحالات القابلة للتعديل فقط.
create or replace function public._st_can_write(p_bucket text, p_name text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); seg text := (storage.foldername(p_name))[1]; v_role text := public._role(); ok boolean := false;
begin
  if uid is null or v_role is null or not public._owner_ok(uid) then return false; end if;
  if array_length(storage.foldername(p_name), 1) is distinct from 1 then return false; end if;
  if p_bucket = 'avatars' then return seg = uid::text; end if;
  -- الريلز: كل عضو يرفع داخل مجلده فقط، بشرط أن يسمح له إعداد الموقع بالنشر، وبحد أقصى 40 ملفاً «يتيماً» (مرفوعاً وغير مرتبط بريل منشور)
  -- حتى لا تتراكم ملفات الرفع المهجورة. عدد الريلات المنشورة نفسها يحدّه reel_publish (60 ريلاً لكل عضو).
  if p_bucket = 'reels' then
    return seg = uid::text and public._reel_can_post(uid)
       and (select count(*) from storage.objects o where o.bucket_id = 'reels' and left(o.name, 37) = uid::text || '/'
              and not exists (select 1 from public.reel_pages rp where rp.path = o.name)) < 40;
  end if;
  -- فيديوهات الريلز: داخل مجلد العضو فقط، وبحد أقصى 4 ملفات «يتيمة» (مرفوعة وغير مرتبطة بريل منشور)
  if p_bucket = 'reelvideos' then
    return seg = uid::text and public._reel_can_post(uid)
       and (select count(*) from storage.objects o where o.bucket_id = 'reelvideos' and left(o.name, 37) = uid::text || '/'
              and not exists (select 1 from public.reels r where r.video_path = o.name)) < 4;
  end if;
  if v_role not in ('publisher', 'owner') then return false; end if;
  begin
    if p_bucket = 'covers' then
      select true into ok from public.mangas m where m.id = seg::uuid and (m.publisher_id = uid or v_role = 'owner')
         and (m.status in ('draft', 'changes_requested', 'approved') or (m.status = 'archived' and m.archive_kind = 'rejected'));
    elsif p_bucket = 'pages' then
      select true into ok from public.chapters c join public.mangas m on m.id = c.manga_id
       where c.id = seg::uuid and (m.publisher_id = uid or v_role = 'owner') and c.status in ('draft', 'changes_requested', 'rejected') and m.status <> 'pending';
      if not coalesce(ok, false) then
        -- فصل مرفوض أو مسودة داخل مانجا قيد المراجعة لا يُعدّل
        return false;
      end if;
    end if;
  exception when others then return false;
  end;
  return coalesce(ok, false);
end $$;

-- الحذف: الناشر يحذف ملفاته غير المستخدمة (يتامى) أو ما يسمح به التعديل، والمالك يحذف أي شيء.
create or replace function public._st_can_delete(p_bucket text, p_name text, p_owner text) returns boolean
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not public._owner_ok(uid) then return false; end if;
  if public._role() = 'owner' then return true; end if;
  -- ملفات الريلز: لصاحبها فقط وما دامت غير مستخدمة في ريل منشور (حذف الريل نفسه يمرّ عبر reel_delete)
  if p_bucket = 'reels' then return p_owner is not distinct from uid::text and not exists (select 1 from public.reel_pages where path = p_name); end if;
  if p_bucket = 'reelvideos' then return p_owner is not distinct from uid::text and not exists (select 1 from public.reels where video_path = p_name); end if;
  if public._st_can_write(p_bucket, p_name) then return true; end if;
  if p_owner is distinct from uid::text then return false; end if;
  if p_bucket = 'pages' then return not exists (select 1 from public.chapter_pages where path = p_name); end if;
  if p_bucket = 'covers' then return not exists (select 1 from public.mangas where cover_path = p_name); end if;
  return false;
end $$;

drop policy if exists mw_read on storage.objects;
drop policy if exists mw_insert on storage.objects;
drop policy if exists mw_update on storage.objects;
drop policy if exists mw_delete on storage.objects;
create policy mw_read   on storage.objects for select to anon, authenticated using (public._st_can_read(bucket_id, name));
create policy mw_insert on storage.objects for insert to authenticated with check (public._st_can_write(bucket_id, name));
create policy mw_update on storage.objects for update to authenticated using (public._st_can_write(bucket_id, name)) with check (public._st_can_write(bucket_id, name));
create policy mw_delete on storage.objects for delete to authenticated using (public._st_can_delete(bucket_id, name, owner_id));
