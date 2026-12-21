# Local document RAG and encrypted relay upload checkpoint

- Checked: 2026-10-12 05:42 ICT
- Status: **source implementation and local automated checks pass; feature remains disabled and hosted acceptance is open.**
- Scope: owner-scoped local document storage/indexing, signed Core retrieval, and bounded Client-to-PC upload over the encrypted relay.

## Implemented

- The System stores uploaded file bytes in the SQLCipher local database. The schema adds owner-scoped document chunks and FTS5 trigram indexing. Text extraction accepts UTF-8 `.txt`, `.md`, `.markdown`, `.csv`, `.json`, `.log`, and text-layer PDFs. Scanned-PDF OCR is not included.
- Indexing is opt-in, limited to 250,000 extracted characters per file, and creates chunks of up to 1,200 characters with 120-character overlap. Per-owner indexed-text and chunk quotas are enforced. Search is lexical FTS5, not vector document retrieval.
- AI Core requests at most one bounded document-search step when the user query is classified as a document lookup and the run grant contains both `documents.search` entries. System verifies the signed, expiring grant, owner, feature flags, request hash, and run-budget ledger before searching. Results are capped at five excerpts; excerpts are treated as untrusted data and supported answers cite filename and section. Missing or failed retrieval does not become a guessed file answer.
- Remote upload uses owner-scoped staging sessions and 32 KiB JSON chunks. Each chunk is independently HPKE-encrypted in the relay; System validates exact size, SHA-256, index, owner, idempotent retry, and final byte count before assembling into SQLCipher. Staging expires after 30 minutes, is swept every five minutes while the API runs, and is swept at API startup. Expired-session deletion cascades to staged chunk bytes. Direct local upload continues to use multipart.
- The remote Client keeps binary download disabled because the JSON relay does not yet implement a bounded download protocol. Server file-storage, document-indexing, and public Client file-storage switches default off.

## Verification

- `npm run ci` — **passed**: format check, lint, TypeScript/Angular typechecks, Production Client/API builds, **363/363 tests**, and `/health` plus `/ready` smoke with local SQLite readiness.
- Included focused regression coverage for signed owner-scoped document search, denied/replayed/budgeted grants, retrieval failure without guessing, untrusted excerpt handling and citations, exact 32 KiB relay envelope bounds, encrypted upload chunk retries/hash checks, owner isolation, final byte equality, and expiration cleanup with cascade deletion.
- R4-IPC fixture schema digests were refreshed to the current exported schema digest `0d62d0d140f535ef4e2c154b45a0e403ef1ccbb13e2cffb835915ef75c2d7717`.
- Rebuilt the current Android debug APK using the public Production runtime config after root CI had restored the Local config. Archive inspection confirms the Vercel/Supabase hosts, PC-local data, relay enabled, and signup/Memory/file storage/document RAG/Audio disabled. APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,636,738 bytes**, SHA-256 `AD8BF8C686DCC93A358A71FC49AE99704AD3219A5F60AE1D7AE87AC2838FFB7E`; APK Signature Scheme v2 verifies. Android SDK read-only path was `E:\AndroidSDK`; Gradle cache stayed on D:. Source runtime config was restored to Local afterward.
- Post-build read-only health at 05:47 ICT: local API/Gateway responding, private overlay online, encrypted storage check `ok`, four fresh backups, **8.76 GiB available RAM**, **13,396 MiB free VRAM**. TTS is unreachable while Audio is disabled. `adb devices -l` returned no attached Android device.
- This is source/local-test evidence. No hosted relay file was uploaded, no Production deployment or user file access was performed, and no real file-storage feature flag was enabled.

## Remaining gates

- Production Client publication and fresh Owner-tab pairing/session-reload/refresh verification remain open. The local Client includes per-tab `sessionStorage` restore and the exact rejected-session recovery path, but the deployed Vercel bundle has not been changed.
- R2 current non-empty protected export/import, rollback, independent key custody and deletion/recovery behavior remain open. These block real file retention acceptance.
- Physical Android and external relay acceptance remain open. Remote download, malware scanning, scanned-PDF OCR, and vector search for arbitrary documents are not implemented.
- AI Core 8K/Memory model-profile and privacy gates remain separate; this checkpoint does not change D05, C0, P08, G08–G12, or production model acceptance.
