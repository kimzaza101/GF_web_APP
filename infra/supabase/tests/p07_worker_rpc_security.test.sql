begin;
select plan(14);

select ok(
  has_schema_privilege('authenticated', 'ai_worker_private', 'usage'),
  'authenticated worker wrappers can reach their private implementations'
);
select ok(
  not has_schema_privilege('anon', 'ai_worker_private', 'usage'),
  'anonymous clients cannot access the private worker schema'
);

select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_queue_worker_read_job(integer)'::regprocedure),
  'public read-job RPC is SECURITY INVOKER'
);
select ok(
  (select prosecdef from pg_proc where oid = 'ai_worker_private.ai_queue_worker_read_job(integer)'::regprocedure),
  'private read-job implementation retains its guarded elevated queue access'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_queue_worker_renew_job(bigint,integer)'::regprocedure),
  'public renew-job RPC is SECURITY INVOKER'
);
select ok(
  (select prosecdef from pg_proc where oid = 'ai_worker_private.ai_queue_worker_renew_job(bigint,integer)'::regprocedure),
  'private renew-job implementation retains its guarded elevated queue access'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_queue_worker_ack_job(bigint)'::regprocedure),
  'public ack-job RPC is SECURITY INVOKER'
);
select ok(
  (select prosecdef from pg_proc where oid = 'ai_worker_private.ai_queue_worker_ack_job(bigint)'::regprocedure),
  'private ack-job implementation retains its guarded elevated queue access'
);

select ok(has_function_privilege('authenticated', 'public.ai_queue_worker_read_job(integer)', 'execute'), 'authenticated workers can call the read-job wrapper');
select ok(not has_function_privilege('anon', 'public.ai_queue_worker_read_job(integer)', 'execute'), 'anonymous clients cannot call the read-job wrapper');
select ok(has_function_privilege('authenticated', 'ai_worker_private.ai_queue_worker_read_job(integer)', 'execute'), 'read-job wrapper can invoke its private implementation');
select ok(not has_function_privilege('anon', 'ai_worker_private.ai_queue_worker_read_job(integer)', 'execute'), 'anonymous clients cannot invoke the private read-job implementation');

select ok(
  position('ai_queue_is_worker' in pg_get_functiondef('ai_worker_private.ai_queue_worker_read_job(integer)'::regprocedure)) > 0
  and position('ai_queue_is_worker' in pg_get_functiondef('ai_worker_private.ai_queue_worker_renew_job(bigint,integer)'::regprocedure)) > 0
  and position('ai_queue_is_worker' in pg_get_functiondef('ai_worker_private.ai_queue_worker_ack_job(bigint)'::regprocedure)) > 0,
  'all private worker implementations retain the trusted worker-claim check'
);
select ok(
  (select not prosecdef from pg_proc where oid = 'public.ai_queue_is_worker()'::regprocedure),
  'worker-claim helper remains SECURITY INVOKER'
);

select * from finish();
rollback;
