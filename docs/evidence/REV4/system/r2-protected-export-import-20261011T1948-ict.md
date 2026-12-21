# R2 protected business export and staging import — 2026-10-11

## Result

The passwordless Supabase CLI export and protected staging import both completed. This is a successful export/import rehearsal against the current hosted source, but **R2 is still NOT PASSED**: all four source tables were empty, so this run cannot prove non-empty data reconciliation, production cutover, rollback, or recovery-key custody.

No Supabase database password was collected or required. The export used the authenticated, D:-resident Supabase CLI linked to project `urkhlsfhbxuwsdtshpfb`.

## Export

- Time: 2026-10-11 19:48 ICT.
- Scope: `public.profiles`, `public.tasks`, `public.events`, and `public.notes` only; data-only PostgreSQL plain SQL `COPY` format.
- Read-only counts before and after export: profiles 0, tasks 0, events 0, notes 0; unchanged.
- Encryption: AES-256-GCM with PBKDF2-HMAC-SHA256, 600,000 iterations.
- Export: `.cache/r2-business-export/supabase-business-20261011T194519+0700.sql.enc` (1,737 bytes).
- SHA-256: `c5053b16059daf27d1e45be922af7a09e8d8f575a673d65266fc71be75565e94`; manifest and `.sha256` sidecar match.
- The encrypted output ACL was verified. The manifest records that the temporary plaintext dump was removed; the two older directories under `.cache/r2-export-tmp` were inspected and contain no files. `.cache/r2-import-tmp` also contains no files.
- The encryption prompt is now visible in the terminal: the exporter no longer captures the child process output that carries the hidden passphrase prompt.

## Staging import

The authenticated encrypted dump was decrypted in a temporary protected directory and its GCM authentication tag verified before import. The decrypted bytes were 1,681 with SHA-256 `1ded32a065fa3cc7dc53dd0f23da0bb90312abaf66a2057b3d0a7ff599c37e2d`.

The successful isolated target is `.local-data/r2-imports/supabase-import-20261011-195601.db`:

- Result: `synthetic-or-protected-import-complete-review-required`.
- Schema version 4; SQLCipher; integrity check `ok`; foreign-key errors 0.
- Imported row counts: profiles 0, tasks 0, events 0, notes 0. All table reconciliation hashes equal the SHA-256 of the empty byte sequence.
- Staging database file at the 19:59 ICT post-CI check: 335,872 bytes; SHA-256 `b3f478383bb5c82d6a17d9f2ab8a2df674b8862403d365fe69ba71e0b55c7fec`. This is a hash of the encrypted SQLite file at that check, not a source-table reconciliation hash; the importer's returned row hashes/counts are the reconciliation evidence.
- The target resides under `.local-data` and inherits its local user/SYSTEM/Administrators ACL. No decrypted SQL file remains in the import temporary directory.

The first staging attempt stopped before import because Windows PowerShell 5.1 could not load `Get-Acl` in the child process. The importer now probes `pwsh.exe` and then `powershell.exe` for ACL support and includes diagnostic detail on failure. A second guard expected unsupported `PRAGMA cipher_version`; the importer now checks `PRAGMA cipher`, which the installed SQLCipher driver supports. These fixes are covered by the current import suite and repository CI.

The earlier schema-only staging file `.local-data/r2-imports/supabase-import-20261011-1950.db` is a failed-attempt artifact from the obsolete cipher-version guard. It is not the successful target and was never canonical; it remains in the staging directory for review.

## Verification and remaining gates

- `npm run ci`: format, lint, typechecks, production Client/API builds, **339/339 tests**, and health/readiness smoke passed after the fixes.
- The Supabase CLI migration-list connection works without a database password. Two remote migrations remain pending: `20261011111511_harden_p07_worker_rpc_exposure` and `20261011163000_ai_relay_encrypted_jobs`; neither was applied.
- No canonical local database was replaced, no cutover was performed, and no hosted deployment was made.
- Still required for R2/release: non-empty or explicitly accepted empty-source reconciliation, independent recovery-key custody, production-shaped restore/rollback and deletion replay, encryption-at-rest/ACL acceptance, configured and proven hosted relay plus external mobile access, and the dependent D05/Memory/audio gates.

## Recovery retry and encrypted restore follow-up — 2026-10-11 20:23 ICT

The user supplied the successful retry output. AES-GCM authentication passed for encrypted source SHA-256 `c5053b16059daf27d1e45be922af7a09e8d8f575a673d65266fc71be75565e94`; decrypted SQL was 1,681 bytes with SHA-256 `1ded32a065fa3cc7dc53dd0f23da0bb90312abaf66a2057b3d0a7ff599c37e2d`. The importer reported `synthetic-or-protected-import-complete-review-required`, SQLCipher schema 4, integrity `ok`, zero foreign-key errors, and zero profiles/tasks/events/notes. The reported decrypted temporary directory is now absent; inspected export/import temp directories contain no files.

This remains an empty-source staging rehearsal. It did not replace the canonical local database or modify hosted business rows. The successful staging target is `.local-data/r2-imports/supabase-import-20261011-195601.db`; the prior failed schema-only attempt remains separately named `.local-data/r2-imports/supabase-import-20261011-1950.db`.

The staging target was backed up and restored to a new file using the current-user DPAPI protector. Backup `.local-data/r2-imports/supabase-import-20261011-195601.backup.dpapi` is 337,332 bytes; restore `.local-data/r2-imports/supabase-import-20261011-195601-restored.db` is 335,872 bytes. Backup and restore reported the same SQLCipher snapshot SHA-256 `417c5c5b248362d732bd7f573ecd9b60f5cdfe707b3e39f2b96cb469ed259705`, six chunks, and container SHA-256 `f31ea38b3b0d9cd6bed65a91e8f0f895326f4faace4d231a6248930fcaa735cd`; integrity and foreign-key checks passed before publication. This proves a same-Windows-user DPAPI rehearsal, not independent recovery-key custody or production rollback.

## Hosted relay migrations and read-only verification — 2026-10-11 20:23 ICT

`supabase db push --linked --workdir infra` completed both pending migrations: `20261011111511_harden_p07_worker_rpc_exposure` and `20261011163000_ai_relay_encrypted_jobs`. A subsequent read-only Management API SQL query confirmed both records in `supabase_migrations.schema_migrations`; no database password was used. Remote metadata confirms `ai_relay_client_keys` and `ai_relay_jobs` have RLS enabled, anon SELECT is false, and authenticated INSERT is false. Public P07 worker wrappers have `SECURITY INVOKER` and deny anon execution. The clean local clone's pgTAP suite passed 38/38 and its local security advisor reported no issues.

The hosted project still has Email Auth disabled. The Vercel project is linked and authenticated, but has no environment variables and no deployment; repository env files point to loopback Supabase and are not usable as hosted settings. No hosted login/relay roundtrip is claimed. Public signup, email confirmation, and SMTP policy were not changed.

R2, hosted relay, external Client/mobile, and production cutover remain **NOT PASSED**. Remaining recovery gates include an accepted empty-source reconciliation policy or non-empty data reconciliation, independent recovery-key custody, production encryption/deletion/rollback acceptance, configured backup policy, and a real authenticated remote Client↔PC worker roundtrip.
