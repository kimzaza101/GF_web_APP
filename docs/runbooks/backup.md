# M8 — encrypted backup and quota archive

Daily backup at 02:00 Asia/Bangkok; quota archive at 03:00. A shared nonblocking
lock prevents overlapping backup/archive/restore jobs. An overlapping job fails
non-zero instead of racing. Check failed units; no external alert service is wired.

## Configure age and Drive yourself

On a trusted **workstation**, install age, run `age-keygen -o secretary-age.key`,
and keep that private file offline with a second safe copy. Put only the displayed
public recipient in VM `/etc/secretary/backup.env` as `AGE_RECIPIENT`. Never copy
the private key to the VM. To rotate, change the recipient for new backups and keep
old private identities until every archive/backup encrypted to them has expired.

On the workstation run `rclone config`, create `secretary-drive` of type `drive`,
and explicitly choose **drive.file** scope (the option described as access only to
files created by this app). Complete OAuth yourself in the browser. For a headless
VM use rclone's documented remote authorization flow with the same OAuth client and
scope; transfer the resulting config securely, never through Git/chat. The folder
and its contents must be created by this authorized rclone client; drive.file does
not grant access to arbitrary pre-existing folders. The scripts reject remote configs
unless `type=drive` and `scope=drive.file`. The integration test explicitly allows
only its dedicated `m8local:` local backend via `ALLOW_LOCAL_RCLONE_TEST=true`.
Use the same OAuth client when
authorizing the restore workstation. Do not change the scope to `drive`.

Install config as `/var/lib/secretary-backup/rclone.conf`, owner `secretary:secretary`,
mode 0600. The directory must be 0700 and writable by secretary because rclone
refreshes OAuth tokens. Fill `backup.env` from the example (root:root 0600). Set
`DATABASE_URL` to a direct/session Postgres connection, `SUPABASE_URL` and a
server-only secret/service-role key for private Storage reads. `RCLONE_REMOTE` is a
remote name ending in `:`, and `BACKUP_ROOT` is a single directory name.
`DB_QUOTA_BYTES` is a positive byte count; explicitly check your project's actual
quota before setting it. The example 524288000 means 500 MiB, not a discovered quota.

The scripts need Bash, PostgreSQL **17** clients, age, rclone, curl, jq, GNU coreutils,
tar/gzip and flock. Bootstrap installs them; no npm backup dependencies are used.

```bash
sudo systemctl start secretary-backup
sudo journalctl -u secretary-backup -n 60 --no-pager
sudo systemd-run --wait --pipe --collect --uid=secretary \
  --property=EnvironmentFile=/etc/secretary/backup.env \
  /usr/local/lib/secretary/backup/archive.sh --dry-run
sudo systemctl enable --now secretary-backup.timer secretary-archive.timer
```

OAuth is intentionally a user step; do not enable timers until the first backup
roundtrip and a restore drill succeed with your actual Drive account.

## What is backed up

`backup.sh` makes a custom-format `pg_dump` of the whole database (without owner/ACL
commands), queries **all** `storage.objects` rows for private bucket `local-files`
directly in SQL (no REST page limit), and downloads each object's bytes via Storage
API. Object filenames in the backup are opaque UUIDs; `objects.jsonl` maps them to
their original names, metadata and versions. A before/after inventory comparison
rejects a changing bucket, and per-file SHA256s protect the decrypted contents.
The tar is encrypted with age before any upload. rclone uploads the ciphertext,
downloads it into a separate file and compares SHA256. Only then is a verified
`.sha256` marker written and retention attempted. Failures before that point never
prune existing backups. Interrupted uploads without markers are not counted or
automatically removed. Retention keeps the newest **14 verified sets**; it never
prunes archives. Drive deletions use rclone's default trash behavior; partial
retention failure is reported non-zero and may require repairing incomplete old
sets before the next prune. Do not manually delete files in a verified set.

`pg_dump` gives a consistent DB snapshot, but DB metadata and HTTP Storage bytes do
not share an atomic cross-service snapshot. For a guaranteed coordinated restore,
pause ALL writers (API, clients uploading directly, workers/admin operations) for
the backup window. The two inventory checks detect persistent concurrent Storage
changes; they cannot prove there were no transient writes. Budget local disk for
dump + object bytes + tar + ciphertext + downloaded ciphertext, and Drive space/
egress for 14 sets. A full near-quota backup every day can exceed free egress or
Drive storage even though the software is free; monitor actual usage and failures.

## Archive policy and safety

`archive.sh --dry-run` always prints candidate row counts and skipped conversation
counts without upload/delete, even below quota. The daily non-dry run does nothing
unless `pg_database_size(current_database())` is **strictly greater than 80%** of
`DB_QUOTA_BYTES`.

| Table | Eligible rows |
| --- | --- |
| rev4_run_events / rev4_tool_receipts | Parent run completed/failed/cancelled, terminal/updated timestamps and row timestamp older than 180 days |
| rev4_messages / rev4_conversations | Entire conversation last updated >180 days; no recent message and **no referencing rev4_runs** |
| tasks | done, completed and last updated >1 year |
| events | coalesce(end_at,start_at) >1 year in the past |

The user approved skipping the **whole** conversation when any run references it:
current schema has a non-cascading FK from rev4_runs. Runs are not in the archive
allowlist. This preserves referential integrity and can leave many old conversations
in the DB; `skipped_conversations_with_runs` makes that explicit. Notes, every
memory_* table, profiles, and reminders (including pending reminders) are never
archived or deleted. No automatic VACUUM FULL/shrink is performed. Deletes free
space for reuse; `pg_database_size` may stay high and future runs may still exceed
the threshold. Schedule any physical reclamation separately with the DB owner.

For a real archive the script holds write-blocking locks on the seven runtime/
business tables in **one transaction**, captures one cutoff time and freezes full
row sets in temporary tables. It exports line-delimited JSON, gzips, age-encrypts,
uploads, downloads and verifies SHA256, then deletes only those exact frozen rows
in that same transaction. Locks prevent new messages/runs/edits from invalidating
the selection. The six DELETEs commit together. Failures, SIGTERM or upload timeout
roll back the transaction; an already verified remote archive remains for recovery.
The archive service has a 14-minute limit and DB idle-transaction timeout 15 minutes.
Expect API writes to wait during archive; run in a quiet window. New external
cascading FK actions are rejected before exporting. A network failure during COMMIT
can make the outcome uncertain: inspect DB and the retained verified archive before
retrying. Do not assume a missing success message means COMMIT did not happen.

## Restore an archive

Use a trusted workstation with the original age private identity, rclone OAuth,
`DATABASE_URL` for the intended destination, and the same backup root/remote.
The original auth users and runs must exist for referenced archived rows.

```bash
export AGE_IDENTITY_FILE=/REPLACE_OFFLINE_KEY_LOCATION/secretary-age.key
bash infra/backup/archive-restore.sh archive-REPLACE_TIMESTAMP-REPLACE_UUID.jsonl.gz.age
```

The script verifies the downloaded ciphertext checksum, decrypts, validates its
format/allowlist and schema columns, then inserts parents before children in one
transaction with **ON CONFLICT DO NOTHING**. Repeating restore keeps existing rows.
Business insert triggers are temporarily disabled within the transaction so old
timestamps/versions survive; the original trigger modes are restored. Use a DB
owner capable of that operation. It does not overwrite newer data or recreate
missing users/runs. A schema mismatch fails before any commit.

## Restore a full backup

Work on an isolated Supabase local stack first; follow
[restore-drill.md](../../infra/backup/restore-drill.md). Download ciphertext and its
SHA256 sidecar with `rclone copyto`, compare SHA256, decrypt with the workstation's
age identity, then extract into a private empty directory. Verify `SHA256SUMS`
before restoring. Use only backups from your trusted source: a PostgreSQL dump can
contain executable SQL.

For a cloud disaster, coordinate with the DB owner to restore application schema,
auth data, storage metadata and required extensions to a fresh compatible Supabase
project using the official migration guidance. The included drill restores data to
the schema built by the repository's migrations; it is **not** a blanket restore
over a live project. `restore-objects.sh VERIFIED_DIRECTORY` uploads original bytes
to the destination's private `local-files` bucket, then downloads/compares every
object. Supply destination `SUPABASE_URL` and secret key. API upsert may generate new
storage metadata IDs/versions; application references use object paths. Verify file
access through the application after restoring. Never use `--clean` against the live
Supabase DB or reset the shared local stack during another agent's work.

References: [rclone Drive scopes/OAuth](https://rclone.org/drive/#scopes),
[Supabase backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore),
[Supabase key migration](https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys).
