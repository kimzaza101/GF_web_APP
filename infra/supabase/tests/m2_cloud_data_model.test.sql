begin;
select plan(13);

select ok(
  (select count(*) = 18 from pg_tables where schemaname = 'public' and tablename in (
    'profiles', 'tasks', 'events', 'notes', 'reminders',
    'rev4_conversations', 'rev4_messages', 'rev4_runs', 'rev4_run_events',
    'rev4_tool_receipts', 'local_files', 'local_file_uploads',
    'local_file_upload_chunks', 'local_document_chunks', 'memory_items',
    'memory_deletion_audit', 'memory_embeddings', 'memory_preferences'
  )),
  'every SQLite v7 table kept in the cloud model exists'
);

select ok(
  not exists (select 1 from pg_tables where schemaname = 'public' and tablename in (
    'local_sessions', 'device_pairings', 'rev4_device_pairings',
    'rev4_local_owner_binding', 'rev4_pairing_rate_limits',
    'rev4_device_sessions', 'rev4_consumed_refresh_tokens'
  )),
  'local pairing/session tables are not recreated'
);

select ok(
  not exists (select 1 from pg_tables where schemaname = 'public' and tablename in (
    'profiles', 'tasks', 'events', 'notes', 'reminders',
    'rev4_conversations', 'rev4_messages', 'rev4_runs', 'rev4_run_events',
    'rev4_tool_receipts', 'local_files', 'local_file_uploads',
    'local_file_upload_chunks', 'local_document_chunks', 'memory_items',
    'memory_deletion_audit', 'memory_embeddings', 'memory_preferences'
  ) and not rowsecurity),
  'RLS is enabled on every business and server table'
);

select ok(
  not exists (select 1 from pg_policies where schemaname = 'public' and tablename in (
    'rev4_conversations', 'rev4_messages', 'rev4_runs', 'rev4_run_events',
    'rev4_tool_receipts', 'local_files', 'local_file_uploads',
    'local_file_upload_chunks', 'local_document_chunks', 'memory_items',
    'memory_deletion_audit', 'memory_embeddings', 'memory_preferences'
  )),
  'server-only tables have no client policies'
);

select ok(
  not exists (
    select 1
    from unnest(array[
      'rev4_conversations', 'rev4_messages', 'rev4_runs', 'rev4_run_events',
      'rev4_tool_receipts', 'local_files', 'local_file_uploads',
      'local_file_upload_chunks', 'local_document_chunks', 'memory_items',
      'memory_deletion_audit', 'memory_embeddings', 'memory_preferences'
    ]) as t(name)
    cross join unnest(array['anon', 'authenticated']) as r(role)
    where has_table_privilege(r.role, 'public.' || t.name, 'select,insert,update,delete')
  ),
  'anon and authenticated hold no privileges on server-only tables'
);

set local role anon;
select throws_ok(
  'select 1 from public.memory_items',
  '42501',
  null,
  'anon cannot select memory_items'
);
select throws_ok(
  'select 1 from public.rev4_runs',
  '42501',
  null,
  'anon cannot select rev4_runs'
);
reset role;

select is(
  (select atttypmod from pg_attribute
   where attrelid = 'public.memory_embeddings'::regclass and attname = 'embedding'),
  768,
  'memory_embeddings.embedding is vector(768)'
);

select ok(
  exists (select 1 from pg_indexes where schemaname = 'public'
    and indexname = 'memory_embeddings_embedding_hnsw_idx'
    and indexdef ilike '%hnsw%vector_cosine_ops%')
  and (select count(*) = 4 from pg_indexes where schemaname = 'public'
    and indexdef ilike '%gin_trgm_ops%'
    and indexname in (
      'notes_title_trgm_idx', 'notes_content_trgm_idx',
      'local_document_chunks_content_trgm_idx', 'memory_items_active_trgm_idx'
    )),
  'pgvector HNSW and pg_trgm GIN indexes replace the SQLite vector/FTS5 search'
);

select ok(
  exists (select 1 from storage.buckets where id = 'local-files' and not public),
  'local-files storage bucket exists and is private'
);

-- Owner isolation on a business table.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'm2-a@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'm2-b@example.test');
insert into public.reminders (user_id, title, remind_at)
values ('00000000-0000-0000-0000-0000000000a1', 'A only', now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}';
select is(
  (select count(*)::integer from public.reminders),
  0,
  'another owner cannot see the reminder'
);
select throws_ok(
  $$insert into public.reminders (user_id, title, remind_at)
    values ('00000000-0000-0000-0000-0000000000a1', 'forged', now())$$,
  '42501',
  null,
  'another owner cannot insert a reminder for someone else'
);
reset role;

select throws_ok(
  $$insert into public.local_files (id, owner_id, file_name, size_bytes, storage_path, created_at)
    values ('00000000-0000-0000-0000-0000000000f1',
            '00000000-0000-0000-0000-0000000000a1', 'x.txt', 1,
            '00000000-0000-0000-0000-0000000000b2/00000000-0000-0000-0000-0000000000f1', now())$$,
  '23514',
  null,
  'local_files.storage_path must live under its owner folder'
);

select * from finish();
rollback;
