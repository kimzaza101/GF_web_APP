-- W04 Owner policy: retain content-free deletion tombstones until every older
-- recovery backup has either been deleted or rotated. This supersedes the
-- rotation-only release assertion from the original tombstone migration.
drop function public.ai_recovery_release_conversation_deletion_for_owner(
  uuid,
  uuid,
  boolean
);

create function public.ai_recovery_release_conversation_deletion_for_owner(
  p_owner_id uuid,
  p_conversation_id uuid,
  p_all_older_backups_retired boolean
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
     or p_all_older_backups_retired is distinct from true then
    raise exception using errcode = '22023',
      message = 'all older backups must be deleted or rotated';
  end if;

  delete from public.ai_recovery_conversation_tombstones
  where owner_id = p_owner_id
    and conversation_id = p_conversation_id
    and applied_at is not null;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$$;

revoke all on function public.ai_recovery_release_conversation_deletion_for_owner(uuid, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.ai_recovery_release_conversation_deletion_for_owner(uuid, uuid, boolean)
  to service_role;
