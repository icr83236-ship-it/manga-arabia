-- =====================================================================
--  الجزء 13 (الإصدار 4.1): فحص الذكاء الاصطناعي للمانجا (ليس للريلز)
--  قبل النشر: يفحص الذكاء الاصطناعي الغلاف وصفحات الفصول (هل هي مانجا فعلاً؟ أم صورة حقيقية/لقطة شاشة/إعلان...).
--    • سليم  → يُنشر تلقائياً (إن فُعّل النشر التلقائي ولم يكن الناشر "أحمر")، وتصل ملاحظاته للمراجعين.
--    • مشتبه → يبقى بانتظار المراجعة مع السبب، ويصل المراجعين تنبيه.
--    • تعذّر الفحص (لا مفتاح/خطأ/حد يومي) → مراجعة بشرية كما كانت تماماً.
--  الفحص نفسه يجري في دالة Edge باسم ai-check؛ هذا الملف هو جانب القاعدة فقط.
--  إضافات فقط: لا يحذف ولا يغيّر أي بيانات موجودة، ويمكن تشغيله مراراً.
-- =====================================================================

insert into public.site_settings(key, value) values ('ai_daily_pages', '1500') on conflict (key) do nothing;

create table if not exists public.ai_checks(
  id uuid primary key default gen_random_uuid(),
  target_type text not null check (target_type in ('manga', 'chapter')),
  target_id uuid not null,
  manga_id uuid not null references public.mangas(id) on delete cascade,
  publisher_id uuid,
  digest text,
  state text not null default 'queued' check (state in ('queued', 'checking', 'passed', 'flagged', 'error', 'skipped')),
  result jsonb not null default '{}'::jsonb,
  summary text,
  pages_total int not null default 0,
  pages_done int not null default 0,
  pages_flagged int not null default 0,
  notes_state text not null default 'none' check (notes_state in ('none', 'open', 'seen', 'taken_down')),
  model text,
  attempts int not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  finished_at timestamptz,
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text
);
create unique index if not exists ai_checks_active on public.ai_checks(target_type, target_id) where state in ('queued', 'checking');
create index if not exists ai_checks_target on public.ai_checks(target_type, target_id, created_at desc);
create index if not exists ai_checks_notes on public.ai_checks(created_at desc) where notes_state = 'open';
create index if not exists ai_checks_manga on public.ai_checks(manga_id);
create index if not exists ai_checks_day on public.ai_checks(finished_at) where state in ('passed', 'flagged');

-- ---------- مساعدات داخلية ----------
create or replace function public._ai_latest(p_type text, p_id uuid) returns public.ai_checks
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select a from public.ai_checks a where a.target_type = p_type and a.target_id = p_id order by a.created_at desc limit 1
$$;

create or replace function public._ai_state(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce((select a.state from public.ai_checks a where a.target_type = p_type and a.target_id = p_id order by a.created_at desc limit 1), 'none')
$$;

create or replace function public._ai_label(p_type text, p_id uuid) returns text
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when p_type = 'manga' then coalesce((select title from public.mangas where id = p_id), '—')
    else coalesce((select m.title || ' — الفصل ' || public._num(c.number) from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = p_id), '—') end
$$;

create or replace function public._ai_on() returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(public._setting('ai_review') #>> '{}', 'on') = 'on'
$$;

-- يضيف عملاً لطابور الفحص. يعيد معرّف الفحص (قد يكون فحصاً سابقاً لنفس المحتوى فلا يُعاد)، أو null إن كان الفحص معطّلاً.
create or replace function public._ai_queue(p_type text, p_id uuid) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_manga uuid; v_pub uuid; v_digest text; v_new uuid; prev public.ai_checks;
begin
  if not public._ai_on() then return null; end if;
  if p_type = 'manga' then
    select m.id, m.publisher_id, m.cover_path into v_manga, v_pub, v_digest from public.mangas m where m.id = p_id;
  else
    select m.id, m.publisher_id, c.pages_digest into v_manga, v_pub, v_digest from public.chapters c join public.mangas m on m.id = c.manga_id where c.id = p_id;
  end if;
  if v_manga is null then return null; end if;
  prev := public._ai_latest(p_type, p_id);
  -- نفس المحتوى فُحص سابقاً بنتيجة نهائية (سليم/مشتبه): لا نعيد الفحص، حتى لا يُعاد "رمي النرد"
  if prev.id is not null and prev.state in ('passed', 'flagged') and prev.digest is not distinct from v_digest and v_digest is not null then
    return prev.id;
  end if;
  -- إلغاء أي فحص عالق لنفس العمل (محتواه تغيّر أو أُعيد إرساله)
  update public.ai_checks set state = 'skipped', summary = 'أُلغي الفحص لأن العمل أُعيد إرساله.', finished_at = now(), claimed_at = null
   where target_type = p_type and target_id = p_id and state in ('queued', 'checking');
  insert into public.ai_checks(target_type, target_id, manga_id, publisher_id, digest) values (p_type, p_id, v_manga, v_pub, v_digest) returning id into v_new;
  return v_new;
end $$;

-- هل سبق أن رفض مراجع بشري هذا العمل أو طلب تعديله؟ عندها لا ينشره الذكاء الاصطناعي من تلقاء نفسه عند إعادة الإرسال: القرار البشري يحتاج نظرة بشرية.
create or replace function public._ai_human_negative(p_type text, p_id uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (select 1 from public.review_log l where l.target_type = p_type and l.target_id = p_id and l.actor_id is not null and l.event in ('rejected', 'changes_requested'))
$$;

-- ينفّذ ما يترتب على نتائج الفحص لمانجا واحدة: قبول المانجا تلقائياً ونشر فصولها السليمة.
-- لا يلمس أي عمل مشتبه به، ولا أي عمل لم يُفحص، ولا ناشراً "أحمر" أو موقوفاً.
create or replace function public._ai_settle(p_manga uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  m public.mangas; mc public.ai_checks; ch record; v_ok boolean; n_open int; n_pass int; v_out jsonb := jsonb_build_object('manga', false, 'chapters', 0); v_cnt int := 0;
begin
  select * into m from public.mangas where id = p_manga for update;
  if not found then return null; end if;
  v_ok := public._setting_bool('ai_autopublish', true)
          and public._trust_eff(m.publisher_id) <> 'red'
          and not exists (select 1 from public.profiles p where p.id = m.publisher_id and p.suspended_until is not null and p.suspended_until > now());
  if not v_ok then return v_out; end if;

  if m.status = 'pending' then
    mc := public._ai_latest('manga', m.id);
    if mc.id is not null and mc.state = 'passed' and not public._ai_human_negative('manga', m.id) and coalesce((public._votes('manga', m.id) ->> 'negatives')::int, 0) = 0 then
      select count(*) filter (where public._ai_state('chapter', c.id) in ('queued', 'checking')),
             count(*) filter (where public._ai_state('chapter', c.id) = 'passed' and not public._ai_human_negative('chapter', c.id))
        into n_open, n_pass
        from public.chapters c where c.manga_id = m.id and c.status = 'pending' and c.pages_count > 0;
      if n_open = 0 and n_pass > 0 then
        update public.mangas set status = 'approved', approved_at = now() where id = m.id;
        insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, final)
        values ('manga', m.id, m.title, m.id, m.publisher_id, null, 'auto_approved', 'فحص الذكاء الاصطناعي: لا مخالفات ظاهرة في الغلاف والفصول.', true);
        perform public._notify(m.publisher_id, 'review_result', 'تم قبول «' || m.title || '»', 'نُشرت تلقائياً بعد فحص الذكاء الاصطناعي.', '#/dash/manga/' || m.id::text);
        m.status := 'approved'; v_out := jsonb_set(v_out, '{manga}', 'true');
      end if;
    end if;
  end if;

  if m.status = 'approved' then
    for ch in select c.* from public.chapters c where c.manga_id = m.id and c.status = 'pending' and c.pages_count > 0 order by c.number loop
      if public._ai_state('chapter', ch.id) = 'passed' and not public._ai_human_negative('chapter', ch.id) and coalesce((public._votes('chapter', ch.id) ->> 'negatives')::int, 0) = 0 then
        perform public._publish_chapter(ch.id);
        insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, final)
        values ('chapter', ch.id, m.title || ' — الفصل ' || public._num(ch.number), m.id, m.publisher_id, null, 'auto_approved', 'فحص الذكاء الاصطناعي: لا مخالفات ظاهرة.', true);
        perform public._notify(m.publisher_id, 'review_result', 'تم قبول «' || m.title || ' — الفصل ' || public._num(ch.number) || '»', 'نُشر تلقائياً بعد فحص الذكاء الاصطناعي.', '#/dash/chapter/' || ch.id::text);
        v_cnt := v_cnt + 1;
      end if;
    end loop;
    v_out := jsonb_set(v_out, '{chapters}', to_jsonb(v_cnt));
  end if;

  if (v_out ->> 'manga')::boolean or v_cnt > 0 then
    perform public._refresh_manga(m.id);
    perform public._recompute_trust(m.publisher_id);
  end if;
  return v_out;
end $$;

-- ---------- دوال الخدمة (تستدعيها دالة Edge بمفتاح الخدمة فقط؛ لا تُمنح لأحد من المتصفح) ----------
create or replace function public._ai_service_only() returns void
language plpgsql stable as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    perform public._fail('FORBIDDEN', 'هذه الدالة داخلية.');
  end if;
end $$;

-- من هو المستدعي؟ (لدالة Edge: تتحقق من الدور قبل اختبار الاتصال)
create or replace function public.ai_caller(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  return (select jsonb_build_object('id', id, 'role', role, 'suspended', suspended_until is not null and suspended_until > now()) from public.profiles where id = p_uid);
end $$;

-- يحجز فحصاً للعمل عليه. يعيد قائمة الصور ونتائج الصفحات المنجزة سابقاً (للاستكمال).
create or replace function public.ai_claim(p_check uuid, p_caller uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.ai_checks; v_role text; v_susp boolean; v_items jsonb; v_bucket text; v_day int; v_limit int := public._setting_int('ai_daily_pages', 1500); v_exists boolean;
begin
  perform public._ai_service_only();
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  select role, suspended_until is not null and suspended_until > now() into v_role, v_susp from public.profiles where id = p_caller;
  if v_role is null or v_susp or not (p_caller = a.publisher_id or v_role in ('owner', 'reviewer')) then
    perform public._fail('FORBIDDEN', 'لا تملك صلاحية تشغيل هذا الفحص.');
  end if;
  if a.state not in ('queued', 'checking') then
    return jsonb_build_object('finished', true, 'state', a.state, 'summary', a.summary, 'staff', v_role in ('owner', 'reviewer'));
  end if;
  if a.state = 'checking' and a.claimed_at is not null and a.claimed_at > now() - interval '3 minutes' then
    return jsonb_build_object('busy', true);
  end if;

  -- العمل ما زال موجوداً وبانتظار المراجعة/منشور؟
  if a.target_type = 'manga' then
    select exists (select 1 from public.mangas where id = a.target_id and status in ('pending', 'approved')) into v_exists;
  else
    select exists (select 1 from public.chapters where id = a.target_id and status in ('pending', 'published')) into v_exists;
  end if;
  if not v_exists then
    update public.ai_checks set state = 'skipped', summary = 'لم يعد العمل بانتظار المراجعة.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'لم يعد العمل بانتظار المراجعة.');
  end if;

  if a.target_type = 'manga' then
    v_bucket := 'covers';
    select coalesce(jsonb_agg(jsonb_build_object('i', 1, 'path', m.cover_path)), '[]') into v_items from public.mangas m where m.id = a.target_id and m.cover_path is not null;
  else
    v_bucket := 'pages';
    select coalesce(jsonb_agg(jsonb_build_object('i', position, 'path', path) order by position), '[]') into v_items from public.chapter_pages where chapter_id = a.target_id;
  end if;
  if jsonb_array_length(v_items) = 0 then
    update public.ai_checks set state = 'skipped', summary = 'لا توجد صور للفحص.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'لا توجد صور للفحص.');
  end if;

  -- حد يومي لحماية الحصة المجانية
  select coalesce(sum(pages_total), 0) into v_day from public.ai_checks where finished_at > now() - interval '24 hours' and state in ('passed', 'flagged');
  if v_day + jsonb_array_length(v_items) > v_limit and a.pages_done = 0 then
    update public.ai_checks set state = 'skipped', summary = 'تجاوز الحد اليومي لفحص الذكاء الاصطناعي؛ تُراجع يدوياً.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'skipped', 'summary', 'تجاوز الحد اليومي لفحص الذكاء الاصطناعي؛ تُراجع يدوياً.');
  end if;
  if a.attempts >= 15 then
    update public.ai_checks set state = 'error', summary = 'تعذّر إكمال الفحص بعد محاولات كثيرة.', finished_at = now(), claimed_at = null where id = a.id;
    return jsonb_build_object('finished', true, 'state', 'error', 'summary', 'تعذّر إكمال الفحص بعد محاولات كثيرة.');
  end if;

  update public.ai_checks set state = 'checking', claimed_at = now(), attempts = attempts + 1, pages_total = jsonb_array_length(v_items) where id = a.id;
  return jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'bucket', v_bucket, 'items', v_items,
    'done', coalesce(a.result -> 'pages', '[]'::jsonb), 'label', public._ai_label(a.target_type, a.target_id), 'staff', v_role in ('owner', 'reviewer'));
end $$;

-- حفظ التقدّم أثناء الفحص (وتجديد الحجز). p_release = أنهيت هذه الجولة وسأستكمل لاحقاً.
create or replace function public.ai_progress(p_check uuid, p_pages jsonb, p_release boolean default false, p_model text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare a public.ai_checks;
begin
  perform public._ai_service_only();
  if jsonb_typeof(p_pages) is distinct from 'array' then perform public._fail('BAD_VALUE', 'نتائج غير صالحة.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  if a.state <> 'checking' then return jsonb_build_object('cancelled', true, 'state', a.state); end if;
  update public.ai_checks set result = jsonb_build_object('pages', p_pages), pages_done = jsonb_array_length(p_pages),
         model = coalesce(p_model, model),
         state = case when p_release then 'queued' else 'checking' end,
         claimed_at = case when p_release then null else now() end
   where id = a.id;
  return jsonb_build_object('ok', true);
end $$;

-- ختم الفحص بنتيجة نهائية، وتنفيذ ما يترتب عليها
create or replace function public.ai_finish(p_check uuid, p_state text, p_result jsonb, p_summary text, p_model text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  a public.ai_checks; v_tstatus text; v_notes boolean; v_ns text := 'none'; u record; v_settle jsonb; v_flagged int; v_total int; v_label text; v_res jsonb := coalesce(p_result, '{}'::jsonb);
begin
  perform public._ai_service_only();
  if p_state not in ('passed', 'flagged', 'error', 'skipped') then perform public._fail('BAD_VALUE', 'حالة غير صالحة.'); end if;
  if jsonb_typeof(v_res) <> 'object' or length(v_res::text) > 300000 then perform public._fail('BAD_VALUE', 'نتيجة غير صالحة.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الفحص غير موجود.'); end if;
  if a.state not in ('queued', 'checking') then return jsonb_build_object('already', true, 'state', a.state); end if;

  v_total := coalesce(nullif(v_res ->> 'total', '')::int, a.pages_total);
  v_flagged := coalesce(nullif(v_res ->> 'flagged', '')::int, 0);
  if a.target_type = 'manga' then select status into v_tstatus from public.mangas where id = a.target_id;
  else select status into v_tstatus from public.chapters where id = a.target_id; end if;
  v_notes := jsonb_typeof(v_res -> 'notes') = 'array' and jsonb_array_length(v_res -> 'notes') > 0;
  if p_state = 'passed' and v_notes then v_ns := 'open';
  elsif p_state = 'flagged' and v_tstatus in ('approved', 'published') then v_ns := 'open'; end if;

  update public.ai_checks set state = p_state, result = v_res, summary = left(coalesce(p_summary, ''), 600), model = coalesce(p_model, model),
         pages_total = v_total, pages_done = v_total, pages_flagged = v_flagged, notes_state = v_ns, finished_at = now(), claimed_at = null
   where id = a.id;

  if p_state = 'flagged' then
    v_label := public._ai_label(a.target_type, a.target_id);
    for u in select id from public.profiles where role in ('owner', 'reviewer') and id is distinct from a.publisher_id and (suspended_until is null or suspended_until <= now()) loop
      perform public._notify(u.id, 'system',
        case when v_tstatus in ('approved', 'published') then 'الذكاء الاصطناعي لاحظ مشكلة في عمل منشور' else 'الذكاء الاصطناعي احتجز عملاً للمراجعة' end,
        v_label || ' — ' || left(coalesce(p_summary, ''), 200),
        case when v_tstatus in ('approved', 'published') then '#/review/notes' else '#/review/' || a.target_type || '/' || a.target_id::text end);
    end loop;
  end if;

  v_settle := public._ai_settle(a.manga_id);
  return jsonb_build_object('state', p_state, 'settled', v_settle);
end $$;

-- آخر اختبار اتصال أجراه المالك (يظهر في لوحته)
create or replace function public.ai_record_test(p_ok boolean, p_model text, p_msg text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  insert into public.site_settings(key, value) values ('ai_last_test', jsonb_build_object('at', now(), 'ok', p_ok, 'model', p_model, 'msg', left(coalesce(p_msg, ''), 300)))
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- ---------- دوال المتصفح ----------
-- فحوص تنتظر من يشغّلها (للناشر: أعماله؛ للطاقم: الكل). يستدعيها المتصفح ليستكمل ما انقطع.
create or replace function public.ai_todo() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_staff boolean := public._is_staff();
begin
  if not public._ai_on() then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'label', public._ai_label(a.target_type, a.target_id)) order by a.created_at)
    from (select * from public.ai_checks x
           where (x.state = 'queued' or (x.state = 'checking' and x.claimed_at < now() - interval '3 minutes'))
             and (v_staff or x.publisher_id = uid) and x.created_at > now() - interval '14 days'
           order by x.created_at limit 8) a), '[]'::jsonb);
end $$;

-- حالة فحوص معيّنة (لشريط التقدّم). الناشر لا يرى أسباب الفحص، فقط هل انتهى.
create or replace function public.ai_status(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_user(); v_staff boolean := public._is_staff();
begin
  if p_ids is null or cardinality(p_ids) = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'type', a.target_type, 'target_id', a.target_id, 'state', a.state,
      'done', a.pages_done, 'total', a.pages_total,
      'busy', a.state in ('queued', 'checking'),
      'outcome', case when a.target_type = 'manga' then (select status from public.mangas where id = a.target_id) else (select status from public.chapters where id = a.target_id) end,
      'summary', case when v_staff then a.summary end))
    from public.ai_checks a where a.id = any(p_ids[1:20]) and (v_staff or a.publisher_id = uid)), '[]'::jsonb);
end $$;

-- ملخص فحص لعمل (للمراجعين فقط)
create or replace function public._ai_brief(p_type text, p_id uuid) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select case when a.id is null then jsonb_build_object('state', 'none')
    else jsonb_build_object('id', a.id, 'state', a.state, 'summary', a.summary, 'pages', a.pages_total, 'flagged', a.pages_flagged,
         'notes', case when jsonb_typeof(a.result -> 'notes') = 'array' then jsonb_array_length(a.result -> 'notes') else 0 end,
         'notes_state', a.notes_state, 'at', a.finished_at) end
  from (select (public._ai_latest(p_type, p_id)).*) a
$$;

-- تفاصيل الفحص الكاملة لصفحة المراجعة: الأسباب، الملاحظات، والصفحات المعلّمة مع مساراتها
create or replace function public._ai_detail(p_type text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare a public.ai_checks;
begin
  a := public._ai_latest(p_type, p_id);
  if a.id is null then return jsonb_build_object('state', 'none'); end if;
  return jsonb_build_object('id', a.id, 'state', a.state, 'summary', a.summary, 'model', a.model, 'at', a.finished_at, 'attempts', a.attempts,
    'total', a.pages_total, 'flagged', a.pages_flagged, 'notes_state', a.notes_state,
    'reasons', coalesce(a.result -> 'reasons', '[]'::jsonb), 'notes', coalesce(a.result -> 'notes', '[]'::jsonb),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('i', (e ->> 'i')::int, 'cat', e ->> 'cat', 'flag', coalesce((e ->> 'flag')::boolean, false), 'note', e ->> 'note',
        'path', case when p_type = 'chapter' then (select path from public.chapter_pages where chapter_id = p_id and position = (e ->> 'i')::int)
                     else (select cover_path from public.mangas where id = p_id) end) order by (e ->> 'i')::int)
        from jsonb_array_elements(coalesce(a.result -> 'pages', '[]'::jsonb)) e
       where coalesce((e ->> 'flag')::boolean, false) or nullif(e ->> 'note', '') is not null), '[]'::jsonb));
end $$;

-- ---------- ملاحظات الذكاء الاصطناعي للمراجعين ----------
create or replace function public.ai_note_list(p_filter text default 'open', p_page int default 1) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_per int := 20; v_off int := (greatest(coalesce(p_page, 1), 1) - 1) * 20; items jsonb; total int; v_open int;
begin
  select count(*) into v_open from public.ai_checks where notes_state = 'open';
  select count(*) into total from public.ai_checks a
   where case p_filter when 'open' then a.notes_state = 'open' when 'done' then a.notes_state in ('seen', 'taken_down') else a.notes_state <> 'none' end;
  select coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'type', z.target_type, 'target_id', z.target_id, 'manga_id', z.manga_id, 'label', public._ai_label(z.target_type, z.target_id),
      'state', z.state, 'summary', z.summary, 'notes', coalesce(z.result -> 'notes', '[]'::jsonb), 'reasons', coalesce(z.result -> 'reasons', '[]'::jsonb),
      'notes_state', z.notes_state, 'at', z.finished_at, 'pages', z.pages_total, 'flagged', z.pages_flagged,
      'target_status', case when z.target_type = 'manga' then (select status from public.mangas where id = z.target_id) else (select status from public.chapters where id = z.target_id) end,
      'cover', (select cover_path from public.mangas where id = z.manga_id),
      'publisher', (select display_name from public.profiles where id = z.publisher_id),
      'reviewed_by', (select display_name from public.profiles where id = z.reviewed_by), 'review_note', z.review_note) order by z.finished_at desc), '[]'::jsonb) into items from (
    select * from public.ai_checks a
     where case p_filter when 'open' then a.notes_state = 'open' when 'done' then a.notes_state in ('seen', 'taken_down') else a.notes_state <> 'none' end
     order by a.finished_at desc limit v_per offset v_off) z;
  return jsonb_build_object('items', items, 'total', total, 'open', v_open);
end $$;

-- p_action: seen (اطلعت) | takedown (سحب العمل من النشر مع سبب)
create or replace function public.ai_note_action(p_check uuid, p_action text, p_reason text default null, p_category text default 'violation') returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  uid uuid := public._need_role('owner', 'reviewer'); a public.ai_checks; m public.mangas; c public.chapters; v_reason text := btrim(coalesce(p_reason, '')); v_cat text := coalesce(nullif(btrim(p_category), ''), 'violation'); v_title text;
begin
  if p_action not in ('seen', 'takedown') then perform public._fail('BAD_ACTION', 'إجراء غير معروف.'); end if;
  select * into a from public.ai_checks where id = p_check for update;
  if not found then perform public._fail('NOT_FOUND', 'الملاحظة غير موجودة.'); end if;
  if a.notes_state <> 'open' then perform public._fail('BAD_STATE', 'سبق التعامل مع هذه الملاحظة.'); end if;
  if p_action = 'seen' then
    update public.ai_checks set notes_state = 'seen', reviewed_by = uid, reviewed_at = now(), review_note = nullif(v_reason, '') where id = a.id;
    return jsonb_build_object('ok', true, 'notes_state', 'seen');
  end if;
  if char_length(v_reason) < 5 then perform public._fail('REASON_REQUIRED', 'اكتب سبب سحب العمل (5 أحرف على الأقل).'); end if;
  if v_cat not in ('quality', 'violation', 'incomplete', 'other') then perform public._fail('BAD_CATEGORY', 'تصنيف السبب غير صالح.'); end if;
  if a.target_type = 'chapter' then
    select * into c from public.chapters where id = a.target_id for update;
    if not found then perform public._fail('NOT_FOUND', 'الفصل غير موجود.'); end if;
    if c.status not in ('published', 'pending') then perform public._fail('BAD_STATE', 'هذا الفصل ليس منشوراً ولا بانتظار المراجعة.'); end if;
    select * into m from public.mangas where id = c.manga_id;
    if m.publisher_id = uid and public._role() <> 'owner' then perform public._fail('SELF_REVIEW', 'لا يمكنك سحب أعمالك بهذه الطريقة.'); end if;
    v_title := m.title || ' — الفصل ' || public._num(c.number);
    update public.chapters set status = 'rejected', reject_reason = v_reason where id = c.id;
    perform public._refresh_manga(m.id);
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, category, final)
    values ('chapter', c.id, v_title, m.id, m.publisher_id, uid, 'rejected', v_reason, v_cat, true);
    perform public._notify(m.publisher_id, 'review_result', 'سُحب «' || v_title || '» من النشر', 'السبب: ' || v_reason, '#/dash/chapter/' || c.id::text);
  else
    select * into m from public.mangas where id = a.target_id for update;
    if not found then perform public._fail('NOT_FOUND', 'المانجا غير موجودة.'); end if;
    if m.status not in ('approved', 'pending') then perform public._fail('BAD_STATE', 'هذه المانجا ليست منشورة ولا بانتظار المراجعة.'); end if;
    if m.publisher_id = uid and public._role() <> 'owner' then perform public._fail('SELF_REVIEW', 'لا يمكنك سحب أعمالك بهذه الطريقة.'); end if;
    v_title := m.title;
    update public.mangas set status = 'archived', archive_kind = 'rejected', archive_reason = v_reason, archived_at = now(), archived_by = uid, featured = false where id = m.id;
    update public.chapters set status = 'rejected', reject_reason = v_reason where manga_id = m.id and status = 'pending';
    insert into public.review_log(target_type, target_id, target_title, manga_id, publisher_id, actor_id, event, reason, category, final)
    values ('manga', m.id, m.title, m.id, m.publisher_id, uid, 'rejected', v_reason, v_cat, true);
    perform public._notify(m.publisher_id, 'review_result', 'سُحبت «' || m.title || '» من النشر', 'السبب: ' || v_reason, '#/dash/manga/' || m.id::text);
  end if;
  update public.ai_checks set notes_state = 'taken_down', reviewed_by = uid, reviewed_at = now(), review_note = v_reason where id = a.id;
  perform public._audit('ai.takedown', a.target_type, a.target_id::text, null, jsonb_build_object('check', a.id), v_reason);
  perform public._recompute_trust(m.publisher_id);
  return jsonb_build_object('ok', true, 'notes_state', 'taken_down');
end $$;

-- إعادة الفحص (للطاقم فقط، حتى لا يعيد الناشر "رمي النرد"): لعمل بانتظار المراجعة أو منشور
create or replace function public.ai_requeue(p_type text, p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner', 'reviewer'); v_ok boolean; v_id uuid; prev public.ai_checks;
begin
  if p_type not in ('manga', 'chapter') then perform public._fail('BAD_TYPE', 'نوع غير صالح.'); end if;
  if not public._ai_on() then perform public._fail('AI_OFF', 'فحص الذكاء الاصطناعي متوقف من الإعدادات.'); end if;
  if p_type = 'manga' then select exists (select 1 from public.mangas where id = p_id and status in ('pending', 'approved')) into v_ok;
  else select exists (select 1 from public.chapters where id = p_id and status in ('pending', 'published')) into v_ok; end if;
  if not v_ok then perform public._fail('BAD_STATE', 'لا يمكن فحص هذا العمل بحالته الحالية.'); end if;
  perform public._rate('ai_requeue', 60, 3600);
  prev := public._ai_latest(p_type, p_id);
  if prev.id is not null and prev.state in ('queued', 'checking') then return jsonb_build_object('check', prev.id, 'reused', true); end if;
  -- إعادة الفحص تتجاوز قاعدة "نفس المحتوى": نمسح بصمة السابق ليُنشأ فحص جديد
  update public.ai_checks set digest = null where id = prev.id;
  v_id := public._ai_queue(p_type, p_id);
  return jsonb_build_object('check', v_id);
end $$;

-- إحصاءات للمالك
create or replace function public._ai_stats() returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select jsonb_build_object(
    'on', public._ai_on(), 'autopublish', public._setting_bool('ai_autopublish', true), 'daily_limit', public._setting_int('ai_daily_pages', 1500),
    'today', jsonb_build_object(
      'passed', (select count(*) from public.ai_checks where state = 'passed' and finished_at > now() - interval '24 hours'),
      'flagged', (select count(*) from public.ai_checks where state = 'flagged' and finished_at > now() - interval '24 hours'),
      'error', (select count(*) from public.ai_checks where state = 'error' and finished_at > now() - interval '24 hours'),
      'skipped', (select count(*) from public.ai_checks where state = 'skipped' and finished_at > now() - interval '24 hours'),
      'pages', (select coalesce(sum(pages_total), 0) from public.ai_checks where state in ('passed', 'flagged') and finished_at > now() - interval '24 hours')),
    'waiting', (select count(*) from public.ai_checks where state in ('queued', 'checking')),
    'open_notes', (select count(*) from public.ai_checks where notes_state = 'open'),
    'last_test', public._setting('ai_last_test'))
$$;

-- ---------- قفل الجداول الجديدة ----------
-- ---------- مفتاح Gemini يحفظه المالك من صفحة الإدارة (بديل أسهل من أسرار Supabase) ----------
-- جدول مغلق تماماً: لا صلاحية لأحد من المتصفح عليه، ولا تقرأه إلا دالة Edge بمفتاح الخدمة. لا يُعاد المفتاح للمتصفح أبداً (آخر 4 رموز فقط).
create table if not exists public.private_secrets(
  key text primary key,
  value text not null check (char_length(value) between 20 and 300),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

-- يستخرج المفتاح من أي نص لصقه المالك (حتى لو لصق أمر curl كاملاً أو وضع مسافات/علامات اقتباس)
create or replace function public._ai_extract_key(p_text text) returns text
language plpgsql immutable set search_path = public, extensions, pg_temp as $$
declare m text[]; t text;
begin
  m := regexp_match(coalesce(p_text, ''), '(AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_.-]{20,})');
  if m is not null then
    -- المفتاح الذي تعرضه Google مقطوعاً بنقاط (...) ليس مفتاحاً كاملاً
    if m[1] ~ '\.\.$' or position(m[1] || chr(8230) in p_text) > 0 then return null; end if;
    return regexp_replace(m[1], '[.]+$', '');
  end if;
  t := regexp_replace(coalesce(p_text, ''), '[\s"''`]', '', 'g');
  if t ~ '^[A-Za-z0-9_.-]{20,200}$' and t !~ '\.\.$' then return t; end if;
  return null;
end $$;

create or replace function public.ai_key_set(p_value text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); k text;
begin
  perform public._rate('ai_key_set', 20, 3600);
  if char_length(coalesce(p_value, '')) > 5000 then perform public._fail('BAD_KEY', 'النص طويل جداً. الصق المفتاح فقط.'); end if;
  k := public._ai_extract_key(p_value);
  if k is null then perform public._fail('BAD_KEY', 'لم أجد مفتاحاً داخل النص. انسخ المفتاح من Google AI Studio بأيقونة النسخ والصقه هنا.'); end if;
  insert into public.private_secrets(key, value, updated_by) values ('gemini_api_key', k, uid)
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by;
  perform public._audit('ai.key_set', 'setting', 'gemini_api_key', null, jsonb_build_object('tail', right(k, 4)), null);
  return jsonb_build_object('ok', true, 'set', true, 'tail', right(k, 4));
end $$;

create or replace function public.ai_key_clear() returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner');
begin
  delete from public.private_secrets where key = 'gemini_api_key';
  perform public._audit('ai.key_clear', 'setting', 'gemini_api_key', null, null, null);
  return jsonb_build_object('ok', true, 'set', false);
end $$;

create or replace function public.ai_key_status() returns jsonb
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
declare uid uuid := public._need_role('owner'); r public.private_secrets;
begin
  select * into r from public.private_secrets where key = 'gemini_api_key';
  if not found then return jsonb_build_object('set', false); end if;
  return jsonb_build_object('set', true, 'tail', right(r.value, 4), 'at', r.updated_at);
end $$;

-- لدالة Edge فقط
create or replace function public.ai_key_get() returns text
language plpgsql stable security definer set search_path = public, extensions, pg_temp as $$
begin
  perform public._ai_service_only();
  return (select value from public.private_secrets where key = 'gemini_api_key');
end $$;

do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
