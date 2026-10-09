# R2 deletion and restore replay rehearsal

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **13/13 synthetic checks passed; D13 remains Proposed**
- Script: `scripts/r2_deletion_restore_rehearsal.py`
- JSON evidence: `deletion-restore-rehearsal-20261009.json`
- JSON SHA-256: `f226e9f29b60bda7dec05677a959010a59ffbda302f4fb6677589a1a982d3bec`
- Runtime: Windows, Python 3.14.6, SQLCipher 4.12.0
- All temporary databases were under `D:\GF_web_APP\.cache\r2-sqlcipher` and removed after the run. Only synthetic rows and in-memory keys were used.

## Measured checks

- With the Home PC offline, the content-free deletion request stayed pending and the server-side synthetic encrypted objects for that conversation were purged. The local DB retained the content until the PC received the request.
- One SQL transaction removed both transcript messages, the source-linked Memory, and its local relay object. The PC acknowledgement was recorded only after commit.
- Repeating the same deletion operation was idempotent. Other conversations and a second synthetic owner remained intact.
- A pre-deletion encrypted SQLCipher backup was restored to a new encrypted path. The retained deletion tombstone was replayed before serving the restored store; deleted content stayed absent while unrelated data remained.
- Content-free run-status, terminal-receipt, and audit rows expired at their configured 1/7/30-day TTLs. The synthetic deletion tombstone was retained for 31 days, one day beyond the proposed 30-day rollback-backup window.
- Database/WAL/backup/restore files exposed neither the SQLite plaintext header nor any synthetic content marker.
- The JSON records 13/13 checks and contains no content markers or keys.

## Reproduction

```powershell
$env:PYTHONPATH='D:\GF_web_APP\.cache\r2-sqlcipher\deps'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:TMP='D:\GF_web_APP\.cache\tmp'
$env:TEMP='D:\GF_web_APP\.cache\tmp'
python scripts/r2_deletion_restore_rehearsal.py --work-root 'D:\GF_web_APP\.cache\r2-sqlcipher' --output 'D:\GF_web_APP\docs\evidence\R2\deletion-restore-rehearsal-20261009.json'
```

## Evidence boundary

The rehearsal uses a synthetic schema and in-process control ledger. It does not run the app's owner-deletion API, hosted queue/storage, Vercel, a real offline PC, production Memory schema, production backup keys, or a paired phone. The 31-day tombstone period is a prototype policy derived from the proposed 30-day backup window; the retention rule needs user review. This is not D13 acceptance or production deletion evidence.
