# Agent handoff

Updated: 2026-10-08 (Asia/Bangkok)

## Current gate

- Current phase: P03/G03 and P04/G04 closed. P05 implementation is present; G05 remains **BLOCKED** on the web screenshot, web runtime cleanup/re-entry proof, and Android asset-failure fallback. P06 implementation and checks are complete; **G06 PASSED** on 2026-10-08. Android verified all six mapped visuals, character hide, app-shell navigation, local Tasks create/delete, repeated route leave/re-entry, and background resume; `npm run ci` passed with 79/79 tests. See `docs/evidence/P06/report.md`. The Chat route is the expected P01 placeholder. P07 local gateway and Architecture v1 Model Layer (Router, Dynamic Tools, Fast/Deep Planner, Thai Persona, Embeddings) are implemented and passed local verification (see `docs/evidence/P07/report.md` and `docs/contracts/home-ai-gateway-api.md`); G07's cloud route still awaits a user-selected tunnel and credentials. P08 remains on hold at the user's request; do not start the n8n/AI Chat integration until that hold is lifted.
- G00: PASSED; inventory, original asset hashes, initial decisions, traceability and blockers recorded.
- G01: PASSED; baseline bootstrap with workspaces, lint, CI, and Android shell.
- G02: PASSED; Live Supabase Auth/DB, triggers, RLS isolation and web flows verified; native Auth UI smoke verified on physical device `DNP_NX9` (login succeeded).
- G03: PASSED; bounded pagination, idempotent create, optimistic concurrency, Tasks schema/RLS, NestJS HTTP CRUD, Angular UI, and reload persistence verified through live web/API checks. Native Android smoke verified on physical device `DNP_NX9` (navigated to Tasks list and opened new task creation form). Debug manifest configured with `usesCleartextTraffic="true"` for local loopback. See `docs/evidence/P03/report.md`.
- Android: Capacitor sync, debug APK build, install, activity launch, login, and Tasks list / create form navigation verified on connected physical device `DNP_NX9` with ADB reverse for API (:3001) and Supabase (:54321).
- Supabase local stack: RUNNING with Docker on D: (`D:\DockerDesktopWSL\DockerDesktopWSL\main`); PostgreSQL 17, GoTrue Auth, and Mailpit active.
- Validation: final P04 `npm run ci` passed (64 tests); `npm run test:live` passed for G02/G03/G04; `npm run test:live:http` passed for G03/G04; Supabase advisors found no issues. Authenticated browser smoke opened Calendar and its create form, verified Notes create/delete, and confirmed Home summaries without API errors. See `docs/evidence/P03/report.md` and `docs/evidence/P04/report.md`.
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
- Migrations `20261007073259_p02_profiles_auth.sql`, `20261007084500_p03_tasks.sql`, `20261007091006_p03_concurrency_idempotency_pagination.sql`, and `20261007114200_p04_calendar_notes.sql` are applied locally. P04 was applied with `supabase --workdir infra migration up --local`, without resetting local data.
- Current `npm run test:live` includes G02, G03, and G04 database/API suites; `npm run test:live:http` includes G03 and G04 HTTP suites.
- User-supplied Cubism Web SDK 5-r.5 is at `D:\GF_web_APP\CubismSdkForWeb-5-r.5`; Core is copied into ignored client assets during build. The direct browser harness rendered the model and loaded physics; it is not evidence for the authenticated app route.
- Current model has 9 distinct motion files/groups and 12 expressions; the three-motion threshold is met. LipSync IDs remain empty.
- `npm run ci` passes with 64 tests. Capacitor sync and Gradle debug APK build pass; APK SHA-256 and asset inspection are recorded in `docs/evidence/P05/report.md`.
- G05 recheck (2026-10-08): web route rendered with 9 motions/12 expressions; `HappyBounce` and `03_angry` controls worked; forced HTTP 404 displayed static fallback and the restored manifest loaded again. Android emulator `emulator-5554` rendered the model and returned to ready after Back → Settings → Live2D. The updated P06 release path was subsequently exercised on Android: repeated Back → Settings → Live2D cycles and background resume returned to a ready model. Evidence is in `docs/evidence/P05/report.md` and `docs/evidence/P06/report.md`. G05 remains blocked because the web screenshot and web runtime cleanup verification are missing, as is Android asset-failure fallback verification.
- Model/SDK rights for public release remain unverified; do not publish or redistribute those assets until terms are reviewed for the intended release.
- P03/G03 remaining checks: none; current recheck reused saved Android evidence because no device was attached. Native smoke on `DNP_NX9` remains documented in the P03 report.
- P04/G04: events and notes schema/RLS, NestJS CRUD/search/overlap endpoints, Angular month-plus-agenda/notes pages, and Home summaries are implemented and verified. Live database and HTTP tests plus authenticated browser smoke pass; final evidence is in `docs/evidence/P04/report.md`. P04 Android rendering was not checked.
- Next work: finish the remaining G05 evidence if that gate is to be closed; G07 cloud routing remains pending a tunnel choice/credentials. P06/G06 is closed. Model Layer & Gateway (P07 & Architecture v1) is fully implemented and tested (8/8 unit tests pass, live integration with Ollama passed with tool calling, structured JSON, 768-dim embeddings, and concurrency busy guard). Full API Contract for n8n is published in `docs/contracts/home-ai-gateway-api.md`. P08 workflow integration remains on hold per the user's instruction. Keep source/caches/build outputs on D:.
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.

## Parallel work packet: Behavior Planner (completed 2026-10-07)

- Parallel packet BP01–BP03 is completed: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`), `Behavior_Planner_Execution_Plan_TH.md` (decisions D-BP01–D-BP08, test matrix).
- Scope delivered: pure-TypeScript `@secretary/behavior-planner` workspace package + thin Angular `BehaviorPlannerService` wrapper (`apps/client/src/app/character/behavior/behavior-planner.service.ts`).
- Verification: Gates GBP01, GBP02, and GBP03 PASSED. Full CI suite passes 54 tests (17 baseline/tasks + 37 behavior planner unit tests) with `npm run ci`. Zero runtime dependencies, no Live2D SDK imports, no network/LLM calls. Average `plan()` performance is ~0.007 ms/call (<2 ms budget). See `docs/evidence/BP/report.md`.
- Next wiring step: deferred to Phase P06 (Character Controller wiring).
- BP completion snapshot: `model/` contains the Live2D character Sparks (`sparks.model3.json`, then 2 distinct motion files, 12 expressions). The P05 refresh supersedes that historical motion count with 9 current distinct motion files/groups; logical parameter targets in `@secretary/behavior-planner` remain decoupled from Live2D parameter IDs.
- At BP completion, P04 (Calendar & Notes) was the active main development phase; see the current gate section above for the P05 update.

