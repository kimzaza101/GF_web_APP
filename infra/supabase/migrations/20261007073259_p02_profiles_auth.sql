-- P02: profile identity is keyed to the Supabase Auth user and created in the
-- same transaction as that user. No client-supplied owner id is accepted.
create schema if not exists app_private;
revoke all on schema app_private from public, anon, authenticated;
grant usage on schema app_private to supabase_auth_admin;
grant usage on schema app_private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  avatar_url text,
  timezone text not null default 'Asia/Bangkok',
  locale text not null default 'th-TH',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_length check (
    display_name is null or char_length(display_name) between 1 and 80
  ),
  constraint profiles_timezone_length check (
    char_length(timezone) between 1 and 64
  ),
  constraint profiles_locale_length check (
    char_length(locale) between 2 and 35
  )
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
grant usage on schema public to authenticated;
grant select on table public.profiles to authenticated;
grant update (display_name, timezone, locale)
  on table public.profiles to authenticated;

create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create function app_private.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  requested_name text;
begin
  requested_name := nullif(btrim(new.raw_user_meta_data ->> 'display_name'), '');

  insert into public.profiles (id, display_name)
  values (
    new.id,
    case
      when requested_name is null then null
      else left(requested_name, 80)
    end
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

revoke all on function app_private.create_profile_for_auth_user() from public;
grant execute on function app_private.create_profile_for_auth_user()
  to supabase_auth_admin;

create trigger on_auth_user_created_create_profile
  after insert on auth.users
  for each row execute function app_private.create_profile_for_auth_user();

create function app_private.touch_profile_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function app_private.touch_profile_updated_at() from public;
grant execute on function app_private.touch_profile_updated_at()
  to authenticated;

create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function app_private.touch_profile_updated_at();
