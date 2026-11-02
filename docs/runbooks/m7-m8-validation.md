# M7/M8 delivery and validation — 2026-11-02

Branch: `codex/m7-m8-deploy-backup`, created from `migration/cloud` at
`013ba489f9f5dda3c652af846ad7784f369597c1`.
Isolated worktree: `D:\GF_web_APP-m7-m8`. The original worktree and the other agent's
API changes were not modified. No merge or push was performed. The final commit SHA
is supplied in the delivery message and can be read with `git rev-parse HEAD` here.

## Commands and observed exit codes

Commands below ran in the isolated worktree, using WSL Ubuntu for Bash. Local
credentials were supplied through process environment from the local Docker stack,
without printing or checking them into any file. All mutation fixtures were in an
ephemeral database `secretary_m8_*`, dropped with FORCE by the test cleanup. The
shared `postgres` database was read for dump/inventory only; its rows were not reset,
archived, deleted or seeded.

| Command/check | Final exit | Observation |
| --- | ---: | --- |
| `git worktree add -b codex/m7-m8-deploy-backup D:/GF_web_APP-m7-m8 migration/cloud` | 0 | Dedicated branch/worktree created |
| `docker port supabase_db_gf-web-app 5432/tcp` | 0 | Published DB port **25432**, IPv4 and IPv6 |
| `find infra/deploy infra/backup -name '*.sh' -print0 \| xargs -0 -n1 bash -n` | 0 | All 12 Bash scripts parsed |
| `find infra/deploy infra/backup -name '*.sh' -print0 \| xargs -0 shellcheck -x` | 0 | All 12 scripts passed, including generated-wrapper annotation |
| `bash infra/backup/tests/config-checks.sh` | 0 | Percent-encoded URI/IPv6 parsing, newline object-name encoding and rejection of broad Drive scope |
| `bash infra/backup/archive.sh --dry-run` with local environment | 0 | Real Supabase local, all six table counts and skip count shown, no upload/delete |
| `bash infra/backup/tests/local-integration.sh` | 0 | Full successful final integration run; details below |
| `caddy fmt --overwrite /work/Caddyfile` in disposable `caddy:latest` container | 0 | Formatted checked-in Caddyfile |
| `caddy validate --adapter caddyfile --config /work/Caddyfile` in disposable container with `--network none` and non-secret validation domain/email | 0 | Valid configuration, only upstream `127.0.0.1:3001` |
| `git diff --cached --check` and staged-path allowlist check | 0 | Clean diff; all 35 added files confined to the three allowed prefixes |

The final integration run used Bash 5.1.16, ShellCheck 0.8.0, PostgreSQL clients
17.11, age 1.0.0 and rclone 1.53.3 (Ubuntu package reports DEV). The source local
Supabase database image is PostgreSQL 17.6.1. These are workstation test versions,
not a claim about installed Oracle VM packages.

Earlier development checks returned 1 for ShellCheck findings and were fixed.
An initial environment connection attempt returned 1 because libpq does not expand
a URI supplied through PGDATABASE; the helper now decodes DATABASE_URL into libpq
environment fields without placing passwords in command arguments/files. Initial
full-dump restore attempts returned 1 on Supabase-managed pg_cron and realtime
privileges. The successful isolated DB test restores public/app_private/auth/storage
and the supporting ai_worker_private schema with required extensions; it does not
claim a successful full managed-cluster restore. A test assertion originally assumed
the shared source had no receipts; it now asserts only its own receipt fixtures.

## Integration evidence

The checked-in test executes real PostgreSQL 17, age, rclone local backend and the
local Supabase Storage API. It generates temporary test encryption keys outside the
repository and removes keys/plaintext/dumps/remote test files during cleanup.

Passed:

- `backup.sh` against real Supabase local: whole-DB custom dump, private bucket
  inventory, tar, age encryption, rclone upload/download and ciphertext SHA256.
  The actual bucket contained **0 objects**, so downloading nonempty object bytes
  was **not** validated. Decryption, internal SHA256s and `pg_restore --list` passed.
- Restored application/auth/storage data/schema from the custom dump into an empty
  temporary database with the source cluster's roles/extensions available.
- Nonempty historical fixtures: exactly one candidate in each of six archive
  tables, and exactly one skipped old conversation with run references. A recent
  message, active run, unfinished task and ongoing event stayed out of the selection.
- Dry-run left full-row snapshots unchanged.
- Invalid age recipient: non-zero failure, full-row snapshots unchanged.
- Deliberately corrupted rclone roundtrip download: non-zero SHA256 failure,
  full-row snapshots unchanged, no archive DELETE committed.
- Backup checksum failure preserved all old verified sets. A subsequent successful
  backup reduced the verified set count to exactly **14**, leaving unverified
  interrupted uploads uncounted and untouched.
- Verified archive removed only the selected rows. Runs, the skipped whole
  conversation/messages, notes, pending reminder and other ineligible rows remained.
- `archive-restore.sh` restored the archived rows. Full JSON snapshots matched
  before archive, including task timestamps/version, JSON string content, backslash,
  newline and Thai text. A second restore was idempotent and matched again.

The Drive backend scope check requires `type=drive`, `scope=drive.file`; the test
explicitly uses the isolated `m8local:` local backend exemption. It is not a Google
Drive OAuth, upload/download, quota or retention test.

## Not tested / release gates

- Oracle ARM VM provisioning, bootstrap idempotence on Ubuntu ARM, package install,
  SSH/firewall persistence, systemd hardening at runtime, Node builds, service
  restart/health rollback, public DNS/DuckDNS token, HTTPS issuance/renewal and reboot.
- Actual Google OAuth, Drive drive.file authorization and refresh, upload/download,
  trash/retention and account quotas/egress. These require the user's Drive setup.
- Download/upload of nonempty Storage objects, current hosted sb_secret key behavior,
  and coordinated database-plus-Storage recovery while writers are paused.
- `restore-drill.sh` with **actual isolated Supabase CLI db reset** and
  `supabase_admin` loading was not run. The shared local project was deliberately
  protected. The included runbook/script prepares this drill, but does not prove it
  completed. Nonempty `restore-objects.sh` and a cloud disaster restore were not run.
- Live provider requests, authenticated API -> Gateway flow and the final M3 Linux
  grant-key/Postgres port. At the base commit production startup still uses Windows
  DPAPI; select a completed Linux-compatible ref before deployment.
- Real cloud archive commit under network interruption, lock contention and service
  timeout. Remote checksum/encryption failure gates were tested locally. A network
  failure at COMMIT can leave an uncertain outcome; the verified archive is retained.

## Created files

All 35 files are under the three authorized prefixes; no application, package,
Supabase migration, Gateway, root dependency/lockfile or Vercel file was changed.

```text
infra/deploy/
  .gitattributes
  Caddyfile
  api.env.example
  bootstrap.sh
  caddy.env.example
  deploy.sh
  duckdns-update.sh
  duckdns.env.example
  firewall.sh
  gateway.env.example
  systemd/secretary-api.service
  systemd/secretary-duckdns.service
  systemd/secretary-duckdns.timer
  systemd/secretary-firewall.service
  systemd/secretary-gateway.service
infra/backup/
  .gitattributes
  archive-delete.sql
  archive-restore.sh
  archive-select.sql
  archive.sh
  backup.env.example
  backup.sh
  common.sh
  restore-drill.md
  restore-drill.sh
  restore-objects.sh
  systemd/secretary-archive.service
  systemd/secretary-archive.timer
  systemd/secretary-backup.service
  systemd/secretary-backup.timer
  tests/local-integration.sh
  tests/config-checks.sh
docs/runbooks/
  backup.md
  deploy.md
  m7-m8-validation.md
```
