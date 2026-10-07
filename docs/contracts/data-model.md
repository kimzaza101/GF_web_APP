# Data model draft (P01)

The first application migration is drafted for P02 at `infra/supabase/migrations/20261007073259_p02_profiles_auth.sql`. It has not been replayed against a running Supabase database yet. Remaining tables below are planning drafts.

| Table | Owner | Important fields / invariants |
|---|---|---|
| `profiles` | `id = auth.users.id` | P02: display name, avatar, IANA timezone, locale. The persona ownership FK is deferred until P08 creates personas. |
| `tasks` | `user_id` | non-empty title; status `todo/doing/done`; priority `low/medium/high`; `due_date` XOR `due_at`; completed status and timestamp consistent; version for concurrent edits |
| `events` | `user_id` | start timestamp required; optional end must be later; nullable location |
| `notes` | `user_id` | non-empty content; optional title; plain text/Markdown sanitized before rendering |
| `conversations` | `user_id` | owner-bound title and timestamps |
| `messages` | parent conversation | allowed role; bounded metadata; ownership checked through parent conversation |
| `personas` | `user_id` | bounded user configuration below the core security prompt |
| `ai_runs`, `tool_executions`, `audit_logs` | server controlled | owner/run/step binding, idempotency, outcome and timestamps; no full prompt/note/credential storage |

All exposed public tables require narrowly scoped grants and RLS policies. SELECT, INSERT, UPDATE and DELETE policies are designed per table; UPDATE policies require both `USING` and `WITH CHECK`. Client write schemas must not allow `user_id`, `completed_at`, role, audit metadata or tool receipts.

Date-only tasks use `due_date`; exact time uses `due_at` with an explicit UTC offset in the API. Store timestamps as `timestamptz`, render using profile IANA timezone. Memories/vector search, recurring items and AI deletion are out of this phase.

New tables receive explicit grants and RLS policies in their migrations. P02's profile grants are limited to authenticated SELECT and selected preference columns for UPDATE; database replay and RLS isolation tests are still pending.
