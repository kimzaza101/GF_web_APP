#!/usr/bin/env bash
# Destructive only to an explicitly named ISOLATED Supabase local project.
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR
# shellcheck source=common.sh
source "$script_dir/common.sh"
[[ $# == 1 && -f $1 ]] || die 'Usage: restore-drill.sh DECRYPTED_database.dump'
dump=$(realpath "$1")
: "${RESTORE_DRILL_ALLOW_RESET:?Set RESTORE_DRILL_ALLOW_RESET=yes for the isolated project}"
[[ $RESTORE_DRILL_ALLOW_RESET == yes ]] || die 'Reset not authorized'
: "${RESTORE_DRILL_REPO:?Set RESTORE_DRILL_REPO to the isolated repository copy}"
: "${RESTORE_DRILL_CONTAINER:?Set RESTORE_DRILL_CONTAINER}"
[[ $RESTORE_DRILL_CONTAINER == supabase_db_* && $RESTORE_DRILL_CONTAINER != supabase_db_gf-web-app ]] || die 'Refusing the shared gf-web-app local project'
for cmd in supabase docker pg_restore; do need "$cmd"; done
[[ $(pg_restore --version) =~ [[:space:]]17\. ]] || die 'pg_restore 17 required'
# Compare the URL to Docker's actual published port, without printing credentials.
[[ $DATABASE_URL =~ ^postgres(ql)?://[^/@]+@127\.0\.0\.1:([0-9]+)/postgres(\?.*)?$ ]] || die 'Drill DATABASE_URL must use 127.0.0.1 and database postgres'
target_port=${BASH_REMATCH[2]}
mapping=$(docker port "$RESTORE_DRILL_CONTAINER" 5432/tcp)
grep -Eq ":${target_port}$" <<< "$mapping" || die 'URL port does not match the isolated container'
config=$RESTORE_DRILL_REPO/infra/supabase/config.toml
project_id=${RESTORE_DRILL_CONTAINER#supabase_db_}
grep -Fxq "project_id = \"$project_id\"" "$config" || die 'Workdir project_id must match the isolated container'
init_db
init_work
supabase --workdir "$RESTORE_DRILL_REPO/infra" db reset --local --no-seed --yes
# Supabase's reset recreates managed schemas and applies migrations. Restore DATA
# for public/app_private/auth/storage, preserving the managed schema definitions.
pg_restore --data-only --no-owner --no-privileges --disable-triggers \
  --schema=public --schema=app_private --schema=auth --schema=storage \
  --file="$work/data.sql" "$dump"
# TRUNCATE and the data restore share one transaction: a failure rolls everything back.
# The local postgres role cannot disable internal FK triggers. Use the explicitly
# validated local container's admin over its Unix socket, never cloud credentials.
cat > "$work/restore.sql" <<'SQL'
begin;
set local lock_timeout='15s';
do $$ declare targets text; begin
  select string_agg(format('%I.%I',schemaname,tablename),',') into targets
  from pg_tables where schemaname in ('public','app_private','auth','storage');
  if targets is not null then execute 'truncate table ' || targets || ' restart identity cascade'; end if;
end $$;
SQL
cat "$work/data.sql" >> "$work/restore.sql"
cat >> "$work/restore.sql" <<'SQL'
commit;
select 'public_tables=' || count(*) from pg_tables where schemaname='public';
select 'storage_objects=' || count(*) from storage.objects where bucket_id='local-files';
SQL
docker exec -i "$RESTORE_DRILL_CONTAINER" psql -U supabase_admin -d postgres \
  -Xq -v ON_ERROR_STOP=1 < "$work/restore.sql"
echo 'Database drill completed. Restore object bytes with restore-objects.sh and check the app on this isolated stack.'
