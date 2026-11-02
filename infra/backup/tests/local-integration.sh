#!/usr/bin/env bash
# Reads shared local Supabase; ALL mutation tests use a temporary DB in its cluster.
# Drive operations use an rclone local backend, not Google OAuth.
set -Eeuo pipefail
repo=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
backup_dir=$repo/infra/backup
: "${DATABASE_URL:?Supply the local Supabase DATABASE_URL}"
: "${SUPABASE_SECRET_KEY:?Supply the LOCAL Storage service key without logging it}"
source_url=$DATABASE_URL
export SUPABASE_URL=${SUPABASE_URL:-http://127.0.0.1:25431}
export ALLOW_INSECURE_LOCAL=true ALLOW_LOCAL_RCLONE_TEST=true RCLONE_CONFIG=/dev/null RCLONE_CONFIG_M8LOCAL_TYPE=local
export RCLONE_REMOTE=m8local: BACKUP_ROOT=secretary DB_QUOTA_BYTES=1
scratch=$(mktemp -d /tmp/secretary-m8-integration.XXXXXXXX)
export BACKUP_STATE_DIR=$scratch/state
mkdir -p "$BACKUP_STATE_DIR"
cd "$scratch"
age-keygen -o "$scratch/identity" 2> "$scratch/keygen.log"
export AGE_RECIPIENT AGE_IDENTITY_FILE=$scratch/identity
AGE_RECIPIENT=$(age-keygen -y "$scratch/identity")
fixture=secretary_m8_$(date +%s)_$RANDOM
cleanup() {
  local rc=$?
  trap - EXIT
  if [[ ${created:-false} == true ]]; then
    PGDATABASE=postgres psql -Xq -v ON_ERROR_STOP=1 -c "drop database if exists $fixture with (force)" >/dev/null || rc=1
  fi
  rm -rf -- "${scratch:?}"
  exit "$rc"
}
# shellcheck source-path=SCRIPTDIR/..
# shellcheck source=common.sh
source "$backup_dir/common.sh"
init_db
trap cleanup EXIT
export DATABASE_URL=$source_url
bash "$backup_dir/archive.sh" --dry-run
bash "$backup_dir/backup.sh"
file=$(find "$scratch/secretary/backups" -name '*.tar.age' -print -quit)
age -d -i "$scratch/identity" -o "$scratch/backup.tar" "$file"
mkdir "$scratch/payload"
tar -xf "$scratch/backup.tar" -C "$scratch/payload"
(cd "$scratch/payload"; sha256sum --check SHA256SUMS)
pg_restore --list "$scratch/payload/database.dump" >/dev/null
echo 'PASS real Supabase local dump/Storage inventory, age decrypt, file hashes and pg_restore list'
psql -Xq -v ON_ERROR_STOP=1 -c "create database $fixture"
created=true
export PGDATABASE=$fixture
# Same schemas, roles and extensions as the live local project; no source mutation.
# Supabase-managed realtime/cron internals cannot be recreated by postgres in an
# arbitrary database. Restore the four data schemas, with their required extensions.
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create schema if not exists extensions;
create schema if not exists auth;
create schema if not exists storage;
create schema if not exists app_private;
create schema if not exists ai_worker_private;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
create extension if not exists pg_trgm with schema extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pgmq;
SQL
pg_restore --no-owner --no-privileges --exit-on-error --schema=public \
  --schema=app_private --schema=ai_worker_private --schema=auth --schema=storage \
  --dbname="$fixture" "$scratch/payload/database.dump"
echo 'PASS custom dump restored for public/app_private/auth/storage in a temporary DB'
export DATABASE_URL=${source_url%/postgres*}/$fixture
# Fixtures use actual M2 table definitions. Disable business mutation triggers only
# while inserting historical rows, exactly as archive restore must preserve them.
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
begin;
set local session_replication_role=replica;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001');
insert into public.rev4_conversations(id,owner_id,title,created_at,updated_at) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','old with run',now()-interval '200 days',now()-interval '200 days'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','old whole',now()-interval '200 days',now()-interval '200 days'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','recent message',now()-interval '200 days',now()-interval '200 days');
insert into public.rev4_runs(id,request_id,conversation_id,owner_id,device_id,user_message_id,idempotency_key,input_hash,state,deadline_at,created_at,updated_at,terminal_at) values
 ('30000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','test','40000000-0000-4000-8000-000000000001','test-terminal','hash','completed',now()-interval '200 days',now()-interval '200 days',now()-interval '200 days',now()-interval '200 days'),
 ('30000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000012','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','test','40000000-0000-4000-8000-000000000002','test-active','hash','running',now()+interval '1 day',now()-interval '200 days',now()-interval '200 days',null);
insert into public.rev4_messages(id,conversation_id,owner_id,run_id,role,content,created_at) values
 ('40000000-0000-4000-8000-000000000011','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000011','user','keep with run',now()-interval '200 days'),
 ('40000000-0000-4000-8000-000000000012','20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000012','user',E'archive quote " slash \\ newline\nไทย',now()-interval '200 days'),
 ('40000000-0000-4000-8000-000000000013','20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000013','user','keep recent',now());
insert into public.rev4_run_events(run_id,seq,event_json,event_bytes,created_at) values
 ('30000000-0000-4000-8000-000000000001',1,'{"signed":"keep exact order"}',34,now()-interval '200 days'),
 ('30000000-0000-4000-8000-000000000002',1,'{"active":true}',15,now()-interval '200 days');
insert into public.rev4_tool_receipts(jti,run_id,request_hash,receipt_json,created_at) values
 ('m8-old-terminal','30000000-0000-4000-8000-000000000001','hash','{"signed":"receipt"}',now()-interval '200 days'),
 ('m8-active','30000000-0000-4000-8000-000000000002','hash','{}',now()-interval '200 days');
insert into public.tasks(id,user_id,title,status,completed_at,created_at,updated_at,version) values
 ('50000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','archive task','done',now()-interval '400 days',now()-interval '400 days',now()-interval '400 days',7),
 ('50000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','keep todo','todo',null,now()-interval '400 days',now()-interval '400 days',2);
insert into public.events(id,user_id,title,start_at,end_at) values
 ('60000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','archive event',now()-interval '401 days',now()-interval '400 days'),
 ('60000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','keep long event',now()-interval '401 days',now()+interval '1 day');
insert into public.notes(user_id,title,content) values ('10000000-0000-4000-8000-000000000001','keep note','never archive');
insert into public.reminders(user_id,title,remind_at,status) values ('10000000-0000-4000-8000-000000000001','keep pending',now()-interval '400 days','pending');
commit;
SQL
snapshot() {
  psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
select jsonb_build_object('table',t,'rows',v) from (
  select 'conversations' t,jsonb_agg(to_jsonb(v) order by id) v from public.rev4_conversations v union all
  select 'messages',jsonb_agg(to_jsonb(v) order by id) from public.rev4_messages v union all
  select 'events',jsonb_agg(to_jsonb(v) order by id) from public.events v union all
  select 'tasks',jsonb_agg(to_jsonb(v) order by id) from public.tasks v union all
  select 'run_events',jsonb_agg(to_jsonb(v) order by run_id,seq) from public.rev4_run_events v union all
  select 'receipts',jsonb_agg(to_jsonb(v) order by jti) from public.rev4_tool_receipts v union all
  select 'notes',jsonb_agg(to_jsonb(v) order by id) from public.notes v union all
  select 'reminders',jsonb_agg(to_jsonb(v) order by id) from public.reminders v union all
  select 'runs',jsonb_agg(to_jsonb(v) order by id) from public.rev4_runs v
) rows order by t;
SQL
}
snapshot > "$scratch/before.jsonl"
bash "$backup_dir/archive.sh" --dry-run | tee "$scratch/dry.log"
grep -Fxq 'rev4_conversations=1' "$scratch/dry.log"
grep -Fxq 'skipped_conversations_with_runs=1' "$scratch/dry.log"
snapshot > "$scratch/after-dry.jsonl"
cmp "$scratch/before.jsonl" "$scratch/after-dry.jsonl"
echo 'PASS nonempty dry-run selection and zero mutations'
# Invalid age recipient fails BEFORE upload/DELETE.
if AGE_RECIPIENT=invalid bash "$backup_dir/archive.sh" > "$scratch/failure.log" 2>&1; then echo 'Expected encryption failure' >&2; exit 1; fi
snapshot > "$scratch/after-failure.jsonl"
cmp "$scratch/before.jsonl" "$scratch/after-failure.jsonl"
echo 'PASS encryption failure rolls back without deleting rows'
# Corrupt only the remote roundtrip download; exercise the SHA256 gate for both
# archive deletion and backup retention with the real rclone local backend.
mkdir "$scratch/bin"
real_rclone=$(command -v rclone)
# These dollar expressions belong to the generated child script.
# shellcheck disable=SC2016
printf '#!/usr/bin/env bash\nset -euo pipefail\n%q "$@"\nif [[ $1 == copyto && $2 == m8local:* && $3 == *roundtrip.age ]]; then printf corrupt >> "$3"; fi\n' "$real_rclone" > "$scratch/bin/rclone"
chmod 0700 "$scratch/bin/rclone"
if PATH="$scratch/bin:$PATH" bash "$backup_dir/archive.sh" > "$scratch/checksum-failure.log" 2>&1; then echo 'Expected checksum failure' >&2; exit 1; fi
grep -q 'SHA256 mismatch' "$scratch/checksum-failure.log"
snapshot > "$scratch/after-checksum-failure.jsonl"
cmp "$scratch/before.jsonl" "$scratch/after-checksum-failure.jsonl"
echo 'PASS corrupt remote download rolls back without deleting rows'
# Seed 14 old verified sets, then prove a failed backup does not prune any of them.
for ((i=1;i<=14;i++)); do
  old=$(printf 'backup-20200101T%06d-00000000-0000-4000-8000-%012d.tar.age' "$i" "$i")
  cp "$file" "$scratch/secretary/backups/$old"
  sha256sum "$file" | cut -d ' ' -f1 > "$scratch/secretary/backups/$old.sha256"
done
before_sets=$(find "$scratch/secretary/backups" -name '*.sha256' | wc -l)
if PATH="$scratch/bin:$PATH" bash "$backup_dir/backup.sh" > "$scratch/backup-failure.log" 2>&1; then echo 'Expected backup checksum failure' >&2; exit 1; fi
grep -q 'SHA256 mismatch' "$scratch/backup-failure.log"
[[ $(find "$scratch/secretary/backups" -name '*.sha256' | wc -l) == "$before_sets" ]]
bash "$backup_dir/backup.sh"
[[ $(find "$scratch/secretary/backups" -name '*.sha256' | wc -l) == 14 ]]
echo 'PASS backup failure preserves old sets; verified backup retains exactly 14 sets'
bash "$backup_dir/archive.sh"
psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
select 'post_archive_counts=' || jsonb_build_object(
 'rev4_run_events',(select count(*) from public.rev4_run_events),
 'rev4_tool_receipts',(select count(*) from public.rev4_tool_receipts),
 'rev4_conversations',(select count(*) from public.rev4_conversations),
 'rev4_messages',(select count(*) from public.rev4_messages),
 'tasks',(select count(*) from public.tasks),'events',(select count(*) from public.events),
 'notes',(select count(*) from public.notes),'reminders',(select count(*) from public.reminders),
 'runs',(select count(*) from public.rev4_runs))::text;
select 1 / ((count(*)=1)::int) from public.rev4_run_events;
select 1 / ((count(*)=1)::int) from public.rev4_tool_receipts where jti in ('m8-old-terminal','m8-active');
select 1 / ((count(*)=2)::int) from public.rev4_conversations;
select 1 / ((count(*)=2)::int) from public.rev4_messages;
select 1 / ((count(*)=1)::int) from public.tasks;
select 1 / ((count(*)=1)::int) from public.events;
select 1 / ((count(*)=1)::int) from public.notes;
select 1 / ((count(*)=1)::int) from public.reminders where status='pending';
select 1 / ((count(*)=2)::int) from public.rev4_runs;
SQL
archive=$(find "$scratch/secretary/archives" -name '*.age.sha256' -printf '%f\n' | head -1)
archive=${archive%.sha256}
bash "$backup_dir/archive-restore.sh" "$archive"
snapshot > "$scratch/restored.jsonl"
cmp "$scratch/before.jsonl" "$scratch/restored.jsonl"
bash "$backup_dir/archive-restore.sh" "$archive"
snapshot > "$scratch/restored-twice.jsonl"
cmp "$scratch/before.jsonl" "$scratch/restored-twice.jsonl"
echo 'PASS verified archive delete, protected data, exact restore and idempotent restore'
echo 'All local tests passed; Google Drive and Oracle VM were not used'
