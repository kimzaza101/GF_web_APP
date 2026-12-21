# P12 local data directory ACL hardening

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **`.local-data` ACL restricted and recursively verified; D: BitLocker state remains unverified**.
- Scope: Windows file metadata and ACLs only. No database file was opened or read.

## Finding and action

The workspace-root ACL inherited `Authenticated Users: Modify` and `Users: Read & Execute` into `D:\GF_web_APP\.local-data`. That directory contains eight SQLite database/sidecar files, including the legacy `local_secretary.db`. The root owner is the current Windows user. The directory contains no reparse points.

Inheritance was disabled on the exact `.local-data` directory. Its DACL now grants Full Control only to the current user (`DESKTOP-RAGLMVC\kimha`), `NT AUTHORITY\SYSTEM`, and `BUILTIN\Administrators`; child files inherit only those three grants. `scripts/local-data-acl.ps1` provides repeatable `protect` and read-only `verify` modes and fails closed on reparse points or unexpected access rules.

The first recursive `icacls /inheritance:r` invocation reported an access-denied wildcard while changing the root. The restricted grants were then applied, and the final recursive verification processed all nine objects (the directory plus eight files) with no unexpected principals. The Node/PowerShell verifier was added to preserve this check. No database rows were queried, and database contents and timestamps were not changed by the ACL operations.

## Verification and remaining boundary

- `npm run system:data-acl` passes and verifies all nine objects.
- `node --test scripts/local-data-acl.test.mjs` passes **1/1** on this Windows host.
- The D: export directory already has a separate protected ACL for the current user and SYSTEM.
- `manage-bde -status D:` returned access denied because this process is not elevated. D: BitLocker/encryption status therefore remains **unverified**; this ACL change does not prove at-rest volume encryption or separate recovery-key custody.
- The existing `.local-data/local_secretary.db` remains plaintext, has no configured DPAPI database key, and must not be initialized, queried, or migrated outside the protected R2 process.
- D: ACL coverage beyond `.local-data` and the export directory, BitLocker, encrypted backup/restore/rollback, and R2 remain open. C0 and G08–G12 remain **NOT PASSED**.
