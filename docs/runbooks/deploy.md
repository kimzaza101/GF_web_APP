# M7 — Oracle ARM VM deployment

Target: one Ubuntu 24.04 ARM Always Free VM, Node 24, Supabase `gf-web-app`,
private Storage bucket `local-files`. Two processes listen on **127.0.0.1**:
API 3001 and Gateway 3002. Caddy exposes only the API. No paid services are required
by these scripts; select only OCI resources labelled Always Free and use an AI
provider/model with an available free quota. Provider limits remain external.

## Before provisioning

Use a reviewed migration ref containing the finished Linux/Postgres API port.
The M7/M8 base is `migration/cloud` at `013ba48`: its production startup still calls
the Windows DPAPI grant-key store (`rev4-grant-key-store.ts`), and the wider runtime
port is in progress. This base **is not qualified for Ubuntu production**. M7 does
not change application files or bypass startup security. Have the API owner confirm
Linux grant-key handling, Postgres-only runtime, final integration env names, and
successful authenticated API -> Gateway requests before selecting a release.

Do not run bootstrap on the development PC or an existing shared server.

## Create and restrict the VM

1. In OCI create an Ampere A1 ARM instance with an Ubuntu LTS image and resources
   within the tenancy's Always Free allocation. Use a public subnet with an Internet
   Gateway and route `0.0.0.0/0` to it. Assign a public IPv4 address. Do not add load
   balancers, paid backup policies or paid disks.
2. In **every** attached NSG and subnet security list remove broad ingress rules.
   Allow stateful TCP 22 from your administration IP `/32`, and TCP 80/443 from
   `0.0.0.0/0`. If using IPv6, apply equivalent restricted rules for IPv6 and retain
   required ICMPv6 discovery/path MTU. Leave 3001, 3002 and PostgreSQL closed.
   Keep egress DNS, NTP, HTTPS and the Supabase connection port available; default
   stateful egress permits these. OCI ingress is additive across lists and NSGs.
3. Create the instance with an SSH **public** key. Keep the private key off the VM.
   Log in as `ubuntu`, then test key login in a second session before continuing.
   The scripts assume SSH port 22; no SSH port/root-login/other settings are changed.
4. Create a DuckDNS subdomain and keep its token in the VM env file only. If using
   IPv4-only DNS, remove stale AAAA records yourself. The updater auto-detects IPv4;
   it does not manage AAAA records.

## Bootstrap and configure

Clone a reviewed ref to a temporary administrative checkout. From its root:

```bash
sudo env SSH_KEY_LOGIN_VERIFIED=yes bash infra/deploy/bootstrap.sh
```

Bootstrap is repeatable: it installs signed apt repositories for Node 24, Caddy and
PostgreSQL 17 clients; age, rclone, Poppler, jq, build tools and shellcheck; creates
non-root runtime/build users; copies scripts/units; enables security updates; and
creates env templates only when absent. It never fills credentials or enables
application/backup timers. It replaces UFW ingress on this dedicated VM with TCP
22/80/443. A persistent systemd iptables chain precedes OCI image REJECT rules,
preserves loopback/established traffic/ICMP, and drops other inbound traffic. It
preserves OCI's OUTPUT metadata rules. After changing/reloading UFW manually run
`sudo systemctl restart secretary-firewall` and recheck IPv4/IPv6 rules.

Edit with `sudoedit`:

| File (root:root, 0600) | Values |
| --- | --- |
| `/etc/secretary/api.env` | DB session/direct URL, Supabase URL/keys, exact frontend origins; `HOST=127.0.0.1`, `PORT=3001`; API integration tokens |
| `/etc/secretary/gateway.env` | `AI_PROVIDER=openai_compat`, provider endpoint/key/model IDs; `HOST=127.0.0.1`, `PORT=3002` |
| `/etc/secretary/duckdns.env` | subdomain and DuckDNS token |
| `/etc/secretary/caddy.env` | `SECRETARY_DOMAIN`, `ACME_EMAIL` |
| `/etc/secretary/backup.env` | see [backup.md](backup.md) before enabling timers |

API `AI_GATEWAY_TOKEN` must equal Gateway `GATEWAY_TOKEN` (at least 32 random bytes).
`SYSTEM_INTERNAL_TOKEN` must match on both sides. Generate secrets on the VM with
`openssl rand -hex 32`, paste with sudoedit, and never paste them into chat, Git,
command arguments, logs or frontend config. Use exact permitted CORS origins.
Gateway embedding/vector memory remains off until its model profile is validated.

Use Supabase's direct or **session** pooler URL (port 5432, `sslmode=require`) for
backup/archive; transaction pooling is unsuitable for the long archive transaction.
Percent-encode special characters in the DB password. Keep service/secret keys
server-side. systemd reads root-only env files before switching to `secretary`.

Clone the deployment checkout as root to `/srv/secretary/repository`. Use a read-only
repository credential (or public HTTPS), separate from runtime credentials. Keep
this checkout clean. Never put `.env` into the checkout/release.

```bash
sudo systemctl start secretary-duckdns
sudo systemctl enable --now secretary-duckdns.timer
sudo /usr/local/lib/secretary/deploy/deploy.sh REPLACE_REVIEWED_REF
sudo systemctl enable secretary-api secretary-gateway
sudo install -m 0644 /etc/caddy/Secretary.Caddyfile /etc/caddy/Caddyfile
sudo bash -c 'set -a; source /etc/secretary/caddy.env; caddy validate --config /etc/caddy/Caddyfile'
sudo systemctl enable caddy
sudo systemctl restart caddy
```

Ensure DNS points to the VM and TCP 80/443 reach it before Caddy starts; it obtains
and renews Let's Encrypt certificates automatically. Its Caddyfile proxies only
`127.0.0.1:3001`, including streaming. Do not add Gateway routes or ingress ports.

## Deploy, rollback, verify

`deploy.sh REF` fetches and pulls only that remote ref into a detached dedicated
checkout, exports a fresh release, runs `npm ci`, then builds contracts -> behavior
-> API as `secretary-build`. No dependency is added to the repository. After a
successful build it makes the release root-owned and switches `current` atomically,
restarts both processes and polls `curl -fsS http://127.0.0.1:3001/health`. Build
failure leaves the current services unchanged. Restart/health failure switches back
to the previous release and checks health again, while still returning non-zero.
On the first deployment there is no rollback release: services stop on failure.

No schema migration is executed by deployment. Application/schema changes must be
backward compatible with the previous release; code rollback cannot undo DB changes.
Keep old releases until rollback is no longer needed; releases are never auto-pruned.
To roll back manually, run deploy.sh with the previous reviewed commit SHA (must be
fetchable from origin), or restore `current` to the prior release during an outage.

```bash
sudo systemctl status secretary-api secretary-gateway caddy --no-pager
sudo journalctl -u secretary-api -u secretary-gateway -n 80 --no-pager
sudo ss -lntp
curl -fsS http://127.0.0.1:3001/health
curl -fsS https://REPLACE_SUBDOMAIN.duckdns.org/health
sudo systemctl list-timers 'secretary-*'
```

Confirm 3001/3002 listen only on `127.0.0.1`. From a different machine verify 443
works and 3001/3002 do not connect. Test login, a protected data request and an AI
request; `/health` alone does not prove authentication/provider/database readiness.
Confirm a reboot restores Caddy, both services, firewall and timers. Keep journal
output private: application errors may contain personal data.

## Rotate keys

For Supabase/AI/Drive credentials, issue the replacement, update root-only env or
rclone config, restart only the affected service, verify it, then revoke the old
credential. Rotate `GATEWAY_TOKEN`/`SYSTEM_INTERNAL_TOKEN` on both services together
in a short maintenance window. Rotate DuckDNS token in its env file and run the
oneshot. Keep an SSH session open, add/test a new SSH public key, then remove the
old public key from authorized_keys; do not rewrite sshd settings. For age keys see
backup.md: old archives still require their original private identity.

## Acceptance status

These are deployment artifacts, not evidence of a live deployment. No Oracle VM,
DuckDNS domain, public TLS renewal or real provider/production restart was tested
in this task. Local verification is recorded in [m7-m8-validation.md](m7-m8-validation.md).

References: [Caddy Ubuntu installation](https://caddyserver.com/docs/install#debian-ubuntu-raspbian),
[PGDG Ubuntu clients](https://www.postgresql.org/download/linux/ubuntu/),
[PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html).
