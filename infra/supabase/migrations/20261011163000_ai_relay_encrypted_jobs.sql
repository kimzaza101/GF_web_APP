-- Rev4 encrypted PC-pull relay. This is separate from the readable P07/G07 queues.
-- Vercel verifies the Supabase user and supplies the derived owner ID to service-only RPCs.
-- Queue rows may contain only metadata and strict HPKE envelopes; no plaintext payload columns exist.

create table public.ai_relay_client_keys (
  owner_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null,
  key_id text not null check (key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  public_key text not null check (public_key ~ '^[A-Za-z0-9_-]{43}$'),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  primary key (owner_id, device_id, key_id),
  constraint ai_relay_client_key_revocation_state check (
    (status = 'active' and revoked_at is null) or
    (status = 'revoked' and revoked_at is not null)
  )
);

create index ai_relay_client_keys_active_idx
  on public.ai_relay_client_keys (owner_id, device_id)
  where status = 'active';

create table public.ai_relay_jobs (
  request_id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null,
  client_key_id text not null,
  pc_key_id text not null check (pc_key_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'succeeded', 'failed', 'cancelled', 'expired', 'purged')),
  expires_at timestamptz not null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  result_expires_at timestamptz,
  attempt_count integer not null default 0 check (attempt_count between 0 and 3),
  lease_token uuid,
  lease_expires_at timestamptz,
  request_envelope jsonb,
  response_envelope jsonb,
  error_code text,
  foreign key (owner_id, device_id, client_key_id)
    references public.ai_relay_client_keys (owner_id, device_id, key_id),
  constraint ai_relay_job_envelope_state check (
    (status = 'queued' and request_envelope is not null and response_envelope is null
      and lease_token is null and lease_expires_at is null and completed_at is null and error_code is null)
    or
    (status = 'processing' and request_envelope is not null and response_envelope is null
      and lease_token is not null and lease_expires_at is not null and completed_at is null and error_code is null)
    or
    (status = 'succeeded' and request_envelope is null and response_envelope is not null
      and lease_token is null and lease_expires_at is null and completed_at is not null and error_code is null)
    or
    (status in ('failed', 'expired') and request_envelope is null and response_envelope is null
      and lease_token is null and lease_expires_at is null and completed_at is not null and error_code is not null)
    or
    (status = 'cancelled' and request_envelope is null and response_envelope is null
      and lease_token is null and lease_expires_at is null and completed_at is not null and error_code is null)
    or
    (status = 'purged' and request_envelope is null and response_envelope is null
      and lease_token is null and lease_expires_at is null and completed_at is not null)
  )
);

create index ai_relay_jobs_poll_idx
  on public.ai_relay_jobs (owner_id, request_id, created_at desc);
create index ai_relay_jobs_claim_idx
  on public.ai_relay_jobs (status, lease_expires_at, created_at)
  where status in ('queued', 'processing');
create index ai_relay_jobs_retention_idx
  on public.ai_relay_jobs (completed_at)
  where completed_at is not null;

alter table public.ai_relay_client_keys enable row level security;
alter table public.ai_relay_jobs enable row level security;
revoke all on table public.ai_relay_client_keys from public, anon, authenticated, service_role;
revoke all on table public.ai_relay_jobs from public, anon, authenticated, service_role;

create or replace function public.ai_relay_is_worker()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select auth.jwt() -> 'app_metadata' ->> 'ai_queue_worker') = 'true',
    false
  );
$$;
revoke all on function public.ai_relay_is_worker() from public, anon;
grant execute on function public.ai_relay_is_worker() to authenticated;

-- Worker RPCs run as the authenticated worker under RLS, not as a privileged
-- SECURITY DEFINER owner. Only the dedicated app_metadata claim can see or
-- update encrypted queue rows; service-role RPCs above remain server-only.
grant select on table public.ai_relay_client_keys to authenticated;
grant select, update on table public.ai_relay_jobs to authenticated;

create policy ai_relay_worker_client_keys_select
  on public.ai_relay_client_keys for select to authenticated
  using (public.ai_relay_is_worker());
create policy ai_relay_worker_jobs_select
  on public.ai_relay_jobs for select to authenticated
  using (public.ai_relay_is_worker());
create policy ai_relay_worker_jobs_update
  on public.ai_relay_jobs for update to authenticated
  using (public.ai_relay_is_worker())
  with check (public.ai_relay_is_worker());

create or replace function public.ai_relay_register_client_key(
  p_owner_id uuid,
  p_device_id uuid,
  p_key_id text,
  p_public_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.ai_relay_jobs%rowtype;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_device_id is null
     or coalesce(p_key_id, '') !~ '^[A-Za-z0-9_-]{1,64}$'
     or coalesce(p_public_key, '') !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception using errcode = '22023', message = 'invalid client relay key';
  end if;

  update public.ai_relay_client_keys
  set status = 'revoked', revoked_at = clock_timestamp()
  where owner_id = p_owner_id and device_id = p_device_id
    and status = 'active' and key_id <> p_key_id;

  for v_job in
    select * from public.ai_relay_jobs
    where owner_id = p_owner_id and device_id = p_device_id
      and status in ('queued', 'processing') and client_key_id <> p_key_id
    for update
  loop
    update public.ai_relay_jobs
    set status = 'failed', request_envelope = null, response_envelope = null,
        lease_token = null, lease_expires_at = null, error_code = 'client_key_revoked',
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    where request_id = v_job.request_id and client_key_id <> p_key_id;
  end loop;

  insert into public.ai_relay_client_keys (owner_id, device_id, key_id, public_key)
  values (p_owner_id, p_device_id, p_key_id, p_public_key)
  on conflict (owner_id, device_id, key_id) do update
    set public_key = excluded.public_key, status = 'active', revoked_at = null;

  return jsonb_build_object('device_id', p_device_id, 'key_id', p_key_id, 'status', 'active');
end;
$$;

create or replace function public.ai_relay_revoke_client_key(
  p_owner_id uuid,
  p_device_id uuid,
  p_key_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revoked integer := 0;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_device_id is null
     or coalesce(p_key_id, '') !~ '^[A-Za-z0-9_-]{1,64}$' then
    raise exception using errcode = '22023', message = 'invalid client relay key';
  end if;
  update public.ai_relay_client_keys
  set status = 'revoked', revoked_at = clock_timestamp()
  where owner_id = p_owner_id and device_id = p_device_id
    and key_id = p_key_id and status = 'active';
  get diagnostics v_revoked = row_count;
  update public.ai_relay_jobs
  set status = 'failed', request_envelope = null, response_envelope = null,
      lease_token = null, lease_expires_at = null, error_code = 'client_key_revoked',
      completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where owner_id = p_owner_id and device_id = p_device_id
    and client_key_id = p_key_id and status in ('queued', 'processing');
  return jsonb_build_object('revoked', v_revoked > 0);
end;
$$;

create or replace function public.ai_relay_enqueue(
  p_owner_id uuid,
  p_request_id uuid,
  p_device_id uuid,
  p_client_key_id text,
  p_pc_key_id text,
  p_expires_at timestamptz,
  p_request_hash text,
  p_envelope jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.ai_relay_jobs%rowtype;
  v_active_count integer;
  v_inserted boolean := false;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_request_id is null or p_device_id is null
     or coalesce(p_client_key_id, '') !~ '^[A-Za-z0-9_-]{1,64}$'
     or coalesce(p_pc_key_id, '') !~ '^[A-Za-z0-9_-]{1,64}$'
     or coalesce(p_request_hash, '') !~ '^[0-9a-f]{64}$'
     or p_expires_at is null or p_expires_at <= clock_timestamp()
     or p_expires_at > clock_timestamp() + interval '10 minutes' then
    raise exception using errcode = '22023', message = 'invalid relay job metadata';
  end if;
  if jsonb_typeof(p_envelope) is distinct from 'object' then
    raise exception using errcode = '22023', message = 'invalid encrypted request envelope';
  end if;
  if (select count(*) from jsonb_object_keys(p_envelope)) <> 5
     or p_envelope ->> 'version' <> '1'
     or p_envelope ->> 'recipient_key_id' is distinct from p_pc_key_id
     or p_envelope -> 'suite' <> '{"kem":"DHKEM(X25519,HKDF-SHA256)","kdf":"HKDF-SHA256","aead":"AES-256-GCM","mode":"base"}'::jsonb
     or coalesce(p_envelope ->> 'enc', '') !~ '^[A-Za-z0-9_-]+$'
     or length(coalesce(p_envelope ->> 'enc', '')) > 256
     or coalesce(p_envelope ->> 'ciphertext', '') !~ '^[A-Za-z0-9_-]+$'
     or length(coalesce(p_envelope ->> 'ciphertext', '')) > 122880
     or octet_length(p_envelope::text) > 131072 then
    raise exception using errcode = '22023', message = 'invalid encrypted request envelope';
  end if;
  if not exists (
    select 1 from public.ai_relay_client_keys k
    where k.owner_id = p_owner_id and k.device_id = p_device_id
      and k.key_id = p_client_key_id and k.status = 'active'
  ) then
    raise exception using errcode = '42501', message = 'active client key required';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text, 0));
  select * into v_existing from public.ai_relay_jobs
  where request_id = p_request_id for update;
  if found then
    if v_existing.owner_id <> p_owner_id or v_existing.device_id <> p_device_id
       or v_existing.client_key_id <> p_client_key_id or v_existing.pc_key_id <> p_pc_key_id
       or v_existing.expires_at <> p_expires_at or v_existing.request_hash <> p_request_hash then
      raise exception using errcode = '23505', message = 'relay idempotency payload mismatch';
    end if;
    return jsonb_build_object(
      'request_id', v_existing.request_id, 'status', v_existing.status,
      'expires_at', v_existing.expires_at, 'duplicate', true
    );
  end if;

  select count(*) into v_active_count
  from public.ai_relay_jobs j
  where j.owner_id = p_owner_id and j.status in ('queued', 'processing')
    and j.created_at > clock_timestamp() - interval '10 minutes';
  if v_active_count >= 10 then
    raise exception using errcode = '54000', message = 'relay job limit exceeded';
  end if;

  insert into public.ai_relay_jobs (
    request_id, owner_id, device_id, client_key_id, pc_key_id, expires_at, request_hash, request_envelope
  ) values (
    p_request_id, p_owner_id, p_device_id, p_client_key_id, p_pc_key_id, p_expires_at, p_request_hash, p_envelope
  ) on conflict (request_id) do nothing;
  v_inserted := found;

  select * into v_existing from public.ai_relay_jobs
  where request_id = p_request_id for update;
  if not found then
    raise exception using errcode = '23505', message = 'relay request id conflict';
  end if;
  if v_existing.owner_id <> p_owner_id or (not v_inserted and (
    v_existing.device_id <> p_device_id or v_existing.client_key_id <> p_client_key_id
    or v_existing.pc_key_id <> p_pc_key_id or v_existing.expires_at <> p_expires_at
    or v_existing.request_hash <> p_request_hash
  )) then
    raise exception using errcode = '23505', message = 'relay idempotency payload mismatch';
  end if;
  return jsonb_build_object(
    'request_id', v_existing.request_id, 'status', v_existing.status,
    'expires_at', v_existing.expires_at, 'duplicate', not v_inserted
  );
end;
$$;

create or replace function public.ai_relay_poll(p_owner_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.ai_relay_jobs%rowtype;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_request_id is null then
    raise exception using errcode = '22023', message = 'invalid relay job identity';
  end if;
  select * into v_job from public.ai_relay_jobs
  where owner_id = p_owner_id and request_id = p_request_id for update;
  if not found then return null; end if;

  if v_job.status in ('queued', 'processing') and v_job.expires_at <= clock_timestamp() then
    update public.ai_relay_jobs
    set status = 'expired', request_envelope = null, response_envelope = null,
        lease_token = null, lease_expires_at = null, error_code = 'request_expired',
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    where request_id = p_request_id returning * into v_job;
  elsif v_job.status = 'succeeded' and v_job.result_expires_at <= clock_timestamp() then
    update public.ai_relay_jobs
    set status = 'purged', response_envelope = null, updated_at = clock_timestamp()
    where request_id = p_request_id returning * into v_job;
  end if;

  return jsonb_build_object(
    'request_id', v_job.request_id, 'status', v_job.status,
    'expires_at', v_job.expires_at, 'completed_at', v_job.completed_at,
    'error_code', v_job.error_code, 'response_envelope', v_job.response_envelope
  );
end;
$$;

create or replace function public.ai_relay_cancel(p_owner_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.ai_relay_jobs%rowtype;
begin
  if coalesce((select auth.jwt() ->> 'role'), '') <> 'service_role' then
    raise exception using errcode = '42501', message = 'service role required';
  end if;
  if p_owner_id is null or p_request_id is null then
    raise exception using errcode = '22023', message = 'invalid relay job identity';
  end if;
  select * into v_job from public.ai_relay_jobs
  where owner_id = p_owner_id and request_id = p_request_id for update;
  if not found then return null; end if;
  if v_job.status in ('queued', 'processing') then
    update public.ai_relay_jobs
    set status = 'cancelled', request_envelope = null, response_envelope = null,
        lease_token = null, lease_expires_at = null, error_code = null,
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    where request_id = p_request_id returning * into v_job;
  end if;
  return jsonb_build_object(
    'request_id', v_job.request_id, 'status', v_job.status,
    'expires_at', v_job.expires_at, 'duplicate', v_job.status <> 'cancelled'
  );
end;
$$;

create or replace function public.ai_relay_claim_job(p_lease_seconds integer default 180)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.ai_relay_jobs%rowtype;
  v_client_key text;
begin
  if not public.ai_relay_is_worker() then
    raise exception using errcode = '42501', message = 'AI relay worker required';
  end if;
  if p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 300 then
    raise exception using errcode = '22023', message = 'invalid relay lease duration';
  end if;

  update public.ai_relay_jobs
  set status = 'expired', request_envelope = null, response_envelope = null,
      lease_token = null, lease_expires_at = null, error_code = 'request_expired',
      completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where status in ('queued', 'processing') and expires_at <= clock_timestamp();
  update public.ai_relay_jobs
  set status = 'failed', request_envelope = null, response_envelope = null,
      lease_token = null, lease_expires_at = null, error_code = 'retry_exhausted',
      completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where status = 'processing' and lease_expires_at <= clock_timestamp() and attempt_count >= 3;

  select * into v_job
  from public.ai_relay_jobs
  where expires_at > clock_timestamp() and attempt_count < 3
    and (status = 'queued' or (status = 'processing' and lease_expires_at <= clock_timestamp()))
  order by created_at
  for update skip locked
  limit 1;
  if not found then return null; end if;

  select k.public_key into v_client_key
  from public.ai_relay_client_keys k
  where k.owner_id = v_job.owner_id and k.device_id = v_job.device_id
    and k.key_id = v_job.client_key_id and k.status = 'active';
  if v_client_key is null then
    update public.ai_relay_jobs
    set status = 'failed', request_envelope = null, response_envelope = null,
        lease_token = null, lease_expires_at = null, error_code = 'client_key_revoked',
        completed_at = clock_timestamp(), updated_at = clock_timestamp()
    where request_id = v_job.request_id;
    return null;
  end if;

  update public.ai_relay_jobs
  set status = 'processing', attempt_count = attempt_count + 1,
      lease_token = gen_random_uuid(),
      lease_expires_at = least(expires_at, clock_timestamp() + make_interval(secs => p_lease_seconds)),
      updated_at = clock_timestamp()
  where request_id = v_job.request_id returning * into v_job;

  return jsonb_build_object(
    'request_id', v_job.request_id, 'owner_id', v_job.owner_id,
    'device_id', v_job.device_id, 'client_key_id', v_job.client_key_id,
    'client_public_key', v_client_key, 'pc_key_id', v_job.pc_key_id,
    'expires_at', v_job.expires_at, 'attempt_count', v_job.attempt_count,
    'lease_token', v_job.lease_token, 'request_envelope', v_job.request_envelope
  );
end;
$$;

create or replace function public.ai_relay_renew_job(
  p_request_id uuid,
  p_lease_token uuid,
  p_lease_seconds integer default 180
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.ai_relay_is_worker() then
    raise exception using errcode = '42501', message = 'AI relay worker required';
  end if;
  if p_request_id is null or p_lease_token is null
     or p_lease_seconds is null or p_lease_seconds < 30 or p_lease_seconds > 300 then
    raise exception using errcode = '22023', message = 'invalid relay lease';
  end if;
  update public.ai_relay_jobs
  set lease_expires_at = least(expires_at, clock_timestamp() + make_interval(secs => p_lease_seconds)),
      updated_at = clock_timestamp()
  where request_id = p_request_id and status = 'processing'
    and lease_token = p_lease_token and lease_expires_at > clock_timestamp()
    and expires_at > clock_timestamp();
  return found;
end;
$$;

create or replace function public.ai_relay_complete_job(
  p_request_id uuid,
  p_lease_token uuid,
  p_status text,
  p_response_envelope jsonb default null,
  p_error_code text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.ai_relay_jobs%rowtype;
  v_error text := nullif(p_error_code, '');
begin
  if not public.ai_relay_is_worker() then
    raise exception using errcode = '42501', message = 'AI relay worker required';
  end if;
  if p_request_id is null or p_lease_token is null
     or p_status is null or p_status not in ('succeeded', 'failed') then
    raise exception using errcode = '22023', message = 'invalid relay completion';
  end if;
  if p_status = 'succeeded' then
    if p_error_code is not null or jsonb_typeof(p_response_envelope) is distinct from 'object' then
      raise exception using errcode = '22023', message = 'invalid encrypted relay result';
    end if;
    if (select count(*) from jsonb_object_keys(p_response_envelope)) <> 5
       or p_response_envelope ->> 'version' <> '1'
       or p_response_envelope -> 'suite' <> '{"kem":"DHKEM(X25519,HKDF-SHA256)","kdf":"HKDF-SHA256","aead":"AES-256-GCM","mode":"base"}'::jsonb
       or coalesce(p_response_envelope ->> 'recipient_key_id', '') = ''
       or coalesce(p_response_envelope ->> 'enc', '') !~ '^[A-Za-z0-9_-]+$'
       or length(coalesce(p_response_envelope ->> 'enc', '')) > 256
       or coalesce(p_response_envelope ->> 'ciphertext', '') !~ '^[A-Za-z0-9_-]+$'
       or length(coalesce(p_response_envelope ->> 'ciphertext', '')) > 122880
       or octet_length(p_response_envelope::text) > 131072 then
      raise exception using errcode = '22023', message = 'invalid encrypted relay result';
    end if;
  elsif p_response_envelope is not null or v_error is null or v_error not in (
    'client_key_revoked', 'hpke_decrypt_failed', 'invalid_operation',
    'request_expired', 'retry_exhausted', 'system_rejected', 'system_timeout',
    'system_unavailable', 'worker_rejected'
  ) then
    raise exception using errcode = '22023', message = 'invalid relay failure receipt';
  end if;

  select * into v_job from public.ai_relay_jobs
  where request_id = p_request_id for update;
  if not found then raise exception using errcode = 'P0002', message = 'relay job not found'; end if;
  if v_job.status in ('succeeded', 'failed', 'cancelled', 'expired', 'purged') then
    if v_job.status = p_status and
       ((p_status = 'succeeded' and v_job.response_envelope = p_response_envelope)
        or (p_status = 'failed' and v_job.error_code = v_error)) then
      return jsonb_build_object(
        'request_id', v_job.request_id, 'status', v_job.status, 'duplicate', true
      );
    end if;
    raise exception using errcode = '23505', message = 'relay job already finalized';
  end if;
  if v_job.status <> 'processing' or v_job.lease_token <> p_lease_token
     or v_job.lease_expires_at <= clock_timestamp() or v_job.expires_at <= clock_timestamp() then
    raise exception using errcode = '42501', message = 'relay lease is not current';
  end if;
  if p_status = 'succeeded' and p_response_envelope ->> 'recipient_key_id' is distinct from v_job.client_key_id then
    raise exception using errcode = '22023', message = 'relay result recipient mismatch';
  end if;

  update public.ai_relay_jobs
  set status = p_status,
      request_envelope = null,
      response_envelope = case when p_status = 'succeeded' then p_response_envelope else null end,
      lease_token = null,
      lease_expires_at = null,
      error_code = case when p_status = 'failed' then v_error else null end,
      completed_at = clock_timestamp(),
      result_expires_at = case when p_status = 'succeeded' then clock_timestamp() + interval '24 hours' else null end,
      updated_at = clock_timestamp()
  where request_id = p_request_id returning * into v_job;
  return jsonb_build_object(
    'request_id', v_job.request_id, 'status', v_job.status,
    'completed_at', v_job.completed_at, 'duplicate', false
  );
end;
$$;

create or replace function public.ai_relay_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired integer := 0;
  v_purged integer := 0;
  v_deleted integer := 0;
begin
  update public.ai_relay_jobs
  set status = 'expired', request_envelope = null, response_envelope = null,
      lease_token = null, lease_expires_at = null, error_code = 'request_expired',
      completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where status in ('queued', 'processing') and expires_at <= clock_timestamp();
  get diagnostics v_expired = row_count;

  update public.ai_relay_jobs
  set status = 'failed', request_envelope = null, response_envelope = null,
      lease_token = null, lease_expires_at = null, error_code = 'retry_exhausted',
      completed_at = clock_timestamp(), updated_at = clock_timestamp()
  where status = 'processing' and lease_expires_at <= clock_timestamp() and attempt_count >= 3;

  update public.ai_relay_jobs
  set status = 'purged', response_envelope = null, updated_at = clock_timestamp()
  where status = 'succeeded' and result_expires_at <= clock_timestamp();
  get diagnostics v_purged = row_count;

  delete from public.ai_relay_jobs
  where completed_at < clock_timestamp() - interval '7 days';
  get diagnostics v_deleted = row_count;
  return jsonb_build_object('expired', v_expired, 'purged', v_purged, 'deleted', v_deleted);
end;
$$;

revoke all on function public.ai_relay_register_client_key(uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.ai_relay_revoke_client_key(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.ai_relay_enqueue(uuid, uuid, uuid, text, text, timestamptz, text, jsonb) from public, anon, authenticated;
revoke all on function public.ai_relay_poll(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_relay_cancel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.ai_relay_claim_job(integer) from public, anon;
revoke all on function public.ai_relay_renew_job(uuid, uuid, integer) from public, anon;
revoke all on function public.ai_relay_complete_job(uuid, uuid, text, jsonb, text) from public, anon;
revoke all on function public.ai_relay_cleanup() from public, anon, authenticated, service_role;
grant execute on function public.ai_relay_register_client_key(uuid, uuid, text, text) to service_role;
grant execute on function public.ai_relay_revoke_client_key(uuid, uuid, text) to service_role;
grant execute on function public.ai_relay_enqueue(uuid, uuid, uuid, text, text, timestamptz, text, jsonb) to service_role;
grant execute on function public.ai_relay_poll(uuid, uuid) to service_role;
grant execute on function public.ai_relay_cancel(uuid, uuid) to service_role;
grant execute on function public.ai_relay_claim_job(integer) to authenticated;
grant execute on function public.ai_relay_renew_job(uuid, uuid, integer) to authenticated;
grant execute on function public.ai_relay_complete_job(uuid, uuid, text, jsonb, text) to authenticated;
grant execute on function public.ai_relay_cleanup() to postgres;

create extension if not exists pg_cron with schema pg_catalog;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'assistant-ai-relay-cleanup') then
    perform cron.unschedule(jobid)
    from cron.job
    where jobname = 'assistant-ai-relay-cleanup';
  end if;
  perform cron.schedule(
    'assistant-ai-relay-cleanup',
    '* * * * *',
    'select public.ai_relay_cleanup();'
  );
end;
$$;
