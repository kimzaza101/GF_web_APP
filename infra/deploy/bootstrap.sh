#!/usr/bin/env bash
# Run as root on a dedicated Ubuntu ARM VM after verifying key-based SSH.
set -Eeuo pipefail
umask 022
[[ $EUID == 0 ]] || { echo 'Run bootstrap as root' >&2; exit 1; }
# shellcheck source=/dev/null
source /etc/os-release
[[ $ID == ubuntu ]] || { echo 'Ubuntu required' >&2; exit 1; }
[[ $(dpkg --print-architecture) == arm64 ]] || { echo 'Oracle ARM (arm64) required' >&2; exit 1; }
[[ ${SSH_KEY_LOGIN_VERIFIED:-} == yes ]] || { echo 'First test key-only SSH in a second session; then set SSH_KEY_LOGIN_VERIFIED=yes' >&2; exit 1; }
script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg git ufw unattended-upgrades \
  debian-keyring debian-archive-keyring apt-transport-https build-essential python3
install -d -m 0755 /usr/share/keyrings
curl -fsS https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/secretary-node.gpg
printf '%s\n' 'deb [arch=arm64 signed-by=/usr/share/keyrings/secretary-node.gpg] https://deb.nodesource.com/node_24.x nodistro main' > /etc/apt/sources.list.d/secretary-node.list
curl -fsS https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/keyrings/secretary-pgdg.asc
printf 'deb [arch=arm64 signed-by=/usr/share/keyrings/secretary-pgdg.asc] https://apt.postgresql.org/pub/repos/apt %s-pgdg main\n' "$VERSION_CODENAME" > /etc/apt/sources.list.d/secretary-pgdg.list
curl -fsS https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -fsS https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt -o /etc/apt/sources.list.d/caddy-stable.list
chmod 0644 /usr/share/keyrings/secretary-* /usr/share/keyrings/caddy-stable-archive-keyring.gpg
apt-get update
apt-get install -y nodejs caddy postgresql-client-17 age rclone poppler-utils jq shellcheck
[[ $(node -p 'process.versions.node.split(".")[0]') == 24 ]]
# Install the repository's pinned npm CLI, without adding an application dependency.
[[ $(npm --version) == 11.12.1 ]] || npm install --global npm@11.12.1
id secretary >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/secretary --shell /usr/sbin/nologin secretary
id secretary-build >/dev/null 2>&1 || useradd --system --user-group --home-dir /var/lib/secretary-build --shell /usr/sbin/nologin secretary-build
install -d -o secretary -g secretary -m 0700 /var/lib/secretary
install -d -o secretary-build -g secretary-build -m 0700 /var/lib/secretary-build
install -d -o root -g root -m 0755 /srv/secretary /srv/secretary/releases /usr/local/lib/secretary
install -d -o root -g root -m 0700 /etc/secretary
install -d -o secretary -g secretary -m 0700 /var/lib/secretary-backup
install -d -o root -g root -m 0755 /usr/local/lib/secretary/deploy /usr/local/lib/secretary/backup
install -m 0755 "$script_dir/duckdns-update.sh" "$script_dir/deploy.sh" "$script_dir/firewall.sh" /usr/local/lib/secretary/deploy/
install -m 0644 "$script_dir"/systemd/* /etc/systemd/system/
install -m 0755 "$script_dir/../backup/"*.sh /usr/local/lib/secretary/backup/
install -m 0644 "$script_dir/../backup/"*.sql /usr/local/lib/secretary/backup/
install -m 0644 "$script_dir/../backup/systemd/"* /etc/systemd/system/
for name in api gateway duckdns caddy; do
  if [[ ! -f /etc/secretary/$name.env ]]; then
    install -m 0600 "$script_dir/$name.env.example" "/etc/secretary/$name.env"
  fi
done
if [[ ! -f /etc/secretary/backup.env ]]; then
  install -m 0600 "$script_dir/../backup/backup.env.example" /etc/secretary/backup.env
fi
find /etc/secretary -maxdepth 1 -name '*.env' -type f -exec chmod 0600 {} +
install -d -m 0755 /etc/systemd/system/caddy.service.d
printf '[Service]\nEnvironmentFile=/etc/secretary/caddy.env\n' > /etc/systemd/system/caddy.service.d/secretary.conf
# The user edits placeholders and explicitly installs Caddyfile before enabling it.
install -m 0644 "$script_dir/Caddyfile" /etc/caddy/Secretary.Caddyfile
# Dedicated VM: replace prior UFW policy, preserving loopback and established traffic.
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable
# OCI images may have an earlier iptables REJECT. Prepend a dedicated chain;
# retain Oracle's OUTPUT/metadata rules and persist with a systemd unit.
# Only this SSH setting changes. Earlier file wins over cloud-init defaults.
printf 'PasswordAuthentication no\n' > /etc/ssh/sshd_config.d/00-secretary-key-only.conf
sshd -t
sshd -T | grep -qx 'passwordauthentication no'
systemctl reload ssh
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
systemctl daemon-reload
systemctl enable --now unattended-upgrades secretary-firewall.service
systemctl restart secretary-firewall.service
echo 'Bootstrap complete. Fill /etc/secretary/*.env; configure Drive; deploy a reviewed ref; then enable timers/Caddy.'
