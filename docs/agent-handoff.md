# Agent handoff

Updated: 2026-10-08 (Asia/Bangkok)

## Current gate

- Current phase: P03/G03, P04/G04, P05/G05, and P06/G06 are closed. **G05 PASSED** on 2026-10-08 with saved authenticated web route screenshot (`docs/evidence/P05/web-live2d-debug.png`), automated proof of WebGL resource release and route re-entry on web runtime, and Android asset-failure fallback and recovery verified on emulator (`docs/evidence/P05/android-live2d-asset-fallback.png` and `docs/evidence/P05/android-live2d-recovered.png`). P06 implementation and checks are complete; **G06 PASSED** on 2026-10-08. Android verified all six mapped visuals, character hide, app-shell navigation, local Tasks create/delete, repeated route leave/re-entry, and background resume; `npm run ci` passed with 79/79 tests. See `docs/evidence/P05/report.md` and `docs/evidence/P06/report.md`. The Chat route is the expected P01 placeholder. P07 local gateway and Architecture v1 Model Layer (Router, Dynamic Tools, Fast/Deep Planner, Thai Persona, Embeddings) are implemented and passed local verification; see `docs/evidence/P07/report.md`. On 2026-10-08 the user accepted ADR-0006: host-pull Supabase Queue, with Node-RED 5.0.7 selected as the local consumer and n8n retained as optional fallback. Node-RED is running on authenticated loopback `127.0.0.1:1880`; hosted queue credentials are not configured. The latest instruction requests finishing G07 with a hosted roundtrip; G07 remains **NOT PASSED** while the hosted target and worker credentials are missing. Hosted expiry/retention and duplicate-result evidence also remain missing. A follow-up run-safety design is drafted in `docs/adr/0007-ai-run-execution-contract.md` and remains Proposed. P08 remains on hold at the user's request; do not begin chat schema/UI/integration until that hold is lifted and G07 is technically passed. See `docs/evidence/P07/report.md` and `docs/evidence/P08/report.md`.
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
- Next work: G05 and G06 are closed. G07's selected local runtime is Node-RED flow `infra/node-red/flows/p07-supabase-queue-worker.json`; the earlier `infra/home-ai-worker` remains reference/test code, its migration is applied locally, unit tests pass 6/6, and local Supabase advisors reported no issues. Node-RED booted on `127.0.0.1:1880`; unauthenticated Admin API returned 401 and authenticated flow inventory returned 200. No hosted worker credentials are configured, so no queue poll or Gateway roundtrip was run; hosted enqueue/result, finite expiry/retention, and redelivery safety remain unverified. The latest instruction requests the hosted G07 roundtrip; status remains **NOT PASSED** pending the hosted target and worker credentials. P07 gateway tests rechecked on 2026-10-08: `npm test` in `infra/home-ai-gateway` passed 15/15, including live Ollama chat, tool calling, structured JSON, 768-dim embeddings, planner/persona endpoints, sanitized tool results, multi-turn gateway input, and concurrency busy guard. Ollama listens on `127.0.0.1:11434`; gateway API contract for the queue worker is in `docs/contracts/home-ai-gateway-api.md`. n8n 2.42.4 is preserved as optional fallback. A proposed pre-P08 run contract is in `docs/adr/0007-ai-run-execution-contract.md`; it is not accepted. P08/G08 remain not started/not passed and P08 remains on hold; do not start until the user lifts the hold and G07 is technically passed. Keep source/caches/build outputs on D:.
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.

## Parallel work packet: Behavior Planner (completed 2026-10-07)

- Parallel packet BP01–BP03 is completed: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`), `Behavior_Planner_Execution_Plan_TH.md` (decisions D-BP01–D-BP08, test matrix).
- Scope delivered: pure-TypeScript `@secretary/behavior-planner` workspace package + thin Angular `BehaviorPlannerService` wrapper (`apps/client/src/app/character/behavior/behavior-planner.service.ts`).
- Verification: Gates GBP01, GBP02, and GBP03 PASSED. Full CI suite passes 54 tests (17 baseline/tasks + 37 behavior planner unit tests) with `npm run ci`. Zero runtime dependencies, no Live2D SDK imports, no network/LLM calls. Average `plan()` performance is ~0.007 ms/call (<2 ms budget). See `docs/evidence/BP/report.md`.
- Next wiring step: deferred to Phase P06 (Character Controller wiring).
- BP completion snapshot: `model/` contains the Live2D character Sparks (`sparks.model3.json`, then 2 distinct motion files, 12 expressions). The P05 refresh supersedes that historical motion count with 9 current distinct motion files/groups; logical parameter targets in `@secretary/behavior-planner` remain decoupled from Live2D parameter IDs.
- At BP completion, P04 (Calendar & Notes) was the active main development phase; see the current gate section above for the P05 update.

