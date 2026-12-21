# System and AI Core current status — 2026-10-12 12:17 ICT

This checkpoint supersedes older System/Core summaries where their status is newer. It distinguishes source/build and isolated tests from hosted, device, and data-recovery acceptance.

## Local System

- API `/ready` and Node Gateway `/health` returned ready/ok at 12:15 ICT. Gateway had zero active inferences, concurrency 1, and contexts 8192/2048/4096. Ollama 0.40.1 reported no loaded models.
- `npm run system:services` at 12:15 reported API/Gateway responding, private overlay online, and TTS unreachable. Audio remains disabled.
- `npm run system:diagnostics` at 12:17 reported SQLite/storage healthy, four fresh encrypted backups, 9,554,059,264 bytes free on D:, **5,093,634,048 bytes (4.74 GiB) free RAM**, and **13,406 MiB free VRAM**.
- Read-only ACL verification passed for 35 local-data objects and 3 secret files. The API supervisor and Relay Worker scheduled tasks were Running; the daily database backup task was Ready, with its last run result 0.
- These observations confirm the PC System is operational for local work. They do not prove public-device continuity, backup restore, or production data cutover.

## AI Core

- The Node Gateway is the only selected Core orchestrator. Its active profile configuration is Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, and Qwen3.5 9B Deep Planner. No model is selected for production.
- Rules-first + small-LLM routing and same-run receipt-based replanning are implemented. Latest bounded evidence remains composite Gateway **4/4**, hybrid Router **80/80 synthetic**, and standalone 9B **9/11**. These are limited qualification evidence, not production quality or C0 acceptance.
- The corrected D05 watcher (PID 16336) waits for free RAM ≥8 GiB and free VRAM ≥4,096 MiB. It is restricted to the user-selected composite Gateway profile + hybrid Router at 8K and skips standalone 9B. No inference has started in this watcher.
- Vector/automatic Memory and Audio are disabled. `embeddinggemma-2:270m` is installed, but no Gateway embedding profile is selected or qualified. System document retrieval has isolated test coverage; live long-document ingestion/citation against owner data remains unverified.
- Root `npm run ci` last passed 386/386 tests at the 11:48 ICT check, with formatting, lint, typechecks, builds, and health/readiness smoke. The latest P08 and C0 status reconciliation is in [P08 report](../../P08/report.md#current-ai-core-readiness-checkpoint-2026-10-12-1217-ict). P08 remains **IN PROGRESS**; C0/G08 remain **NOT PASSED**.

## Production Web and PWA

- Read-only Production check at 12:14 returned HTTP 200 but served `main-A3SKVIVO.js` (SHA-256 `9A1961CB88CF49AB9F026441C580BF8BBCABE28040BDB1462F03C166E41F2120`), which lacks the browser tab-session restore helper. The local Production-config candidate is `main-7B3KQ2TV.js` (SHA-256 `D8D1B8FA4B041B09D8B8A8B342B7596A67C724D0C1C698EB57CE0BAA1AAA9`) and includes session restore/refresh recovery.
- Production `manifest.webmanifest`, `ngsw-worker.js`, and `ngsw.json` requests still return SPA HTML fallback. The candidate output contains all three files, passes all 52 service-worker hashes and 8 manifest-icon checks, and uses the current public Production runtime config with PC-local SQLite and relay enabled. Vercel's static-file-first behavior means publishing the candidate should supply the missing assets; no rewrite change was made.
- No Production publish or paired-session creation occurred in this checkpoint. Hosted session reload/refresh and PWA installation remain pending release and owner-tab verification. See [live session recheck](device-session-live-production-recheck-20261012T1214-ict.json), [candidate build](client-release-candidate-20261012T1209-ict.json), and [PWA integrity](pwa-build-integrity-20261012T1157-ict.json).

## R2, mobile, and remaining acceptance

- The current Owner-scoped staging import contains one profile and zero Tasks/Events/Notes; the canonical PC database was not changed. `ValidateOnly` created no encrypted archive. A protected current-source archive, independent recovery custody, restore/rollback, reviewed reconciliation, and canonical cutover remain open.
- No physical Android device is attached. The Production-config APK is build evidence only; install, pairing, relay, and screen-level behavior remain unverified. Character logic/assets have isolated checks, but browser/Android render, physics, and license acceptance remain open.
- Real provider account connections remain deferred by the user. The read-only connector routes have synthetic/mocked coverage and default to disabled.
- Current root CI, synthetic fixtures, and local readiness do not close C0/P08/G08/R2. Production release approval, post-release pairing/reload check, ≥8 GiB D05 qualification, current-source encrypted restore/rollback, physical Android acceptance, and live Audio/Character acceptance remain outstanding.
