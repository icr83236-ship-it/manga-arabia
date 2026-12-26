-- =====================================================================
--  4.7 — اشتراك Pro الشهري
--  الدفع يصل للمالك مباشرة (محفظة أو كارت)، ثم يفعّل بإحدى طريقتين:
--   1) المشترك يرسل رقم العملية من الموقع، والمالك يقبل أو يرفض.
--   2) المالك يولّد «كود تفعيل» ويبيعه، والمشترك يدخله فيتفعّل فوراً.
--  إضافة فقط: لا يحذف أي بيانات. ولا مانجا تصير Pro إلا إذا حدّدها المالك.
-- =====================================================================

-- يمدّد الاشتراك من نهايته الحالية (أو من الآن إن كان منتهياً)
create or replace function public._pro_extend(p_uid uuid, p_days int) returns timestamptz
language sql security definer set search_path = public, extensions, pg_temp as $$
  insert into public.pro_subs(user_id, until) values (p_uid, now() + make_interval(days => p_days))
  on conflict (user_id) do update set until = greatest(public.pro_subs.until, now()) + make_interval(days => p_days), updated_at = now()
  returning until
$$;

create or replace function public.pro_info() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := auth.uid(); v_on boolean := public._setting_bool('pro_on', false); v_lvl int := public._viewer_level();
  v_until timestamptz; req jsonb;
begin
  if uid is not null then
    select until into v_until from public.pro_subs where user_id = uid;
    select jsonb_build_object('status', status, 'reason', reason, 'created_at', created_at) into req
      from public.pro_requests where user_id = uid order by created_at desc limit 1;
  end if;
  return jsonb_build_object(
    'on', v_on,
    'price', coalesce(public._setting('pro_price') #>> '{}', ''),
    -- رقم الدفع لا يظهر إلا للمسجّلين
    'howto', case when uid is not null then coalesce(public._setting('pro_howto') #>> '{}', '') else '' end,
    'until', v_until,
    'active', coalesce(v_until > now(), false),
    'staff', public._is_staff(),
    'request', req,
    'items', case when v_on then coalesce((select jsonb_agg(public._mcard(x) order by x.last_chapter_at desc nulls last) from (
        select * from public.mangas where is_pro and status = 'approved' and chapters_count > 0 and age_rating <= v_lvl
         order by last_chapter_at desc nulls last limit 60) x), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create or replace function public.pro_redeem(p_code text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_login(); v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  k public.pro_codes; v_until timestamptz;
begin
  perform public._rate('pro_redeem', 10, 3600);
  select * into k from public.pro_codes where code_hash = encode(extensions.digest(v_code, 'sha256'), 'hex') for update;
  if not found or k.revoked_at is not null then perform public._fail('BAD_CODE', 'الكود غير صحيح.'); end if;
  if k.used_at is not null then perform public._fail('USED_CODE', 'هذا الكود مستخدم من قبل.'); end if;
  update public.pro_codes set used_by = uid, used_at = now() where id = k.id;
  v_until := public._pro_extend(uid, k.days);
  return jsonb_build_object('ok', true, 'until', v_until, 'days', k.days);
end $$;

create or replace function public.pro_request(p_method text, p_ref text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_ref text := btrim(coalesce(p_ref, '')); v_method text := left(btrim(coalesce(p_method, '')), 40); v_id uuid; who text;
begin
  if not public._setting_bool('pro_on', false) then perform public._fail('PRO_OFF', 'الاشتراك غير مفعّل حالياً.'); end if;
  if char_length(v_ref) < 3 or char_length(v_ref) > 120 then perform public._fail('BAD_REF', 'اكتب رقم العملية أو رقم الهاتف الذي حوّلت منه.'); end if;
  if exists (select 1 from public.pro_requests where user_id = uid and status = 'pending') then
    perform public._fail('PENDING', 'طلبك السابق قيد المراجعة.');
  end if;
  perform public._rate('pro_request', 5, 86400);
  insert into public.pro_requests(user_id, method, ref) values (uid, v_method, v_ref) returning id into v_id;
  select display_name into who from public.profiles where id = uid;
  perform public._notify((select id from public.profiles where role = 'owner'), 'system', 'طلب اشتراك Pro', 'من ' || who, '#/admin?tab=pro');
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.pro_admin() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  return jsonb_build_object(
    'on', public._setting_bool('pro_on', false),
    'price', coalesce(public._setting('pro_price') #>> '{}', ''),
    'howto', coalesce(public._setting('pro_howto') #>> '{}', ''),
    'pending', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'method', r.method, 'ref', r.ref, 'at', r.created_at, 'user', public._user_brief(p)) order by r.created_at)
        from public.pro_requests r join public.profiles p on p.id = r.user_id where r.status = 'pending'), '[]'::jsonb),
    'subs', coalesce((select jsonb_agg(jsonb_build_object('until', s.until, 'user', public._user_brief(p)) order by s.until)
        from (select * from public.pro_subs where until > now() order by until limit 200) s join public.profiles p on p.id = s.user_id), '[]'::jsonb),
    'subs_count', (select count(*) from public.pro_subs where until > now()),
    'codes', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'days', k.days, 'note', k.note, 'at', k.created_at) order by k.created_at desc)
        from (select * from public.pro_codes where used_at is null and revoked_at is null order by created_at desc limit 100) k), '[]'::jsonb),
    'mangas', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'is_pro', x.is_pro) order by x.is_pro desc, x.title)
        from (select id, title, is_pro from public.mangas where status = 'approved' and chapters_count > 0 order by is_pro desc, last_chapter_at desc nulls last limit 300) x), '[]'::jsonb));
end $$;

create or replace function public.pro_decide(p_id uuid, p_approve boolean, p_days int default 30, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); r public.pro_requests; v_days int := least(greatest(coalesce(p_days, 30), 1), 3660);
  v_reason text := left(btrim(coalesce(p_reason, '')), 200);
begin
  select * into r from public.pro_requests where id = p_id for update;
  if not found then perform public._fail('NOT_FOUND', 'الطلب غير موجود.'); end if;
  if r.status <> 'pending' then perform public._fail('DECIDED', 'تم البتّ في هذا الطلب سابقاً.'); end if;
  update public.pro_requests set status = case when p_approve then 'approved' else 'rejected' end,
     days = case when p_approve then v_days end, reason = nullif(v_reason, ''), decided_by = uid, decided_at = now() where id = p_id;
  if p_approve then
    perform public._pro_extend(r.user_id, v_days);
    perform public._notify(r.user_id, 'system', 'تفعّل اشتراكك Pro', 'استمتع بالقراءة لمدة ' || v_days || ' يوماً.', '#/pro');
  else
    perform public._notify(r.user_id, 'system', 'لم يُقبل طلب الاشتراك', coalesce(nullif(v_reason, ''), 'تأكد من رقم العملية وأعد الإرسال.'), '#/pro');
  end if;
  perform public._audit(case when p_approve then 'pro.approve' else 'pro.reject' end, 'user', r.user_id::text, null, jsonb_build_object('days', v_days), v_reason);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.pro_codes_create(p_count int default 1, p_days int default 30, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); v_n int := least(greatest(coalesce(p_count, 1), 1), 50);
  v_days int := least(greatest(coalesce(p_days, 30), 1), 3660); v_code text; out text[] := '{}';
begin
  for i in 1..v_n loop
    v_code := upper(encode(extensions.gen_random_bytes(8), 'hex'));
    insert into public.pro_codes(code_hash, days, note, created_by)
    values (encode(extensions.digest(v_code, 'sha256'), 'hex'), v_days, left(btrim(coalesce(p_note, '')), 80), uid);
    out := out || (substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4) || '-' || substr(v_code, 13, 4));
  end loop;
  perform public._audit('pro.codes', 'setting', 'pro', null, jsonb_build_object('count', v_n, 'days', v_days), p_note);
  return jsonb_build_object('codes', to_jsonb(out), 'days', v_days);
end $$;

create or replace function public.pro_code_revoke(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  update public.pro_codes set revoked_at = now() where id = p_id and used_at is null and revoked_at is null;
  return jsonb_build_object('ok', true);
end $$;

-- منح أو إيقاف اشتراك لعضو باسم المستخدم (days = 0 يوقفه)
create or replace function public.pro_grant(p_username text, p_days int) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare p public.profiles; v_until timestamptz; v_days int := least(greatest(coalesce(p_days, 30), 0), 3660);
begin
  perform public._need_role('owner');
  select * into p from public.profiles where username = lower(btrim(replace(coalesce(p_username, ''), '@', '')));
  if not found then perform public._fail('NOT_FOUND', 'لا يوجد عضو بهذا الاسم.'); end if;
  if v_days = 0 then
    delete from public.pro_subs where user_id = p.id;
  else
    v_until := public._pro_extend(p.id, v_days);
    perform public._notify(p.id, 'system', 'تفعّل اشتراكك Pro', 'استمتع بالقراءة لمدة ' || v_days || ' يوماً.', '#/pro');
  end if;
  perform public._audit(case when v_days = 0 then 'pro.revoke' else 'pro.grant' end, 'user', p.id::text, null, jsonb_build_object('days', v_days), null);
  return jsonb_build_object('ok', true, 'until', v_until, 'name', p.display_name);
end $$;

create or replace function public.manga_set_pro(p_manga uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._need_role('owner');
  update public.mangas set is_pro = coalesce(p_on, false) where id = p_manga;
  if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
  perform public._audit(case when p_on then 'manga.pro' else 'manga.unpro' end, 'manga', p_manga::text, null, null, null);
  return jsonb_build_object('ok', true, 'on', coalesce(p_on, false));
end $$;
