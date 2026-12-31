-- محاكاة بيئة Supabase محلياً (للاختبار فقط، لا ترفعه لـ Supabase)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema extensions;
create schema auth;
create schema storage;
grant usage on schema public, extensions, auth, storage to anon, authenticated, service_role;

create table auth.users(
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb default '{}',
  raw_app_meta_data jsonb default '{}',
  encrypted_password text,
  email_confirmed_at timestamptz default now(),
  last_sign_in_at timestamptz,
  email_change text default '',
  phone text,
  updated_at timestamptz default now(),
  created_at timestamptz default now()
);
create table auth.sessions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz default now(),
  refreshed_at timestamp,
  ip inet,
  user_agent text
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid $$;
create function auth.role() returns text language sql stable as
$$ select coalesce(nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', ''), 'anon') $$;
create function auth.jwt() returns jsonb language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;

-- نفس الامتيازات الافتراضية التي يعطيها Supabase لمخطط public
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
-- كما في Supabase الحقيقي: service_role لا يحصل تلقائياً على تنفيذ الدوال الجديدة (99_grants يمنحه صراحةً)، حتى يكشف الاختبار أي نقص
alter default privileges in schema public grant all on functions to anon, authenticated;

create table storage.buckets(
  id text primary key, name text, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects(
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text not null,
  owner uuid,
  owner_id text,
  metadata jsonb default '{}',
  created_at timestamptz default now(),
  unique(bucket_id, name)
);
alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;
create function storage.foldername(name text) returns text[] language sql immutable as
$$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;

-- مساعد الاختبار: ينفّذ دالة RPC بنفس طريقة PostgREST (بأسماء الوسائط)
create schema _t;
grant usage on schema _t to anon, authenticated, service_role;
create function _t.rpc(fn text, args jsonb) returns jsonb language plpgsql as $$
declare
  r record; sql text; parts text[] := '{}'; i int; nm text; ty text; res jsonb; cnt int := 0;
begin
  select p.oid, p.proargnames, p.proargtypes::oid[] as tys, pronargs into r
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = fn;
  if not found then raise exception 'function % not found', fn using errcode = '42883'; end if;
  for i in 1 .. r.pronargs loop
    nm := r.proargnames[i];
    if args ? nm then
      ty := format_type(r.tys[i - 1], null);
      if ty in ('jsonb', 'json') then
        parts := parts || format('%I => %L::%s', nm, args -> nm, ty);
      elsif ty like '%[]' and jsonb_typeof(args -> nm) = 'null' then
        parts := parts || format('%I => null::%s', nm, ty);
      elsif ty like '%[]' then
        parts := parts || format('%I => (select array_agg(x) from jsonb_array_elements_text(%L::jsonb) x)::%s', nm, args -> nm, ty);
      else
        parts := parts || format('%I => %L::%s', nm, args ->> nm, ty);
      end if;
    end if;
  end loop;
  sql := format('select to_jsonb(public.%I(%s))', fn, array_to_string(parts, ', '));
  execute sql into res;
  return res;
end $$;
grant execute on function _t.rpc(text, jsonb) to anon, authenticated, service_role;
