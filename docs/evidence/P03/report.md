# P03 / G03 report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P03 Tasks vertical slice complete; G03 integration PASSED on Web, NestJS API, PostgreSQL 17 schema, triggers, and RLS isolation. Android native APK built successfully.
- Supabase CLI: 2.109.0.
- Migration applied: `infra/supabase/migrations/20261007084500_p03_tasks.sql` (verified via `supabase --workdir infra db reset`).

## Source completed

- **Database (`public.tasks`):**
  - Columns: `id`, `user_id` (FK `auth.users`), `title`, `description`, `status` (`todo`, `doing`, `done`), `priority` (`low`, `medium`, `high`), `due_date`, `due_at`, `completed_at`, `version`, `created_at`, `updated_at`.
  - Invariants: mutual exclusion between `due_date` and `due_at`; `status = 'done'` requires `completed_at is not null`; open tasks require `completed_at is null`; `version > 0`.
  - Triggers: `app_private.process_task_mutation()` automatically sets/clears `completed_at` on status transitions, touches `updated_at`, and increments `version` for optimistic concurrency.
  - Indexes on `(user_id, status)`, `(user_id, due_date)`, `(user_id, due_at)`, and `(user_id, created_at desc)`.
  - RLS enabled with explicit owner policies for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- **Backend API (`apps/api/src/tasks/task.controller.ts`):**
  - Endpoints: `GET /tasks` (with optional status/priority filtering), `POST /tasks` (server derives `user_id` from token), `GET /tasks/:id`, `PATCH /tasks/:id`, `DELETE /tasks/:id`, and `POST /tasks/:id/complete`.
  - Protected with `SupabaseAuthGuard` and request-scoped user client.
- **Frontend UI (`apps/client/`):**
  - `TaskApiService`: signals-based state management (`tasks`, `loading`, `error`) and CRUD methods.
  - `TasksPageComponent`: full-featured Ionic/Angular page with segment filters (All, To Do, Doing, Done), inline creation/edit forms supporting date-only and datetime, priority badges, completion toggles, and deletion.
  - Route `/tasks` mapped to `TasksPageComponent` with `requireAuthGuard`.

## Checks and evidence passed

- `npm run ci`: format check (Prettier), lint (ESLint), typecheck for all workspaces, production builds, 17 unit/contract tests, and API health smoke all passed (Exit code 0).
- `supabase --workdir infra db reset`: cleanly recreated database and replayed migrations `20261007073259_p02_profiles_auth.sql` and `20261007084500_p03_tasks.sql` (Exit code 0).
- `npm run test:live` (`scripts/test-live-g02.mjs` and `scripts/test-live-g03.mjs`):
  - Proved User A and User B cross-user RLS isolation on tasks (User A sees 0 of User B's tasks; User A cannot get, update, or delete User B's tasks).
  - Proved completion invariant and version incrementing on `completeTask` and `reopenTask`.
  - Proved database check constraint rejects inserting both `due_date` and `due_at`.
  - Proved full CRUD cycle through NestJS `TaskController` with live Auth context.
- `npm --workspace @secretary/client run cap:sync:android`: synced web assets and plugins (Exit code 0).
- `gradlew.bat assembleDebug --no-daemon`: `BUILD SUCCESSFUL` (153 actionable tasks).
- Debug APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, 4,784,603 bytes; SHA-256 `BCE931618F61E7CF510A08FFA00D30AE5EC8E90E46789024500B65886DC31663`.
