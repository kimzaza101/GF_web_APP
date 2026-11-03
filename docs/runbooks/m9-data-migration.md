# M9: SQLCipher v7 → Postgres + private Storage

Prepared 2026-11-03 (Asia/Bangkok). Worktree:
`D:\GF_web_APP\.worktrees\codex-m9`, branch `codex/m9-data-migration`.
Base: `9c33d0213408e4afa39cdc4d87e5dc5c96312d97`, as pinned in A4's
addendum. The moving `migration/cloud` branch had already advanced beyond that
commit when this worktree was created. This branch does not depend on A5/M8.

## Scope and operator boundary

This work implements and rehearses the tools with synthetic data only. No real
database was opened, copied, exported or uploaded. No hosted Supabase, Render or
Vercel service was contacted or changed. The operator runs the real cutover
later, after explicitly authorizing use of the real PC database.

The hosted owner id in the supplied plan is
`732f5c0d-3941-46fa-813a-90a55ac590a1`. Do not infer any current hosted counts
from this document. The cloud client routing step is already complete; do not
change its endpoint as part of M9.

Only `scripts/m9-*.mjs`, this runbook, and root package script entries are
changed. No API/Gateway/client/contracts/schema source changes are required.
The legacy SQLCipher dependency remains exclusively in the rev4 checkout.

## Prerequisites

- Windows, Node 24 (repository engine range), npm, local Docker/Supabase CLI.
- `npm ci` in this worktree. Run `npm run build:contracts` before re-embedding;
  the existing Gateway provider imports the built contracts. `npm run test:m9`
  builds contracts automatically.
- A schema-v7 **copy** named `*.copy.db` or `*.copy.sqlite`. Live-database names
  are refused. A nonempty `-wal` or `-journal` next to the copy is refused.
  Never rename the original to bypass this check.
- `--rev4-root D:\GF_web_APP`: the intact rev4 checkout containing
  `apps/api/src/local-data/database-key.ts`, its DPAPI helper, and
  `better-sqlite3-multiple-ciphers`. Node 24 dynamically imports that reader;
  no dependency is added to the cloud branch.
- Run as the Windows account that protected the DPAPI key. The reader uses
  `.local-data/local_secretary.key.dpapi`, or `LOCAL_DB_KEY_PATH` resolved
  relative to `--rev4-root`. It supports `LOCAL_DB_KEY_HEX` only under the old
  reader's nonproduction rules. Do not put a real key in a command, log or file
  tracked by Git. Do not use the plaintext `--synthetic` switch on real data.
- Target migrations through M2 must already exist. Each mapped owner must
  already exist in `auth.users`; this tool neither creates users nor imports
  credentials. Use a privileged direct Postgres connection as table owner
  (`postgres`). The four business tables' USER triggers are disabled and
  restored inside their individual import transactions so historical versions
  and timestamps survive. Foreign-key/constraint triggers, RLS definitions,
  CHECKs and other owners' rows remain enforced/preserved. A role unable to
  change USER triggers is insufficient.

## Privacy and integrity

All exports and synthetic fixtures stay under
`D:\GF_web_APP\.local-data\m9-export\<timestamp-or-synthetic-id>\` (gitignored,
D15). Each output directory gets a protected ACL granting FullControl to the
current Windows user only; child files inherit that access. New files are
created without overwriting existing files. Do not use shared/synced folders,
junctions or symlinks. The tools reject reparse paths. Export files contain
plaintext personal information even though the source is SQLCipher.

Logs contain table names, counts, hashes, owner ids and fixed error codes only.
Raw driver/Storage/provider errors are never printed by the command wrappers:
they can contain rows, SQL parameters or credentials. Preserve this rule when
investigating a failure. Do not enable request/body tracing or run tests with a
hosted connection. `DATABASE_URL`, Storage credentials and Workers AI keys are
environment variables, never arguments or committed configuration.

The exporter opens the copy read-only in a read transaction. It checks schema
version 7 and checks the source-file SHA-256 again before finishing. There is
one JSONL per migrated table, plus `files/<uuid>.bin` and `manifest.json`.
The manifest records source-file hash, owner ids, table counts and file hashes,
blob lengths/hashes and skipped-table counts. An unexpected source table
requires review rather than silently being dropped. The manifest is an
integrity inventory, not a digital signature; protect the whole directory.

The importer verifies every JSONL/blob hash before opening the target
connection, requires complete one-to-one owner maps, validates UUIDs instead
of letting PostgreSQL raise 22P02, converts flags to booleans and timestamps to
UTC ISO text, and validates source references and actual target CHECKs with
read-only SELECTs. Stricter p02-p04 constraints are not silently repaired.
Stop and review any incompatible historical row; never print its contents.

`event_json` and `receipt_json` are opaque strings. Their internal whitespace,
key order, embedded ids and signatures are never parsed/reformatted/remapped.
The outer JSONL transport escapes them and restores the exact UTF-8 string.
`event_bytes` is checked against that string's UTF-8 byte length.

After import each table prints source count, target count and both content
hashes. Hashes use the same conversion and canonical sorted column/row
representation on both sides. They are **converted-content hashes**, distinct
from the manifest's SHA-256 of the raw JSONL transport. Owners, UUID casing,
flags and timestamps therefore compare consistently. File content is checked
separately by SHA-256 after uploading and downloading from private bucket
`local-files`, before inserting file metadata. Paths are `<mapped_owner>/<id>`.
Any mismatch exits nonzero. Import is not one global transaction: each table
has its own transaction and verified Storage uploads precede file-row writes.

## Skips and ownerless ledgers

- No sessions, pairing records, refresh tokens, upload staging/chunks or FTS
  tables (including their shadow tables) are exported. All are counted in the
  manifest. Authentication must use cloud Auth after cutover; unfinished file
  uploads must be started again.
- Old `memory_embeddings` are counted and skipped. Only active memory values
  are re-embedded later.
- `accepted`/`running` runs and their `rev4_run_events` are skipped, counted in
  the manifest, and documented by `nonterminal_policy`. Their saved messages
  and receipts are retained. No running state is resumed, no synthetic terminal
  events are forged and no signed payload is changed. Terminal runs survive.
- `rev4_run_events` ownership is derived from `rev4_runs`.
- `rev4_tool_receipts` has no owner column and permits non-UUID/orphan run ids.
  Replacement deletes only receipts joined to an existing selected-owner run.
  Orphan receipts are imported by exact JTI, with identical-existing rows
  retained and conflicts refused. Other owners' receipts are never deleted.
- `memory_deletion_audit` is intentionally global in both v7 and M2. It cannot
  be attributed to an owner. It is an immutable merge ledger: import exact
  operation ids, retain identical existing entries, refuse collisions and
  preserve every unrelated entry. Replacement reports zero deletions for it.
  Do not add an ownership column or guess ownership in this branch.

Count/hash scope is all mapped-owner rows for owned tables, joined run events
and receipts (plus source JTIs), and the source operation ids for the global
audit. This permits a second owner's data and unrelated global audit entries
to survive while still detecting extra rows in the migrated owner's tables.

## Modes and failure recovery

```powershell
npm run m9:export -- --db D:\GF_web_APP\.local-data\m9-export\copy-set\source.copy.db --rev4-root D:\GF_web_APP
npm run m9:import -- --export-dir $m9Export --owner-map "$m9OldOwner=$m9NewOwner" --dry-run
npm run m9:import -- --export-dir $m9Export --owner-map "$m9OldOwner=$m9NewOwner"
npm run m9:import -- --export-dir $m9Export --owner-map "$m9OldOwner=$m9NewOwner" --resume
```

The exporter chooses a new timestamped output directory under the fixed D:
root. Select that directory after export; do not select a `copy-set` or
`synthetic-*` directory. Never reuse a partially written export directory.

Without `--resume` or replacement, nonempty mapped-owner target tables are
refused before any write (profiles are always upserted because Auth creates
them). `--resume` accepts only identical existing rows, inserts missing rows,
and refuses extra/different rows. It never overwrites changed business rows.

`--replace-owner-rows <uuid>` requires exactly one mapped destination owner
equal to that uuid; it cannot be combined with `--resume`. Use it for the
supplied hosted-cutover situation with existing test rows. Preflight checks
for cross-owner ids/references before deleting. Deletes run in reverse FK
order, in one transaction per table, then inserts run in FK order, again in
one transaction per table. Staged uploads and old vectors for that owner are
also deleted; profiles are upserted. The global/orphan ledger rules above
apply. Stop all target API writers during the complete operation. The tool
holds a migration advisory lock, but that lock cannot stop normal API writes.

`--dry-run --replace-owner-rows <uuid>` performs the same validation and reports
deletion counts per affected table, with zero profile/audit deletions. It does
not delete, insert, update, upload, re-embed or change target triggers.

Replacement is deliberately destructive **only for the selected owner**. If a
table/Storage write fails, leave writers stopped and inspect the fixed error
code. Retry the same replacement with the same verified export; or use
`--resume` only if the remaining source/target content is identical. Do not
continue using a partially verified target. Storage and Postgres cannot share
a transaction: a failed import can leave an uploaded object without metadata.
Obsolete objects from replaced historical files may also remain. After a
successful cutover and the rollback window, audit/remove only that owner's
unreferenced objects via Storage API, never by deleting `storage.objects` SQL
rows. Keep the export to verify object ids during that cleanup.

## Synthetic local rehearsal (safe default)

The integration test hard-refuses any `DATABASE_URL` except
`postgresql://…@127.0.0.1:25432/postgres`, and any Storage URL except
`http://127.0.0.1:25431`. It skips without `DATABASE_URL`. The service key is
captured in memory from the local CLI, not printed. Embedding fetch is mocked;
no memory is sent to Workers AI by these tests.
Export-only tests skip on non-Windows hosts because exports must stay on D:.

```powershell
Set-Location D:\GF_web_APP\.worktrees\codex-m9
supabase db reset --local --workdir infra --yes
if ($LASTEXITCODE -ne 0) { throw 'Local reset failed' }
$m9LocalStatus = supabase status --workdir infra -o json 2>$null | ConvertFrom-Json
$env:DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:25432/postgres'
$env:SUPABASE_URL = 'http://127.0.0.1:25431'
$env:SUPABASE_SECRET_KEY = $m9LocalStatus.SERVICE_ROLE_KEY
npm run test:m9
npm run ci
```

The fixture builds a fresh, unencrypted schema-v7 SQLite file from frozen,
reviewed rev4 DDL embedded in the test helper, with synthetic rows only. It does
not need a legacy git branch to exist. No real SQLite file is involved.
The test deletes only its random fixture directory, Storage paths and target
ids after checking round-trip content. Its test users are separate from the
local rehearsal owner used for a later authorized real-data exercise.

### Rehearsal report — 2026-11-03

Dataset: synthetic only. Local Postgres/Storage ports: 25432/25431. Source and
target counts after owner remapping and nonterminal skips:

| Table                 | Source | Target |
| --------------------- | -----: | -----: |
| profiles              |      1 |      1 |
| tasks                 |      1 |      1 |
| events                |      1 |      1 |
| notes                 |      1 |      1 |
| reminders             |      1 |      1 |
| rev4_conversations    |      1 |      1 |
| rev4_messages         |      2 |      2 |
| rev4_runs             |      1 |      1 |
| rev4_run_events       |      1 |      1 |
| rev4_tool_receipts    |      2 |      2 |
| local_files           |      1 |      1 |
| local_document_chunks |      1 |      1 |
| memory_items          |      3 |      3 |
| memory_deletion_audit |      1 |      1 |
| memory_preferences    |      1 |      1 |

Matching converted-content table hashes: 15/15. Storage round-trips: 1/1 per
owner. Nonterminal runs skipped: 1; corresponding events skipped: 1. Legacy
sessions skipped: 1; pairing records skipped: 1; old vectors skipped: 1.
Second-owner full-table checks after replacement: 15/15. Dry-run target writes: 0. Re-embedding active items: 1; repeated embedding requests: 0. Mock Neurons:
3 (not actual provider billing). HTTP-429 attempts before stopping: 1.
Additional encrypted-synthetic export through the rev4 reader: 15/15 tables.
Actual DPAPI access with the real key/data has not been exercised.

Full `npm run ci`: passed with local Postgres and Storage configured. All
format, lint, typecheck, build, test and API health/readiness checks passed.
The final repeat after the additional isolation/preflight tests also passed.
Focused M9 tests: 3 passed with local services; without `DATABASE_URL`,
2 export tests passed and 1 integration test skipped as intended.

## Authorized rehearsal with a real DB copy (operator only)

Do not run this section during synthetic-only implementation. After explicit
authorization, first reset **local** Supabase as above, stop the PC System
gracefully and confirm no nonempty WAL/journal remains. Create a protected
copy directory before copying. The default original path is
`D:\GF_web_APP\.local-data\local_secretary.db`; honor an explicitly configured
`LOCAL_DB_PATH` instead. Do not run SQL against the original.

```powershell
# Run after the PC System is stopped. The helper creates the owner-only ACL.
node --input-type=module -e 'import {privateDirectory} from "./scripts/m9-common.mjs"; privateDirectory("D:/GF_web_APP/.local-data/m9-export/copy-set");'
$m9OriginalDb = 'D:\GF_web_APP\.local-data\local_secretary.db'
foreach ($m9Suffix in @('-wal','-journal')) {
  $m9Journal = "$m9OriginalDb$m9Suffix"
  if ((Test-Path -LiteralPath $m9Journal) -and (Get-Item -LiteralPath $m9Journal).Length -gt 0) { throw 'Stop and obtain a consistent closed database copy' }
}
Copy-Item -LiteralPath $m9OriginalDb -Destination 'D:\GF_web_APP\.local-data\m9-export\copy-set\source.copy.db'
npm run m9:export -- --db D:\GF_web_APP\.local-data\m9-export\copy-set\source.copy.db --rev4-root D:\GF_web_APP
```

Keep local target connection variables from the synthetic section. Create a
dedicated local Auth owner through the local service's normal admin process,
capture its id without displaying private profile details, then set
`$m9NewOwner` to that local UUID. Set `$m9OldOwner` from `manifest.owner_ids`
(ids only), and `$m9Export` to the export timestamp directory. Run dry-run,
import and verify all 15 count/hash reports. If multiple owners appear, map
every owner separately; do not collapse them into one. Repeat the synthetic
CI after resetting local Supabase again when the real-copy rehearsal is over.
Record **counts only** in an additional report section. Do not copy real
profile names, memory values, filenames or JSON into this runbook.

## Cutover day (operator only; hosted actions require the user's request)

1. Stop the PC System gracefully. Stop hosted API writers for the whole import
   window too; prevent phone/web actions from racing the migration. Keep the
   original DB and PC configuration intact. Obtain the closed copy and export
   as in the authorized rehearsal section. Never reset the hosted project.
2. Set `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` to the intended
   hosted project through protected operator environment configuration. Never
   put their values in this document/chat/terminal history. Confirm destination
   identity out of band. Nothing in M9 automatically selects a hosted project.
3. Set the actual old owner and verified export directory. The destination
   example from the supplied plan is:

   ```powershell
   $m9NewOwner = '732f5c0d-3941-46fa-813a-90a55ac590a1'
   npm run m9:import -- --export-dir $m9Export --owner-map "$m9OldOwner=$m9NewOwner" --replace-owner-rows $m9NewOwner --dry-run
   npm run m9:import -- --export-dir $m9Export --owner-map "$m9OldOwner=$m9NewOwner" --replace-owner-rows $m9NewOwner
   ```

   Check the first exit status before running the second command. Existing
   owner cutover-test rows are replaced, other owners (including the legacy
   relay service user) are preserved, and the owner profile is upserted.

4. Require all source/target counts and hashes to match. File uploads have
   already been downloaded and SHA-256 verified before metadata insertion.
   Retain counts/hash output in the protected export directory if needed,
   never under tracked evidence files containing real data.
5. Re-embed with the user's accepted Workers AI destination only. Set
   `AI_API_BASE_URL=https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1`,
   `AI_API_KEY` via protected environment, and
   `AI_EMBEDDING_MODEL=@cf/google/embeddinggemma-300m`. The script validates this
   exact Cloudflare host/account path/model and refuses redirects. Only
   `memory_items.value` from the selected owner's active items is sent, with
   purpose `document`; keys, conversation text, files, preferences, source
   metadata and other tables are not sent.

   ```powershell
   npm run m9:reembed -- --owner-id $m9NewOwner --batch-size 5 --delay-ms 1000
   ```

   It uses the existing Gateway OpenAI-compatible provider and stores vectors
   in the M3 repository format: `item_id`, `embedding_model_key`,
   `dimensions=768`, normalized `embedding`, `updated_at`. Key:
   `@cf/google/embeddinggemma-300m/oai-compat-v1-d768`. Work is owner-scoped,
   idempotent, and done in small sequential batches with a delay. Existing
   current vectors for that key are skipped; changed items are refused after
   the network call rather than storing a stale vector. HTTP 429 stops the
   script immediately without retrying. Completed rows survive; rerun later
   to continue. A final report, including on failure, totals numeric
   `usage.neurons` and counts responses with/without that field. Missing usage
   is **unknown**, not proof of zero Neurons. No provider billing estimate is
   substituted for actual response usage.

6. Verify active-memory/vector coverage for the owner and the exact model key
   with counts only. Resolve any 429/missing vectors before enabling memory.
7. **Only when the user asks**, update Render service `gf-web-app-2f3r`:
   `LOCAL_MEMORY_ENABLED=true`, `LOCAL_VECTOR_MEMORY_ENABLED=true`,
   `AI_VECTOR_MEMORY_ENABLED=true`, and both
   `LOCAL_MEMORY_EMBEDDING_MODEL_KEY` / `AI_MEMORY_EMBEDDING_MODEL_KEY` to the
   exact key above; keep `AI_EMBEDDING_MODEL` pinned. Decide automatic capture
   separately; do not silently enable it. Also update Vercel
   `SYSTEM_MEMORY_ENABLED` and any related existing UI flags only when asked.
   Verify the resulting environment on the owning branch/services before a
   rollout; this runbook does not enact those changes.
8. Resume hosted writers after verification. The phone/web client already
   points at the cloud API. Test ordinary reads, a file download and owner
   isolation through the existing client. Keep PC stopped to avoid divergent
   writes. Record the cutover date/time and counts without personal contents.

## Rollback and retention

If import/re-embedding/verification fails, leave cloud memory flags disabled,
stop hosted writers and return to the preserved PC System and original DB.
Restore the previous client connection settings only as part of the user's
rollback request, since the cloud endpoint is already live. Do not import a
partially verified cloud database back over the PC original. Preserve any new
post-cutover writes separately for deliberate reconciliation. Table imports
and Storage writes are not atomic across the whole migration.

Keep the PC, original encrypted DB, DPAPI key and rollback configuration for
**two weeks after successful cutover**. Keep the protected export/copy set for
that same window. After cutover + two weeks and accepted verification, delete
the entire specific export/copy set and other authorized real rehearsal
copies using native PowerShell `Remove-Item -LiteralPath` only after checking
their resolved absolute paths remain beneath
`D:\GF_web_APP\.local-data\m9-export\`. Do not recursively delete the parent
`.local-data` or original DB. Remove any retained confidential logs with the
same export set; audit unreferenced selected-owner Storage objects as described
above. Synthetic test fixtures are cleaned by their own guarded teardown.

## References checked for implementation

- Internal: `docs/contracts/data-model-postgres.md`, M2 migration, rev4 v7
  `initSchema`/DPAPI reader, and M3 repositories on the pinned base.
- [Supabase standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)
  and [download API](https://supabase.com/docs/reference/javascript/storage-from-download):
  upload/download through the existing pinned Supabase SDK; private bucket,
  privileged key server-side only. No new dependency versions were introduced.
- [Supabase changelog](https://supabase.com/changelog) and
  [TLS retirement notice](https://supabase.com/changelog/cbc-tls-ciphers-deprecated):
  reviewed 2026-11-03. Node 24's modern TLS is retained; certificate checks are
  never disabled. No schema/auth policy changes are part of M9.
