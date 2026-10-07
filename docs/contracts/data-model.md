# Data model (P01–P03)

The application migrations for P02 (`20261007073259_p02_profiles_auth.sql`) and P03 (`20261007084500_p03_tasks.sql`, `20261007091006_p03_concurrency_idempotency_pagination.sql`) have been applied and replayed against PostgreSQL 17 via `supabase --workdir infra db reset`. RLS isolation, bounded pagination, idempotency uniqueness and constraints are verified by live integration suites. Remaining tables below are planning drafts.

| Table | Owner | Important fields / invariants |
|---|---|---|
| `profiles` | `id = auth.users.id` | P02 (Implemented & verified): display name, avatar, IANA timezone, locale. The persona ownership FK is deferred until P08 creates personas. |
| `tasks` | `user_id` | P03 (Implemented & verified): non-empty title; status `todo/doing/done`; priority `low/medium/high`; `due_date` XOR `due_at`; completed status and timestamp consistent; version for concurrent edits; bounded cursor ordering; per-user idempotency key; RLS owner policies. |
| `events` | `user_id` | start timestamp required; optional end must be later; nullable location |
| `notes` | `user_id` | non-empty content; optional title; plain text/Markdown sanitized before rendering |
| `conversations` | `user_id` | owner-bound title and timestamps |
| `messages` | parent conversation | allowed role; bounded metadata; ownership checked through parent conversation |
| `personas` | `user_id` | bounded user configuration below the core security prompt |
| `ai_runs`, `tool_executions`, `audit_logs` | server controlled | owner/run/step binding, idempotency, outcome and timestamps; no full prompt/note/credential storage |

All exposed public tables require narrowly scoped grants and RLS policies. SELECT, INSERT, UPDATE and DELETE policies are designed per table; UPDATE policies require both `USING` and `WITH CHECK`. Client write schemas must not allow `user_id`, `completed_at`, role, audit metadata or tool receipts.

Date-only tasks use `due_date`; exact time uses `due_at` with an explicit UTC offset in the API. Store timestamps as `timestamptz`, render using profile IANA timezone. Memories/vector search, recurring items and AI deletion are out of this phase.
