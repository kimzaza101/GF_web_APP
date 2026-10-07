# P04 / G04 report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P04/G04 passed and closed after implementation, live database/API checks, and authenticated interactive Calendar/Notes browser smoke.
- Local database: PostgreSQL 17 in the existing Supabase stack.
- Migration: `20261007114200_p04_calendar_notes.sql`, applied with `supabase --workdir infra migration up --local`. Migration history lists P02, P03, and P04 versions as applied. No database reset was run, preserving local data.

## Source completed

- **Database (`public.events`, `public.notes`):** owner foreign keys, checks for title/content lengths and valid event ranges, `version`/timestamp triggers, query indexes, explicit authenticated grants, and owner-only RLS policies.
- **Protected database functions:** `list_events_overlapping` uses a security-invoker query and half-open `[start_at, end_at)` semantics; events without an end are treated as instants. `search_notes` performs escaped, parameterized `ILIKE` matching and remains subject to notes RLS.
- **NestJS API:** authenticated CRUD for `/events` and `/notes`; event range query, note search, bounded cursor pagination, server-derived `user_id`, schema validation, and optimistic concurrency with `expected_version`.
- **Angular/Ionic client:** responsive month-plus-agenda Calendar, Notes create/edit/delete and Thai search, profile-timezone display/input, and API-backed home summaries for upcoming events and recent notes.
- **Time and content safety:** nonexistent and repeated local DST times are rejected; event instants are stored with timezone offsets. Notes render through escaped Angular interpolation as text, without parsing HTML or using `[innerHTML]`.
- **Decision:** see [ADR-0004](../../adr/0004-calendar-notes.md) for the month-plus-agenda, timezone, and plain-text Markdown choices.

## Checks passed

- `npm run ci`: Prettier, ESLint, all workspace typechecks, production builds, 64 unit/contract/timezone tests, and API health smoke passed (exit code 0).
- `npm run test:live`: G02, G03, and G04 live Auth/DB suites passed. G04 covered User A/B isolation, event overlap, cross-midnight and DST offset behavior, null end times, Thai search, literal wildcard handling, pagination, create/update/delete, and stale-version rejection.
- `npm run test:live:http`: G03 and G04 HTTP suites passed. G04 covered anonymous 401, event/note CRUD, Thai search, versioned update, reload persistence, and deletion.
- `supabase --workdir infra db advisors --local --type all`: returned `No issues found`.
- The P04 migration is present in local migration history at version `20261007114200`.

## Authenticated browser smoke

- On 2026-10-07 (Asia/Bangkok), used the existing authenticated G03 test-account session; no password or token was recorded.
- Calendar opened at `http://127.0.0.1:4200/calendar`; the October 2026 month grid and agenda rendered, and the new-event form opened. The home upcoming-events and recent-notes summaries returned their empty states without API errors.
- Notes opened at `http://127.0.0.1:4200/notes`; created `P4 browser smoke 2026-10-07`, confirmed it appeared in the list, then deleted the temporary note and confirmed the list returned to its empty state.
- The first browser load exposed an outdated API process (`Cannot GET /events` and `/notes`). Its command and age were checked against the current workspace build; the stale process was replaced with the current API build and the browser smoke then passed without API errors.

## Remaining scope boundary

- No Android device was connected during this turn, so P04 on-device rendering was not checked. P03's earlier native smoke remains documented separately in [P03 evidence](../P03/report.md).
