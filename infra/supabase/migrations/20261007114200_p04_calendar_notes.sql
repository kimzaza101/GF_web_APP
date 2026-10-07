-- P04: user-owned calendar events and searchable plain-text/Markdown notes.

create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  start_at timestamptz not null,
  end_at timestamptz,
  location text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_title_length check (
    char_length(btrim(title)) between 1 and 200
  ),
  constraint events_description_length check (
    description is null or char_length(description) <= 5000
  ),
  constraint events_location_length check (
    location is null or char_length(location) <= 500
  ),
  constraint events_time_range check (
    end_at is null or end_at > start_at
  ),
  constraint events_version_positive check (version > 0)
);

create index events_user_start_idx
  on public.events (user_id, start_at, id);

alter table public.events enable row level security;
revoke all on table public.events from public, anon, authenticated;
grant select, insert, update, delete on table public.events to authenticated;

create policy "events_select_own"
  on public.events for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "events_insert_own"
  on public.events for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "events_update_own"
  on public.events for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "events_delete_own"
  on public.events for delete to authenticated
  using ((select auth.uid()) = user_id);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text,
  content text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notes_title_length check (
    title is null or char_length(btrim(title)) <= 200
  ),
  constraint notes_content_length check (
    char_length(btrim(content)) between 1 and 20000
  ),
  constraint notes_version_positive check (version > 0)
);

create index notes_user_updated_idx
  on public.notes (user_id, updated_at desc, id desc);

alter table public.notes enable row level security;
revoke all on table public.notes from public, anon, authenticated;
grant select, insert, update, delete on table public.notes to authenticated;

create policy "notes_select_own"
  on public.notes for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "notes_insert_own"
  on public.notes for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "notes_update_own"
  on public.notes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "notes_delete_own"
  on public.notes for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function app_private.touch_versioned_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  if new.id is distinct from old.id or new.user_id is distinct from old.user_id then
    raise exception 'Record identity and owner are immutable' using errcode = '42501';
  end if;

  new.created_at := old.created_at;
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

revoke all on function app_private.touch_versioned_record() from public, anon, authenticated;

create trigger events_touch_version
  before insert or update on public.events
  for each row execute function app_private.touch_versioned_record();
create trigger notes_touch_version
  before insert or update on public.notes
  for each row execute function app_private.touch_versioned_record();

-- Security-invoker functions retain the caller's JWT and the tables' RLS policies.
create or replace function public.list_events_overlapping(
  p_start_at timestamptz,
  p_end_at timestamptz,
  p_limit integer,
  p_cursor_start_at timestamptz default null,
  p_cursor_id uuid default null
)
returns setof public.events
language sql
stable
security invoker
set search_path = ''
as $$
  select event.*
  from public.events as event
  where event.start_at < p_end_at
    and (
      (event.end_at is not null and event.end_at > p_start_at)
      or (event.end_at is null and event.start_at >= p_start_at)
    )
    and (
      p_cursor_start_at is null
      or event.start_at > p_cursor_start_at
      or (event.start_at = p_cursor_start_at and event.id > p_cursor_id)
    )
  order by event.start_at asc, event.id asc
  limit greatest(least(p_limit, 100), 1)
$$;

create or replace function public.search_notes(
  p_query text,
  p_limit integer,
  p_cursor_updated_at timestamptz default null,
  p_cursor_id uuid default null
)
returns setof public.notes
language sql
stable
security invoker
set search_path = ''
as $$
  with search_term as (
    select '%' || replace(
      replace(
        replace(coalesce(p_query, ''), chr(92), chr(92) || chr(92)),
        '%', chr(92) || '%'
      ),
      '_', chr(92) || '_'
    ) || '%' as pattern
  )
  select note.*
  from public.notes as note
  cross join search_term
  where (
      coalesce(p_query, '') = ''
      or coalesce(note.title, '') ilike search_term.pattern escape E'\\'
      or note.content ilike search_term.pattern escape E'\\'
    )
    and (
      p_cursor_updated_at is null
      or note.updated_at < p_cursor_updated_at
      or (note.updated_at = p_cursor_updated_at and note.id < p_cursor_id)
    )
  order by note.updated_at desc, note.id desc
  limit greatest(least(p_limit, 100), 1)
$$;

revoke all on function public.list_events_overlapping(timestamptz, timestamptz, integer, timestamptz, uuid) from public, anon;
grant execute on function public.list_events_overlapping(timestamptz, timestamptz, integer, timestamptz, uuid) to authenticated;
revoke all on function public.search_notes(text, integer, timestamptz, uuid) from public, anon;
grant execute on function public.search_notes(text, integer, timestamptz, uuid) to authenticated;
