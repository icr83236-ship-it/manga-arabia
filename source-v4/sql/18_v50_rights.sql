-- =====================================================================
--  الجزء 18 (5.0): مصدر كل مانجا وحالة ترخيصها
--  own = عملي الخاص · permission = عندي إذن من صاحب الحق · open = رخصة تسمح بإعادة النشر
--  waiting = بانتظار الإذن · unset = لم تُحدَّد (أعمال قديمة)
--  بدون ترخيص صالح: لا تُرفع صفحات ولا يُرسل ولا يُنشر أي شيء. المنشور سابقاً يبقى كما هو.
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
alter table public.mangas add column if not exists rights text not null default 'unset';
alter table public.mangas add column if not exists license text not null default '';
alter table public.mangas add column if not exists rights_note text not null default '';
alter table public.mangas drop constraint if exists mangas_rights_ck;
alter table public.mangas add constraint mangas_rights_ck check (rights in ('unset', 'own', 'permission', 'open', 'waiting'));

create or replace function public._rights_ok(p text) returns boolean
language sql immutable as $$ select p in ('own', 'permission', 'open') $$;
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
    new.rights := coalesce(g ->> 'rights', 'unset');
    new.license := left(btrim(coalesce(g ->> 'license', '')), 80);
    new.rights_note := left(btrim(coalesce(g ->> 'note', '')), 300);
    if nullif(btrim(coalesce(g ->> 'source', '')), '') is not null then new.extra := coalesce(new.extra, '{}') || jsonb_build_object('source', left(btrim(g ->> 'source'), 200)); end if;
  end if;
  if tg_op = 'INSERT' or (new.rights, new.license, new.rights_note) is distinct from (old.rights, old.license, old.rights_note) then
    if new.rights = 'open' and char_length(new.license) < 2 then perform public._fail('NO_LICENSE_NAME', 'اكتب اسم الرخصة (مثل CC BY 4.0 أو ملك عام).'); end if;
    if new.rights = 'open' and btrim(coalesce(new.extra ->> 'source', '')) = '' then perform public._fail('NO_SOURCE', 'اكتب مصدر العمل (رابط أو اسم الموقع الأصلي).'); end if;
    if new.rights = 'permission' and char_length(new.rights_note) < 3 then perform public._fail('NO_PERMISSION_NOTE', 'اكتب ممن أخذت الإذن وكيف (مثلاً: الرسام، برسالة تليجرام).'); end if;
  end if;
  if new.status in ('pending', 'approved') and (tg_op = 'INSERT' or new.status is distinct from old.status) and not public._rights_ok(new.rights) then
    perform public._fail('NO_LICENSE', 'لا يمكن إرسال أو نشر «' || new.title || '» قبل تحديد مصدرها وترخيصها.');
  end if;
  -- رخصة غير تجارية: لا تكون Pro (مدفوعة)
  if public._license_nc(new.license) and new.is_pro then
    if tg_op = 'UPDATE' and new.license is distinct from old.license then new.is_pro := false;
    elsif tg_op = 'INSERT' or new.is_pro is distinct from old.is_pro then perform public._fail('NC_LICENSE', 'رخصة هذا العمل تمنع بيعه (NC)، فلا يمكن جعله Pro.');
    end if;
  end if;
  -- نسخة ظاهرة للقرّاء من الرخصة (الملاحظة الخاصة لا تُنسخ)
  if new.rights <> 'unset' then
    new.extra := (coalesce(new.extra, '{}') - 'rights' - 'license') || jsonb_build_object('rights', new.rights) ||
                 case when new.license <> '' then jsonb_build_object('license', new.license) else '{}'::jsonb end;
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
    perform public._fail('NO_LICENSE', 'حدّد مصدر «' || coalesce(t, '') || '» وترخيصها أولاً (صفحة المانجا ← المصدر والترخيص)، ثم ارفع الصفحات.');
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
    if not public._rights_ok(r) then perform public._fail('NO_LICENSE', 'لا يمكن إرسال أو نشر فصل قبل تحديد مصدر العمل وترخيصه.'); end if;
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
  if coalesce(p_rights, '') not in ('own', 'permission', 'open', 'waiting') then perform public._fail('BAD_RIGHTS', 'اختر حالة الترخيص.'); end if;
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
  return coalesce((select jsonb_agg(public._rights_row(m) order by public._rights_ok(m.rights), m.updated_at desc)
    from (select * from public.mangas order by public._rights_ok(rights), updated_at desc limit 500) m), '[]'::jsonb);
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
