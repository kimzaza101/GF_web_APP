# System and AI Core current status — 2026-10-12 12:32 ICT

This checkpoint supersedes earlier status summaries. It separates local restore evidence from hosted, mobile, and cross-account acceptance.

## Local System

- API and Node Gateway responded; private overlay was online; TTS remained unreachable. Audio stays disabled.
- Storage diagnostics were healthy. Five encrypted backups were fresh. D: had about 9.55 GB free. Available RAM varied around 4.8–5.0 GiB, below the D05 8 GiB start threshold; VRAM was about 13.4 GiB free.
- `npm run system:data-acl` passed for 37 local-data objects after correcting the inherited ACL on the new backup artifact. `npm run system:secrets-acl` passed for 3 secret files.
- A fresh SQLCipher + current-user DPAPI backup was restored to a new staging path. Restore hash matched the unwrapped snapshot exactly. Read-only comparison matched schema and row counts/hashes across all 42 tables; schema version 6, integrity `ok`, and foreign-key errors 0. Profiles/Tasks/Events/Notes were empty. This proves local same-account recovery only; it does not prove independent custody or R2 restore. See [backup/restore evidence](local-db-backup-restore-rehearsal-20261012T1231-ict.json).

## AI Core

- Node Gateway remains the only selected Core orchestrator. Contexts are 8192/2048/4096, concurrency is 1, and no model was resident at the last runtime check.
- The composite Gateway qualification and hybrid Router have bounded results (4/4 and 80/80 synthetic); standalone 9B remains 9/11. No production model is selected.
- The D05 watcher is restricted to the selected composite Gateway + hybrid Router at 8K. It is still waiting for at least 8 GiB free RAM and has not started inference.
- Automatic/vector Memory, document RAG against owner data, and Audio remain disabled or unqualified. The 270M embedding model is installed but no Gateway embedding profile is qualified.
- Root CI last passed 386/386 tests at 11:48 ICT. C0/P08/G08 remain **NOT PASSED**.

## Production Client and device session

- A 12:32 read-only fetch confirmed Production still serves `main-A3SKVIVO.js` (SHA-256 `9a1961cb88cf49ab9f026441c580bf8bbcabe28040bdb1462f03c166e41f2120`), which lacks browser tab-session restoration. Candidate `main-7B3KQ2TV.js` contains the recovery branch and passed CI; it has not been published.
- Production returns HTML fallback for `/manifest.webmanifest`, `/ngsw-worker.js`, and `/ngsw.json`; the local candidate contains those assets and previously passed all 52 service-worker hash checks and 8 icon checks.
- No Production tab was present in the inspected browser inventory. Do not infer that the current Owner tab has a paired session. The session issue is technically fixable by the approved Client release, then fresh pairing and reload/refresh/relay verification. Production publish is still waiting for the user's explicit approval; no deployment occurred.
- No physical Android device is attached; native install, pairing, and screen-level verification remain open.

## R2 and remaining acceptance

- Latest Owner-scoped hosted staging evidence has one Profile and zero Tasks/Events/Notes. `ValidateOnly` made no encrypted archive. The current export path needs the authenticated Supabase CLI session and an owner-entered hidden encryption passphrase; it does not need the Supabase database password. No fresh archive has been created, and the canonical DB has not been changed.
- R2 current-source encrypted archive/restore, independent recovery custody, deletion replay, reviewed rollback/cutover, physical Android, hosted session continuity, D05/M01 qualification, and live Audio/Character behavior remain open. Real provider account use remains deferred.
