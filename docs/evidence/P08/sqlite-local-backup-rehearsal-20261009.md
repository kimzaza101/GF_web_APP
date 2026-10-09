# Synthetic local SQLite backup/restore rehearsal

- Date: 2026-10-09 (Asia/Bangkok)
- Status: **PASSED — synthetic rehearsal only**
- Utility: `scripts/sqlite_local_backup.py`
- Scope: a newly created synthetic SQLite database under the Git-ignored D: workspace cache. No existing application database, Supabase credential, hosted database, model store, or user data was opened or changed.

## Method

The dependency-free Python utility uses `sqlite3.Connection.backup()` to make a consistent online snapshot, including committed rows still present in a live WAL. It protects the snapshot in 64 KiB chunks with Windows DPAPI `CryptProtectData` using the current-user scope and UI-forbidden flag. Chunk index/count/size are bound as DPAPI optional entropy; a SHA-256 digest is checked after decrypt. Restore validates the decrypted database, runs the SQLite online backup API into a new file, and refuses to overwrite an existing destination. All database, encrypted backup, restore, and temporary paths are restricted to D:; `self-test` additionally requires a workspace `.cache` or `.local-user` directory.

The rehearsal command was:

```powershell
python scripts/sqlite_local_backup.py self-test --work-root D:\GF_web_APP\.cache\sqlite-backup-rehearsal
```

For this run, `TEMP` and `TMP` pointed to that ignored D: directory and Python bytecode writes were disabled. The self-test created and removed its own uniquely named temporary sandbox.

## Results

- Python: `3.14.6`; SQLite: `3.50.4`
- A live WAL was present during backup; snapshot encrypted in 5 DPAPI chunks.
- Source and restored synthetic rows: `3` and `3`; canonical row hashes matched.
- `PRAGMA integrity_check`: `ok`; `PRAGMA foreign_key_check`: no violations.
- Encrypted container did not contain the synthetic plaintext marker.
- A second restore to the already existing destination was rejected, and the destination file hash stayed unchanged.
- Temporary sandbox was removed after the rehearsal.

| Artifact | Bytes | SHA-256 |
|---|---:|---|
| SQLite online snapshot | 290,816 | `1cc8c12a018eecfa32a9f57ec5fbe1d97abe0ea360bbbe08f0b0552795d6ddcd` |
| Encrypted DPAPI container | 292,042 | `98e3498ba179edb7804cb4cc77a8a1a03933c6d3cf7fb54b4d68be9baecc0b4b` |
| Canonical synthetic rows | 3 rows | `064cab6b964991ef75bf59fc5fe9146d1a5e129f623ad49c3fd6636d6dae7988` |

## Limits and recovery considerations

This proves only the utility's synthetic local roundtrip on this Windows user profile. It is **not** a production backup, a backup of an existing local database, a hosted Supabase backup, a migration/cutover rehearsal, or evidence that P08/G08 passed. Current-user DPAPI backups depend on the same Windows user/profile and its DPAPI master keys; they are not portable recovery media for a different account or machine. Define a recovery/key-migration strategy before relying on these backups operationally.

The active SQLite database is not encrypted by this utility. SQLite's online backup API creates a short-lived plaintext snapshot in the caller-selected D: temporary directory before DPAPI protection; cleanup removes the file but does not promise forensic erasure from SSD storage. Keep that directory access-controlled and D-resident, and decide disk encryption and backup retention as part of the separate local-data/Memory design. No application or hosted data was migrated or dual-written. The rehearsal removed its temporary sandbox; its caller-created ignored work-root directory remains empty because the environment blocked the requested directory-removal command before execution.
