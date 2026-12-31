-- =====================================================================
--  الجزء 18 (5.0): مصدر كل مانجا وحالة ترخيصها
--  own = عملي الخاص · permission = عندي إذن من صاحب الحق · open = رخصة تسمح بإعادة النشر
--  waiting = بانتظار الإذن · unset = لم تُحدَّد (أعمال قديمة)
--  المصدر والترخيص اختياريان (5.0.2). المنع الوحيد: ما وسمه صاحبه بنفسه «بانتظار الإذن».
--  البيع (Pro) يبقى للمُعلَن ترخيصه فقط.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
alter table public.mangas add column if not exists rights text not null default 'unset';
alter table public.mangas add column if not exists license text not null default '';
alter table public.mangas add column if not exists rights_note text not null default '';
alter table public.mangas drop constraint if exists mangas_rights_ck;
alter table public.mangas add constraint mangas_rights_ck check (rights in ('unset', 'own', 'permission', 'open', 'waiting'));

create or replace function public._rights_ok(p text) returns boolean
language sql immutable as $$ select coalesce(p, 'unset') <> 'waiting' $$;
-- ترخيص مُعلَن: شرط البيع (Pro)
create or replace function public._rights_declared(p text) returns boolean
language sql immutable as $$ select coalesce(p, '') in ('own', 'permission', 'open') $$;
-- رخص «غير تجاري» (NC) لا يجوز بيعها
create or replace function public._license_nc(p text) returns boolean
language sql immutable as $$ select coalesce(p, '') ~* '(^|[^a-z])nc([^a-z]|$)|noncommercial|non-commercial|غير تجاري' $$;

create or replace function public._rights_guard() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare g jsonb;
begin
  -- الإضافة بالروابط تمرّر الترخيص داخل نفس العملية
  if tg_op = 'INSERT' and new.rights = 'unset' and nullif(current_setting('mw.rights', true), '') is not null then
    g := current_setting('mw.rights', true)::jsonb;
    new.rights := coalesce(nullif(g ->> 'rights', ''), 'unset');
    new.license := left(btrim(coalesce(g ->> 'license', '')), 80);
    new.rights_note := left(btrim(coalesce(g ->> 'note', '')), 300);
    if nullif(btrim(coalesce(g ->> 'source', '')), '') is not null then new.extra := coalesce(new.extra, '{}') || jsonb_build_object('source', left(btrim(g ->> 'source'), 200)); end if;
  end if;
  if new.status in ('pending', 'approved') and (tg_op = 'INSERT' or new.status is distinct from old.status) and not public._rights_ok(new.rights) then
    perform public._fail('NO_LICENSE', '«' || new.title || '» محددة «بانتظار الإذن»، فلا تُنشر. غيّر الحالة من «المصدر والترخيص» حين يصلك الإذن.');
  end if;
  -- رخصة غير تجارية أو ترخيص غير مُعلَن: لا يكون العمل Pro (مدفوعاً)
  if new.is_pro and (public._license_nc(new.license) or not public._rights_declared(new.rights)) then
    if tg_op = 'UPDATE' and (new.license, new.rights) is distinct from (old.license, old.rights) then new.is_pro := false;
    elsif tg_op = 'INSERT' or new.is_pro is distinct from old.is_pro then
      if public._license_nc(new.license) then perform public._fail('NC_LICENSE', 'رخصة هذا العمل تمنع بيعه (NC)، فلا يمكن جعله Pro.'); end if;
      perform public._fail('PRO_NEEDS_RIGHTS', 'حتى يصير العمل Pro (مدفوعاً) حدّد ترخيصه أولاً: عملك، أو بإذن صاحبه، أو رخصة مفتوحة.');
    end if;
  end if;
  -- نسخة ظاهرة للقرّاء من الرخصة (الملاحظة الخاصة لا تُنسخ)
  if new.rights <> 'unset' then
    new.extra := (coalesce(new.extra, '{}') - 'rights' - 'license') || jsonb_build_object('rights', new.rights) ||
                 case when new.license <> '' then jsonb_build_object('license', new.license) else '{}'::jsonb end;
  elsif tg_op = 'UPDATE' and old.rights <> 'unset' then
    new.extra := coalesce(new.extra, '{}') - 'rights' - 'license';
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_guard on public.mangas;
create trigger mw_rights_guard before insert or update on public.mangas for each row execute function public._rights_guard();

create or replace function public._rights_guard_pages() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare r text; t text;
begin
  select m.rights, m.title into r, t from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = new.chapter_id;
  if not public._rights_ok(r) then
    perform public._fail('NO_LICENSE', '«' || coalesce(t, '') || '» محددة «بانتظار الإذن»، فلا تُرفع صفحاتها (صفحة المانجا ← المصدر والترخيص).');
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_pages on public.chapter_pages;
create trigger mw_rights_pages before insert on public.chapter_pages for each row execute function public._rights_guard_pages();

create or replace function public._rights_guard_chapter() returns trigger
language plpgsql set search_path = public, extensions, pg_temp as $$
declare r text;
begin
  if new.status in ('pending', 'published') and new.status is distinct from old.status then
    select rights into r from public.mangas where id = new.manga_id;
    if not public._rights_ok(r) then perform public._fail('NO_LICENSE', 'العمل محدد «بانتظار الإذن»، فلا يُرسل أو يُنشر أي فصل منه.'); end if;
  end if;
  return new;
end $$;
drop trigger if exists mw_rights_chapter on public.chapters;
create trigger mw_rights_chapter before update of status on public.chapters for each row execute function public._rights_guard_chapter();

create or replace function public._rights_row(m public.mangas) returns jsonb
language sql stable set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object('id', m.id, 'title', m.title, 'cover', m.cover_path, 'status', m.status, 'is_pro', m.is_pro,
    'rights', m.rights, 'license', m.license, 'note', m.rights_note, 'source', coalesce(m.extra ->> 'source', '')) $$;

-- صاحب الموقع لأي عمل، والناشر لأعماله فقط
create or replace function public.manga_set_rights(p_manga uuid, p_rights text, p_license text default '', p_source text default '', p_note text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); m public.mangas; v_src text := left(btrim(coalesce(p_source, '')), 200);
begin
  select * into m from public.mangas where id = p_manga for update;
  if not found or (m.publisher_id <> uid and public._role() <> 'owner') then perform public._fail('NOT_FOUND', 'المانجا غير موجودة بين أعمالك.'); end if;
  p_rights := coalesce(nullif(p_rights, ''), 'unset');
  if p_rights not in ('unset', 'own', 'permission', 'open', 'waiting') then perform public._fail('BAD_RIGHTS', 'حالة الترخيص غير معروفة.'); end if;
  if p_rights = 'waiting' and m.status in ('approved', 'pending') then perform public._fail('PUBLISHED_WAITING', 'العمل منشور أو قيد المراجعة. انقله للأرشيف أولاً ثم ضعه بانتظار الإذن.'); end if;
  update public.mangas set rights = p_rights,
    license = case when p_rights = 'own' then '' else left(btrim(coalesce(p_license, '')), 80) end,
    rights_note = left(btrim(coalesce(p_note, '')), 300),
    extra = (coalesce(extra, '{}') - 'source') || case when v_src <> '' then jsonb_build_object('source', v_src) else '{}'::jsonb end
   where id = m.id returning * into m;
  if public._role() = 'owner' then perform public._audit('manga.rights', 'manga', m.id::text, null, jsonb_build_object('rights', m.rights, 'license', m.license), null); end if;
  return public._rights_row(m);
end $$;

create or replace function public.manga_rights(p_manga uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('publisher', 'owner'); m public.mangas;
begin
  select * into m from public.mangas where id = p_manga;
  if not found or (m.publisher_id <> uid and public._role() <> 'owner') then return null; end if;
  return public._rights_row(m);
end $$;

-- سجلّ مكتبة صاحب الموقع: كل الأعمال ومصادرها (الناقصة أولاً)
create or replace function public.rights_list() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return coalesce((select jsonb_agg(public._rights_row(m) order by public._rights_declared(m.rights), m.updated_at desc)
    from (select * from public.mangas order by public._rights_declared(rights), updated_at desc limit 500) m), '[]'::jsonb);
end $$;

-- الإضافة بالروابط مع ترخيص العمل الجديد (العمل الموجود يحتفظ بترخيصه)
create or replace function public.owner_import_licensed(p jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare res jsonb;
begin
  perform public._need_role('owner');
  perform set_config('mw.rights', jsonb_build_object('rights', p ->> 'rights', 'license', p ->> 'license', 'note', p ->> 'rights_note', 'source', p ->> 'source')::text, true);
  res := public.owner_import_manga(p);
  perform set_config('mw.rights', '', true);
  return res;
end $$;
