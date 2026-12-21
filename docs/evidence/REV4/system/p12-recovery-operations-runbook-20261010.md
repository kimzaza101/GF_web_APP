# Rev4 local recovery operations runbook (draft)

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **operator procedure drafted; not a production recovery qualification; R2/G12 remain NOT PASSED**.
- Data safety: no live database was opened, backed up, restored, or changed while preparing this runbook.

## Current live backup/restore verification — 2026-10-12 12:31 ICT

A fresh SQLCipher snapshot of the configured PC database was wrapped in a current-user DPAPI container and restored to a new staging path. The unwrapped SQLCipher bytes and SHA-256 exactly match the backup metadata. Restore validation reported schema version 6, `integrity_check=ok`, and zero foreign-key errors. A read-only logical comparison against the active source matched the schema and row counts/hashes for all 42 tables. The four business tables currently contain zero rows. The staging database is separate from `LOCAL_DB_PATH`; no cutover occurred. The local-data ACL check passed afterward for 37 objects, the backup has the inherited restricted ACL, and the backup/restore temp roots contain no leftover files. Full evidence is in [the 12:31 rehearsal record](local-db-backup-restore-rehearsal-20261012T1231-ict.json).

This closes only a same-Windows-user local snapshot/restore rehearsal. DPAPI recovery still depends on the current account and machine profile; independent recovery custody, non-empty owner-source reconciliation, restore under another recovery principal, and rollback after writes remain open.

## R2 export procedure correction — 2026-10-12

The R2 procedure below records an earlier draft. Use the current Owner-filtered path in `scripts/export-r2-business-data.ps1`: it authenticates through the linked Supabase CLI session, queries exactly one Owner and the four reviewed tables, verifies before/after snapshot hashes, renders a bounded data-only COPY file, and encrypts it with AES-256-GCM. It does **not** require the Supabase database password or `pg_restore`. `-ValidateOnly` exercises query/format validation but deliberately does not create an encrypted archive. The 2026-10-12 validation found one Owner profile and zero Tasks, Events, and Notes; no encrypted archive was created. See [the Owner-scoped validation record](r2-owner-export-validation-20261012T1024-ict.json).

To create a current encrypted archive, run the updated export script in a visible PowerShell session with the Owner Auth email and let the owner enter a new passphrase at the hidden prompt. Do not resume an older process waiting for a database password; that process predates the current Owner-filtered implementation. The resulting archive still requires review and an isolated restore/reconciliation before any canonical cutover.

## Synthetic tool verification (2026-10-10)

`python scripts/sqlite_local_backup.py self-test --work-root D:\GF_web_APP\.cache\test-dbs` passed on Windows with Python 3.14.6 / SQLite 3.50.4. The harness copied three synthetic rows, including Thai text, from a source that had a live WAL; produced a five-chunk DPAPI container; restored to a new path; matched logical and snapshot hashes; passed SQLite integrity and foreign-key checks; rejected overwrite; found no plaintext marker in the container; and removed its temporary sandbox. Machine-readable results are in [p12-backup-restore-synthetic-20261010.json](p12-backup-restore-synthetic-20261010.json).

This proves only the current-user DPAPI wrapper and SQLite online-backup/restore mechanics on synthetic rows. It does not qualify the application's production schema, encrypt the live database/WAL, prove recovery under another identity, or pass R2.

## SQLCipher and application-tool verification (2026-10-10)

The focused Windows suite now passes **6/6** in `scripts/rev4-database-encryption.test.mjs`: SQLCipher page encryption with FTS5/WAL, fail-closed key policy, wrong-key and plaintext rejection, DPAPI key-file round-trip, key-init refusal on existing DBs, pairing/session CLI access to an encrypted database, and an application-shaped encrypted snapshot wrapped/restored through the current-user DPAPI container. The end-to-end case initializes a real transient DPAPI-protected key file, stores a synthetic Note, confirms the backup contains neither the SQLite plaintext header nor the marker, restores to a new path, reopens it with the same protected key, and confirms the Note and SQLCipher header. Test files were removed afterward.

Encrypted snapshot creation uses SQLite `VACUUM INTO` through the configured SQLCipher connection and validates the output before DPAPI wrapping. Restore unwraps to a staging file that remains SQLCipher encrypted, checks integrity and foreign keys with the Node driver, and publishes only a new encrypted database path. This is still synthetic/current-Windows-user evidence; it does not prove the production database key is initialized, separately protected recovery, live data backup, retention, rollback, D: volume encryption/ACLs, or R2/G12. The older `sqlite_local_backup.py backup/restore` commands use Python's standard SQLite driver and are for plaintext synthetic SQLite only; do not use those commands with the encrypted application DB.

## Preconditions

1. Confirm the exact `LOCAL_DB_PATH`, backup destination, restore destination, and temporary directory with the machine owner. All database, backup, and staging paths must be on D:.
2. Keep the API stopped during any planned restore or writer change. Confirm that the API process you stop is the one you started; do not terminate shared Ollama or other unrelated processes.
3. Use a new, non-existing destination for every snapshot and restore. The encrypted workflow refuses overwrite and restores to a new SQLCipher database file.
4. Current backups are protected with Windows DPAPI for the current user. This is not separate recovery-key custody and does not prove recovery under another account or machine.
5. Retention and purge policy is not frozen. Do not automatically delete old backups or tombstones.

## Database schema version

New local databases set SQLite `PRAGMA user_version=2` in the same immediate transaction that creates the schema. Version 1 databases are transactionally migrated from the non-unique task-idempotency index to a partial unique `(user_id, idempotency_key)` index. The API refuses to modify an existing database whose user_version is zero and refuses databases with a version newer than the application supports. This does not migrate the plaintext legacy database; use a new encrypted target and the protected R2 importer.

## R2 business snapshot import (implementation; production gate remains open)

`npm run local:r2:import` requires a completed encrypted export, its matching `.sha256` and `.manifest.json` sidecars, PostgreSQL 17.11 tools, a current-user DPAPI key file, and a new target beneath `D:\GF_web_APP\.local-data\r2-imports`. The command verifies the export hash, project reference, unchanged before/after source counts, protected ACLs and an archive TOC containing only `profiles`, `tasks`, `events`, and `notes`. It prompts for the encryption passphrase without echoing it, writes decrypted archive/staging files only in temporary D: directories restricted to the current user and SYSTEM, stages `pg_restore` COPY output, then validates and imports the four tables in one SQLite transaction. It compares row counts and per-table hashes, reads rows back, checks Notes FTS5, and runs SQLite integrity and foreign-key checks. Existing DB/WAL/SHM files and the legacy DB path are rejected. Handled completion/errors clean up the tool-owned temporary directories; a cleanup failure reports the exact paths, while the target DB is never deleted automatically after an error.

Create a new DPAPI key only after choosing the exact new target and key paths:

```powershell
$env:LOCAL_DB_PATH = "D:\GF_web_APP\.local-data\r2-imports\local_secretary.db"
$env:LOCAL_DB_KEY_PATH = "D:\GF_web_APP\.local-data\r2-imports\local_secretary.key.dpapi"
npm run local:db-key:init
```

Then, in a visible terminal, run the importer with the exact encrypted filename produced by the protected export:

```powershell
npm run local:r2:import -- `
  --encrypted-dump "D:\GF_web_APP\.cache\r2-business-export\supabase-business-<stamp>+0700.pgdump.enc" `
  --target-db "D:\GF_web_APP\.local-data\r2-imports\local_secretary.db" `
  --key-file "D:\GF_web_APP\.local-data\r2-imports\local_secretary.key.dpapi"
```

The importer reports counts and hashes only. Keep Supabase canonical and do not point the running API/client at this target until the protected source reconciliation, encrypted backup/restore, rollback, D: ACL/recovery and mobile/overlay gates are reviewed. This CLI currently has synthetic importer coverage only; it has not processed a real export. The export PowerShell already waiting at the hidden DB-password prompt predates the manifest-sidecar change, so its output will not satisfy this CLI's manifest requirement. Leave that process alone; if it produces an archive, a fresh run of the updated export script is required before this importer can accept it.

## Read-only checks

`npm run system:diagnostics` reports local DB/WAL/SHM file sizes, volume headroom, and—when configured—metadata for direct-child `.dpapi` backups. Configure `LOCAL_BACKUP_DIR` and `LOCAL_BACKUP_MAX_AGE_HOURS` in the ignored runtime environment before relying on its overall status. A fresh status means only that a matching file's modification time is within the chosen threshold; it does not prove decryption or integrity.

For direct HTTP checks, `GET /health` means the API process is answering and `GET /ready` means its local SQLite `SELECT 1` probe passed. Neither endpoint establishes Gateway, model, TTS, overlay, backup, or native-device readiness.

## Create a protected SQLCipher snapshot

Initialize a new protected key only for a new, empty database path with `npm run local:db-key:init`; that command refuses to place a new key beside an existing database or sidecar. The live repository's `.local-data` may contain an older plaintext database, so inspect the exact target and use the separate migration/export gate instead of this initializer for existing data.

With the API stopped, substitute reviewed absolute D: paths and a new timestamped destination:

```powershell
$env:LOCAL_DB_PATH = "D:\<approved-data-root>\local_secretary.db"
npm run local:db:backup -- backup `
  "D:\<approved-backup-root>\local_secretary-<timestamp>.dpapi" `
  "D:\<approved-temp-root>"
```

Record the returned database/container hashes and DPAPI scope in the protected operations record. The SQLCipher snapshot stays encrypted before, during, and after the extra current-user DPAPI container layer. Both layers depend on the same Windows user profile; neither is a separate recovery copy.

## Restore rehearsal to a new path

Never restore over the live database. Stop the API, choose a new restore destination and a D:-resident temporary directory, then run:

```powershell
npm run local:db:backup -- restore `
  "D:\<approved-backup-root>\local_secretary-<timestamp>.dpapi" `
  "D:\<approved-recovery-root>\restore-check-<timestamp>.db" `
  "D:\<approved-temp-root>"
```

The tool validates container authentication/hash, SQLCipher integrity, and foreign keys, then publishes a new encrypted database file using the configured DPAPI key. It does not restore over the live database, and it cannot recover on another profile without a separately protected recovery-key procedure. The `python scripts/sqlite_local_backup.py backup/restore` pair remains a plaintext-SQLite synthetic workflow and must not be used for the encrypted application DB.

## Before any production recovery or cutover

- Reconcile source and target counts, stable IDs, owners, timestamps, task idempotency pairs, event ordering, and Thai FTS results against the protected export.
- Rehearse restore under a separately protected account/device, replay deletion tombstones before serving, and test rollback after at least one local write.
- Freeze the retention window and deletion audit behavior; verify backup freshness and restore point objectives.
- Verify private-overlay HTTPS with notebook and physical mobile on cellular, then confirm unauthenticated and revoked sessions fail closed.
- Keep Supabase as canonical writer until the approved maintenance/export/import/reconcile/backup/rollback/switch sequence is evidenced. Do not dual-write.

These steps are prerequisites, not evidence that any live export, restore, rollback, overlay, or cutover has occurred. The latest synthetic importer evidence is in [P12 R2 business import implementation](p12-r2-business-import-implementation-20261010.md).
