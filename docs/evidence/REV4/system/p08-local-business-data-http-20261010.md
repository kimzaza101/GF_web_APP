# P08 local business-data HTTP slice

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local System API plus selectable client adapters implemented and locally tested; R2, production cutover, and G08 remain NOT PASSED**.

## Implemented

- Added authenticated routes under `/system-data/v1` for the local profile, tasks, events, and notes repositories. Existing Supabase routes remain available. The client now has a runtime-selectable adapter, with Supabase kept as the default pending R2.
- `LocalSessionGuard` verifies the caller; every repository call uses the owner derived from the authenticated principal. Request bodies cannot supply ownership.
- Routes validate request and response shapes with the shared contracts, use bounded keyset pagination, require `expected_version` on updates, normalize offset-aware event/due timestamps to UTC, and support task `Idempotency-Key` replay/conflict handling.
- Event range updates are checked against the stored counterpart timestamp. Event overlap queries include open-ended events. Notes search paging uses the owner-filtered FTS5 index and keeps cursor ordering stable.
- Added the route prefix to `ApiRoutes.systemData` for future client adapter work.

## Verification

- `scripts/system-data-http.test.mjs`: **1/1 passed** against the actual Nest `AppModule`, paired local sessions, and an isolated SQLite file under `.cache/test-dbs/`.
- The HTTP test covers unauthenticated denial, ownership-field rejection, cross-owner reads/deletes, task idempotent replay/conflict, cursor pagination, optimistic version conflicts, due-field invariants, event UTC normalization/open-ended overlap/range validation, FTS5 search pagination/update, and profile settings.
- At this evidence capture, `npm test` passed **145/145**, `npm run test:rev4:system` passed **50/50**, `npm run typecheck`, and production `npm run build` passed. A corrected isolated `npm run health:smoke` passed earlier in that refresh. Later test counts are recorded in [P12 service diagnostics evidence](p12-service-diagnostics-20261010.md). The System/root tests use isolated test databases.

## Limits

- The runtime config is explicitly set to `supabase`; the local adapter is not enabled. No production data was migrated or opened, ADR-0008 was not accepted, and this does not pass R2/G08.
- There is no live private-overlay/mobile route or physical device test. Use of these routes in the client must follow the reviewed export/import/reconciliation/restore/rollback and cutover gates.
