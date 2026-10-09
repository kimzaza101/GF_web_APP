# R2 Memory review and restore rehearsal

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **8/8 synthetic checks passed; D19 remains Proposed**
- Script: `scripts/r2_memory_review_restore_rehearsal.py`
- JSON evidence: `memory-review-restore-rehearsal-20261009.json`
- JSON SHA-256: `7f0b674c58fd592626d46e185e86c988205d40c8a35aebf81c7abfcf2417f2f7`
- Runtime: Windows, Python 3.14.6, SQLCipher 3.51.1
- Prototype schema: `memory-v1-synthetic-review-1`

## Measured checks

- Pending candidates were not searchable before review.
- A caller could not approve, edit, or reject a different synthetic owner's candidate.
- Approval activated and indexed the candidate.
- Edit preserved the old value as superseded history, linked the new version, and exposed only the active value in the exact-key lookup/FTS index.
- Rejection removed the candidate text and FTS entry; the review audit kept only operation ID, actor ID, action, and time.
- The encrypted SQLCipher backup restored to a new encrypted path with its schema version, owner counts, row states, and FTS index intact; both SQLite and SQLCipher integrity checks passed.
- The encrypted DB/backup/restore files did not contain plaintext markers or the SQLite plaintext header.
- JSON evidence contains aggregate checks, schema/runtime, and hashes only; no Memory values or keys.

## Reproduction

```powershell
$env:PYTHONPATH='D:\GF_web_APP\.cache\r2-sqlcipher\deps'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:TMP='D:\GF_web_APP\.cache\tmp'
$env:TEMP='D:\GF_web_APP\.cache\tmp'
python scripts/r2_memory_review_restore_rehearsal.py --work-root 'D:\GF_web_APP\.cache\r2-sqlcipher' --output 'D:\GF_web_APP\docs\evidence\R2\memory-review-restore-rehearsal-20261009.json'
```

## Evidence boundary

This is an isolated schema prototype, not a frozen production Memory migration or app review UI/API. No user-approved fixtures or actual Memories were used. It does not exercise an LLM, external device, separately protected recovery key, or restore-time tombstone replay. Review behavior should be reviewed with the Memory contract before production use; this does not accept D19.
