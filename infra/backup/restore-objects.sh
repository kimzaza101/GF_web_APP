#!/usr/bin/env bash
# Upload bytes from an already decrypted, SHA256-verified backup directory.
set -Eeuo pipefail
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source-path=SCRIPTDIR
# shellcheck source=common.sh
source "$script_dir/common.sh"
[[ $# == 1 ]] || die 'Usage: restore-objects.sh VERIFIED_BACKUP_DIRECTORY'
input=$(realpath "$1")
[[ -f $input/objects.jsonl && -f $input/SHA256SUMS ]] || die 'Incomplete backup directory'
for cmd in curl jq flock; do need "$cmd"; done
init_work
storage_auth
(cd "$input"; sha256sum --check --status SHA256SUMS)
count=0
while IFS= read -r object; do
  id=$(jq -er '.id | select(test("^[a-f0-9-]{36}$"))' <<< "$object")
  mime=$(jq -r '.metadata.mimetype // "application/octet-stream"' <<< "$object")
  [[ $mime != *$'\n'* && $mime != *$'\r'* ]] || die 'Invalid MIME type'
  url=$(object_url "$object")
  # Authenticated download and upload endpoints differ in the path.
  upload_url=${url/\/object\/authenticated\//\/object\/}
  curl -fsS --path-as-is --connect-timeout 15 --max-time 300 \
    --header "@$work/storage.headers" --header 'x-upsert: true' --header "Content-Type: $mime" \
    --request POST --data-binary "@$input/objects/$id" "$upload_url" > /dev/null
  curl -fsS --path-as-is --connect-timeout 15 --max-time 300 \
    --header "@$work/storage.headers" "$url" --output "$work/check-object"
  cmp -s "$input/objects/$id" "$work/check-object" || die 'Restored object bytes differ'
  count=$((count + 1))
done < "$input/objects.jsonl"
echo "Restored and downloaded $count objects; bytes match"
