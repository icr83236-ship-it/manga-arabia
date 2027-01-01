-- =====================================================================
--  الجزء 21 (5.0.3): إنشاء عدة فصول دفعة واحدة (لرفع ملف PDF كامل)
--  إضافة فقط: لا يحذف هذا الملف أي جدول أو بيانات.
-- =====================================================================
create or replace function public.pub_add_chapters(p_manga uuid, p_chapters jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('publisher', 'owner'); m public.mangas; c public.chapters;
  x jsonb; v_num numeric; v_title text; res jsonb := '[]'::jsonb;
begin
  m := public._own_manga(p_manga, uid);
  if m.status = 'archived' then perform public._fail('ARCHIVED', 'هذه المانجا في الأرشيف.'); end if;
  if jsonb_typeof(p_chapters) is distinct from 'array' or jsonb_array_length(p_chapters) not between 1 and 200 then
    perform public._fail('BAD_INPUT', 'من فصل واحد إلى 200 فصل في المرة.');
  end if;
  perform public._rate('chapters_bulk', 20, 3600);
  for x in select * from jsonb_array_elements(p_chapters) loop
    begin v_num := (x ->> 'number')::numeric; exception when others then v_num := null; end;
    if v_num is null or v_num < 0 or v_num > 99999 then perform public._fail('BAD_NUMBER', 'رقم فصل غير صالح.'); end if;
    v_title := left(btrim(coalesce(x ->> 'title', '')), 120);
    if v_title = '' then v_title := 'الفصل ' || public._num(v_num); end if;
    select * into c from public.chapters where manga_id = m.id and number = v_num and language = m.language;
    if found then
      -- مسودة فارغة (رفع انقطع سابقاً) تُستعمل من جديد، وغيرها لا يُمسّ
      res := res || jsonb_build_object('number', v_num, 'id', c.id, 'state', case when c.pages_count = 0 and c.status = 'draft' then 'new' else 'exists' end);
    else
      insert into public.chapters(manga_id, number, title, language, created_by) values (m.id, v_num, v_title, m.language, uid) returning * into c;
      res := res || jsonb_build_object('number', v_num, 'id', c.id, 'state', 'new');
    end if;
  end loop;
  return res;
end $$;
