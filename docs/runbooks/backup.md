# M8 — GitHub Actions maintenance, encrypted backup and local recovery

This runbook replaces host timers with two repository workflows. The System API
and private Gateway remain in their single hosted container; the backup runner
connects directly to Supabase and Drive. The files prepare automation only:
the owner/coordinating session must configure the external accounts and secrets.

## Schedules and prerequisites

| Workflow          | Bangkok time  | UTC cron      | Manual trigger      |
| ----------------- | ------------- | ------------- | ------------------- |
| `maintenance.yml` | Daily 03:15   | `15 20 * * *` | `workflow_dispatch` |
| `backup.yml`      | Nightly 03:45 | `45 20 * * *` | `workflow_dispatch` |

The UTC schedule is on the previous UTC date. Both jobs share
`aria-cloud-data-<repository>` concurrency and never cancel an active run.
Maintenance polls API `GET /health` every five seconds for at most three minutes
to allow a sleeping container to wake. It then sends one authenticated
`POST /internal/maintenance`, accepts HTTP 200 only and prints validated JSON
counts. Cleanup queries Postgres, providing activity for the Supabase project;
monitor failures rather than assuming every scheduled run happened.

GitHub schedules run from the default branch and can be delayed; public
repositories can have schedules disabled after inactivity. After review/merge,
check the Actions tab and keep manual dispatch available. These are GitHub
scheduler constraints, not an exact-time guarantee:
[GitHub scheduled workflow documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Backup installs PostgreSQL client **17** from PGDG on `ubuntu-latest`, verifies
the repository signing-key fingerprint, and installs age/rclone plus lint tools.
It uses the Supabase **Session pooler** on port 5432 with `sslmode=require`
(or stronger verification), suitable for IPv4-only runners. Transaction pooler
port 6543 and direct DB hosts are rejected by the backup guard. See
[PGDG Ubuntu repository instructions](https://www.postgresql.org/download/linux/ubuntu/)
and [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres).

## GitHub repository secrets — names only

Create these after the coordinating session reviews the change. This work does
not create or change secrets.

| Secret                | Purpose                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `API_BASE_URL`        | Public HTTPS System origin, used by maintenance.                                                 |
| `MAINTENANCE_TOKEN`   | The System maintenance bearer token, at least 32 bytes.                                          |
| `BACKUP_DATABASE_URL` | Dedicated backup reader's Session-pooler URL with URL-encoded password and TLS.                  |
| `SUPABASE_URL`        | Source Supabase HTTPS origin.                                                                    |
| `SUPABASE_SECRET_KEY` | Server-only Storage read credential; the manifest is queried through Postgres.                   |
| `AGE_RECIPIENT`       | age **public recipient only**.                                                                   |
| `BACKUP_INDEX_KEY`    | Separate 32-byte random key encoded as 64 hex characters, for the operational incremental index. |
| `RCLONE_CONFIG`       | Entire rclone.conf for remote `drive:`, using the owner's OAuth client and `drive.file`.         |

There is **no age private-key GitHub secret**, no restore-drill workflow, and no
archive schedule. Production credentials are scoped to the actual backup step;
the earlier unit/lint step needs none. Derived DB fields and OAuth token values
are masked with GitHub workflow commands. Scripts do not use `set -x`, print SQL
rows/object names, or upload plaintext dumps as Actions artifacts. Private work
and temporary config are removed on success and failure.

## Create the Google OAuth client and rclone config

1. In the owner's Google Cloud project, enable Google Drive API.
2. Configure the OAuth consent/Google Auth Platform branding and audience for the
   owner's account. Publish the consent screen to **Production**, rather than
   leaving an External app in Testing.
3. Create a **Desktop app** OAuth client. Keep its client ID/secret for the next
   step; use this client rather than rclone's shared client.
4. On the trusted PC run `rclone config`. Create a remote named `drive`, backend
   `drive`, supply that client ID/secret, and select scope **`drive.file`**.
   Complete the browser consent with the owner's Google account.
5. Use `rclone config file` to locate the config. Keep a private offline copy;
   save the whole file as GitHub secret `RCLONE_CONFIG`.
6. Let `backup.sh` create `aria-backups-v2/sets`, `objects` and `archives`.
   Do not create the folder through the Drive website first: `drive.file` sees
   only items created by this OAuth client/rclone.

Google documents a seven-day refresh-token lifetime for External apps in Testing
with scopes beyond basic profile data. Production avoids that Testing expiry;
revocation/account policy can still require reauthorization.
[Google OAuth token expiry](https://developers.google.com/identity/protocols/oauth2#expiration).
For client creation and scope behavior see
[rclone's own-client instructions](https://rclone.org/drive/#making-your-own-client-id)
and [drive.file scope](https://rclone.org/drive/#drive-file).

Retention deletes exact old backup files with `--drive-use-trash=false`, so those
files do not keep occupying Drive trash. It never runs account-wide trash
cleanup or deletes files outside its own backup folder.
[rclone permanent deletion option](https://rclone.org/drive/#drive-use-trash).

## age identity and the incremental-index key

On the trusted PC, in a private recovery directory outside the repository,
generate an age identity:

```sh
age-keygen -o age-identity.txt
age-keygen -y age-identity.txt
```

The first file is private. Keep it offline in a password manager and/or a
protected printed recovery copy. Put only the second command's public recipient
in `AGE_RECIPIENT`. Never paste the private identity into GitHub or commit it.
Keep the same recipient across nightly runs. Test recovery before replacing it.

Generate the **separate** index key:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Save it as `BACKUP_INDEX_KEY` and keep a protected offline copy. Public-key age
encryption alone cannot decrypt last night's manifest on a GitHub runner. The
separate AES-256-GCM index lets the runner authenticate/read previous object
versions without receiving the age private key. This key reveals operational
metadata if compromised; it cannot decrypt the age-encrypted database or object
bytes. The full manifest, including names and SHA-256 values, also remains inside
the age-encrypted nightly archive. No plaintext manifest is stored on Drive.

A local restore uses the manifest inside the age archive and does not need
`BACKUP_INDEX_KEY`. Losing/rotating that key does require a new `BACKUP_ROOT` and
a fresh full baseline for future incremental backups; retain the old age
identity and old folder for recovery. Do not erase old sets to force a key change.

## Dedicated read-only backup role

An authorized database administrator can run this SQL manually; it is
documentation, not an applied migration:

```sql
create role backup_reader login password '<GENERATE_STRONG_PASSWORD>' bypassrls;
grant pg_read_all_data to backup_reader;
alter role backup_reader set default_transaction_read_only = on;
```

Then take the **Session pooler** connection string from Dashboard **Connect**,
replace its username with `backup_reader.<PROJECT_REF>` and URL-encode the new
password. Store it only as `BACKUP_DATABASE_URL`. Run `pg_dump` directly, not
`supabase db dump`, which can switch roles during export.

`BYPASSRLS` is necessary to dump every row. `pg_read_all_data` covers tables and
sequences; do not use `--enable-row-security` to make a failing dump look complete.
The read-only default prevents accidental SQL writes but is not a complete
revocation of inherited PUBLIC function privileges. Large objects need explicit
SELECT grants from their owners; the script fails rather than silently omitting
them. See the [Supabase backup-role guidance](https://supabase.com/kb/troubleshooting/pg_dump-fails-with-query-would-be-affected-by-row-level-security-policy).

The backup reads a consistent exported Postgres snapshot for pg_dump, row counts
and the first Storage inventory. It checks Storage inventory again after
downloads and fails without pruning if an object changed during the run.
Pause app/file writes during a retry when this check fires. The dump includes DB
schemas/data, not role passwords or app runtime secrets. Preserve deployment
configuration separately.

## Incremental format, verification and retention

Each completed set has a timestamp/UUID name and:

- `sets/<id>.tar.gz.age`: full Postgres custom dump, table counts, full current
  object manifest and internal file checksums, compressed then encrypted to age.
- `sets/<id>.index.enc`: authenticated/encrypted incremental metadata and monthly
  counters. The previous index is fetched from Drive before object planning.
- `sets/<id>.complete.json`: non-sensitive ciphertext hashes and completion time.
  It is uploaded last, only after verified uploads.
- `objects/<opaque-uuid>.age`: independently age-encrypted Storage object bytes.
  Multiple nightly manifests can reference the same unchanged version.

The object manifest records ID, name, version/etag, size, SHA-256 and encrypted
blob reference/hash. An unchanged fingerprint reuses its previous verified
object. New/changed objects are downloaded from `local-files`, hashed, encrypted,
uploaded, re-downloaded and ciphertext-hash checked. The nightly archive and
index receive the same roundtrip check. Failed uploads do not trigger retention.

After success, keep the newest **14 completed nightly sets**. Authenticate all
retained indexes and validate their blob references before any deletion. Delete
older completed sets and only object versions referenced by none of the retained
sets. An unchanged baseline can therefore survive well beyond 14 days.
Uncompleted uploads can remain after a failed run; inspect such ciphertext
orphans manually rather than treating them as recoverable nightly sets.

## Capacity warnings and egress budget

The job summary reports `pg_database_size` versus **500,000,000 bytes**, and
`local-files` metadata bytes versus **1,000,000,000 bytes**. Either at **80% or
above** emits a WARNING annotation. These decimal thresholds can be overridden
with `DB_QUOTA_BYTES` / `STORAGE_QUOTA_BYTES` for a different approved plan.
Storage usage covers the backed-up bucket; other buckets require checking the
project dashboard separately.

For a 30-day month, approximate backup Storage egress as:

`initial baseline + sum(new/changed object bytes each night)`.

For example, a 1 GB initial baseline and 10 MB changed daily for 29 later runs is
about **1.29 GB**. Re-reading unchanged objects is avoided. Month-to-date byte
counters survive nightly retention in the latest encrypted index. The summary
projects observed backup traffic to month end; early full baselines can make
that projection conservative.

**The 5 GB uncached egress budget also has other consumers.** A full DB dump is
still nightly. At 100 MB exported nightly, 30 runs are roughly 3 GB before
Storage/app traffic; at 500 MB they approach 15 GB. The summary includes
uncompressed dump bytes as a DB-wire proxy and a combined projection. This
proxy excludes protocol overhead and is not the provider's actual meter.
Drive upload verification does not re-download from Supabase. Local/real restore
downloads and normal Client/API traffic also consume their applicable budgets.
Review the actual Supabase meter; no script changes plan, billing or frequency.

## Local restore drill — private identity stays on the PC

Install Node 24, PostgreSQL client 17, age, rclone, jq/curl and Docker. On Windows
use WSL for the shell scripts. Load the remote config privately and export:

- `RCLONE_CONFIG` (local config-file path), `RCLONE_REMOTE=drive:` and
  `BACKUP_ROOT=aria-backups-v2`.
- `AGE_IDENTITY_FILE` pointing to the offline identity unlocked locally.
- `RESTORE_DATABASE_URL`, default local Postgres at `127.0.0.1:25432`.
- `RESTORE_SUPABASE_URL`, default `http://127.0.0.1:25431`.
- `RESTORE_SUPABASE_SECRET_KEY` from that **local** Supabase instance.
- `RESTORE_DB_CONTAINER`: the explicit local `supabase_db_<project-id>`.
- `RESTORE_CONFIRM=RESTORE-LOCAL` only after selecting the disposable target.
- `BACKUP_STATE_DIR`: a private scratch directory; on this Windows PC keep it on D:.

The target must already have compatible local Supabase schemas/migrations.
The drill **replaces data in the selected local target schemas**. URL validation
requires loopback and checks both DB and API ports against that project's DB
and gateway containers.
It never resets a remote project and does not run in GitHub Actions.

```sh
bash infra/backup/restore-drill.sh
```

It selects the newest completed set, verifies its ciphertext, decrypts locally,
checks archive entries/file hashes, and verifies every encrypted object before
touching the DB. It restores data using the selected local container's admin,
uploads object bytes to local Storage, downloads them again, compares SHA-256,
and checks snapshot table counts for public/app_private/ai_worker_private/auth/
storage. Restore scope is the backed-up application data and `local-files`;
managed service configuration/role passwords need the separately retained setup.
A failed object upload can leave a partially restored local target; correct the
local failure and rerun the drill before using that target. App smoke testing is
a separate acceptance step.

## 80% warning to manual archive

There is no archive cron/workflow. Notes and personal memory are **never
archived**. Stop overlapping local backup/archive/restore operations yourself;
GitHub's concurrency group cannot serialize a command on the PC.

1. Review DB/Storage/egress warnings and the rows proposed by `--dry-run`.
2. Run a new verified backup for the **same Bangkok calendar day** and wait for
   completion. The archive command re-downloads/checks that set before proceeding.
3. On the trusted PC, set `DATABASE_URL` to a separately authorized
   **write-capable** server connection; retain the backup remote/index config and
   `SUPABASE_URL` so the same-day gate matches the source. Set `DB_QUOTA_BYTES`.
4. Review, then explicitly confirm only when satisfied:

```sh
bash infra/backup/archive.sh --dry-run
bash infra/backup/archive.sh --confirm ARCHIVE-AFTER-VERIFIED-BACKUP
```

Eligible data is terminal-run events/receipts and whole run-free conversations
older than 180 days, plus completed tasks and ended events older than one year.
Active runs, conversations referenced by runs, unfinished tasks, ongoing events,
notes and memory stay. SQL freezes candidate rows under locks, writes an
age-encrypted archive, verifies a Drive roundtrip, then deletes those exact rows
in the held transaction. Failed encryption/upload/checksum rolls back.

A manual archive restore also requires a verified backup from the same day,
the offline age identity, an authorized writer, and explicit confirmation:

```sh
bash infra/backup/archive-restore.sh archive-TIMESTAMP-UUID.jsonl.gz.age --confirm RESTORE-ARCHIVE-AFTER-VERIFIED-BACKUP
```

It checks schema shape, preserves timestamps/version and leaves existing primary
keys unchanged. Deleting rows may not immediately shrink allocated DB size;
review reclaim/vacuum needs separately. Object history is collected by nightly
retention; this archive does not delete current Storage files.

## Verification commands and coordinator handoff

Local validation completed on **2026-11-03 (Asia/Bangkok)**:

- Seven unit checks passed, including wake/retry failure handling, authenticated
  index tampering, session-pooler/TLS guards and the exact 80% warning boundary.
- actionlint **1.7.12**, shellcheck **0.8.0**, JavaScript lint and formatting passed.
- The full isolated Supabase integration passed with PostgreSQL client **17.11**,
  Supabase CLI **2.109.0**, Node **24.18.0**, age **1.0.0** and rclone **1.53.3**.
- Real backups downloaded **2**, **0**, then **1** Storage objects. Sixteen
  successful sets exercised retention at **14**, including collection of an old
  object version only after its last retained reference expired.
- Wrong recipient/index keys and a corrupted remote index failed before pruning;
  missing archive confirmations were rejected.
- The restore drill recovered **51 tables** and **2 objects**, with matching row
  counts and SHA-256 hashes, without the incremental-index key. A separate fresh
  local-stack recovery also passed. Disposable test containers/volumes were
  stopped/removed; no real Drive or hosted Supabase was used.

These checks qualify the local pipeline. Google OAuth/Drive access, the real
read-only role, deployment endpoint and scheduled runs need the owner's setup
and a first live acceptance run.

```sh
npm run test:backup
npm run test:backup:lint
npm run test:backup:integration
```

Lint needs actionlint 1.7.12 and shellcheck. Integration needs Docker, Supabase CLI,
Node 24 and the Linux tools. On this Windows PC its scratch is under
`D:/GF_web_APP/.cache`. The harness starts/stops only a random disposable local
Supabase project, uses a generated throwaway age identity and rclone's **local**
remote, and skips cleanly when prerequisites are absent. It never reads a live
project's credentials. Linux/Actions can run the same test when local Supabase
tools are installed.

For Windows, supply `BACKUP_LINUX_NODE` if Node 24 in WSL is elsewhere; the tested
default is `/mnt/d/GF_web_APP/.cache/m8-tools/node`. This native Linux executable
can be extracted from the already approved Node image without installing into
the app project. WSL can use the Windows `docker.exe` for the validated local
restore if Linux Docker integration is unavailable.

The coordinating session must review/merge these files to the repository's default
branch, prepare the named secrets plus the read-only role, and complete the
owner's Drive OAuth Production setup. Confirm a first real backup and an
offline-key restore before relying on the schedule. This work does not push,
create cloud resources, create secrets, or run a live backup/archive/restore.
