#!/usr/bin/env bash
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
# shellcheck source-path=SCRIPTDIR/..
# shellcheck source=common.sh
source "$script_dir/common.sh"
export DATABASE_URL='postgresql://test%40user:fake%40pass%3A%2F%2B%25@[::1]:25432/test%2Ddb?sslmode=require&connect_timeout=8'
init_db
[[ $PGUSER == test@user && $PGPASSWORD == 'fake@pass:/+%' && $PGHOST == ::1 ]]
[[ $PGDATABASE == test-db && $PGPORT == 25432 && $PGSSLMODE == require && $PGCONNECT_TIMEOUT == 8 ]]
if (DATABASE_URL='postgresql://test:bad%XX@localhost/db'; init_db) >/dev/null 2>&1; then echo 'Invalid URI accepted' >&2; exit 1; fi
export SUPABASE_URL=https://storage.example.invalid
url=$(object_url '{"name":"folder/a space\n"}')
[[ $url == 'https://storage.example.invalid/storage/v1/object/authenticated/local-files/folder/a%20space%0A' ]]
scratch=$(mktemp -d /tmp/secretary-m8-config.XXXXXXXX)
trap 'rm -rf -- "${scratch:?}"' EXIT
export RCLONE_CONFIG=$scratch/rclone.conf RCLONE_REMOTE=testdrive: BACKUP_ROOT=secretary ALLOW_LOCAL_RCLONE_TEST=false
printf '[testdrive]\ntype = drive\nscope = drive\n' > "$RCLONE_CONFIG"
if (init_remote) >/dev/null 2>&1; then echo 'Broad Drive scope accepted' >&2; exit 1; fi
printf '[testdrive]\ntype = drive\nscope = drive.file\n' > "$RCLONE_CONFIG"
init_remote
echo 'PASS URI decoding, object-name escaping and drive.file scope enforcement (no network)'
