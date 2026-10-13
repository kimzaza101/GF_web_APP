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
       or length(coalesce(p_response_envelope ->> 'ciphertext', '')) > 1048576
       or octet_length(p_response_envelope::text) > 1114112 then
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
