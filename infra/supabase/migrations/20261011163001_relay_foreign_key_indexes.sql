-- Cover the relay-job foreign keys for parent key revocation/deletion lookups.
-- The owner_id prefix also covers the owner_id -> auth.users foreign key.
create index if not exists ai_relay_jobs_client_key_fk_idx
  on public.ai_relay_jobs (owner_id, device_id, client_key_id);

-- Support owner deletion cascades from auth.users without scanning dead letters.
create index if not exists assistant_ai_dead_letters_user_fk_idx
  on public.assistant_ai_dead_letters (user_id);
