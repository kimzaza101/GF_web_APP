# Rev4 P12 API liveness and readiness evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **API liveness/readiness slice implemented and locally verified; G12 remains NOT PASSED**.

## Implemented

- `GET /health` remains an API-process liveness response and does not query SQLite.
- `GET /ready` runs `SELECT 1 AS ready` against the local SQLite connection. It returns a strict contract with `checks.localDatabase: "ok"` on success and HTTP 503 with a fixed, path-free error if the probe fails.
- Health/readiness responses expose no database path, owner/session data, or provider credentials.
- `npm run health:smoke` now verifies both endpoints against an isolated database under `.cache/test-dbs/`.
- `npm run system:diagnostics` separately reports local DB/WAL/SHM byte sizes and volume free space without opening the DB; the follow-up also reports `.dpapi` backup-file freshness from metadata when an operator configures a directory and age threshold. See [storage diagnostics evidence](p12-storage-diagnostics-20261010.md).

## Verification

- `npm run typecheck`: passed.
- `npm run build`: passed for contracts, behavior planner, production Angular client, and Nest API.
- The earlier `npm run health:smoke` output validated both HTTP contracts, but the script then omitted `LOCAL_DB_PATH` and opened the default `.local-data` database; do not treat that invocation as isolated. The corrected isolated rerun is recorded below.
- `scripts/health-readiness.test.mjs`: verifies liveness does not touch SQLite, a successful readiness probe, and 503 fail-closed behavior for probe failure.
- `npm run test:rev4:system`: **42/42 passed**; `npm test`: **134/134 passed**, including readiness and local storage/backup-freshness diagnostics checks.

## Limits

- Readiness covers only the local SQLite probe. It does not establish Node Gateway, model, TTS, overlay, external plugins, or supervisor readiness. Backup freshness is metadata-only; it does not verify decryption, integrity, recovery under a separate identity, or retention. These endpoints do not establish overall operations readiness.
- A foreground API/Node Gateway supervisor and bounded child restart were added and locally verified; see [P12 service supervisor evidence](p12-service-supervisor-20261010.md). No Windows service/automatic start, PC sleep/resume recovery, production storage monitoring, or production gate was enabled or verified. G12 remains **NOT PASSED**.

## Smoke-test isolation correction (2026-10-10)

The earlier `scripts/health-smoke.mjs` version did not set `LOCAL_DB_PATH`. Source review confirmed that `apps/api/src/local-data/database.ts` falls back to `.local-data/local_secretary.db` and opens the database, applies WAL/foreign-key/busy-timeout pragmas, and runs `CREATE ... IF NOT EXISTS` schema initialization during API startup. Metadata captured after the 09:39 smoke shows `local_secretary.db-shm` last-written at 09:39; the main database last-write was 05:08 and the WAL last-write was 08:26. This is evidence that the smoke opened the local database and changed its SHM metadata; no pre-run hash exists, so byte-for-byte non-change cannot be claimed. The smoke called only `/health` and `/ready` (the latter issues `SELECT 1`), not business CRUD routes.

The smoke script now creates a unique database under ignored `.cache/test-dbs/`, explicitly passes that path, and removes inherited `HOST` so it checks the loopback default. The corrected smoke passed on 2026-10-10; metadata for every file in `.local-data` was unchanged across that run. No file was restored, deleted, or manually edited.
