# Agent handoff

Updated: 2026-10-08 (Asia/Bangkok)

## Current gate

- Current phase: P00–P06 are closed; G05/G06 passed (see phase evidence). P07 local Gateway checks passed and **G07 PASSED** for the hosted synthetic, tool-free queue slice; details are in `docs/evidence/P07/hosted-roundtrip.md`. The NestJS smoke API used in G07 is loopback-only and is not a public/cloud deployment. P08 remains on hold and G08 is not passed; ADR-0007 remains Proposed. Agreed P08 scope is persisted multi-turn chat/run/status plus a first read-only `get_today_agenda` tool slice. Defer write tools until G09A and the write-safety contract pass (P09B); defer Reminders until their schema gate (currently P10B); delete tools remain out of scope. Do not begin P08 implementation until the user explicitly lifts the hold.
- P08 tool-boundary review: the current P07 worker correctly requires `allowed_tools=[]` and rejects tool calls; no P08 NestJS tool executor exists. The Gateway still exposes broader task/calendar/note/Reminder schemas and a multi-step planner. After the hold is lifted, NestJS must build the single-tool capability and enforce name, arguments, ownership, one-call limit, and no business-record mutation server-side; P08 still persists chat/run/status/ledger records. Prompt text and Gateway schemas are not authorization. See `docs/contracts/p08-read-only-tool-contract.md`, `docs/evidence/P08/report.md`, and `docs/evidence/P08/thai-golden-set.json`.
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
4. `docs/decision-register.md`, `docs/requirements-traceability.md`, `docs/risk-register.md`, `docs/project-overview.md`
5. This file, `git status --short`, and `docs/evidence/P00/summary.md` / `docs/evidence/P01/report.md` / `docs/evidence/P02/report.md`

## P01 scope (historical baseline)

Build scripts should put npm/temp/Angular/Gradle/Java caches on D:; use E:\AndroidSDK as an existing read-only SDK if needed. Do not change persistent environment variables or install globally. Core shell contains no Auth, CRUD, AI or Live2D integration. API health must not depend on Supabase or AI.

## Blockers and next work

- Local Supabase stack is running on `http://127.0.0.1:54321` with DB and Auth confirmed.
- Migrations `20261007073259_p02_profiles_auth.sql`, `20261007084500_p03_tasks.sql`, `20261007091006_p03_concurrency_idempotency_pagination.sql`, and `20261007114200_p04_calendar_notes.sql` are applied locally. P04 was applied with `supabase --workdir infra migration up --local`, without resetting local data.
- Current `npm run test:live` includes G02, G03, and G04 database/API suites; `npm run test:live:http` includes G03 and G04 HTTP suites.
- User-supplied Cubism Web SDK 5-r.5 is at `D:\GF_web_APP\CubismSdkForWeb-5-r.5`; Core is copied into ignored client assets during build. The direct browser harness rendered the model and loaded physics; it is not evidence for the authenticated app route.
- Current model has 9 distinct motion files/groups and 12 expressions; the three-motion threshold is met. Static recheck found `LipSync.Ids: ["ParamMouthOpenY"]` in `model/sparks.model3.json` and the parameter in `model/sparks.cdi3.json`; the current working tree has candidate `LipSyncService.mouthOpen` wiring and debug controls, but runtime lip sync remains unverified.
- `npm run ci` passes with 64 tests. Capacitor sync and Gradle debug APK build pass; APK SHA-256 and asset inspection are recorded in `docs/evidence/P05/report.md`.
- G05 closure (2026-10-08): **G05 PASSED**. Authenticated web route screenshot saved to `docs/evidence/P05/web-live2d-debug.png` with ready model, 9 motions, 12 expressions, and active controls. WebGL resource release and route re-entry on web runtime verified via CDP (canvas unmounted, animation frame stopped, delegate singleton released, textures/buffers deleted; re-entry returned cleanly to ready state with 0 console errors). Android asset-failure fallback verified on emulator `emulator-5554` with simulated HTTP 404 displaying static fallback UI without crashing (`docs/evidence/P05/android-live2d-asset-fallback.png`), followed by verified model recovery (`docs/evidence/P05/android-live2d-recovered.png`). See `docs/evidence/P05/report.md`.
- Model/SDK rights for public release remain unverified; do not publish or redistribute those assets until terms are reviewed for the intended release.
- P03/G03 remaining checks: none; current recheck reused saved Android evidence because no device was attached. Native smoke on `DNP_NX9` remains documented in the P03 report.
- P04/G04: events and notes schema/RLS, NestJS CRUD/search/overlap endpoints, Angular month-plus-agenda/notes pages, and Home summaries are implemented and verified. Live database and HTTP tests plus authenticated browser smoke pass; final evidence is in `docs/evidence/P04/report.md`. P04 Android rendering was not checked.
- Next work: P08 remains on hold despite G07 passing; wait for the user to lift the hold before Chat implementation. On release, implement persisted chat/run/status and the read-only `get_today_agenda` slice first; keep writes deferred until G09A passes and the write-safety contract is ready, and keep Reminders deferred until P10B schema. Before Android or remote client integration, deploy the API on reachable HTTPS and decide multi-user worker isolation. P07 model/Gateway test and Node-RED evidence are in `docs/evidence/P07/report.md` and `docs/evidence/P07/hosted-roundtrip.md`.
- 2026-10-09 pre-start review: ADR-0007 and the P08 conversation, retention, owner, Gateway, and `get_today_agenda` proposals were reconciled to G07. Saved prior test evidence reports 81/81 root tests and 15/15 live Gateway checks with Ollama 0.40.1; these are not G08 evidence. The first D05 GPU matrix ran four models across 14 active Thai fixtures, but no candidate passed all structural requirements and its temporary raw output disappeared; a reproducible follow-up is underway. See `docs/evidence/D05/report.md` and `docs/evidence/P08/preflight.md`. P08 remains on hold and G08 remains not passed; do not create P08 migrations/API/UI until D05 selects a qualified model, D12/D13 and ADR-0007 are accepted or amended, the D:-resident backup/restore path is validated, and the user explicitly releases the hold.
- Hosted readiness note: the current `gf-web-app` project is active on the Free plan. Password leak protection is disabled and downloadable database backups are unavailable on that plan; create a D:-resident export and validate restore before P08 DDL or chat data. The current CLI resolves to the global install under `C:`; verify its cache/temp paths or use a D:-resident route before creating that export. Multi-user and public/Android integrations remain blocked on tenant-isolated queue access and reachable HTTPS.
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.

## Parallel work packet: Behavior Planner (completed 2026-10-07)

- Parallel packet BP01–BP03 is completed: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`), `Behavior_Planner_Execution_Plan_TH.md` (decisions D-BP01–D-BP08, test matrix).
- Scope delivered: pure-TypeScript `@secretary/behavior-planner` workspace package + thin Angular `BehaviorPlannerService` wrapper (`apps/client/src/app/character/behavior/behavior-planner.service.ts`).
- Verification: Gates GBP01, GBP02, and GBP03 PASSED. Full CI suite passes 54 tests (17 baseline/tasks + 37 behavior planner unit tests) with `npm run ci`. Zero runtime dependencies, no Live2D SDK imports, no network/LLM calls. Average `plan()` performance is ~0.007 ms/call (<2 ms budget). See `docs/evidence/BP/report.md`.
- Next wiring step: deferred to Phase P06 (Character Controller wiring).
- BP completion snapshot: `model/` contains the Live2D character Sparks (`sparks.model3.json`, then 2 distinct motion files, 12 expressions). The P05 refresh supersedes that historical motion count with 9 current distinct motion files/groups; logical parameter targets in `@secretary/behavior-planner` remain decoupled from Live2D parameter IDs.
- At BP completion, P04 (Calendar & Notes) was the active main development phase; see the current gate section above for the P05 update.

