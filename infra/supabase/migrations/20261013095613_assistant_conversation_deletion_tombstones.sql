-- Content-free deletion tombstones prevent pre-deletion recovery archives from
-- resurrecting conversations. Applied tombstones remain until the Owner rotates
-- every older backup and explicitly releases the tombstone.
create table public.ai_recovery_conversation_tombstones (
  tombstone_id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  conversation_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  applied_at timestamptz,
  unique (owner_id, conversation_id)
);

create index ai_recovery_conversation_tombstones_owner_created_idx
  on public.ai_recovery_conversation_tombstones (owner_id, created_at, conversation_id);

alter table public.ai_recovery_conversation_tombstones enable row level security;
revoke all on table public.ai_recovery_conversation_tombstones
  from public, anon, authenticated;
grant all on table public.ai_recovery_conversation_tombstones to service_role;
create policy ai_recovery_conversation_tombstones_no_direct_client_access
  on public.ai_recovery_conversation_tombstones
  for all to anon, authenticated
  using (false)
  with check (false);

create or replace function public.ai_recovery_record_conversation_deletion(
  p_owner_id uuid,
  p_conversation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_conversation_id is null then
    raise exception using errcode = '22023', message = 'invalid conversation tombstone';
  end if;

  insert into public.ai_recovery_conversation_tombstones (owner_id, conversation_id)
  values (p_owner_id, p_conversation_id)
  on conflict (owner_id, conversation_id) do nothing;
  return true;
end;
$$;

create or replace function public.ai_recovery_list_conversation_deletions(
  p_owner_id uuid,
  p_after_created_at timestamptz,
  p_after_conversation_id uuid,
  p_limit integer
)
returns table (
  owner_id uuid,
  tombstone_id uuid,
  conversation_id uuid,
  created_at timestamptz,
  applied_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null then
    raise exception using errcode = '22023', message = 'invalid tombstone owner';
  end if;
  if (p_after_created_at is null) <> (p_after_conversation_id is null)
     or p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception using errcode = '22023', message = 'invalid tombstone cursor';
  end if;

  return query
  select t.owner_id, t.tombstone_id, t.conversation_id, t.created_at, t.applied_at
  from public.ai_recovery_conversation_tombstones as t
  where t.owner_id = p_owner_id
    and (p_after_created_at is null
      or (t.created_at, t.conversation_id) > (p_after_created_at, p_after_conversation_id))
  order by t.created_at, t.conversation_id
  limit p_limit;
end;
$$;

create or replace function public.ai_recovery_mark_conversation_deletion_applied(
  p_owner_id uuid,
  p_conversation_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_conversation_id is null then
    raise exception using errcode = '22023', message = 'invalid conversation tombstone';
  end if;

  update public.ai_recovery_conversation_tombstones
  set applied_at = coalesce(applied_at, clock_timestamp())
  where owner_id = p_owner_id and conversation_id = p_conversation_id;
  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

create or replace function public.ai_recovery_mark_conversation_deletions_applied(
  p_owner_id uuid,
  p_conversation_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer := 0;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_conversation_ids is null
     or cardinality(p_conversation_ids) < 1
     or cardinality(p_conversation_ids) > 500
     or exists (
       select 1 from unnest(p_conversation_ids) as batch(conversation_id)
       where batch.conversation_id is null
     ) then
    raise exception using errcode = '22023', message = 'invalid conversation tombstone batch';
  end if;

  update public.ai_recovery_conversation_tombstones
  set applied_at = coalesce(applied_at, clock_timestamp())
  where owner_id = p_owner_id and conversation_id = any(p_conversation_ids);
  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

create or replace function public.ai_recovery_release_conversation_deletion_for_owner(
  p_owner_id uuid,
  p_conversation_id uuid,
  p_all_older_backups_rotated boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer := 0;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_conversation_id is null
     or p_all_older_backups_rotated is distinct from true then
    raise exception using errcode = '22023', message = 'all older backups must be rotated';
  end if;

  delete from public.ai_recovery_conversation_tombstones
  where owner_id = p_owner_id
    and conversation_id = p_conversation_id
    and applied_at is not null;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.ai_recovery_record_conversation_deletion(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_recovery_record_conversation_deletion(uuid, uuid)
  to service_role;
revoke all on function public.ai_recovery_list_conversation_deletions(uuid, timestamptz, uuid, integer)
  from public, anon, authenticated;
grant execute on function public.ai_recovery_list_conversation_deletions(uuid, timestamptz, uuid, integer)
  to service_role;
revoke all on function public.ai_recovery_mark_conversation_deletion_applied(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.ai_recovery_mark_conversation_deletion_applied(uuid, uuid)
  to service_role;
revoke all on function public.ai_recovery_mark_conversation_deletions_applied(uuid, uuid[])
  from public, anon, authenticated;
grant execute on function public.ai_recovery_mark_conversation_deletions_applied(uuid, uuid[])
  to service_role;
revoke all on function public.ai_recovery_release_conversation_deletion_for_owner(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.ai_recovery_release_conversation_deletion_for_owner(uuid, uuid, boolean)
  to service_role;
