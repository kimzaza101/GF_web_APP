-- Keep the relay worker privilege separate from the retired P07 queue claim.
create or replace function public.ai_relay_is_worker()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'ai_relay_worker') = 'true',
    false
  );
$$;

revoke all on function public.ai_relay_is_worker() from public, anon;
grant execute on function public.ai_relay_is_worker() to authenticated;
