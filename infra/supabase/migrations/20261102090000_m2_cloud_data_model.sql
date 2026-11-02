-- M2: Postgres equivalent of local SQLCipher schema v7
-- (apps/api/src/local-data/database.ts initSchema).
--
-- Already present and kept as-is: profiles (p02), tasks (p03), events/notes (p04).
-- Dropped on purpose (Supabase Auth JWT replaces them): local_sessions,
-- device_pairings, rev4_device_pairings, rev4_local_owner_binding,
-- rev4_pairing_rate_limits, rev4_device_sessions, rev4_consumed_refresh_tokens.
-- FTS5 tables (notes_fts, local_document_chunks_fts, memory_fts) become pg_trgm
-- GIN indexes on the source columns. Relay/pgmq objects are untouched.
--
-- MEMORY_EMBEDDING_DIMENSIONS = 768 (Gemini embedding output_dimensionality=768;
-- matches SQLite profile eg-ollama-rqd-v1-d768). It is written once, in the
-- memory_embeddings.embedding column type; every other check derives from it.
-- The 512-dim profile (eg-ollama-rqd-v2-d512) cannot be stored and must be
-- re-embedded.
--
-- Server-only tables: RLS on, no policies, no anon/authenticated grants. The
-- API reaches them server-side (postgres / service_role bypass RLS).

create extension if not exists pg_trgm with schema extensions;
create extension if not exists vector with schema extensions;

-- Business: notes search (replaces notes_fts). search_notes() uses ILIKE,
-- which these trigram indexes serve.
create index notes_title_trgm_idx
  on public.notes using gin (title extensions.gin_trgm_ops);
create index notes_content_trgm_idx
  on public.notes using gin (content extensions.gin_trgm_ops);

-- Business: reminders.
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  remind_at timestamptz not null,
  status text not null default 'pending',
  target_type text,
  target_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reminders_status_check check (
    status in ('pending', 'fired', 'cancelled')
  )
);

create index reminders_user_due_idx
  on public.reminders (user_id, status, remind_at asc);

alter table public.reminders enable row level security;
revoke all on table public.reminders from public, anon, authenticated;
grant select, insert, update, delete on table public.reminders to authenticated;

create policy "reminders_select_own"
  on public.reminders for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "reminders_insert_own"
  on public.reminders for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "reminders_update_own"
  on public.reminders for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "reminders_delete_own"
  on public.reminders for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Server-only: assistant runtime.
create table public.rev4_conversations (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted_at timestamptz
);

create index rev4_conversations_owner_updated_idx
  on public.rev4_conversations (owner_id, updated_at desc, id);

create table public.rev4_messages (
  id uuid primary key,
  conversation_id uuid not null references public.rev4_conversations (id),
  owner_id uuid not null references auth.users (id) on delete cascade,
  run_id uuid not null,
  role text not null,
  content text not null,
  created_at timestamptz not null,
  constraint rev4_messages_role_check check (role in ('user', 'assistant')),
  constraint rev4_messages_run_role_key unique (run_id, role)
);

create index rev4_messages_conversation_created_idx
  on public.rev4_messages (owner_id, conversation_id, created_at, id);
create index rev4_messages_conversation_fk_idx
  on public.rev4_messages (conversation_id);

create table public.rev4_runs (
  id uuid primary key,
  request_id uuid not null unique,
  conversation_id uuid not null references public.rev4_conversations (id),
  owner_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
  user_message_id uuid not null unique,
  idempotency_key text not null,
  input_hash text not null,
  state text not null,
  epoch integer not null default 1,
  deadline_at timestamptz not null,
  error_code text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  terminal_at timestamptz,
  constraint rev4_runs_state_check check (
    state in ('accepted', 'running', 'completed', 'failed', 'cancelled')
  ),
  constraint rev4_runs_owner_conversation_idempotency_key
    unique (owner_id, conversation_id, idempotency_key)
);

create unique index rev4_runs_one_active_per_conversation_idx
  on public.rev4_runs (owner_id, conversation_id)
  where state in ('accepted', 'running');
create index rev4_runs_owner_state_idx
  on public.rev4_runs (owner_id, state, updated_at desc);
create index rev4_runs_conversation_fk_idx
  on public.rev4_runs (conversation_id);

-- event_json / receipt_json stay text (not jsonb): byte-exact payloads are
-- size-bounded and receipts are signed, so key order must not change.
create table public.rev4_run_events (
  run_id uuid not null references public.rev4_runs (id) on delete cascade,
  seq integer not null,
  event_json text not null,
  event_bytes integer not null,
  created_at timestamptz not null,
  primary key (run_id, seq)
);

create index rev4_run_events_created_run_idx
  on public.rev4_run_events (created_at, run_id);

-- run_id has no FK in SQLite either: receipts also come from /ai-runs grants.
create table public.rev4_tool_receipts (
  jti text primary key,
  run_id text,
  request_hash text not null,
  receipt_json text not null,
  created_at timestamptz not null
);

create index rev4_tool_receipts_run_id_idx
  on public.rev4_tool_receipts (run_id);
create index rev4_tool_receipts_created_run_idx
  on public.rev4_tool_receipts (created_at, run_id);

-- Server-only: files. Bytes live in Storage bucket "local-files" at
-- <owner_id>/<id>; the row keeps only the path.
create table public.local_files (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  file_name text not null,
  size_bytes integer not null,
  storage_path text not null unique,
  created_at timestamptz not null,
  index_status text not null default 'not_indexed',
  constraint local_files_file_name_length check (
    char_length(file_name) between 1 and 128
  ),
  constraint local_files_size_bytes_range check (
    size_bytes between 0 and 4194304
  ),
  constraint local_files_storage_path_owner check (
    storage_path = owner_id::text || '/' || id::text
  ),
  constraint local_files_index_status_check check (index_status in (
    'not_indexed', 'pending', 'indexed', 'unsupported_type', 'invalid_text',
    'empty', 'too_large', 'owner_quota_reached', 'extractor_unavailable', 'failed'
  ))
);

create index local_files_owner_created_idx
  on public.local_files (owner_id, created_at desc, id desc);

create table public.local_file_uploads (
  upload_id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  file_name text not null,
  total_bytes integer not null,
  chunk_count integer not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null,
  result_file_id uuid references public.local_files (id) on delete set null,
  constraint local_file_uploads_file_name_length check (
    char_length(file_name) between 1 and 128
  ),
  constraint local_file_uploads_total_bytes_range check (
    total_bytes between 0 and 4194304
  ),
  constraint local_file_uploads_chunk_count_range check (
    chunk_count between 0 and 128
  ),
  constraint local_file_uploads_status_check check (
    status in ('uploading', 'completed')
  )
);

create index local_file_uploads_owner_expiry_idx
  on public.local_file_uploads (owner_id, status, expires_at);
create index local_file_uploads_result_file_fk_idx
  on public.local_file_uploads (result_file_id);

-- Upload staging chunks stay in-table (bytea): short-lived, <= 32 KiB each.
create table public.local_file_upload_chunks (
  upload_id uuid not null
    references public.local_file_uploads (upload_id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  chunk_index integer not null,
  content bytea not null,
  sha256 text not null,
  primary key (upload_id, chunk_index),
  constraint local_file_upload_chunks_index_range check (
    chunk_index between 0 and 127
  ),
  constraint local_file_upload_chunks_content_size check (
    octet_length(content) between 1 and 32768
  ),
  constraint local_file_upload_chunks_sha256_length check (
    char_length(sha256) = 64
  )
);

create index local_file_upload_chunks_owner_idx
  on public.local_file_upload_chunks (owner_id, upload_id, chunk_index);

create table public.local_document_chunks (
  id uuid primary key,
  file_id uuid not null references public.local_files (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete cascade,
  chunk_index integer not null,
  start_offset integer not null,
  end_offset integer not null,
  content text not null,
  constraint local_document_chunks_file_chunk_key unique (file_id, chunk_index),
  constraint local_document_chunks_index_range check (
    chunk_index between 0 and 5000
  ),
  constraint local_document_chunks_start_offset check (start_offset >= 0),
  constraint local_document_chunks_end_offset check (end_offset > start_offset),
  constraint local_document_chunks_content_length check (
    char_length(content) between 1 and 1800
  )
);

create index local_document_chunks_owner_file_idx
  on public.local_document_chunks (owner_id, file_id, chunk_index);
-- Replaces local_document_chunks_fts.
create index local_document_chunks_content_trgm_idx
  on public.local_document_chunks using gin (content extensions.gin_trgm_ops);

-- Server-only: personal memory.
create table public.memory_items (
  id uuid primary key,
  fact_group_id uuid not null,
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  key text,
  value text not null,
  status text not null,
  confidence double precision not null,
  source_conversation_id uuid,
  source_message_id uuid,
  source_run_id uuid,
  source_created_at timestamptz,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  valid_from timestamptz not null,
  valid_until timestamptz,
  expires_at timestamptz,
  supersedes_id uuid references public.memory_items (id) on delete set null,
  version integer not null default 1,
  constraint memory_items_kind_check check (kind in (
    'preference', 'profile_fact', 'project', 'habit',
    'schedule_pattern', 'important_fact', 'open_loop', 'temporary_state'
  )),
  constraint memory_items_key_length check (
    key is null or char_length(key) <= 128
  ),
  constraint memory_items_value_length check (
    char_length(value) between 1 and 2048
  ),
  constraint memory_items_status_check check (status in (
    'pending', 'active', 'superseded', 'expired', 'deleted'
  )),
  constraint memory_items_confidence_range check (
    confidence >= 0 and confidence <= 1
  ),
  constraint memory_items_version_positive check (version > 0),
  constraint memory_items_validity_range check (
    valid_until is null or valid_until > valid_from
  ),
  constraint memory_items_source_all_or_none check (
    (source_conversation_id is null and source_message_id is null and
     source_run_id is null and source_created_at is null) or
    (source_conversation_id is not null and source_message_id is not null and
     source_run_id is not null and source_created_at is not null)
  )
);

create index memory_items_owner_status_validity_idx
  on public.memory_items (owner_id, status, valid_from, valid_until, expires_at);
create index memory_items_owner_kind_key_idx
  on public.memory_items (owner_id, kind, key, status);
create index memory_items_source_conversation_idx
  on public.memory_items (owner_id, source_conversation_id);
create index memory_items_supersedes_fk_idx
  on public.memory_items (supersedes_id);
-- Replaces memory_fts, which indexed active rows only.
create index memory_items_active_trgm_idx
  on public.memory_items
  using gin (key extensions.gin_trgm_ops, value extensions.gin_trgm_ops)
  where status = 'active';

create table public.memory_deletion_audit (
  operation_id text primary key,
  occurred_at timestamptz not null
);

create table public.memory_embeddings (
  item_id uuid primary key references public.memory_items (id) on delete cascade,
  embedding_model_key text not null,
  dimensions integer not null,
  embedding extensions.vector(768) not null,
  updated_at timestamptz not null,
  constraint memory_embeddings_model_key_length check (
    char_length(embedding_model_key) between 1 and 128
  ),
  constraint memory_embeddings_dimensions_match check (
    dimensions = extensions.vector_dims(embedding)
  )
);

create index memory_embeddings_model_dimensions_idx
  on public.memory_embeddings (embedding_model_key, dimensions);
-- Repository ranks by cosine similarity.
create index memory_embeddings_embedding_hnsw_idx
  on public.memory_embeddings
  using hnsw (embedding extensions.vector_cosine_ops);

create table public.memory_preferences (
  owner_id uuid primary key references auth.users (id) on delete cascade,
  search_enabled boolean not null default false,
  automatic_capture_enabled boolean not null default false,
  updated_at timestamptz not null
);

-- Lock server-only tables: RLS on with no policies, no client grants.
do $$
declare
  t text;
begin
  foreach t in array array[
    'rev4_conversations', 'rev4_messages', 'rev4_runs', 'rev4_run_events',
    'rev4_tool_receipts', 'local_files', 'local_file_uploads',
    'local_file_upload_chunks', 'local_document_chunks', 'memory_items',
    'memory_deletion_audit', 'memory_embeddings', 'memory_preferences'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

-- Storage: private bucket for local_files bytes, path <owner_id>/<file_id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('local-files', 'local-files', false, 4194304)
on conflict (id) do nothing;

create policy "local_files_objects_select_own"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'local-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "local_files_objects_insert_own"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'local-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "local_files_objects_update_own"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'local-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'local-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "local_files_objects_delete_own"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'local-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
