# Rev4 P08 local device-session recovery evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local owner-scoped recovery CLI implemented; G08 remains NOT PASSED**.

## Implemented

- `npm run local-auth:sessions -- list` lists up to 100 active sessions for `LOCAL_OWNER_ID` and omits access/refresh token hashes.
- `npm run local-auth:sessions -- revoke <session-uuid>` is a dry run. The operator must inspect the target and repeat with `--confirm` to write `revoked_at`.
- Revocation updates only an active session matching both the configured owner UUID and selected session UUID, under `BEGIN IMMEDIATE`; SQLite receives a 5-second busy timeout.
- The command requires an initialized local Rev4 session schema and existing database. Listing opens SQLite in read-only mode.

## Verification

- `node --test scripts/rev4-device-session-admin.test.mjs`: **2/2 passed** against an isolated WAL-mode SQLite fixture under `.cache/test-dbs/`, with the fixture connection kept open while the CLI listed and revoked sessions.
- Coverage confirms redacted listing, owner isolation, dry-run non-mutation, explicit confirmation, one-session-only revocation, malformed command rejection, and required owner configuration.
- The test database includes distinct owners and synthetic token hashes. No live user database or token was read or modified.

## Limits

- This is local operator recovery while the PC and local DB are available; it does not prove remote overlay access, physical mobile behavior, secure storage, or device recovery after PC/disk/profile loss.
- It cannot close encryption-at-rest, separate recovery-key custody, protected export/restore, R2, or G08 acceptance.
