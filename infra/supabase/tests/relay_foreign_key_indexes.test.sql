begin;
select plan(2);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'ai_relay_jobs_client_key_fk_idx'
      and indexdef ilike '%(owner_id, device_id, client_key_id)%'
  ),
  'relay job owner/device/key foreign keys have a covering index'
);

select ok(
  exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and indexname = 'assistant_ai_dead_letters_user_fk_idx'
      and indexdef ilike '%(user_id)%'
  ),
  'dead-letter user foreign key has a covering index'
);

select * from finish();
rollback;
