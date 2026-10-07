# Agent handoff

Updated: 2026-10-07 (Asia/Bangkok)

## Current gate

- Current phase: P03/G03 closed; P04 waits for the remaining native Android Auth smoke if the full G02 definition is required.
- G00: PASSED; inventory, original asset hashes, initial decisions, traceability and blockers recorded.
- G01: PASSED; baseline bootstrap with workspaces, lint, CI, and Android shell.
- G02: Live Supabase Auth/DB, triggers, RLS isolation and web flows passed; native Auth UI smoke is pending because `DNP_NX9` remains PIN-locked.
- G03: PASSED; bounded pagination, idempotent create, optimistic concurrency, Tasks schema/RLS, NestJS HTTP CRUD, Angular UI, and reload persistence verified through live web/API checks. APK install/launch also passed. See `docs/evidence/P03/report.md`.
- Android: Capacitor sync, debug APK build, install, and activity launch passed using the existing E: SDK and connected device `DNP_NX9`; screen-level Auth/Tasks interaction is not claimed until the device is unlocked.
- Supabase local stack: RUNNING with Docker on D: (`D:\DockerDesktopWSL\DockerDesktopWSL\main`); PostgreSQL 17, GoTrue Auth, and Mailpit active.
- Validation: `npm run ci` passed (17 tests); `npm run test:live` passed (G02 & G03 live suites).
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
- P03/G03 remaining checks: none for the defined web/API gate. The device used `adb reverse` to reach local API/Supabase ports; unlock it before claiming native UI/Auth smoke.
- Next work: finish native G02 smoke on `DNP_NX9`, then Phase P04 — Calendar & Notes vertical slices (`public.events`, `public.notes`, NestJS controllers, Angular UI).
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.
