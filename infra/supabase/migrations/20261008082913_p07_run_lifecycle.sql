-- P07 hosted run lifecycle: owner-readable receipts, idempotent enqueue,
-- renewable worker leases, one NestJS finalization path, and bounded retention.

create table public.assistant_ai_runs (
  run_id uuid primary key,
  request_id uuid not null unique,
  user_id uuid not null references auth.users (id) on delete cascade,
  idempotency_key uuid not null,
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'queued'
    check (status in ('queued', 'succeeded', 'failed')),
  allowed_tools text[] not null default array[]::text[],
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  result jsonb,
  user_message text,
  error_code text,
  queue_message_id bigint unique,
  constraint assistant_ai_runs_idempotency_unique unique (user_id, idempotency_key),
  constraint assistant_ai_runs_terminal_state check (
    (status = 'queued' and completed_at is null and result is null and error_code is null)
    or (status = 'succeeded' and completed_at is not null and error_code is null)
    or (status = 'failed' and completed_at is not null and result is null and error_code is not null)
  ),
  constraint assistant_ai_runs_tools_count check (cardinality(allowed_tools) <= 16)
);

create index assistant_ai_runs_user_created_idx
  on public.assistant_ai_runs (user_id, created_at desc, run_id desc);
create index assistant_ai_runs_expiry_idx
  on public.assistant_ai_runs (expires_at)
  where status = 'queued';

alter table public.assistant_ai_runs enable row level security;
revoke all on table public.assistant_ai_runs from public, anon, authenticated;
grant usage on schema public to authenticated, service_role;
grant select on table public.assistant_ai_runs to authenticated;
grant all on table public.assistant_ai_runs to service_role;
create policy assistant_ai_runs_select_own
  on public.assistant_ai_runs for select to authenticated
  using ((select auth.uid()) = user_id);

create table public.assistant_ai_dead_letters (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.assistant_ai_runs (run_id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  error_code text not null,
  attempt_count integer not null check (attempt_count between 0 and 3),
  created_at timestamptz not null default now(),
  unique (run_id)
);
alter table public.assistant_ai_dead_letters enable row level security;
revoke all on table public.assistant_ai_dead_letters from public, anon, authenticated;
grant all on table public.assistant_ai_dead_letters to service_role;

create or replace function public.ai_run_enqueue(
  p_message jsonb,
  p_user_id uuid,
  p_idempotency_key uuid,
  p_request_hash text,
  p_expires_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run_id uuid;
  v_request_id uuid;
  v_existing public.assistant_ai_runs%rowtype;
  v_message_id bigint;
  v_inserted boolean := false;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_message is null or jsonb_typeof(p_message) <> 'object'
     or p_user_id is null or p_idempotency_key is null or p_expires_at is null
     or coalesce(p_request_hash, '') !~ '^[0-9a-f]{64}$'
     or p_expires_at <= clock_timestamp()
     or p_expires_at > clock_timestamp() + interval '10 minutes'
     or jsonb_typeof(p_message) <> 'object'
     or coalesce(p_message ->> 'version', '') <> '2'
     or coalesce(jsonb_typeof(p_message -> 'gateway_request'), '') <> 'object'
     or coalesce(jsonb_typeof(p_message -> 'allowed_tools'), '') <> 'array'
     or p_message ->> 'user_id' is distinct from p_user_id::text
     or (p_message ->> 'expires_at')::timestamptz is distinct from p_expires_at
     or octet_length(p_message::text) > 32768 then
    raise exception using errcode = '22023', message = 'invalid or oversized AI job';
  end if;

  begin
    v_run_id := (p_message ->> 'run_id')::uuid;
    v_request_id := (p_message ->> 'request_id')::uuid;
  exception when others then
    raise exception using errcode = '22023', message = 'invalid AI run identifiers';
  end;

  if coalesce(jsonb_typeof(p_message -> 'run_token'), '') <> 'string'
     or coalesce(octet_length(p_message ->> 'run_token'), 0) > 4096
     or jsonb_array_length(p_message -> 'allowed_tools') > 16 then
    raise exception using errcode = '22023', message = 'invalid run capability';
  end if;

  insert into public.assistant_ai_runs (
    run_id, request_id, user_id, idempotency_key, request_hash,
    allowed_tools, expires_at
  ) values (
    v_run_id, v_request_id, p_user_id, p_idempotency_key, p_request_hash,
    array(select jsonb_array_elements_text(p_message -> 'allowed_tools')),
    p_expires_at
  ) on conflict (user_id, idempotency_key) do nothing;
  v_inserted := found;

  select * into v_existing
  from public.assistant_ai_runs
  where user_id = p_user_id and idempotency_key = p_idempotency_key
  for update;

  if not v_inserted then
    if v_existing.request_hash <> p_request_hash then
      raise exception using errcode = '23505', message = 'idempotency key payload mismatch';
    end if;
    return jsonb_build_object(
      'run_id', v_existing.run_id,
      'request_id', v_existing.request_id,
      'status', v_existing.status,
      'expires_at', v_existing.expires_at,
      'duplicate', true
    );
  end if;

  select pgmq.send('assistant_ai_requests', p_message) into v_message_id;
  update public.assistant_ai_runs
  set queue_message_id = v_message_id, updated_at = clock_timestamp()
  where run_id = v_run_id;

  return jsonb_build_object(
    'run_id', v_run_id,
    'request_id', v_request_id,
    'status', 'queued',
    'expires_at', p_expires_at,
    'duplicate', false
  );
end;
$$;

create or replace function public.ai_queue_worker_read_job(
  p_visibility_seconds integer default 60
)
returns setof pgmq.message_record
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.ai_queue_is_worker() then
    raise exception using errcode = '42501', message = 'AI queue worker required';
  end if;
  if p_visibility_seconds is null or p_visibility_seconds < 30 or p_visibility_seconds > 180 then
    raise exception using errcode = '22023', message = 'visibility timeout out of range';
  end if;
  return query
    select * from pgmq.read(
      queue_name := 'assistant_ai_requests',
      vt := p_visibility_seconds,
      qty := 1,
      conditional := null
    );
end;
$$;

create or replace function public.ai_queue_worker_renew_job(
  p_message_id bigint,
  p_visibility_seconds integer default 180
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_message jsonb;
  v_run public.assistant_ai_runs%rowtype;
  v_lease_seconds integer;
begin
  if not public.ai_queue_is_worker() then
    raise exception using errcode = '42501', message = 'AI queue worker required';
  end if;
  if p_message_id is null or p_message_id <= 0
     or p_visibility_seconds is null or p_visibility_seconds < 30 or p_visibility_seconds > 180 then
    raise exception using errcode = '22023', message = 'invalid visibility lease';
  end if;

  select message into v_message
  from pgmq.q_assistant_ai_requests
  where msg_id = p_message_id;
  if v_message is null then return false; end if;

  select * into v_run
  from public.assistant_ai_runs
  where run_id = (v_message ->> 'run_id')::uuid
    and queue_message_id = p_message_id
    and status = 'queued';
  if not found or v_run.expires_at <= clock_timestamp() then return false; end if;

  v_lease_seconds := least(
    p_visibility_seconds,
    greatest(1, ceil(extract(epoch from (v_run.expires_at - clock_timestamp())))::integer)
  );
  perform pgmq.set_vt('assistant_ai_requests', p_message_id, v_lease_seconds);
  return true;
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

create or replace function public.ai_run_finalize(
  p_run_id uuid,
  p_request_id uuid,
  p_status text,
  p_result jsonb default null,
  p_error_code text default null,
  p_attempts integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.assistant_ai_runs%rowtype;
  v_status text;
  v_error text;
  v_user_message text;
  v_result jsonb;
  v_attempts integer := greatest(least(coalesce(p_attempts, 1), 3), 0);
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_run_id is null or p_request_id is null
     or p_status is null or p_status not in ('succeeded', 'failed')
     or p_attempts is null or p_attempts < 0 or p_attempts > 3 then
    raise exception using errcode = '22023', message = 'invalid run finalization';
  end if;
  if p_status = 'succeeded'
     and (p_result is null or octet_length(p_result::text) > 32768) then
    raise exception using errcode = '22023', message = 'invalid or oversized run result';
  end if;

  select * into v_run from public.assistant_ai_runs
  where run_id = p_run_id and request_id = p_request_id for update;
  if not found then
    raise exception using errcode = 'P0002', message = 'AI run not found';
  end if;
  if v_run.status <> 'queued' then
    return jsonb_build_object(
      'run_id', v_run.run_id, 'request_id', v_run.request_id,
      'status', v_run.status, 'user_message', v_run.user_message,
      'completed_at', v_run.completed_at, 'duplicate', true
    );
  end if;

  v_status := p_status;
  v_error := nullif(p_error_code, '');
  v_result := p_result;
  if v_run.expires_at <= clock_timestamp() then
    v_status := 'failed';
    v_error := 'request_expired';
    v_result := null;
  elsif v_status = 'failed' and (v_error is null or v_error not in (
    'gateway_busy', 'gateway_unavailable', 'gateway_rejected',
    'gateway_result_too_large', 'gateway_invalid_response',
    'retry_exhausted', 'worker_rejected', 'request_expired'
  )) then
    raise exception using errcode = '22023', message = 'invalid AI run error code';
  end if;

  if v_status = 'succeeded' then
    v_user_message := 'คำขอ AI ทำงานเสร็จแล้ว';
  else
    v_user_message := case v_error
      when 'request_expired' then 'คำขอนี้หมดอายุแล้ว เพราะ AI ไม่พร้อมภายใน 10 นาที กรุณาส่งใหม่'
      when 'retry_exhausted' then 'AI ยังไม่พร้อมหลังลองทำงาน 3 ครั้ง กรุณาส่งคำขอใหม่'
      when 'worker_rejected' then 'ระบบ AI ปฏิเสธคำขอนี้ กรุณาลองใหม่'
      else 'ระบบ AI ทำงานไม่สำเร็จ กรุณาลองใหม่'
    end;
  end if;

  update public.assistant_ai_runs
  set status = v_status,
      result = v_result,
      error_code = case when v_status = 'failed' then v_error else null end,
      user_message = v_user_message,
      completed_at = clock_timestamp(),
      updated_at = clock_timestamp()
  where run_id = p_run_id
  returning * into v_run;

  if v_run.status = 'failed' then
    insert into public.assistant_ai_dead_letters (
      run_id, user_id, error_code, attempt_count
    ) values (v_run.run_id, v_run.user_id, v_run.error_code, v_attempts)
    on conflict (run_id) do nothing;
  end if;

  return jsonb_build_object(
    'run_id', v_run.run_id, 'request_id', v_run.request_id,
    'status', v_run.status, 'user_message', v_run.user_message,
    'completed_at', v_run.completed_at, 'duplicate', false
  );
end;
$$;

create or replace function public.ai_run_cleanup_expired()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.assistant_ai_runs%rowtype;
  v_expired integer := 0;
  v_deleted integer := 0;
begin
  for v_run in
    select * from public.assistant_ai_runs
    where status = 'queued' and expires_at <= clock_timestamp()
    order by expires_at
    for update skip locked
    limit 100
  loop
    update public.assistant_ai_runs
    set status = 'failed', result = null, error_code = 'request_expired',
        user_message = 'คำขอนี้หมดอายุแล้ว เพราะ AI ไม่พร้อมภายใน 10 นาที กรุณาส่งใหม่',
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    where run_id = v_run.run_id;
    if v_run.queue_message_id is not null then
      perform pgmq.delete('assistant_ai_requests', v_run.queue_message_id);
    end if;
    insert into public.assistant_ai_dead_letters (
      run_id, user_id, error_code, attempt_count
    ) values (v_run.run_id, v_run.user_id, 'request_expired', 0)
    on conflict (run_id) do nothing;
    v_expired := v_expired + 1;
  end loop;

  update public.assistant_ai_runs
  set result = null, updated_at = clock_timestamp()
  where result is not null and completed_at < clock_timestamp() - interval '24 hours';
  get diagnostics v_deleted = row_count;

  delete from public.assistant_ai_runs
  where completed_at < clock_timestamp() - interval '7 days';

  return jsonb_build_object('expired_runs', v_expired, 'results_purged', v_deleted);
end;
$$;

drop function if exists public.ai_queue_enqueue_job(jsonb);
drop function if exists public.ai_queue_worker_publish_result(jsonb);
drop function if exists public.ai_queue_read_result(integer);
drop function if exists public.ai_queue_ack_result(bigint);

revoke all on function public.ai_run_enqueue(jsonb, uuid, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.ai_queue_worker_read_job(integer) from public, anon;
revoke all on function public.ai_queue_worker_renew_job(bigint, integer) from public, anon;
revoke all on function public.ai_queue_worker_ack_job(bigint) from public, anon;
revoke all on function public.ai_run_finalize(uuid, uuid, text, jsonb, text, integer)
  from public, anon, authenticated;
revoke all on function public.ai_run_cleanup_expired() from public, anon, authenticated, service_role;
grant execute on function public.ai_run_enqueue(jsonb, uuid, uuid, text, timestamptz)
  to service_role;
grant execute on function public.ai_queue_worker_read_job(integer) to authenticated;
grant execute on function public.ai_queue_worker_renew_job(bigint, integer) to authenticated;
grant execute on function public.ai_queue_worker_ack_job(bigint) to authenticated;
grant execute on function public.ai_run_finalize(uuid, uuid, text, jsonb, text, integer)
  to service_role;
grant execute on function public.ai_run_cleanup_expired() to postgres;

create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'assistant-ai-run-cleanup') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'assistant-ai-run-cleanup';
  end if;
  perform cron.schedule(
    'assistant-ai-run-cleanup',
    '* * * * *',
    'select public.ai_run_cleanup_expired();'
  );
end;
$$;
