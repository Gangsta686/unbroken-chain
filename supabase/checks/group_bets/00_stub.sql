-- Local stand-in for the parts of the Supabase schema the group bet migration needs.
-- For a throwaway local Postgres only. Never run against the real project.

-- Roles that PostgREST switches to.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

-- Supabase grants everything on new objects in public to the API roles by default;
-- the migration must take it away itself, so the stub does the same.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key,
  email text
);

-- Same contract as Supabase: the user id comes from the JWT claims of the request.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid;
$$;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- The columns of public.profiles that matter here (types as in the real table).
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  balance integer not null default 0,
  xp integer not null default 0,
  level integer not null default 1,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke insert, update on public.profiles from anon, authenticated;

-- Copied from 20261127200000_server_money.sql (+ search_path from 20261127201000).
create or replace function public.level_for_xp(p_xp integer)
returns integer
language plpgsql
immutable
as $$
declare
  total integer := greatest(coalesce(p_xp, 0), 0);
  lvl integer := greatest(1, floor((1 + sqrt(1 + 8 * total / 100.0)) / 2)::integer);
begin
  while 50 * (lvl + 1) * lvl <= total loop lvl := lvl + 1; end loop;
  while lvl > 1 and 50 * lvl * (lvl - 1) > total loop lvl := lvl - 1; end loop;
  return lvl;
end;
$$;
alter function public.level_for_xp(integer) set search_path = '';
revoke all on function public.level_for_xp(integer) from public, anon;

-- Admins (as in the real project: public.admin_users + public.is_admin).
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;

create or replace function public.is_admin(uid uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (select 1 from public.admin_users where user_id = uid);
$$;
revoke execute on function public.is_admin(uuid) from public, anon;
grant execute on function public.is_admin(uuid) to authenticated;
