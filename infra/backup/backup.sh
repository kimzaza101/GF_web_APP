#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR
# shellcheck source=common.sh
source "$script_dir/common.sh"
[[ $# == 0 ]] || die 'Usage: backup.sh (configuration via environment)'
for cmd in pg_dump jq curl tar flock; do need "$cmd"; done
[[ $(pg_dump --version) =~ [[:space:]]17\. ]] || die 'pg_dump 17 required'
init_db
init_work
init_remote
storage_auth
mkdir "$work/objects"
inventory() {
  psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
select 1 / count(*) from storage.buckets where id='local-files' and not public;
SQL
  psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
select jsonb_build_object('id', id, 'name', name, 'version', version,
  'updated_at', updated_at, 'metadata', metadata)::text
from storage.objects where bucket_id='local-files' order by id;
SQL
}
# Keep bucket validation out of the manifest.
inventory > "$work/inventory.before"
tail -n +2 "$work/inventory.before" > "$work/objects.jsonl"
pg_dump --format=custom --no-owner --no-privileges --file="$work/database.dump"
count=0
while IFS= read -r object; do
  id=$(jq -er '.id | select(test("^[a-f0-9-]{36}$"))' <<< "$object")
  url=$(object_url "$object")
  # Opaque UUID filenames prevent path traversal by object names.
  curl -fsS --path-as-is --connect-timeout 15 --max-time 300 --retry 2 \
    --header "@$work/storage.headers" "$url" --output "$work/objects/$id"
  count=$((count + 1))
done < "$work/objects.jsonl"
inventory > "$work/inventory.after"
cmp -s "$work/inventory.before" "$work/inventory.after" || die 'Storage changed during backup; retry during a quiet window'
printf 'format=secretary-backup-v1\ncreated_at=%s\nobject_count=%s\n' "$(date -u +%FT%TZ)" "$count" > "$work/manifest.txt"
(cd "$work"; sha256sum database.dump objects.jsonl manifest.txt; find objects -type f -print0 | sort -z | xargs -0 -r sha256sum) > "$work/SHA256SUMS"
tar -C "$work" -cf "$work/backup.tar" database.dump objects.jsonl manifest.txt SHA256SUMS objects
name="backup-$(date -u +%Y%m%dT%H%M%S)-$(cat /proc/sys/kernel/random/uuid).tar.age"
encrypt "$work/backup.tar" "$work/$name"
destination="${RCLONE_REMOTE}${BACKUP_ROOT}/backups"
verify_upload "$work/$name" "$destination/$name"
# A success marker is written ONLY after the encrypted file was downloaded and checked.
# Retention counts verified backup sets, so interrupted uploads never evict a good set.
rclone copyto "$work/verified.sha256" "$destination/$name.sha256"
rclone lsf "$destination" --files-only > "$work/remote.list"
LC_ALL=C sort -r "$work/remote.list" | \
  sed -n '/^backup-[0-9]\{8\}T[0-9]\{6\}-[a-f0-9-]\{36\}\.tar\.age\.sha256$/p' > "$work/verified.list"
# Validate the complete retention plan before issuing any deletion.
while IFS= read -r marker; do
  grep -Fxq "${marker%.sha256}" "$work/remote.list" || die 'Incomplete remote set; retention aborted'
done < "$work/verified.list"
tail -n +15 "$work/verified.list" > "$work/prune.list"
while IFS= read -r marker; do
  rclone deletefile "$destination/${marker%.sha256}"
  rclone deletefile "$destination/$marker"
done < "$work/prune.list"
echo "Verified backup: $name ($count Storage objects); retained latest 14 verified sets"
