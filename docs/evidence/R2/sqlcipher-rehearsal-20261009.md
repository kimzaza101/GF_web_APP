# R2 SQLCipher storage and backup rehearsal

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **PASS — synthetic local mechanism only**
- JSON evidence: `sqlcipher-rehearsal-20261009.json`
- JSON SHA-256: `11ab9b7bb6682f570f44bc80e90f463ba25fe4799faa6cc702172c6b7bb9a63d`
- Script: `scripts/r2_sqlcipher_rehearsal.py`
- Runtime: Windows, Python 3.14.6, `sqlcipher3==0.6.3`, SQLCipher 4.12.0 community
- Wheel: `sqlcipher3-0.6.3-cp314-cp314-win_amd64.whl`; SHA-256 `b4321cba90cf8bbf60ea4d9801c0b1087d523dfe86c702af67e5dc9a9799ac16`
- All runtime, temporary, and dependency files used by this rehearsal are under `D:\GF_web_APP\.cache\r2-sqlcipher`; no production database or hosted record was opened or changed.

## Checks performed

- Created a one-row synthetic SQLCipher database with a fresh random 256-bit key. The key was wrapped with Windows current-user DPAPI and recovered successfully under the same profile.
- Confirmed SQLCipher reports the source as encrypted; the database and live WAL did not expose the SQLite header or the synthetic plaintext marker.
- Created an encrypted backup using a separate random key. The source and backup both reopened with their expected keys, returned the same row, passed SQLite `integrity_check` and SQLCipher `cipher_integrity_check`, and rejected an unrelated wrong key.
- Verified that neither DPAPI key container contains the plaintext key, captured hashes for the two encrypted database files and key containers, and confirmed that the successful run removed its temporary directory.

## Boundary

This proves only that the selected local SQLCipher package can encrypt a synthetic SQLite database and make a second encrypted copy on this Windows profile. DPAPI current-user wrapping is not a separately protected recovery copy and does not prove recovery under another Windows account or machine. The rehearsal does not cover the production business schema, hosted export, real-row migration/reconciliation, rollback, volume encryption/ACLs, paired phone key stores, external HTTPS, relay expiry/deletion, or disaster recovery. It therefore closes no R2 cutover gate and is insufficient to change ADR-0008 or D12/D13/D19/D20 to Accepted.

The hosted `profiles`, `tasks`, `events`, and `notes` tables were read-counted as zero rows on 2026-10-09. A real schema-matched export and restore still require a protected database credential and a D:-resident dump path; the hosted project remains unchanged.
