#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR
# shellcheck source=common.sh
source "$script_dir/common.sh"
dry_run=false
if [[ $# == 1 && $1 == --dry-run ]]; then
  dry_run=true
elif [[ $# != 2 || $1 != --confirm || $2 != ARCHIVE-AFTER-VERIFIED-BACKUP ]]; then
  die 'Usage: archive.sh --dry-run | --confirm ARCHIVE-AFTER-VERIFIED-BACKUP'
fi
: "${DB_QUOTA_BYTES:?Set DB_QUOTA_BYTES explicitly}"
[[ $DB_QUOTA_BYTES =~ ^[1-9][0-9]{0,14}$ ]] || die 'Invalid DB_QUOTA_BYTES'
init_db
init_work
size=$(psql -XqAt -v ON_ERROR_STOP=1 -c 'select pg_database_size(current_database())')
echo "database_bytes=$size quota_bytes=$DB_QUOTA_BYTES threshold_percent=80"
# Dry-run always shows candidates even below the quota, and takes no write locks.
if [[ $dry_run == true ]]; then
  psql -XqAt -v ON_ERROR_STOP=1 -c 'begin isolation level repeatable read;' -f "$script_dir/archive-select.sql" -c 'rollback;'
  echo 'dry_run=true; no uploads or deletes'
  exit 0
fi
node "$script_dir/backup.mjs" verify-today
if ((size * 5 < DB_QUOTA_BYTES * 4)); then echo 'Below archive threshold'; exit 0; fi
init_remote
need gzip
need age
need jq
# Keep a single psql session/transaction alive through export -> upload -> verify.
# Locks prevent edits/new children between export and DELETE, including run state.
coproc ARCHIVE_DB { psql -XqAt -v ON_ERROR_STOP=1 2> "$work/database.error.log"; }
db_pid=$ARCHIVE_DB_PID
exec {db_in}>&"${ARCHIVE_DB[1]}"
exec {db_out}<&"${ARCHIVE_DB[0]}"
cleanup() {
  local rc=$?
  trap - EXIT
  # Closing/terminating a session with an open transaction rolls back every DELETE.
  kill "$db_pid" 2>/dev/null || true
  wait "$db_pid" 2>/dev/null || true
  rm -rf -- "${work:?}"
  exit "$rc"
}
trap cleanup EXIT
cat >&"$db_in" <<SQL
begin;
set local lock_timeout='15s';
set local statement_timeout='120s';
set local idle_in_transaction_session_timeout='15min';
lock table public.rev4_runs, public.rev4_run_events, public.rev4_tool_receipts,
  public.rev4_conversations, public.rev4_messages, public.tasks, public.events in share row exclusive mode;
-- Reject future cascading foreign keys that could delete data outside the allowlist.
do \$\$ begin
  if exists (select 1 from pg_constraint where contype='f' and confdeltype in ('c','n','d')
    and confrelid in ('public.rev4_conversations'::regclass,'public.rev4_messages'::regclass,
      'public.rev4_run_events'::regclass,'public.rev4_tool_receipts'::regclass,
      'public.tasks'::regclass,'public.events'::regclass)
    and conrelid not in ('public.rev4_conversations'::regclass,'public.rev4_messages'::regclass,
      'public.rev4_run_events'::regclass,'public.rev4_tool_receipts'::regclass,
      'public.tasks'::regclass,'public.events'::regclass)) then
    raise exception 'Unsafe foreign-key action outside archive allowlist';
  end if;
end \$\$;
\i $script_dir/archive-select.sql
\o $work/archive.jsonl
select json_build_object('format','secretary-archive-v1','created_at',now());
SQL
tables=(rev4_conversations rev4_messages rev4_run_events rev4_tool_receipts tasks events)
for table in "${tables[@]}"; do
  printf "select json_build_object('table','%s','row',to_jsonb(a)) from a_%s a;\n" "$table" "$table" >&"$db_in"
done
printf '\\o\n\\echo EXPORT_READY\n' >&"$db_in"
ready=false
while IFS= read -r -t 180 line <&"$db_out"; do
  if [[ $line == EXPORT_READY ]]; then ready=true; break; fi
  printf '%s\n' "$line"
done
[[ $ready == true ]] || die 'Archive export failed or timed out; transaction rolled back'
if [[ $(wc -l < "$work/archive.jsonl") == 1 ]]; then
  printf 'rollback;\n\\q\n' >&"$db_in"
  wait "$db_pid"
  echo 'No eligible rows'; exit 0
fi
jq -e -s '.[0].format == "secretary-archive-v1"' "$work/archive.jsonl" >/dev/null
gzip -c "$work/archive.jsonl" > "$work/archive.jsonl.gz"
name="archive-$(date -u +%Y%m%dT%H%M%S)-$(cat /proc/sys/kernel/random/uuid).jsonl.gz.age"
encrypt "$work/archive.jsonl.gz" "$work/$name"
destination="${RCLONE_REMOTE}${BACKUP_ROOT}/archives/$name"
verify_upload "$work/$name" "$destination"
rclone copyto "$work/verified.sha256" "$destination.sha256"
# If idle timeout or a connection failure occurred during upload, psql has exited:
# writing to its pipe fails and NO DELETE can run.
printf '\\i %s/archive-delete.sql\n\\echo COMMIT_OK\n\\q\n' "$script_dir" >&"$db_in"
committed=false
while IFS= read -r -t 180 line <&"$db_out"; do
  [[ $line != COMMIT_OK ]] || committed=true
done
wait "$db_pid"
[[ $committed == true ]] || die 'Commit not confirmed; inspect DB before retrying (verified archive is retained)'
echo "Verified archive committed: $name"
