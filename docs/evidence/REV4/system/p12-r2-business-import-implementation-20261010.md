# P12 R2 business snapshot import implementation

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **synthetic/local implementation verified; no live export or migration; R2 remains NOT PASSED**.
- Scope: protected export metadata, local COPY staging, strict four-table mapping, new SQLCipher database import, count/hash/readback reconciliation, and failure rollback.

## Implementation

- `apps/api/src/local-data/r2-business-import.ts` streams `pg_restore` COPY output to per-table NDJSON under a unique staging directory. It accepts only `public.profiles`, `public.tasks`, `public.events`, and `public.notes` with the reviewed source column order; decodes PostgreSQL COPY escapes, validates shared API shapes and source text bounds, and records row counts and canonical SHA-256 hashes.
- Import is one SQLite transaction. It refuses any existing business rows or System state, unexpected fields, duplicate row IDs, duplicate owner/idempotency-key pairs, changed project/count/hash, or a corrupt staged row. It reads every inserted record back in source column order, checks Notes FTS5 parity, then commits. Failure rolls back all imported rows.
- Local SQLite schema v2 upgrades schema v1 to a partial unique task idempotency index, matching the Supabase `(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL` constraint. A duplicate in a v1 database makes the migration fail transactionally rather than dropping the source index and accepting duplicates.
- `scripts/import-r2-business-data.mjs` only accepts the reviewed source project, a 17.11 custom archive with exactly the four business table-data entries, its protected export manifest and SHA-256 sidecar, a current-user DPAPI key file, and a new destination under `.local-data/r2-imports`. It validates SQLCipher, count/hash reconciliation, SQLite integrity and foreign keys. It never opens the legacy `.local-data/local_secretary.db` path.
- The export script now writes a D:-resident manifest sidecar with project, timestamp, before/after counts, archive hash/size, format, and ACL status. `scripts/r2-private-acl.ps1` sets and verifies the current-user/SYSTEM-only ACL on import/decryption staging folders.

## Verification

- `npm run ci`: format, lint, typecheck, production build, isolated health smoke and **190/190** root tests passed.
- `npm run test:rev4:system`: **95/95** passed.
- `scripts/r2-business-import.test.mjs`: **7/7** passed with synthetic Thai text, tabs/newlines/backslashes, timestamp normalization, exact row readback, FTS population plus a Thai `MATCH` query, wrong-project and orphan-owner rejection, count mismatch rollback, corrupt-input rollback, duplicate idempotency rejection and non-empty-System-state refusal.
- `npm run typecheck:api`, Node syntax/help checks, PowerShell AST parsing for the export and ACL scripts, `npm audit --omit=dev` (**0 vulnerabilities**), and `git diff --check` passed.

## Limits and live prerequisites

- Tests use isolated synthetic SQLCipher databases and fabricated PostgreSQL COPY output. The import CLI has not been run against a decrypted archive; the local Windows ACL helper has only been parser-checked, not applied to an import staging directory.
- The export shell was still waiting at its hidden Supabase database-password prompt during this check; no encrypted archive or import manifest was available. It was launched before the new manifest writer was added, so if that run later creates an archive it will not have the sidecar this CLI requires. Leave the waiting process untouched; a fresh run of the updated export script will be needed before importing.
- No Supabase rows were exported or changed, no local DB rows were queried, no production target DB/key was created, and no real backup/restore/rollback was run. Test-only encrypted databases were removed by the harness. Supabase remains canonical; the existing plaintext `.local-data/local_secretary.db` remains unqueried and unmodified.
- At the earlier importer implementation check, host diagnostics reported backup policy `unconfigured`; API and Node Gateway unreachable; TTS health responding; Tailscale `no-state`; no ADB device; D: free space **25,390,739,456 bytes**. The refreshed host snapshot is recorded in the [System component audit](system-component-audit-20261010.md). R2 export/import, production reconciliation, restore/rollback, separate recovery-key custody, D: BitLocker/whole-volume ACL proof, private-overlay/mobile flow and device evidence remain open. The `.local-data` ACL is now restricted and verified; see [local data ACL evidence](p12-local-data-acl-20261010.md). C0 and G08–G12 remain **NOT PASSED**.

The procedure is documented in the [P12 recovery runbook](p12-recovery-operations-runbook-20261010.md). Synthetic import readiness is not R2 acceptance or cutover authority.
