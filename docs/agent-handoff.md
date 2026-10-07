# Agent handoff

Updated: 2026-10-07 (Asia/Bangkok)

## Current gate

- Current phase: P03/G03 closed; P04 (Calendar & Notes vertical slice) is ready to begin.
- G00: PASSED; inventory, original asset hashes, initial decisions, traceability and blockers recorded.
- G01: PASSED; baseline bootstrap with workspaces, lint, CI, and Android shell.
- G02: PASSED; Live Supabase Auth/DB, triggers, RLS isolation and web flows verified; native Auth UI smoke verified on physical device `DNP_NX9` (login succeeded).
- G03: PASSED; bounded pagination, idempotent create, optimistic concurrency, Tasks schema/RLS, NestJS HTTP CRUD, Angular UI, and reload persistence verified through live web/API checks. Native Android smoke verified on physical device `DNP_NX9` (navigated to Tasks list and opened new task creation form). Debug manifest configured with `usesCleartextTraffic="true"` for local loopback. See `docs/evidence/P03/report.md`.
- Android: Capacitor sync, debug APK build, install, activity launch, login, and Tasks list / create form navigation verified on connected physical device `DNP_NX9` with ADB reverse for API (:3001) and Supabase (:54321).
- Supabase local stack: RUNNING with Docker on D: (`D:\DockerDesktopWSL\DockerDesktopWSL\main`); PostgreSQL 17, GoTrue Auth, and Mailpit active.
- Validation: `npm run ci` passed (17 tests); `npm run test:live` passed (G02 & G03 live suites); `npm run test:live:http` passed.
- Storage: npm/temp/Gradle/Java caches and build outputs are on D:; `E:\AndroidSDK` and `E:\AndroidAVD` were used read-only. No intentional writes/config changes on C:.

## Git delivery for every agent

- Check the current branch, remote, `git status`, and diff before editing; do not trust this handoff's older branch/commit state without checking.
- Commit only files changed within the assigned task and push to the assigned branch on `origin` before handoff when credentials and access are available. Verify the remote contains the commit before reporting a successful push.
- Stage explicit paths. When other work is already modified or untracked, never use `git add -A` or include those files in another agent's commit.
- Coordinate shared branches/worktrees so agents commit and push serially. Never force-push, reset, or rewrite a published commit.
- If no remote/access/credential is available, preserve the local commit when possible and report the exact blocker, branch, and commit SHA; never put tokens or passwords in source, reports, or logs.

## Files to read before resuming

1. `AI_Personal_Secretary_Complete_Blueprint.md`
2. `AI_Secretary_Execution_Plan_TH.md`
3. `AI_Secretary_Agent_Handoff_Prompt_TH.md`
4. `docs/decision-register.md`, `docs/requirements-traceability.md`, `docs/risk-register.md`
5. This file, `git status --short`, and `docs/evidence/P00/summary.md` / `docs/evidence/P01/report.md` / `docs/evidence/P02/report.md`

## P01 scope (historical baseline)

Build scripts should put npm/temp/Angular/Gradle/Java caches on D:; use E:\AndroidSDK as an existing read-only SDK if needed. Do not change persistent environment variables or install globally. Core shell contains no Auth, CRUD, AI or Live2D integration. API health must not depend on Supabase or AI.

## Blockers and next work

- Local Supabase stack is running on `http://127.0.0.1:54321` with DB and Auth confirmed.
- Migrations `20261007073259_p02_profiles_auth.sql`, `20261007084500_p03_tasks.sql`, and `20261007091006_p03_concurrency_idempotency_pagination.sql` are applied.
- Live integration tests pass with `npm run test:live` (17 CI unit tests, 2 live test suites).
- Two original motion assets block G05's three-motion acceptance rule. This does not block P04.
- SDK/model distribution rights remain unverified; no public asset distribution.
- P03/G03 remaining checks: none. Web/API gate and on-device native smoke (login, Tasks list, create task form) are verified on `DNP_NX9` with `adb reverse` and debug cleartext manifest.
- Next work: Phase P04 — Calendar & Notes vertical slices (`public.events`, `public.notes`, NestJS controllers, Angular UI).
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.

## Parallel work packet: Behavior Planner (staged 2026-10-07)

- A separate agent packet is staged and ready: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`), `Behavior_Planner_Execution_Plan_TH.md` (phases BP01–BP03, decisions D-BP01–D-BP08), and `Behavior_Planner_Agent_Handoff_Prompt_TH.md`.
- Scope: pure-TypeScript `packages/behavior-planner` + thin Angular wrapper; no Live2D SDK, no LLM/network, no UI wiring. It does not touch or close any main-plan gate (P04 remains the next main phase) and is not blocked by the G05 motion blocker.
- P04/native-smoke agents and the BP agent work on disjoint files; both must stage only their own files.
