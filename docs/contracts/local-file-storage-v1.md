# Local File Storage V1 contract

- Status: **Draft proposal; implementation is local/test-qualified only.** `LOCAL_FILE_STORAGE_ENABLED`, `LOCAL_DOCUMENT_RAG_ENABLED`, and client `SYSTEM_FILE_STORAGE_ENABLED` stay `false` unless a later release explicitly accepts the policy and recovery gates pass.
- Owner: System API and SQLCipher local store. The Core receives only bounded excerpts through the signed `documents.search` SystemPort capability; plugins, public relay storage, and arbitrary filesystem paths have no access.
- Implementation snapshot: [`p12-local-file-storage-20261010.md`](../evidence/REV4/system/p12-local-file-storage-20261010.md) plus [`document RAG and encrypted relay upload evidence`](../evidence/REV4/system/document-rag-relay-upload-20261012.md).

## Data boundary

- A file is user-provided bytes stored as a SQLite BLOB inside the SQLCipher database, with generated ID, sanitized basename, byte count, creation time, and an indexing status. Do not retain client MIME, local path, original directory, or upload body in logs.
- Bind list/upload/download/delete/index to the owner derived from a live paired-device session. Never accept owner identity from request data. Remote requests use the authenticated encrypted relay; direct local access remains available for development. The relay carries ciphertext only and does not expose the file API publicly.
- Remote web uploads use an upload session followed by 32 KiB JSON chunks, each carried in its own HPKE relay request. Chunks are owner-scoped, hash-checked, idempotent for identical retries, and expire after 30 minutes. Completion assembles bytes into the SQLCipher file row and deletes staging chunks. The direct local client may use multipart upload.
- Downloads are served only as `application/octet-stream` attachments with `nosniff` and `no-store`. The remote JSON relay does not support binary download, so the remote Client keeps download disabled. Never render or execute file content in the app.
- Indexing accepts UTF-8 `.txt`, `.md`, `.markdown`, `.csv`, `.json`, `.log`, and text-layer `.pdf` documents. PDF extraction invokes configured `pdftotext` without a shell and within fixed time/output bounds. There is no OCR for scanned PDFs.
- Extracted text is normalized and split into overlapping bounded chunks in owner-scoped SQLite tables, indexed through local FTS5 trigram search. Retrieval is lexical, not a document vector index. The Core can request at most five short excerpts through a signed, run-bound capability; query and context sizes are bounded, excerpts are treated as untrusted data, and citations refer to file name and chunk. A denied or unavailable search does not fall back to model guessing.
- Filenames are display metadata only. Reduce to a basename; strip control/bidirectional formatting characters; reject empty names; never resolve them against a filesystem path.

## Limits

- Maximum 4 MiB per file, 100 file records and 128 MiB total stored bytes per owner. Upload admission and quota checks are serialized.
- Maximum 5 active uploads per owner, 30-minute staging TTL, and 32 KiB per JSON chunk. A completed file is subject to the file-record and byte quotas.
- Maximum 250,000 extracted characters per document, 1,200 characters per chunk with 120-character overlap, 10 million indexed characters and 20,000 chunks per owner. Search returns at most five excerpts.
- Accept bytes without trusting their declared MIME type. Malware scanning and OCR are not implemented. Do not expose full file contents, Core-selected paths, or an arbitrary file-reading tool.

## Deletion, backup, and recovery

- Deletion removes the owner-scoped database row and cascades indexed chunks. SQLite `secure_delete` is enabled for the local connection, but this is not a forensic-erasure guarantee for old WAL frames, filesystem snapshots, or encrypted backups.
- A later recovery contract must define backup retention, deletion replay, and expiry before durable user files are enabled. Restoring a database may restore a previously deleted file until that policy is implemented and verified.
- Only SQLCipher-encrypted DB snapshots wrapped by the protected backup tooling are eligible. Existing plaintext `.local-data` storage must not be migrated/opened through this feature before R2.
- Do not enable for real data until D: encryption/ACL, separate recovery-key custody, production-shaped backup/restore, deletion/restore behavior, and mobile/network behavior pass their evidence gates.

## Acceptance evidence

Local automated coverage exercises feature-off defaults, paired-session owner isolation, byte-exact storage, bounded encrypted chunk upload, retry/hash checks, incomplete uploads, indexing, owner-scoped search, and deletion/cascade. These are synthetic/local checks and do not establish hosted relay, Production, Android, recovery, malware scanning, or owner-data acceptance. V1 remains Draft and all three feature flags remain off by default.
