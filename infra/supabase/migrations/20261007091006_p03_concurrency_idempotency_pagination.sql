-- P03 completion: idempotent creates, stable cursor pagination, and API-side
-- optimistic concurrency support. Internal columns are omitted by the API's
-- public task projection.

alter table public.tasks
  add column idempotency_key text,
  add column idempotency_hash text;

alter table public.tasks
  add constraint tasks_idempotency_key_length check (
    idempotency_key is null or char_length(idempotency_key) between 1 and 255
  ),
  add constraint tasks_idempotency_hash_format check (
    idempotency_hash is null or idempotency_hash ~ '^[0-9a-f]{64}$'
  ),
  add constraint tasks_idempotency_pair check (
    (idempotency_key is null and idempotency_hash is null) or
    (idempotency_key is not null and idempotency_hash is not null)
  );

create unique index tasks_user_idempotency_idx
  on public.tasks (user_id, idempotency_key)
  where idempotency_key is not null;

create index tasks_user_created_id_idx
  on public.tasks (user_id, created_at desc, id desc);
