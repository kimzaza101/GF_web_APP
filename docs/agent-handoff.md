# Agent handoff

Updated: 2026-10-07 (Asia/Bangkok)

## Current gate

- Current phase: P03 — Tasks vertical slice completed; G03 live integration passed (G02 held on Android device smoke).
- G00: PASSED; inventory, original asset hashes, initial decisions, traceability and blockers recorded.
- G01: PASSED; baseline bootstrap with workspaces, lint, CI, and Android shell.
- G02: Live Supabase Auth/DB, triggers, RLS isolation verified; on-device Android smoke pending target device.
- G03: PASSED; Tasks schema, invariants, RLS isolation, NestJS CRUD, Angular UI, and live integration verified. See `docs/evidence/P03/report.md`.
- Android: Capacitor sync and debug APK builds passed using the existing E: SDK. Latest P03 APK details are in `docs/evidence/P03/report.md`.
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
- Migrations `20261007073259_p02_profiles_auth.sql` and `20261007084500_p03_tasks.sql` are applied.
- Live integration tests pass with `npm run test:live` (17 CI unit tests, 2 live test suites).
- Two original motion assets block G05's three-motion acceptance rule. This does not block P04.
- SDK/model distribution rights remain unverified; no public asset distribution.
- G02 remaining check: Android native device smoke-test on a connected device/emulator.
- Next work: Phase P04 — Calendar & Notes vertical slices (`public.events`, `public.notes`, NestJS controllers, Angular UI).
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.
