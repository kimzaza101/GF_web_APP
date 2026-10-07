# Agent handoff

Updated: 2026-10-07 (Asia/Bangkok)

## Current gate

- Current phase: P02 — Auth/profile source implemented; G02 runtime gate is still blocked
- G00: PASSED; inventory, original asset hashes, initial decisions, traceability and blockers recorded.
- G01: PASSED; the original P01 baseline ran 3 tests. P02's later `npm run ci` run passed 11 unit/contract tests; see the P02 report.
- Android: Capacitor shell and debug APK builds passed using the existing E: SDK. The P01 APK details are historical; the current P02 APK SHA-256 and size are in `docs/evidence/P02/report.md`. Device install/runtime was not tested.
- Supabase local stack: NOT RUN; Docker daemon is unavailable. No hosted project was linked or modified.
- P02 source: profile/RLS migration drafted, Angular email/password auth and callback/session flow, NestJS JWT-checked profile endpoints, client runtime config, and tests are present. The migration is not applied and no real Auth request has been tested.
- P02 validation: `npm run ci` passed (format, lint, typecheck, client/API builds, 11 unit/contract tests, health smoke); Android `cap sync` and debug APK build passed. Device sign-in/session persistence was not tested. See `docs/evidence/P02/report.md`.
- Storage: npm/temp/Gradle/Java caches and build outputs are on D:; `E:\AndroidSDK` was used read-only. No intentional writes/config changes on C:.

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

- Docker API unavailable. Local Supabase startup and database integration are blocked until Docker is running with data on D:.
- The local Supabase CLI config exists under `infra/supabase/`; workdir is `infra/`. No remote project is selected.
- Two original motion assets block G05's three-motion acceptance rule. This does not block P01.
- SDK/model distribution rights remain unverified; no public asset distribution.
- P02 source uses local redirects `http://127.0.0.1:4200/auth/callback`, `http://localhost:4200/auth/callback`, and `app.gfweb.secretary://auth/callback`. These are in `infra/supabase/config.toml`; they are not a hosted project's allowlist. D11 remains proposed for hosted deployment.
- P02 G02 remains blocked until either (a) Docker works with its data location confirmed on D: for local Supabase or (b) the user designates an authorized development Supabase project and its Auth redirect setup. Then replay the migration, test confirmation/reset, session restore/refresh/logout, no/forged/expired/wrong-issuer/wrong-audience JWT rejection, User A/B RLS isolation, and Android auth callback/session on a target.
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker. Current runtime config was built with a blank publishable key because `apps/client/.env` is absent.
- P01's exact command list and checksum remain recorded in `docs/evidence/P01/report.md` as historical evidence. The latest source/checks/APK and G02 limits are recorded in `docs/evidence/P02/report.md`.
