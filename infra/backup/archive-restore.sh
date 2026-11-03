#!/usr/bin/env bash
# Run only on a trusted workstation with an offline age identity.
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR
# shellcheck source=common.sh
source "$script_dir/common.sh"
[[ $# == 3 && $1 =~ ^archive-[0-9]{8}T[0-9]{6}-[a-f0-9-]{36}\.jsonl\.gz\.age$ && $2 == --confirm && $3 == RESTORE-ARCHIVE-AFTER-VERIFIED-BACKUP ]] || die 'Usage: archive-restore.sh archive-TIMESTAMP-UUID.jsonl.gz.age --confirm RESTORE-ARCHIVE-AFTER-VERIFIED-BACKUP'
name=$1
: "${AGE_IDENTITY_FILE:?Set AGE_IDENTITY_FILE on the restore workstation}"
for cmd in age gzip jq; do need "$cmd"; done
init_db
init_work
init_remote
node "$script_dir/backup.mjs" verify-today
destination="${RCLONE_REMOTE}${BACKUP_ROOT}/archives/$name"
rclone copyto "$destination" "$work/archive.age"
rclone copyto "$destination.sha256" "$work/expected.sha256"
expected=$(cat "$work/expected.sha256")
actual=$(sha256sum "$work/archive.age"); actual=${actual%% *}
[[ $expected =~ ^[a-f0-9]{64}$ && $expected == "$actual" ]] || die 'Archive SHA256 mismatch'
age --decrypt --identity "$AGE_IDENTITY_FILE" "$work/archive.age" | gzip -d > "$work/archive.jsonl"
jq -e -s 'length > 0 and .[0].format == "secretary-archive-v1" and
  (.[1:] | all((.table | IN("rev4_conversations","rev4_messages","rev4_run_events","rev4_tool_receipts","tasks","events")) and (.row | type == "object")))' "$work/archive.jsonl" >/dev/null
# Base64 lines are safe for COPY's text transport (JSON backslashes are untouched).
jq -cr '@base64' "$work/archive.jsonl" > "$work/rows.b64"
psql -Xq -v ON_ERROR_STOP=1 2> "$work/database.error.log" <<SQL
begin;
set local lock_timeout='15s';
create temp table archive_lines(line text) on commit drop;
\copy archive_lines(line) from '$work/rows.b64'
create temp table archive_rows on commit drop as
select convert_from(decode(line,'base64'),'UTF8')::jsonb as doc from archive_lines;
-- Freeze target schema and restore order (parents before children).
lock table public.rev4_conversations,public.rev4_messages,public.rev4_run_events,
  public.rev4_tool_receipts,public.tasks,public.events in share row exclusive mode;
-- Preserve timestamps/version: business INSERT triggers would rewrite them.
-- Remember only enabled user triggers and restore their original enable mode.
create temp table restore_triggers on commit drop as
select tgrelid::regclass as relation,tgname,tgenabled from pg_trigger
where tgrelid in ('public.tasks'::regclass,'public.events'::regclass)
  and not tgisinternal and tgenabled <> 'D';
do \$\$ declare t record; name text; expected_keys text[]; begin
  for t in select * from restore_triggers loop
    execute format('alter table %s disable trigger %I',t.relation,t.tgname);
  end loop;
  foreach name in array array['rev4_conversations','rev4_messages','rev4_run_events','rev4_tool_receipts','tasks','events'] loop
    select array_agg(attname::text order by attname) into expected_keys from pg_attribute
    where attrelid=format('public.%I',name)::regclass and attnum>0 and not attisdropped;
    if exists(select 1 from archive_rows where doc->>'table'=name and
      (select array_agg(k order by k) from jsonb_object_keys(doc->'row') k) is distinct from expected_keys) then
      raise exception 'Schema differs from archive for table %',name;
    end if;
    execute format('insert into public.%I select (jsonb_populate_record(null::public.%I,doc->''row'')).* from archive_rows where doc->>''table''=%L on conflict do nothing',name,name,name);
  end loop;
  for t in select * from restore_triggers loop
    execute format('alter table %s enable %s trigger %I',t.relation,
      case t.tgenabled when 'A' then 'always' when 'R' then 'replica' else '' end,t.tgname);
  end loop;
end \$\$;
commit;
SQL
echo 'Archive restored in one transaction (existing keys left unchanged)'
