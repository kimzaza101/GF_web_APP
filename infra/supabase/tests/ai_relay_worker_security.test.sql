begin;
select plan(24);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_relay_client_keys'::regclass),
  'client relay keys have RLS enabled'
);
select ok(
  (select relrowsecurity from pg_class where oid = 'public.ai_relay_jobs'::regclass),
  'relay jobs have RLS enabled'
);

select ok(not has_table_privilege('anon', 'public.ai_relay_client_keys', 'select'), 'anon cannot read client keys');
select ok(has_table_privilege('authenticated', 'public.ai_relay_client_keys', 'select'), 'authenticated role has the worker key-read grant');
select ok(not has_table_privilege('authenticated', 'public.ai_relay_client_keys', 'insert'), 'authenticated cannot write client keys directly');
select ok(not has_table_privilege('anon', 'public.ai_relay_jobs', 'select'), 'anon cannot read relay jobs');
select ok(has_table_privilege('authenticated', 'public.ai_relay_jobs', 'select'), 'authenticated role has the worker job-read grant');
select ok(has_table_privilege('authenticated', 'public.ai_relay_jobs', 'update'), 'authenticated role has the worker lease-update grant');
select ok(not has_table_privilege('authenticated', 'public.ai_relay_jobs', 'insert'), 'authenticated cannot enqueue jobs directly');
select ok(not has_table_privilege('authenticated', 'public.ai_relay_jobs', 'delete'), 'authenticated cannot delete relay jobs directly');

select ok(has_function_privilege('authenticated', 'public.ai_relay_claim_job(integer)', 'execute'), 'authenticated workers can claim through the guarded RPC');
select ok(not has_function_privilege('anon', 'public.ai_relay_claim_job(integer)', 'execute'), 'anon cannot claim relay jobs');
select ok(has_function_privilege('authenticated', 'public.ai_relay_renew_job(uuid,uuid,integer)', 'execute'), 'authenticated workers can renew through the guarded RPC');
select ok(has_function_privilege('authenticated', 'public.ai_relay_complete_job(uuid,uuid,text,jsonb,text)', 'execute'), 'authenticated workers can complete through the guarded RPC');

select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_relay_claim_job(integer)'::regprocedure),
  'claim RPC is SECURITY INVOKER'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_relay_renew_job(uuid,uuid,integer)'::regprocedure),
  'renew RPC is SECURITY INVOKER'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_relay_complete_job(uuid,uuid,text,jsonb,text)'::regprocedure),
  'completion RPC is SECURITY INVOKER'
);
select ok(
  (select prosecdef from pg_proc where oid = 'public.ai_relay_enqueue(uuid,uuid,uuid,text,text,timestamptz,text,jsonb)'::regprocedure),
  'server enqueue RPC remains SECURITY DEFINER'
);
select ok(has_function_privilege('service_role', 'public.ai_relay_enqueue(uuid,uuid,uuid,text,text,timestamptz,text,jsonb)', 'execute'), 'service role can enqueue through the server RPC');
select ok(not has_function_privilege('authenticated', 'public.ai_relay_enqueue(uuid,uuid,uuid,text,text,timestamptz,text,jsonb)', 'execute'), 'signed-in clients cannot call the server enqueue RPC');

select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_relay_is_worker()'::regprocedure),
  'worker claim helper is SECURITY INVOKER'
);
select ok(has_function_privilege('authenticated', 'public.ai_relay_is_worker()', 'execute'), 'authenticated role can evaluate its own worker claim');
select ok(not has_function_privilege('anon', 'public.ai_relay_is_worker()', 'execute'), 'anon cannot evaluate worker claim helper');
select is(
  (select count(*)::integer from pg_policies where schemaname = 'public' and tablename in ('ai_relay_client_keys', 'ai_relay_jobs')),
  3,
  'only the three worker-gated RLS policies expose queue access'
);

select * from finish();
rollback;
