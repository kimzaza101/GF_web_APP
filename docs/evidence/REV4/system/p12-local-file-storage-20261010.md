# P12 local file-storage prototype

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local API/UI implementation and synthetic checks pass; user-data use remains disabled**.
- Gate: `LOCAL_FILE_STORAGE_ENABLED=false` and public client `SYSTEM_FILE_STORAGE_ENABLED=false` by default. The runtime client selector also has to be `local` before the Files tab is shown.
- Proposed policy: [`Local File Storage V1 contract`](../../../contracts/local-file-storage-v1.md); it remains Draft.

## Behavior

- Paired-device sessions only; owner ID is derived from the server-verified session. Every list/read/delete query includes that owner.
- The System stores opaque bytes as a BLOB in its SQLCipher database. It stores only generated ID, sanitized display filename, byte length, and timestamp; client MIME type is ignored.
- Uploads use one `file` multipart field, reject additional fields, and are limited to 4 MiB per file. Per-owner quotas are 100 files / 128 MiB. The filename is reduced to a basename and strips control and bidirectional formatting characters.
- Downloads always use `application/octet-stream`, `Content-Disposition: attachment`, `Cache-Control: no-store`, and `X-Content-Type-Options: nosniff`; the client does not render previews. The AI/Core has no file read or path capability.
- `PRAGMA secure_delete=ON` applies to the local database connection. A file deletion removes the owner-scoped row; encrypted backup retention, restore-time deletion replay, and forensic-erasure policy are not qualified.

## Verification

- `scripts/local-files-system.test.mjs`: **1/1**. Covers disabled-by-default behavior, unauthenticated denial, paired-session upload, path-bearing filename sanitization, arbitrary declared MIME forced to opaque download, byte-exact round trip, oversize rejection, cross-owner list/download/delete isolation, and row deletion.
- `scripts/rev4-database-encryption.test.mjs`: **7/7**, including a SQLCipher-backed file BLOB round trip and absence of the synthetic payload marker from the encrypted database/WAL files.
- Client configuration/typecheck and Angular production build cover the disabled runtime feature flag and Files page. Android build evidence is tracked separately in the [component audit](system-component-audit-20261010.md).

This is a bounded local prototype, not an accepted storage policy. Keep it disabled until R2 backup, recovery, retention, D: ACL/encryption, mobile/network, and production data gates are reviewed. There is no malware scanning, public sharing, inline preview, or AI retrieval.
