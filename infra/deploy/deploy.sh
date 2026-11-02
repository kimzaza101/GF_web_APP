#!/usr/bin/env bash
# Dedicated VM checkout only. Usage: sudo deploy.sh REF
set -Eeuo pipefail
umask 022
[[ $EUID == 0 && $# == 1 ]] || { echo 'Usage: sudo deploy.sh REF' >&2; exit 2; }
ref=$1
[[ $ref != -* && $ref =~ ^[a-zA-Z0-9_./-]+$ && $ref != *..* ]] || { echo 'Invalid ref' >&2; exit 2; }
base=/srv/secretary
repo=$base/repository
[[ -d $repo/.git ]] || { echo 'Clone the repository to /srv/secretary/repository first' >&2; exit 1; }
exec 9>/run/secretary-deploy.lock
flock -n 9 || { echo 'Another deployment is running' >&2; exit 1; }
[[ -z $(git -C "$repo" status --porcelain) ]] || { echo 'Deployment checkout must be clean' >&2; exit 1; }
previous=$(readlink -f "$base/current" || true)
activated=false
release=
health() {
  local attempt
  for ((attempt=1; attempt<=30; attempt++)); do
    if systemctl is-active --quiet secretary-api secretary-gateway && \
      curl -fsS --max-time 3 http://127.0.0.1:3001/health >/dev/null; then return 0; fi
    sleep 2
  done
  return 1
}
activate() {
  ln -sfn "$1" "$base/.current-next" || return 1
  mv -Tf "$base/.current-next" "$base/current" || return 1
  systemctl reset-failed secretary-api secretary-gateway || return 1
  systemctl restart secretary-gateway secretary-api || return 1
}
rollback() {
  local rc=$?
  trap - EXIT
  if ((rc != 0)) && [[ $activated == true ]]; then
    if [[ -n $previous && -d $previous && $previous == "$base/releases/"* ]]; then
      echo 'Deployment failed; restoring previous release' >&2
      if activate "$previous" && health; then
        echo 'Previous release healthy; deployment still reports failure' >&2
      else echo 'ROLLBACK FAILED: inspect systemd journal' >&2; fi
    else
      systemctl stop secretary-api secretary-gateway || true
      rm -f "$base/current"
      echo 'First deployment failed; no previous release to restore' >&2
    fi
  fi
  exit "$rc"
}
trap rollback EXIT
# Pull the explicit remote ref into a detached server checkout, never a shared branch.
git -C "$repo" fetch --no-tags origin "$ref"
git -C "$repo" checkout --detach FETCH_HEAD
git -C "$repo" pull --ff-only origin "$ref"
sha=$(git -C "$repo" rev-parse HEAD)
release=$(mktemp -d "$base/releases/${sha}.XXXXXXXX")
git -C "$repo" archive HEAD | tar -x -C "$release"
chown -R secretary-build:secretary-build "$release"
runuser -u secretary-build -- bash -s -- "$release" <<'BUILD'
set -Eeuo pipefail
cd "$1"
export HOME=/var/lib/secretary-build
npm ci
npm run build:contracts
npm run build:behavior
npm run build:api
BUILD
[[ -f $release/apps/api/dist/main.js && -f $release/infra/home-ai-gateway/src/server.mjs ]]
chown -R root:root "$release"
chmod -R a+rX,go-w "$release"
printf '%s\n' "$sha" > "$release/DEPLOYED_REF"
activated=true
activate "$release"
health
echo "Deployment healthy: $sha"
