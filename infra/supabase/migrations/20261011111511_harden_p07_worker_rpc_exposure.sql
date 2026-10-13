-- Keep the legacy P07 worker's privileged PGMQ operations outside the exposed
-- public API schema. Public SECURITY INVOKER wrappers retain the existing RPC
-- names; their private SECURITY DEFINER implementations still require the
-- trusted app_metadata.ai_queue_worker claim.

create schema if not exists ai_worker_private;
comment on schema ai_worker_private is
  'Internal P07 queue worker functions; keep this schema out of Supabase API exposed schemas.';

revoke all on schema ai_worker_private from public, anon;
grant usage on schema ai_worker_private to authenticated;

alter function public.ai_queue_worker_read_job(integer) set schema ai_worker_private;
alter function public.ai_queue_worker_renew_job(bigint, integer) set schema ai_worker_private;
alter function public.ai_queue_worker_ack_job(bigint) set schema ai_worker_private;

revoke all on function ai_worker_private.ai_queue_worker_read_job(integer)
  from public, anon, authenticated;
revoke all on function ai_worker_private.ai_queue_worker_renew_job(bigint, integer)
  from public, anon, authenticated;
revoke all on function ai_worker_private.ai_queue_worker_ack_job(bigint)
  from public, anon, authenticated;
grant execute on function ai_worker_private.ai_queue_worker_read_job(integer) to authenticated;
grant execute on function ai_worker_private.ai_queue_worker_renew_job(bigint, integer) to authenticated;
grant execute on function ai_worker_private.ai_queue_worker_ack_job(bigint) to authenticated;

create function public.ai_queue_worker_read_job(
  p_visibility_seconds integer default 60
)
returns setof pgmq.message_record
language sql
security invoker
set search_path = ''
as $$
  select * from ai_worker_private.ai_queue_worker_read_job(p_visibility_seconds);
$$;

create function public.ai_queue_worker_renew_job(
  p_message_id bigint,
  p_visibility_seconds integer default 180
)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select ai_worker_private.ai_queue_worker_renew_job(p_message_id, p_visibility_seconds);
$$;

create function public.ai_queue_worker_ack_job(p_message_id bigint)
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select ai_worker_private.ai_queue_worker_ack_job(p_message_id);
$$;

revoke all on function public.ai_queue_worker_read_job(integer)
  from public, anon, authenticated;
revoke all on function public.ai_queue_worker_renew_job(bigint, integer)
  from public, anon, authenticated;
revoke all on function public.ai_queue_worker_ack_job(bigint)
  from public, anon, authenticated;
grant execute on function public.ai_queue_worker_read_job(integer) to authenticated;
grant execute on function public.ai_queue_worker_renew_job(bigint, integer) to authenticated;
grant execute on function public.ai_queue_worker_ack_job(bigint) to authenticated;
