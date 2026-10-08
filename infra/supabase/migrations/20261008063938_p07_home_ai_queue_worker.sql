-- P07 host-pull queue route. Queue payloads are bounded and access is exposed
-- only through fixed, claim-checked RPC functions; pgmq itself stays private.
create extension if not exists pgmq;

do $$
begin
  if to_regclass('pgmq.q_assistant_ai_requests') is null then
    perform pgmq.create('assistant_ai_requests');
  end if;
  if to_regclass('pgmq.q_assistant_ai_results') is null then
    perform pgmq.create('assistant_ai_results');
  end if;
end;
$$;

alter table pgmq.q_assistant_ai_requests enable row level security;
alter table pgmq.q_assistant_ai_results enable row level security;
revoke all on schema pgmq from public, anon, authenticated;
revoke all on all tables in schema pgmq from public, anon, authenticated;

drop policy if exists assistant_ai_requests_worker_select on pgmq.q_assistant_ai_requests;
create policy assistant_ai_requests_worker_select
  on pgmq.q_assistant_ai_requests for select to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true');
drop policy if exists assistant_ai_requests_worker_update on pgmq.q_assistant_ai_requests;
create policy assistant_ai_requests_worker_update
  on pgmq.q_assistant_ai_requests for update to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true')
  with check ((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true');
drop policy if exists assistant_ai_requests_worker_delete on pgmq.q_assistant_ai_requests;
create policy assistant_ai_requests_worker_delete
  on pgmq.q_assistant_ai_requests for delete to authenticated
  using ((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true');
drop policy if exists assistant_ai_results_worker_insert on pgmq.q_assistant_ai_results;
create policy assistant_ai_results_worker_insert
  on pgmq.q_assistant_ai_results for insert to authenticated
  with check ((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true');

create or replace function public.ai_queue_is_worker()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true', false);
$$;
revoke all on function public.ai_queue_is_worker() from public, anon;
grant execute on function public.ai_queue_is_worker() to authenticated;

create or replace function public.ai_queue_enqueue_job(p_message jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  queued_message_id bigint;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if jsonb_typeof(p_message) <> 'object'
     or coalesce(p_message ->> 'version', '') <> '1'
     or coalesce(p_message ->> 'request_id', '') !~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or jsonb_typeof(p_message -> 'gateway_request') <> 'object'
     or octet_length(p_message::text) > 32768 then
    raise exception using errcode = '22023', message = 'invalid or oversized AI job';
  end if;
  select pgmq.send('assistant_ai_requests', p_message) into queued_message_id;
  return queued_message_id;
end;
$$;

create or replace function public.ai_queue_worker_read_job(p_visibility_seconds integer default 180)
returns setof pgmq.message_record
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ai_queue_is_worker() then
    raise exception using errcode = '42501', message = 'AI queue worker required';
  end if;
  if p_visibility_seconds < 30 or p_visibility_seconds > 600 then
    raise exception using errcode = '22023', message = 'visibility timeout out of range';
  end if;
  return query
    select *
    from pgmq.read(
      queue_name := 'assistant_ai_requests',
      vt := p_visibility_seconds,
      qty := 1,
      conditional := null
    );
end;
$$;

create or replace function public.ai_queue_worker_publish_result(p_message jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  queued_message_id bigint;
begin
  if not public.ai_queue_is_worker() then
    raise exception using errcode = '42501', message = 'AI queue worker required';
  end if;
  if jsonb_typeof(p_message) <> 'object'
     or coalesce(p_message ->> 'version', '') <> '1'
     or coalesce(p_message ->> 'request_id', '') !~*
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or octet_length(p_message::text) > 65536 then
    raise exception using errcode = '22023', message = 'invalid or oversized AI result';
  end if;
  select pgmq.send('assistant_ai_results', p_message) into queued_message_id;
  return queued_message_id;
end;
$$;

create or replace function public.ai_queue_worker_ack_job(p_message_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ai_queue_is_worker() then
    raise exception using errcode = '42501', message = 'AI queue worker required';
  end if;
  if p_message_id is null or p_message_id <= 0 then
    raise exception using errcode = '22023', message = 'invalid queue message id';
  end if;
  return pgmq.delete('assistant_ai_requests', p_message_id);
end;
$$;

create or replace function public.ai_queue_read_result(p_visibility_seconds integer default 60)
returns setof pgmq.message_record
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_visibility_seconds < 1 or p_visibility_seconds > 600 then
    raise exception using errcode = '22023', message = 'visibility timeout out of range';
  end if;
  return query
    select *
    from pgmq.read(
      queue_name := 'assistant_ai_results',
      vt := p_visibility_seconds,
      qty := 1,
      conditional := null
    );
end;
$$;

create or replace function public.ai_queue_ack_result(p_message_id bigint)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_message_id is null or p_message_id <= 0 then
    raise exception using errcode = '22023', message = 'invalid queue message id';
  end if;
  return pgmq.delete('assistant_ai_results', p_message_id);
end;
$$;

revoke all on function public.ai_queue_enqueue_job(jsonb) from public, anon, authenticated;
revoke all on function public.ai_queue_worker_read_job(integer) from public, anon;
revoke all on function public.ai_queue_worker_publish_result(jsonb) from public, anon;
revoke all on function public.ai_queue_worker_ack_job(bigint) from public, anon;
revoke all on function public.ai_queue_read_result(integer) from public, anon, authenticated;
revoke all on function public.ai_queue_ack_result(bigint) from public, anon, authenticated;
grant execute on function public.ai_queue_enqueue_job(jsonb) to service_role;
grant execute on function public.ai_queue_worker_read_job(integer) to authenticated;
grant execute on function public.ai_queue_worker_publish_result(jsonb) to authenticated;
grant execute on function public.ai_queue_worker_ack_job(bigint) to authenticated;
grant execute on function public.ai_queue_read_result(integer) to service_role;
grant execute on function public.ai_queue_ack_result(bigint) to service_role;
