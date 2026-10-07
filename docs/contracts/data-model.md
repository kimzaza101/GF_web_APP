# Data model (P01–P04)

The application migrations for P02, P03, and P04 (`20261007114200_p04_calendar_notes.sql`) are applied to the local PostgreSQL 17 database. P02/P03 migration replay and P04 non-destructive migration apply, RLS isolation, bounded pagination, overlap search, and table constraints are covered by live checks. Remaining tables below are planning drafts.

| Table | Owner | Important fields / invariants |
|---|---|---|
| `profiles` | `id = auth.users.id` | P02 (Implemented & verified): display name, avatar, IANA timezone, locale. The persona ownership FK is deferred until P08 creates personas. |
| `tasks` | `user_id` | P03 (Implemented & verified): non-empty title; status `todo/doing/done`; priority `low/medium/high`; `due_date` XOR `due_at`; completed status and timestamp consistent; version for concurrent edits; bounded cursor ordering; per-user idempotency key; RLS owner policies. |
| `events` | `user_id` | P04 (implemented): offset-aware start required; optional end later than start; nullable location; owner RLS; server-owned version; indexes support user/time ordering. Overlap uses `[start_at,end_at)`; no-end events are instants. |
| `notes` | `user_id` | P04 (implemented): non-empty text/Markdown content; optional title; owner RLS; server-owned version; bounded Thai substring search; Angular displays escaped text without HTML parsing. |
| `conversations` | `user_id` | owner-bound title and timestamps |
| `messages` | parent conversation | allowed role; bounded metadata; ownership checked through parent conversation |
| `personas` | `user_id` | bounded user configuration below the core security prompt |
| `ai_runs`, `tool_executions`, `audit_logs` | server controlled | owner/run/step binding, idempotency, outcome and timestamps; no full prompt/note/credential storage |

All exposed public tables require narrowly scoped grants and RLS policies. SELECT, INSERT, UPDATE and DELETE policies are designed per table; UPDATE policies require both `USING` and `WITH CHECK`. Client write schemas must not allow `user_id`, `completed_at`, role, audit metadata or tool receipts. The P04 search/overlap RPCs are security-invoker functions with execute granted only to `authenticated`; underlying table RLS remains in force.

Date-only tasks use `due_date`; exact time uses `due_at` with an explicit UTC offset in the API. Store timestamps as `timestamptz`, render using profile IANA timezone. Memories/vector search, recurring items and AI deletion are out of this phase.
