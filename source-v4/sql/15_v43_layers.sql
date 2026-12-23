-- =====================================================================
--  الجزء 15 (الإصدار 4.3): الطبقات والفئات العمرية
--   • علامة الموقع: طبقة واحدة تُرسم فوق الصور من الإعدادات (لا تُدمج في الصور)، فتغيّرها من مكان واحد
--   • الفئة العمرية للمحتوى (0 للجميع، 1 من 16، 2 من 18) وللحساب (unknown/under16/teen/adult)
--   • تغطية الشتائم بالأسود لغير البالغين
--  إضافات فقط: لا يمس أي بيانات موجودة، ويمكن تشغيله مراراً. كل مانجا موجودة تبقى «للجميع» (0).
-- =====================================================================
insert into public.site_settings(key, value) values
  ('skin_picker_all', 'false'),   -- 4.5: تبديل شكل الواجهة للمالك وحده حتى يفتحه للجميع
  ('age_gate_on', 'true'),
  ('age_unverified_level', '0'),
  ('wm_on', 'true'),
  ('wm_scope', '"all"'),
  ('wm_text', '""'),
  ('wm_image', '""'),
  ('wm_pos', '"br"'),
  ('wm_opacity', '0.35'),
  ('wm_size', '20'),
  ('profanity_words', '["شرموط","شرموطة","عاهرة","عاهر","قحبة","قحاب","كحبة","منيوك","منيك","زانية","ناك","ناكه","نيك","كس","كسم","كسمك","كسختك","كسامك","عيري","زب","زبي","طيز","طيزك","خرا","خرى","خراء","ديوث","ديوس","قواد","لوطي","عرص","عرصة","fuck","fucking","fucker","motherfucker","shit","bullshit","bitch","asshole","dick","pussy","cunt","bastard","whore","slut"]')
on conflict (key) do nothing;

-- الطاقم (المالك والمراجع) يغيّر الفئة العمرية لمانجا. تُسجَّل في سجل الإدارة.
create or replace function public.manga_set_rating(p_id uuid, p_rating int, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); m public.mangas;
begin
  if p_rating is null or p_rating not between 0 and 2 then perform public._fail('BAD_RATING', 'الفئة العمرية غير صالحة.'); end if;
  select * into m from public.mangas where id = p_id;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  update public.mangas set age_rating = p_rating where id = p_id;
  perform public._audit('manga.rating', 'manga', p_id::text, to_jsonb(m.age_rating), to_jsonb(p_rating), nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('ok', true, 'rating', p_rating);
end $$;

-- المالك يحدد الفئة العمرية لحساب (بعد تحقق يدوي). unknown يعيده «غير موثّق».
create or replace function public.admin_set_age(p_user uuid, p_band text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); t public.profiles;
begin
  if p_band is null or p_band not in ('unknown', 'under16', 'teen', 'adult') then perform public._fail('BAD_BAND', 'فئة عمرية غير صالحة.'); end if;
  select * into t from public.profiles where id = p_user;
  if not found then perform public._fail('NOT_FOUND', 'العضو غير موجود.'); end if;
  update public.profiles set age_band = p_band, age_method = case when p_band = 'unknown' then null else 'owner' end, age_set_at = now() where id = p_user;
  perform public._audit('user.age', 'user', p_user::text, to_jsonb(t.age_band), to_jsonb(p_band), nullif(btrim(coalesce(p_reason, '')), ''));
  return jsonb_build_object('ok', true, 'age_band', p_band);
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
