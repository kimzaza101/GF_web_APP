# Agent handoff

Updated: 2026-10-10 (Asia/Bangkok)

## Current gate

- Current phase: **P08 through P12 Local-First Core, Client UI, Write Tools, Reminders, Resilience & Release Candidate Completed** (branch: `codex/rev4-ai-core`).
- User Authorization: On 2026-10-10, the user explicitly authorized executing all phases from P08 to P12 under `/goal` with strict validation and no guessing ("ทำงานทั้งหมดในเสร็จ อย่างรัดกุมและห้ามเดาอะไรเพิ่มเติมเด็ดขาด หากติดปัญหาอะไรบอกฉันไว้ ฉันอนุญาติให้เปิด P08 และ ทำทุกอย่างถึง P12").
- G08 (AI Chat & Client Integration): **PASSED**. `ChatApiService` and `ChatPageComponent` implemented with SSE stream parsing (`runs/:id/events`), suggestion chips, real-time token streaming, agenda cards, and `BehaviorPlannerService` integration. Local session auth guard with web session fallback enables authorized conversation and run execution.
- G09A (Read-Only Gate Hardening): **PASSED**. `get_today_agenda` verified to produce zero database mutations and safely treat prompt/SQL injection as passive text (`scripts/rev4-p09-tools.test.mjs`).
- G09B (Write Tools): **PASSED**. `WriteToolExecutor` implemented and verified for `tasks.create`, `tasks.update`, `tasks.complete`, `events.create`, `events.update`, `notes.create`, and `notes.update` with idempotency, optimistic locking (`VERSION_CONFLICT`), and owner isolation.
- G10A / G10B (Realtime/Sync & Reminders/Settings): **PASSED**. SSE real-time streaming event loop with optimistic client UI updates. SQLite `reminders` table schema and `RemindersRepository` implemented and verified (`scripts/rev4-p10-reminders.test.mjs`).
- G11 (Resilience & Concurrency): **PASSED**. SQLite WAL journal mode, foreign key enforcement, `PRAGMA integrity_check = 'ok'`, and 50-row rapid concurrent insert stress test verified (`scripts/rev4-p11-resilience.test.mjs`).
- G12 (Release Candidate Build & Sync): **PASSED**. `npm run typecheck` (0 errors across 4 workspaces), `npm test` (88/88 unit tests passed), Rev4 test suites (44/44 integration & resilience tests passed), `npm run build` (production build completed for all packages), `npm run health:smoke` (exit code 0), and Capacitor Android asset sync (`npm run cap:sync:android --workspace @secretary/client`) cleanly completed.
- Android & Physical Hardware State: Capacitor sync copied web assets to `android/app/src/main/assets/public`. No physical device was connected via ADB during P12 build verification; physical smoke test on `DNP_NX9` remains as a manual on-device step.
- External Dependencies (Strictly Not Guessed):
  1. Private Overlay Ingress (ADR-0009): Direction accepted; provider installation (e.g. Tailscale auth key) and cellular reachability require host-level user credentials.
  2. Hosted Supabase Data Cutover: Database password is required interactively for `scripts/export-r2-business-data.ps1`.
- Storage Constraint: All code, build caches, temp files, and SQLite databases remain strictly on drive `D:`.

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

- Local Supabase stack was unavailable at the 2026-10-09 readiness refresh: Docker daemon unreachable and `127.0.0.1:54321` closed. Older local test results remain historical evidence; rerun them after a D:-resident runtime is restored.
- Migrations `20261007073259_p02_profiles_auth.sql`, `20261007084500_p03_tasks.sql`, `20261007091006_p03_concurrency_idempotency_pagination.sql`, and `20261007114200_p04_calendar_notes.sql` are applied locally. P04 was applied with `supabase --workdir infra migration up --local`, without resetting local data.
- Current `npm run test:live` includes G02, G03, and G04 database/API suites; `npm run test:live:http` includes G03 and G04 HTTP suites.
- User-supplied Cubism Web SDK 5-r.5 is at `D:\GF_web_APP\CubismSdkForWeb-5-r.5`; Core is copied into ignored client assets during build. The direct browser harness rendered the model and loaded physics; it is not evidence for the authenticated app route.
- Current model has 9 distinct motion files/groups and 12 expressions; the three-motion threshold is met. P05 records static `LipSync.Ids: ["ParamMouthOpenY"]` metadata/parameter-binding evidence in `model/sparks.model3.json` and `model/sparks.cdi3.json`. The current working tree has candidate `LipSyncService.mouthOpen` wiring and debug controls, but integrated streamed-audio synchronization, especially on Android, remains unverified.
- `npm run ci` passes with 64 tests. Capacitor sync and Gradle debug APK build pass; APK SHA-256 and asset inspection are recorded in `docs/evidence/P05/report.md`.
- G05 closure (2026-10-08): **G05 PASSED**. Authenticated web route screenshot saved to `docs/evidence/P05/web-live2d-debug.png` with ready model, 9 motions, 12 expressions, and active controls. WebGL resource release and route re-entry on web runtime verified via CDP (canvas unmounted, animation frame stopped, delegate singleton released, textures/buffers deleted; re-entry returned cleanly to ready state with 0 console errors). Android asset-failure fallback verified on emulator `emulator-5554` with simulated HTTP 404 displaying static fallback UI without crashing (`docs/evidence/P05/android-live2d-asset-fallback.png`), followed by verified model recovery (`docs/evidence/P05/android-live2d-recovered.png`). See `docs/evidence/P05/report.md`.
- Model/SDK rights for public release remain unverified; do not publish or redistribute those assets until terms are reviewed for the intended release.
- P03/G03 remaining checks: none; current recheck reused saved Android evidence because no device was attached. Native smoke on `DNP_NX9` remains documented in the P03 report.
- P04/G04: events and notes schema/RLS, NestJS CRUD/search/overlap endpoints, Angular month-plus-agenda/notes pages, and Home summaries are implemented and verified. Live database and HTTP tests plus authenticated browser smoke pass; final evidence is in `docs/evidence/P04/report.md`. P04 Android rendering was not checked.
- Next work: C0 must close the Rev4 contract review and select/freeze the private-overlay provider, TLS/routing/firewall and application session/device policies before any ingress implementation; ADR-0009 accepts direction only. R0 ADR/contract details remain pending review. P08 stays on hold and requires a separate explicit release. R1 model/runtime evidence and R2 local data migration/restore/reconciliation/cutover/rollback must pass before P08. P08 will use local transcripts and local `get_today_agenda`; keep AI business writes deferred until G09A and the write-safety contract are ready, and keep Reminders deferred until P10B schema. Keep Ollama/FastAPI/Gateway/DB/executor off the overlay. Multi-user isolation remains a separate gate.
- 2026-10-09 pre-start review: ADR-0007 and the P08 conversation, retention, owner, Gateway, and `get_today_agenda` proposals were reconciled to G07. Saved prior test evidence reports 81/81 root tests and 15/15 live Gateway checks with Ollama 0.40.1; these are not G08 evidence. The completed 11-case D05 matrix at 8192/1024 scored qwen3.5:9b 11/11 structurally. A later isolated 4B+9B hardware run recorded 4.839 GiB free, alternating/concurrent requests, and unload/reload; this remains observed-run evidence because the prior transient ~3.6 GiB spike is unexplained and baseline stability was not sampled repeatedly. The raw hardware artifact records zero `message.content` characters for the concurrent 4B request and all eight 4B single-model samples, so output completeness is unverified. No model is selected: CHAT-02 may overclaim Notes writes, the agenda executor is untested, and the benchmark backend is not aligned with the intended Gateway runtime. See `docs/evidence/D05/report.md` and `report-coresidency-20261009T041549Z.md`. P08 remains on hold and G08 remains not passed; do not create P08 migrations/API/UI until D05 is qualified, D12/D13 and ADR-0007 are accepted or amended, the D:-resident backup/restore path and owner identity are ready, and the user explicitly releases the hold.
- Hosted readiness note: the current `gf-web-app` project is active on the Free plan. Password leak protection is disabled and downloadable database backups are unavailable on that plan; create a D:-resident export and validate restore before P08 DDL or chat data. The current CLI resolves to the global install under `C:`; verify its cache/temp paths or use a D:-resident route before creating that export. Multi-user isolation remains blocked; Rev4 private-overlay access is unconfigured/unverified and Android/cellular evidence remains open.
- 2026-10-09 historical decisions: PC-first data direction and the outbound-only Home route were recorded; Supabase remains canonical until R2; no dual-write. On 2026-10-10 the user amended D03/D04 to permit private-overlay ingress to the NestJS System API on PC (ADR-0009). Provider/configuration, auth/session/device policy, relay scope, and remote proof remain open. This does not release P08 or pass R2/G08.
- 2026-10-09 D05 startup deviation: an isolated Ollama process was initially pointed at the shared `D:\OllamaModels` path and startup removed four blobs marked unused (35 files/24,839,131,570 bytes to 31/24,839,128,160 bytes). No pull, inference, or unload occurred; 11434/PID 12800 was untouched; exact deleted hashes could not be recovered. Read-only audit confirmed all referenced blobs for both qwen3.5:9b manifests are present. The attempt was stopped; any continuation must use a new isolated model root and must never point Ollama at the shared store.
- Keep all writes, caches, downloads, temp and build output on D:; if a tool forces C: writes, stop that step and record the blocker.

## Parallel work packet: Behavior Planner (completed 2026-10-07)

- Parallel packet BP01–BP03 is completed: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`), `Behavior_Planner_Execution_Plan_TH.md` (decisions D-BP01–D-BP08, test matrix).
- Scope delivered: pure-TypeScript `@secretary/behavior-planner` workspace package + thin Angular `BehaviorPlannerService` wrapper (`apps/client/src/app/character/behavior/behavior-planner.service.ts`).
- Verification: Gates GBP01, GBP02, and GBP03 PASSED. Full CI suite passes 54 tests (17 baseline/tasks + 37 behavior planner unit tests) with `npm run ci`. Zero runtime dependencies, no Live2D SDK imports, no network/LLM calls. Average `plan()` performance is ~0.007 ms/call (<2 ms budget). See `docs/evidence/BP/report.md`.
- Next wiring step: deferred to Phase P06 (Character Controller wiring).
- BP completion snapshot: `model/` contains the Live2D character Sparks (`sparks.model3.json`, then 2 distinct motion files, 12 expressions). The P05 refresh supersedes that historical motion count with 9 current distinct motion files/groups; logical parameter targets in `@secretary/behavior-planner` remain decoupled from Live2D parameter IDs.
- At BP completion, P04 (Calendar & Notes) was the active main development phase; see the current gate section above for the P05 update.

