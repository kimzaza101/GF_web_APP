# P03 / G03 report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P03/G03 complete on the live Supabase database, NestJS HTTP API, and Angular/Ionic UI. The debug APK installs and launches on `DNP_NX9`; screen-level Android Auth/Tasks interaction remains pending while that device is PIN-locked.
- Supabase CLI: 2.109.0.
- Migrations applied: `infra/supabase/migrations/20261007084500_p03_tasks.sql` and `infra/supabase/migrations/20261007091006_p03_concurrency_idempotency_pagination.sql` (verified via `supabase --workdir infra db reset`).

## Source completed

- **Database (`public.tasks`):**
  - Columns: `id`, `user_id` (FK `auth.users`), `title`, `description`, `status` (`todo`, `doing`, `done`), `priority` (`low`, `medium`, `high`), `due_date`, `due_at`, `completed_at`, `version`, `created_at`, `updated_at`, plus internal `idempotency_key`/`idempotency_hash` columns.
  - Invariants: mutual exclusion between `due_date` and `due_at`; `status = 'done'` requires `completed_at is not null`; open tasks require `completed_at is null`; `version > 0`.
  - Triggers: `app_private.process_task_mutation()` automatically sets/clears `completed_at` on status transitions, touches `updated_at`, and increments `version` for optimistic concurrency.
  - Indexes on `(user_id, status)`, `(user_id, due_date)`, `(user_id, due_at)`, `(user_id, created_at desc)`, `(user_id, created_at desc, id desc)`, and a partial unique index for `(user_id, idempotency_key)`.
  - RLS enabled with explicit owner policies for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- **Backend API (`apps/api/src/tasks/task.controller.ts`):**
  - Endpoints: `GET /tasks` (bounded cursor pagination and status/priority filtering), `POST /tasks` (server derives `user_id` and honors `Idempotency-Key`), `GET /tasks/:id`, `PATCH /tasks/:id` (optional `expected_version`), `DELETE /tasks/:id`, and `POST /tasks/:id/complete`.
  - Protected with `SupabaseAuthGuard` and request-scoped user client.
- **Frontend UI (`apps/client/`):**
  - `TaskApiService`: signals-based state management (`tasks`, `loading`, `error`) and CRUD methods.
  - `TasksPageComponent`: full-featured Ionic/Angular page with segment filters (All, To Do, Doing, Done), inline creation/edit forms supporting date-only and datetime, priority badges, completion toggles, and deletion.
  - Route `/tasks` mapped to `TasksPageComponent` with `requireAuthGuard`.

## Checks and evidence passed

- `npm run ci`: format check (Prettier), lint (ESLint), typecheck for all workspaces, production builds, 17 unit/contract tests, and API health smoke all passed (Exit code 0).
- `supabase --workdir infra db reset`: cleanly recreated database and replayed the P02, P03, and P03 completion migrations (Exit code 0).
- `supabase --workdir infra db advisors --local --type all`: returned only INFO notices for pre-existing/low-use task filter indexes; no security or error-level finding was reported.
- `npm run test:live` (`scripts/test-live-g02.mjs` and `scripts/test-live-g03.mjs`):
  - Proved User A and User B cross-user RLS isolation on tasks (User A sees 0 of User B's tasks; User A cannot get, update, or delete User B's tasks).
  - Proved completion invariant and version incrementing on `completeTask` and `reopenTask`.
  - Proved database check constraint rejects inserting both `due_date` and `due_at`.
  - Proved cursor pagination, repeat `Idempotency-Key` replay without a duplicate row, and stale `expected_version` update rejection.
  - Proved full CRUD cycle through NestJS `TaskController` with live Auth context.
- `npm run test:live:http`: proved the same create/list/update/complete/reopen/delete path through the running NestJS HTTP server, including anonymous 401, idempotency replay, reload persistence, and stale edit 409.
- Angular UI smoke: through the running app, registered/logged in a test user, created a task, completed/reopened it, edited it, reloaded the route, and observed the edited task persisted in the rendered Tasks list. A screenshot was captured in the Codex browser session; the test task was left in local data for traceability.
- `npm --workspace @secretary/client run cap:sync:android`: synced web assets and plugins (Exit code 0).
- `gradlew.bat assembleDebug --no-daemon`: `BUILD SUCCESSFUL` (153 actionable tasks).
- Debug APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`; 4,639,454 bytes; SHA-256 `DD487ABF422B1DCEDD63B8D48D8065F76281DB104C2DF648A988B8D9DAFED0CC`; installed and launched on the connected Android device `DNP_NX9` after `adb reverse tcp:3001 tcp:3001` and `adb reverse tcp:54321 tcp:54321`. The activity was confirmed behind the device PIN screen; no native UI action is claimed.
