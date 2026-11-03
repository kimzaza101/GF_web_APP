#!/usr/bin/env bash
# Shared helpers for explicitly invoked local archive operations.
set -Eeuo pipefail
umask 077
die() { printf '%s\n' "$*" >&2; exit 1; }
need() { command -v "$1" >/dev/null || die "Missing command: $1"; }
url_decode() {
  local value=$1 rest
  rest=${value//%[a-fA-F0-9][a-fA-F0-9]/}
  [[ $rest != *%* && $value != *\\* && ${value,,} != *%00* ]] || die 'Invalid percent encoding in DATABASE_URL'
  printf -v REPLY '%b' "${value//%/\\x}"
  [[ $REPLY != *$'\n'* && $REPLY != *$'\r'* ]] || die 'Control characters in DATABASE_URL are not supported'
}
init_db() {
  : "${DATABASE_URL:?Set DATABASE_URL}"
  need psql
  [[ $(psql --version) =~ [[:space:]]17\. ]] || die 'psql 17 required'
  # libpq does not expand a connection URI stored in the PGDATABASE environment
  # variable. Decode its fields instead, keeping credentials out of argv/files.
  [[ $DATABASE_URL =~ ^postgres(ql)?://([^@/]+)@(\[[^]]+\]|[^:/?]+)(:([0-9]+))?/([^?]+)(\?(.*))?$ ]] || die 'DATABASE_URL must be a postgres URI with user:password@host/database'
  local auth=${BASH_REMATCH[2]} host=${BASH_REMATCH[3]} port=${BASH_REMATCH[5]:-5432}
  local database=${BASH_REMATCH[6]} query=${BASH_REMATCH[8]:-} item key value
  [[ $auth == *:* ]] || die 'DATABASE_URL must include a password field'
  url_decode "${auth%%:*}"; export PGUSER=$REPLY
  url_decode "${auth#*:}"; export PGPASSWORD=$REPLY
  url_decode "$database"; export PGDATABASE=$REPLY
  export PGHOST=${host#[} PGPORT=$port PGCONNECT_TIMEOUT=15
  PGHOST=${PGHOST%]}
  while [[ -n $query ]]; do
    item=${query%%&*}
    if [[ $query == *'&'* ]]; then query=${query#*&}; else query=; fi
    key=${item%%=*}; value=${item#*=}; url_decode "$value"
    case $key in
      sslmode) export PGSSLMODE=$REPLY ;;
      sslrootcert) export PGSSLROOTCERT=$REPLY ;;
      sslcert) export PGSSLCERT=$REPLY ;;
      sslkey) export PGSSLKEY=$REPLY ;;
      channel_binding) export PGCHANNELBINDING=$REPLY ;;
      connect_timeout) export PGCONNECT_TIMEOUT=$REPLY ;;
      application_name) export PGAPPNAME=$REPLY ;;
      *) die "Unsupported DATABASE_URL parameter: $key" ;;
    esac
  done
  unset DATABASE_URL
}
init_work() {
  : "${BACKUP_STATE_DIR:=$(cd -- "$script_dir/../.." && pwd)/.cache/aria-archive}"
  [[ $BACKUP_STATE_DIR != / && $BACKUP_STATE_DIR != /tmp && $BACKUP_STATE_DIR != /var ]] || die 'Choose a dedicated state directory'
  mkdir -p "$BACKUP_STATE_DIR"
  [[ -O $BACKUP_STATE_DIR && ! -L $BACKUP_STATE_DIR ]] || die 'State directory must be owned by this user and not a symlink'
  chmod 0700 "$BACKUP_STATE_DIR"
  # GitHub workflows share a concurrency group; local operators must serialize
  # backup/archive/restore manually; no persistent host process is required.
  work=$(mktemp -d "$BACKUP_STATE_DIR/work.XXXXXXXX")
  # psql metacommands below use only generated, whitespace-free absolute paths.
  [[ $work =~ ^/[a-zA-Z0-9_./-]+$ ]] || die 'State directory needs a simple absolute path'
  trap 'rm -rf -- "${work:?}"' EXIT
}
init_remote() {
  : "${RCLONE_REMOTE:?Set RCLONE_REMOTE}"
  : "${BACKUP_ROOT:=secretary}"
  [[ $RCLONE_REMOTE =~ ^[a-zA-Z0-9_-]+:$ ]] || die 'RCLONE_REMOTE must be a named remote ending in :'
  [[ $BACKUP_ROOT =~ ^[a-zA-Z0-9_-]+$ ]] || die 'BACKUP_ROOT must be a single directory name'
  need rclone
  need sha256sum
  need jq
  if [[ ${ALLOW_LOCAL_RCLONE_TEST:-false} == true && $RCLONE_REMOTE == m8local: && ${RCLONE_CONFIG_M8LOCAL_TYPE:-} == local ]]; then
    return 0
  fi
  # Extract only non-secret fields from the in-memory config; never log its tokens.
  rclone config dump | jq -e --arg name "${RCLONE_REMOTE%:}" \
    '.[$name] | .type == "drive" and .scope == "drive.file"' >/dev/null || \
    die 'Remote must be Google Drive with scope=drive.file in the rclone config'
}
encrypt() {
  : "${AGE_RECIPIENT:?Set AGE_RECIPIENT (public key only)}"
  need age
  age --recipient "$AGE_RECIPIENT" --output "$2" "$1"
}
verify_upload() {
  local source=$1 destination=$2 original downloaded
  original=$(sha256sum "$source"); original=${original%% *}
  rclone copyto "$source" "$destination" --retries 3 --low-level-retries 3
  rclone copyto "$destination" "$work/roundtrip.age" --retries 3 --low-level-retries 3
  downloaded=$(sha256sum "$work/roundtrip.age"); downloaded=${downloaded%% *}
  [[ $original == "$downloaded" ]] || die 'Remote roundtrip SHA256 mismatch; keeping old backups and database rows'
  rm -f "$work/roundtrip.age"
  printf '%s\n' "$original" > "$work/verified.sha256"
}
storage_auth() {
  : "${SUPABASE_URL:?Set SUPABASE_URL}"
  : "${SUPABASE_SECRET_KEY:?Set SUPABASE_SECRET_KEY}"
  [[ $SUPABASE_URL == https://* ]] || {
    [[ ${ALLOW_INSECURE_LOCAL:-false} == true && $SUPABASE_URL =~ ^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$ ]] || die 'Use HTTPS (or explicitly allow loopback HTTP for a local test)'
  }
  [[ $SUPABASE_SECRET_KEY != *$'\n'* && $SUPABASE_SECRET_KEY != *$'\r'* ]] || die 'Invalid Storage key'
  printf 'apikey: %s\n' "$SUPABASE_SECRET_KEY" > "$work/storage.headers"
  # New sb_secret keys go in apikey only; legacy service_role JWTs also need Bearer.
  if [[ $SUPABASE_SECRET_KEY == eyJ* ]]; then
    printf 'Authorization: Bearer %s\n' "$SUPABASE_SECRET_KEY" >> "$work/storage.headers"
  fi
  unset SUPABASE_SECRET_KEY
}
object_url() {
  local encoded
  # Read the original JSON string directly: command substitution of a raw object
  # name would strip a trailing newline and silently change that name.
  encoded=$(jq -er '.name | split("/") | map(@uri) | join("/")' <<< "$1")
  printf '%s/storage/v1/object/authenticated/local-files/%s' "${SUPABASE_URL%/}" "$encoded"
}
