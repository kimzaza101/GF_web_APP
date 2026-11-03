#!/usr/bin/env bash
# Run with sudo on the ephemeral Ubuntu Actions runner, not on the app host.
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends curl ca-certificates gpg jq age rclone shellcheck
install -d /usr/share/postgresql-common/pgdg
curl --fail --silent --show-error https://www.postgresql.org/media/keys/ACCC4CF8.asc \
  --output /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
fingerprint=$(gpg --show-keys --with-colons /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc | awk -F: '$1=="fpr" {print $10; exit}')
[[ $fingerprint == B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8 ]]
# shellcheck source=/dev/null
source /etc/os-release
printf 'deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt %s-pgdg main\n' "$VERSION_CODENAME" > /etc/apt/sources.list.d/pgdg.list
apt-get update -qq
apt-get install -y --no-install-recommends postgresql-client-17
# Prefer the requested client even if ubuntu-latest also ships a newer major.
if [[ -n ${GITHUB_PATH:-} ]]; then printf '/usr/lib/postgresql/17/bin\n' >> "$GITHUB_PATH"; fi
scratch=$(mktemp -d)
trap 'rm -rf -- "${scratch:?}"' EXIT
version=1.7.12
base="https://github.com/rhysd/actionlint/releases/download/v$version"
# Release assets redirect to a CDN; without --location curl saves an empty body.
curl --fail --silent --show-error --location "$base/actionlint_${version}_linux_amd64.tar.gz" --output "$scratch/actionlint.tar.gz"
curl --fail --silent --show-error --location "$base/actionlint_${version}_checksums.txt" --output "$scratch/checksums.txt"
expected=$(awk "/ actionlint_${version}_linux_amd64.tar.gz\$/ {print \$1}" "$scratch/checksums.txt")
[[ $expected =~ ^[a-f0-9]{64}$ ]]
printf '%s  %s\n' "$expected" "$scratch/actionlint.tar.gz" | sha256sum --check --status
tar -xzf "$scratch/actionlint.tar.gz" -C "$scratch" actionlint
install -m 0755 "$scratch/actionlint" /usr/local/bin/actionlint
