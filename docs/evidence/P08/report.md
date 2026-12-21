# P08 / G08 recheck

## Latest live AI Core and System recheck — 2026-10-13 00:43 ICT

The current root CI is **405/405** with format, lint, typechecks, Client/API builds, and health smoke passed. At this recheck the local System API and Node Gateway are healthy, the private overlay is online, and Gateway reports contexts **8192/2048/4096**, one-request concurrency, vector Memory enabled, automatic capture enabled, a configured 512-dimensional EmbeddingGemma profile, and Audio disabled. Ollama is connected and idle with zero resident models. Current host/storage/ACL details are in the [System/Core recheck](../REV4/system/system-core-recheck-20261013T0043-ict.md) and machine-readable [JSON](../REV4/system/system-core-recheck-20261013T0043-ict.json).

The latest isolated live P08 artifact is a **PASS** at **8192 context** using the selected composite profile: Typhoon2 8B persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, and Qwen3.5 9B Deep Planner. The run used a synthetic local database and sampled at most one loaded model. It passed read-only agenda execution, receipt-based conditional replanning, injection/no-match suppression, safety no-tool paths, and synthetic automatic Memory STORE→vector-search; retrieved Memory injection text remained untrusted. The embedding model used **642 MiB VRAM** in that synthetic route. See the [live P08 artifact](ai-core-live-memory-route-20261012T150922414Z.json) and its hash sidecar. The Router's **80/80** qualification and the composite profile's **4/4** bounded D05 result are synthetic qualification evidence only.

This does not pass D05/M01 or select a production model: the P08 runtime trace sampled a minimum **5,167,616,000 bytes RAM** and **7,495 MiB free VRAM**; the standalone 9B matrix remains **9/11** and was not rerun per user choice. M01 at threshold **0.35** remains measured-not-accepted on synthetic cases, without an LLM prompt-injection behavior evaluation or owner-reviewed Thai semantic acceptance. C0/P08/G08–G12, R2 recovery/key custody, fresh login/signed Android release, authenticated offline restart, and live audio playback/lip-sync remain open. The previous 00:34 physical phone read-only relay check passed with the existing paired session, but the current host no longer enumerates an ADB device.

## Production Memory UI flag recheck — 2026-10-13 00:57 ICT

A read-only GET of the Production runtime config returned HTTP 200 with `systemMemoryEnabled=true`, `systemAudioEnabled=false`, remote relay enabled, and local-PC data selected. This makes the Memory settings UI available in Production. Search and automatic capture remain separate per-owner preferences; this check did not read or change their values or any Memory content. See [flag evidence](../REV4/system/production-memory-feature-flag-20261013T0057-ict.md) and [JSON](../REV4/system/production-memory-feature-flag-20261013T0057-ict.json).

## Fresh System, Core and C0 regression — 2026-10-13 01:06 ICT

The live API `/ready` and Node Gateway `/health` both pass. Gateway is idle at contexts 8192/2048/4096 and concurrency one; its pinned local Memory embedding profile is `embeddinggemma:latest` at 512D. Ollama 0.40.1 has zero resident models; Memory/automatic policy is configured and Audio remains disabled. Production runtime config now also confirms `systemDocumentRagEnabled=true`. Per-owner Memory preferences and all Owner files/content were left untouched.

Fresh focused checks passed: **35/35** C0/System contract integration, **27/27** Core contract/safety fixtures, and **4/4** bounded Document RAG System/Gateway fixtures. The latest root CI remains **405/405**. These tests strengthen the local contract/read path but do not freeze/accept ADR-0007/C0, qualify a production model, or prove owner-data/mobile behavior. The hash-verified current runtime/test snapshot is [here](../REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.md) with [JSON](../REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.json).

The exact EmbeddingGemma 2 M01 candidate remains runtime-incompatible on the current Windows Ollama setup; the existing 512D EmbeddingGemma profile has synthetic live-route evidence only. D05/M01/model acceptance, Thai semantic review, Memory privacy/recovery/deletion, current-source R2 restore/key custody, fresh phone login/signed APK, authenticated offline/network-switch behavior, audio playback/lip-sync, and C0/P08/G08–G12 remain open. ADB still reports no attached phone.

## Historical AI Core checkpoint — 2026-10-12 12:17 ICT (superseded)

The latest full root CI passed **386/386 tests**, formatting, lint, typechecks, production Client/API builds, and local health/readiness smoke. This is the latest broad automated check; no suite was rerun during this runtime-only checkpoint. At 12:15 ICT API `/ready` and Node Gateway `/health` both returned ready/ok. The Gateway is idle at standard/router/memory-extraction contexts **8192/2048/4096**, concurrency 1, and Ollama 0.40.1 reports zero resident models. System diagnostics at 12:17 ICT report storage and four scheduled backups fresh, **4.74 GiB available RAM**, and **13,406 MiB free VRAM**.

The requested **Rules + small-LLM hybrid Router** is implemented: deterministic safety/high-confidence rules run first, and Qwen3 1.7B classifies only remaining ambiguous requests without access to tools. Its latest 80/80 result is synthetic (20 smoke, 60 holdout), not an owner-reviewed quality evaluation. The selected composite Gateway profile's latest bounded result is **4/4 at 8K**; receipt-based conditional replanning and the Router→Fast Planner→FakeSystemPort path pass isolated synthetic checks. Standalone Qwen3.5:9B remains **9/11** and was not selected for this rerun. None of these results selects a production model or accepts C0/P08/G08.

The corrected D05 watcher (PID 16336) is waiting below its **8 GiB RAM / 4,096 MiB free VRAM** start floor. At its last sample it recorded 4.53 GiB RAM and 13,666 MiB VRAM; the latest independent System sample is 4.74 GiB / 13,406 MiB. If the threshold is met, it will run only the chosen composite Gateway profile and hybrid Router at 8K, with the runner's own five-sample preflight; standalone 9B is skipped. No inference has started in this watcher and the isolated 11435/3102 ports remain closed.

Vector/automatic Memory and Audio remain off; the current Gateway has no configured embedding profile. Existing synthetic Memory-route tests do not establish live owner-data retrieval, privacy/recovery/deletion acceptance, or production Memory readiness. Document retrieval/System tests are isolated; live long-document ingestion/citation behavior remains unverified. TTS is unreachable. Real provider accounts remain deferred by the user, with connector routes still disabled by default. Production still serves the old device-session Client; the current 12:14 check is recorded in [live Production session evidence](../REV4/system/device-session-live-production-recheck-20261012T1214-ict.json). P08 remains **IN PROGRESS**; C0/G08 and R2 remain **NOT PASSED** pending the live model/resource, privacy/recovery, Production/mobile, and owner-data acceptance gates.

## Superseding phase snapshot — 2026-10-12 01:33 ICT

The isolated local P08 live route now **PASSES at 8192 context** after the response-policy guard fix. The signed, synthetic run passed all 10 active no-tool fixtures, read-only composite agenda, conditional receipt-based replanning, no-match/injection suppression, and opted-in Memory capture plus vector search. `CHAT-01` reflects the user's stated tiredness and offers listening without claiming task/calendar management. See [live P08 artifact](ai-core-live-memory-route-20261011T183011022Z.json) and [response-policy evidence](ai-core-response-policy-guard-20261012.md); its SHA-256 sidecar was verified.

The latest isolated D05 Router qualification passes **80/80** and exercises live Router → Fast Planner → FakeSystemPort; this still does not select a production model. Focused Core tests pass **47/47** and full root CI passes **351/351**. The P08 run held one model at a time, with 7.19 GiB minimum sampled free RAM and 7,666 MiB minimum free VRAM; no OOM occurred.

This closes the isolated local P08 route test only. **G08 and global release acceptance remain NOT PASSED** pending production-data/recovery and privacy gates, external/mobile relay and physical Android/audio/TTS acceptance. Production Memory remains disabled, no production model is selected, and real provider connectors remain deferred to the final implementation segment.

## Current phase snapshot — 2026-10-11 20:41 ICT

P08 implementation remains **IN PROGRESS** and G08 is **NOT PASSED**. The latest root `npm run ci` passes formatting, lint, typechecks, production Client/API builds, **339/339 tests**, and isolated health/readiness smoke. The latest isolated live P08 artifact at 20:12 ICT passes the selected composite profile on synthetic data, including receipt-based replanning, injection/no-match suppression, Thai no-tool response policy **10/10**, and explicitly opted-in Memory STORE→vector retrieval. This is local evidence, not production acceptance. The composite model profile advances qualification only; standalone Qwen3.5:9B remains **9/11**, so D05 is not passed and no production model is selected. C0, G08–G12, P08, and R2 remain unaccepted. External/mobile relay, production data and recovery, Memory privacy/deletion, model selection, and physical-device audio acceptance are open. Detailed Core evidence is in [AI Core conformance](ai-core-conformance-20261011.md) and the [AI Core audit checkpoint](../REV4/ai-core-audit-checkpoint-20261011.md).

- Checked: 2026-10-11 14:47 ICT (Asia/Bangkok)

## Read-only connector integration update — 2026-10-12 11:27 ICT

The System and Node Gateway now implement four explicit, read-only external connector routes (Google Calendar, Gmail metadata, Google Drive metadata, and Moodle assignments). The signed grant includes a connector only for an explicit matching request and configured owner/provider gate. System records bounded receipts in its async idempotency ledger; exact retries do not repeat provider I/O. Core treats all provider text as untrusted context.

Root CI passed formatting, lint, typechecks, production builds, **386/386 tests**, and local health/readiness smoke. P08 HTTP and Gateway/System E2E checks used synthetic Moodle upstream data; other providers were tested with mocks. No live provider credentials/account were used and all provider flags remain off by default. This closes the source-level connector integration slice only. P08 remains **IN PROGRESS**, G08/C0/R2 remain **NOT PASSED**, and production, recovery, mobile hardware, and D05 acceptance are still open.
- P08 status: **IN PROGRESS** — the user explicitly released the implementation hold; bounded System work is underway.
- G08 status: **NOT PASSED** — local implementation and synthetic/live-fixture checks are present, but authenticated private-overlay/mobile workflow, production data/recovery, and full acceptance evidence are incomplete.
- Entry evidence: G07 **PASSED** for the synthetic, tool-free hosted queue slice; see `../P07/hosted-roundtrip.md`. R2 remains required before real-data cutover and production use.

## P07 and G07 evidence

- Ran `npm test` in `infra/home-ai-gateway`: **15/15 passed** with live Ollama `0.40.1` (verified in 40.6s–108.8s), including live Ollama chat, tool calling, structured output, busy guard, 768-dimensional embedding, Persona synthesis, sanitized tool results, and multi-turn gateway input. Root workspace `npm test` passes 81/81 tests.
- Those earlier local G07 checks exercised only the gateway/model layer. The later hosted worker → Gateway → NestJS receipt and lifecycle evidence is documented in `../P07/hosted-roundtrip.md`.
- The selected Node-RED worker now loads the hosted worker credentials and has completed the hosted queue route. The earlier `infra/home-ai-worker` remains reference/test code, not the selected runtime.
- Listener inspection found Ollama on `127.0.0.1:11434`. Node-RED `5.0.7` is now the selected local flow runtime at `127.0.0.1:1880`; its flow is loaded, unauthenticated Admin API access returned HTTP 401, and an authenticated flow inventory returned HTTP 200. The earlier n8n process on port 5678 was stopped after Node-RED was selected; package and local state were retained.
- At the initial Node-RED boot checkpoint, its environment still had placeholders and had not polled the hosted queue. That state is superseded by the hosted verification below.
- **G07 verdict: PASSED for the synthetic tool-free slice.** This does not pass G08 or release the P08 hold.

## P08 implementation inventory

The repository has P02–P04 core-data migrations, the P07 queue/run-receipt migrations, and minimal P07 smoke/status/finalize endpoints. No P08 conversation/message/persona/tool-step ledger or chat API has been added. The client Chat route remains the documented P01 placeholder. Node-RED is the selected local queue runtime; n8n remains an optional fallback.

The P07 path is correctly tool-free: enqueue issues `allowed_tools=[]`, and the worker rejects jobs with a non-empty allow-list or Gateway result containing tool calls. This is not a P07 defect. The current P08 proposal assigns run allow-list issuance to NestJS and actual tool validation/query to a typed local executor that checks the signed grant, owner, arguments, one-call limit, and no-mutation behavior before local SQLite access. The current Gateway still exposes broader task/calendar/note/Reminder schemas and a multi-step planner; its prompt or schema surface is not an authorization boundary. Proposed tool schema, local query, response shape, failure behavior, and G08 evidence are in `../../contracts/p08-read-only-tool-contract.md`.

## Scope decision before restart (2026-10-08)

- P08 is intended to deliver persisted multi-turn chat, owner-scoped asynchronous run/status handling, and the first end-to-end read-only tool slice: `get_today_agenda` over today's tasks and events in the profile timezone, with one tool call per run and no mutation to business records. Persisting chat/messages/run status/tool execution metadata remains part of P08.
- Every tool request and result must be authorized or authored by NestJS; the LLM and Home Gateway never access the application database directly. The server-issued run capability allow-list contains only the approved read-only tool for this first slice.
- Defer write tools until G09A passes and the confirmation/idempotency contract is ready (P09B). Defer Reminders until their schema gate (currently P10B). Delete tools remain out of scope.
- The companion fixture `thai-golden-set.json` makes `READ-01` the P08 `get_today_agenda` case and includes active no-call refusals for task/event writes, Reminders, deletes, and reads outside today's agenda. Broader read cases and `search_notes` remain blocked with an unassigned later phase; they must not be treated as P09B scope. Bulk-write confirmation thresholds are explicitly marked unapproved.
- This records scope only: P08 remains **NOT STARTED / ON HOLD**, G08 is not passed, and ADR-0007 remains Proposed. This scope agreement does not release the hold.

| G08 criterion                                            | Evidence found                                                                                     | Result                     |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------- |
| Persisted multi-turn chat                                | No conversation/message schema or chat API                                                         | Missing                    |
| Structured response validated by Nest                    | P07 synthetic finalizer stores a bounded Gateway receipt; no P08 chat/assistant response contract  | Missing for P08            |
| First read-only tool path                                | No P08 typed PC-executor `get_today_agenda` path                                                   | Missing                    |
| User/conversation isolation                              | Existing non-AI CRUD uses JWT/RLS; no conversation route to exercise                               | Missing for P08            |
| Queue retry/resume does not duplicate assistant messages | No P08 run/message idempotency ledger                                                              | Missing                    |
| Raw tokens absent from logs                              | Node-RED Debug node emits status/request ID only; no end-to-end log test exists                    | Partial configuration only |
| Fabricated `tool_results` discarded                      | Gateway unit test covers sanitized tool results (AI02); no Nest/Node-RED persisted-run path exists | Model-layer evidence only  |

**G08 verdict: NOT PASSED.** Gateway-level tests for persona output, in-memory history, and sanitized tool results are useful partial evidence, but do not prove persisted chat, the approved read-only tool path, owner isolation, or assistant-message retry idempotency. Write-tool idempotency is deferred to the later write gate.

## Local workflow runtime selection

- Node-RED `5.0.7` is installed at `infra/node-red` on D:. `start-local.ps1` runs an authenticated editor bound to `127.0.0.1:1880`; the P07 queue flow uses only core nodes and calls the Gateway over loopback.
- Admin password and credential-encryption secret are generated locally and stored under ignored `infra/node-red/.local-user/admin.env`; worker placeholders are in ignored `infra/node-red/.local-user/worker.env`. No secret is included in this report.
- Node-RED boot/auth were first checked locally; hosted connectivity was later verified as recorded in `../P07/hosted-roundtrip.md`.

### Previous n8n runtime (retained as optional fallback)

- Pinned local package: n8n `2.42.4` under `infra/n8n`; runtime state, generated encryption key, and database stay under ignored D: paths. Runtime temp files use `.cache/n8n-temp` on D:, and logs remain in the terminal.
- `infra/n8n/start-local.ps1` bound to `127.0.0.1:5678`, disabled telemetry/version notifications, and disabled execution payload saving. The n8n and task-runner processes were stopped after Node-RED was selected; package and local state are retained.
- At the earlier check, the open tab was authenticated and showed n8n's built-in Assistant welcome page. Its `Get started` / `Set up later in Settings` choices were optional n8n Assistant onboarding, not owner registration or the project's P08 workflow; neither was configured. Startup warned that the internal Python task runner had no virtual environment; the JavaScript runner and editor initialized successfully.
- No queue worker credential, application workflow, or public port forwarding was added.
- This prior runtime is no longer selected; its local installation/state are retained as an optional fallback and are not G07 evidence.

## Follow-up design review (2026-10-08)

- Drafted [ADR-0007](../../adr/0007-ai-run-execution-contract.md) as Proposed. It covers the run-bound capability, `(run_id, step_index)` idempotency, renewable queue lease, finite expiry/dead-letter, a single NestJS finalize path, and read-only-first tool rollout.
- The user authorized hosted project `gf-web-app` and a worker-only Auth identity. G07 result-path, credential wiring, hosted execution, expiry, redelivery, and retention were completed; details are in `../P07/hosted-roundtrip.md`.
- The P07 implementation adds a minimal durable `assistant_ai_runs` receipt and status/finalize routes without conversation tables. It does not implement P08 chat or write tools.
- ADR-0007 remains proposed for P08; the G07 implementation subset does not accept it wholesale. P08 stays on hold and is not started.

## Next gate work at the time of the 2026-10-08 review (historical)

P08 remains on hold despite G07 passing. After the user explicitly lifts the hold, accept or amend ADR-0007, freeze the P08 schema/auth/retention/run contracts, then implement conversation integration and the read-only `get_today_agenda` path. G08 evidence must cover isolation, validation, no business-record mutation, assistant-message retry idempotency, secret handling, and rejection of fabricated tool results. G09A hardens and accepts the read-only path; write-tool idempotency/confirmation and mutation fixtures belong to P09B/G09B after G09A. Reminders remain deferred until their P10B schema gate.

## Pre-start design review (2026-10-09)

The prior design reconciliation and hosted environment audit are recorded in [`preflight.md`](preflight.md); the R0 addendum below supersedes its earlier transcript/executor proposal. The current P08 proposal specifies local transcript/tool-ledger storage, a typed PC executor, encrypted TTL content relay, status-only NestJS finalize, and a pre-P08 R2 business-data cutover. The completed P08-profile D05 matrix on the RTX 5060 Ti with Ollama 0.40.1 Vulkan is documented in [`../D05/report.md`](../D05/report.md) and `../D05/benchmark-results-20261009T031140684Z.json` (SHA-256 `D9493AB711A3D8373F083B87139D206217600037E255EC35C78ED421F166FB17`). qwen3.5:9b passed 11/11 structural checks; CHAT-02 wording, READ-01 executor behavior, and runtime/backend alignment remain open. A later isolated hardware artifact records 4.839 GiB free while 4B and 9B are resident, alternating requests, concurrent inference, and unload/reload; see [`../D05/report-coresidency-20261009T041549Z.md`](../D05/report-coresidency-20261009T041549Z.md), raw SHA-256 `39dc9f6e0a38b0a2b9b548ad501ddc4c2ed0899bf9473e417427191364a24ff9`. This is an observed-run result, not stable-environment qualification: an earlier ~3.6 GiB VRAM spike remains unexplained and the later run lacks repeated baseline samples. The harness also recorded zero final-content characters for the concurrent 4B request and all eight 4B single-model samples, so output completeness is unverified. No model is selected. P08 remains **NOT STARTED / ON HOLD** and G08 remains **NOT PASSED**. No P08 schema, API, queue, or UI implementation was started.

## R0 reconciliation addendum (2026-10-09)

- Target source transition is specified in proposed ADR-0008: Supabase remains the sole canonical writer until R2; R2 moves profile/preferences/timezone and Tasks/Events/Notes to D: SQLite before P08. After cutover the PC owns all durable content, transcripts, Memory, and local tool/idempotency ledger. The prior Supabase Auth/control/queue/status and encrypted TTL relay allocation is a proposal to reconcile after the D03/D04 private-overlay amendment. No dual-write.
- P08 no longer proposes a hosted conversation schema or NestJS database executor. The PC persists transcript/tool content and runs the read-only agenda against local SQLite; NestJS owns verified identity, run capabilities, queue/control metadata, and bounded finalization status.
- G07 HMAC remains unchanged. P08 proposes Ed25519 signing with a PC public verification key and paired-device end-to-end encryption for content-bearing relay objects. Key rotation/revocation, pairing/recovery, expiry, and delete behavior are design gates, not implemented evidence.
- R2 migration, production-schema backup/restore/reconciliation, D: at-rest protection, authenticated WAN CRUD through the private-overlay System route, and rollback after local writes have not been executed. The user must accept/amend the proposal and explicitly release P08. **P08 stays on hold; G08 is not passed.**

## Network direction amendment (2026-10-10)

This amendment postdates the recheck above. The user changed D03/D04 to permit private-overlay ingress to NestJS System on the Home PC (ADR-0009). The hosted queue and encrypted TTL relay described in the 2026-10-09 proposal are now proposals/history to reconcile, not accepted Rev4 transport. No provider, route, auth/session/device policy, or remote access has been configured or verified. At the time of this network amendment alone, the P08 hold was unchanged; the user released local implementation separately afterward.

On 2026-10-10 the user also selected Node Gateway as the single Core orchestrator (D21). This runtime direction does not approve FastAPI TTS/STT for production, accept ADR-0007 or the P08 contract, or establish runtime integration; the implementation release was a separate user instruction.

## P08 release and System implementation recheck (2026-10-10)

The user explicitly authorized opening P08 and completing the work. This releases the implementation hold, not the production data/cutover gates or blanket acceptance of ADR-0007. R2 remains incomplete: no protected hosted export, real-data import/reconciliation, production-schema restore/rollback, or at-rest proof was performed. The initial P08 implementation tests used isolated DBs and did not touch `.local-data/`; a later P12 health-smoke invocation did open the default local DB because the smoke script omitted `LOCAL_DB_PATH`. Its SHM sidecar timestamp changed at 09:39 while the main DB/WAL last-write times were earlier; no pre-run hash exists, so byte-for-byte non-change cannot be claimed. The smoke script is corrected and rerun against an isolated DB with no `.local-data` metadata changes; see [P12 API readiness evidence](../REV4/system/p12-api-readiness-20261010.md).

System implementation added token-hash-only paired device sessions, 15-minute access tokens, single-use refresh rotation with replay revocation, owner-scoped conversation/message storage, one-active-run and idempotency enforcement, bounded SQLite event journaling, SSE resume with `Last-Event-ID`, and run status/cancellation routes. Conversations persist the user message before dispatch and persist a final assistant message once. The API passes server-derived owner/device identity and the bounded local history to the selected loopback Node Gateway. Pairing-code generation is a local CLI operation; no remote code-issuance endpoint was added.

Verification: `npm run test:rev4:c0:system` built contracts/API and passed **22/22**, including actual NestJS HTTP routes against fresh SQLite test databases and a local mock Node Gateway. The test covers pair/session rotation/replay, multi-turn persistence, same-key replay and changed-payload conflict, event resume, cancellation, and owner isolation. `npm test` passed **88/88**. Targeted lint and formatting passed for the changed System files. No deployed overlay, physical mobile client, live model/Core, production database, or full `get_today_agenda` model-to-executor roundtrip was exercised; therefore **G08 remains NOT PASSED**.

The user states that AI Core work is complete. This System recheck uses Node Gateway as selected and does not reopen the Core implementation task; the existing AI Core C0 evidence still records a prototype harness and its own acceptance limitations. D05's current model-selection evidence also remains BLOCKED in the repository.

### SSE auth follow-up (2026-10-10)

The repository audit found that the client obtains a Supabase JWT while the run-event SSE loop revalidated only local paired-device sessions. The guard now records which auth path accepted the request; SSE rechecks local device sessions against SQLite and revalidates Supabase fallback sessions through the configured Auth verifier. The P08 HTTP test now verifies a complete event stream through a local mock Supabase Auth endpoint as well as the paired-device path. The focused suite remains **22/22**. This is mock-auth evidence, not a live Supabase or remote-device test.

### Client chat contract and interrupt follow-up (2026-10-10)

The Angular chat client now parses persisted conversation/message/run responses and R4-IPC stream events with shared strict contracts. It renders the server's `content` field, resumes dropped SSE connections with `Last-Event-ID`, supports saved-conversation selection, and calls the owner-scoped run-cancel route. The client passes typecheck/production build and its changed files pass targeted lint/format checks; see [P08 client evidence](../REV4/system/p08-chat-client-20261010.md). No authenticated browser visual smoke or physical Android interaction was rerun; G08 remains **NOT PASSED**.

## P08 System integration verification snapshot (2026-10-10)

P08 remains **IN PROGRESS** under the user's explicit implementation release; G08 remains **NOT PASSED**. The current root suite passed **135/135**, `npm run test:rev4:system` passed **43/43**, and `node --test infra/home-ai-gateway/test/pipeline-unit.test.mjs` passed **11/11**. The synthetic HTTP case runs the actual Node Gateway/CoreRunner with `FakeModelProvider`, System `HttpSystemPort`, signed read-only agenda execution, and isolated SQLite receipt persistence. The Gateway context composer now maps the strict System receipt's `agenda_date`, timezone, due/event local timestamps, and truncation flags, with a focused regression test. This is source/fixture evidence, not live-model, real-data, browser/device, or private-overlay acceptance. Profile/Tasks/Calendar/Notes remain on Supabase until R2; protected export/import, restore/rollback, and production-data use have not occurred. See the current System evidence in `../REV4/system/` and the handoff for remaining gates.

## Later System revalidation (2026-10-10)

The subsequent verification passed `npm test` **140/140** and `npm run test:rev4:system` **48/48**, including the actual fake-model Node Gateway/System HTTP route. `npm run typecheck`, production build, API health/readiness smoke, and Android debug assembly also passed. A deterministic grant-expiry regression test now proves the exact ten-minute boundary. Current service diagnostics report API and Node Gateway unreachable, TTS health responding without synthesis evidence, and private-overlay/backup policy unconfigured; details are in [P12 service diagnostics](../REV4/system/p12-service-diagnostics-20261010.md). G08 remains **NOT PASSED**: no D05 model qualification, private-overlay/mobile flow, protected export/import/restore/rollback, or production-data cutover was established.

### System API bind and smoke isolation follow-up (2026-10-10)

The API now defaults to `127.0.0.1` and rejects non-loopback `HOST` values. The System/root suites pass **49/49** and **141/141** respectively, and the health smoke now removes inherited `HOST` to exercise the loopback default while using a unique `.cache/test-dbs/` database. The earlier 09:39 smoke opened `.local-data/local_secretary.db` because it did not pass `LOCAL_DB_PATH`; the SHM sidecar mtime matched the run, while the main DB and WAL mtimes were earlier. There was no pre-run hash, so byte-for-byte non-change cannot be claimed. The corrected smoke passed with unchanged `.local-data` metadata; see [P12 API readiness correction](../REV4/system/p12-api-readiness-20261010.md).

## Local business-data HTTP follow-up (2026-10-10)

A separate authenticated local System API is now available under `/system-data/v1` for profile, Tasks, Events, and Notes. It uses SQLite repositories, derives owner scope from the verified session, and covers strict validation, bounded pagination, optimistic versions, task idempotency, UTC normalization, and FTS5 note search. The client adapters now support both the existing Supabase routes and the local System routes through a runtime selector. Supabase remains canonical until R2 and is still selected in generated config. The actual Nest HTTP test uses an isolated `.cache/test-dbs/` database and does not open production data. See [local business-data HTTP evidence](../REV4/system/p08-local-business-data-http-20261010.md).

At the time of this evidence capture, the root and System suites passed **145/145** and **50/50**. Later refreshes are recorded in [P12 service diagnostics evidence](../REV4/system/p12-service-diagnostics-20261010.md). Profile/Tasks/Events/Notes client adapters now support the local System routes through a runtime backend selector; generated runtime config remains `supabase`, and local selection must stay off until R2. The client typecheck and production build pass. This source-level API/adapter addition does not pass G08, R2, or production cutover; private-overlay/mobile and physical-device evidence remain absent. See [local business-data client evidence](../REV4/system/p08-local-business-data-client-20261010.md).

## Repeatable live local-model/SystemPort smoke (2026-10-10)

The repeatable [`npm run test:rev4:p08:live`](../../../package.json) smoke starts the actual Nest API and Node Gateway with isolated SQLite, pairs a synthetic owner, creates a fake task, and exercises the configured local Ollama models through a signed `agenda.today.read({})` SystemPort call. It passed with a successful read receipt containing the fixture and the assistant mentioning its title; the source task remained `todo` at version 1, with no event/note records. It also found and corrected the supervisor/Gateway SystemPort URL and token/key propagation gap. The [live smoke script](../../../scripts/rev4-p08-live-local-smoke.mjs), DB hash, and precise limits are recorded in [P08 live local-model evidence](../REV4/system/p08-live-local-model-20261010.md). This supersedes earlier statements that no live-model local roundtrip existed; one smoke is not D05 model qualification, C0 acceptance, G08 passage, remote/mobile proof, or R2 cutover evidence.

### Personal Memory System follow-up (2026-10-10)

An opt-in local Memory API/review page is now implemented over SQLite/FTS5. It validates owner-bound conversation provenance and supports review/edit/reject, temporal versions, and deletion. Conversation deletion purges source-linked Memory and run receipts. The feature defaults off, has no model-facing extraction/retrieval, does not emit reserved `memory.candidate`, and has no vector index. See [Personal Memory System implementation evidence](../REV4/system/p08-personal-memory-local-implementation-20261010.md). The Memory V1 contract remains Draft; this implementation does not pass G08, D19, or R2.

## AI Core diagram review and fresh model checks (2026-10-10)

The live Rev4 Core read-only text path matches the guarded orchestration shown in the supplied diagram: an actual local-model P08 run completed through a signed agenda receipt; EmbeddingGemma returned 768 dimensions and the IntentRouter exercised both embedding classification and the emotional guard; the journal contains proposal, streamed text, behavior intent, and final text. The diagram's audio-chunk/run-linked lip-sync path does not match R4-IPC v0.1, which disables audio events; current client synthesis happens after the completed message. Full comparison, event trace, test evidence, D05 results, and remaining gates are in [AI Core diagram review](ai-core-diagram-review-20261010.md).

The corrected 8K legacy Gateway profile now passes its bounded four scenarios and confirms 8192 context for persona, planner, and deep planner; its agenda summary is injected, so it is not executor proof. The isolated Qwen3.5:9B 8K/1024 candidate scored 10/11 structural checks and called the read tool for a conversation fixture, so D05 model selection stays open. The initial 16K persona-context bug and its correction are documented in [AI Core diagram review](ai-core-diagram-review-20261010.md). `npm run ci` passed format, lint, typecheck, builds, **194/194 tests**, and health smoke. **P08 remains IN PROGRESS; G08/C0 are NOT PASSED; D05 remains BLOCKED with no model selected.**

## R4-IPC v0.2 multi-step and vector-memory implementation snapshot (2026-10-10)

This is the current source/test snapshot and supersedes the historical one-tool/FTS-only implementation descriptions above. After reviewing the corrected architecture, the user selected bounded multi-step planning and vector memory. The System/Gateway now share draft R4-IPC v0.2 contracts for paired tool/scope capabilities, a signed per-run step budget, typed agenda/task/event receipts, vector search, and pending-memory staging. Node Gateway DeepPlanner validates one next proposal at a time, then replans from successful same-run System receipts; NestJS/System executes each authorized step through the per-run replay/budget ledger and authors receipts. The conditional planning path has synthetic test coverage but has not been exercised with a live model. Vector Memory uses the SQLCipher local DB and bounded exact cosine scan over pinned 768-dimensional embeddings; it is not a native vector index. Memory search/staging flags default off and pending candidates require review before retrieval.

Evidence: focused schema/Gateway/System/vector integration checks passed **39/39**; `npm run ci` passed Prettier, ESLint, typechecks, production builds, **236/236 tests**, and isolated API health/readiness smoke. The isolated real-model multi-step smoke stopped before starting Ollama because host RAM was 7.43 GiB, below its 8 GiB preflight floor (GPU free: 14,176 MiB); port 11434 was not contacted. These are build and synthetic integration results. No live multi-step model-to-System execution or live vector retrieval/staging was exercised in this update. The earlier live local-model smoke proves only one `agenda.today.read` call.

At this implementation snapshot, status was **P08 IN PROGRESS; G08/C0 NOT PASSED; D05 BLOCKED with no selected model; R2 open**. The later composite live-model smoke with an Event fixture is now recorded below and in [P08 live evidence](../REV4/system/p08-live-local-model-20261010.md). Before enabling vector Memory, run the exact implementation against the approved Thai retrieval evaluation and calibrate its threshold. Still open: live vector retrieval, streamed audio/run-linked lip sync parity, protected export/import and encrypted restore/rollback, private-overlay/mobile and physical-device proof, production recovery, and final acceptance. The user selected the D19 automatic-store direction; its contract/production gates remain open. Details: [AI Core v0.2 follow-up](ai-core-followup-20261010.md).

## Latest System/Core implementation recheck (2026-10-10)

The updated [`AI Core and System architecture follow-up`](ai-core-followup-20261010.md) records the user's automatic System Memory policy choice and current source implementation. Audio publish, event ordering, paired-session audio fetch/queue, text stop/cancel/mute controls, supervisor environment forwarding, and fail-closed F5 provider paths are implemented behind default-off flags. Core refuses any interrupt command that bypasses the paired-client path. Explicit writes outside the signed P08 read-only scope and unsupported Moodle/Gmail/Drive lookups now stop before embedding or tool planning. The latest `npm run ci` passes format, lint, typecheck, production builds, **268/268 tests**, and isolated health/readiness smoke after unsupported-scope suppression and reasoning-stream failure handling; `npm run test:tts` previously passed **44/44** using the project venv. P08 tests verify mutually exclusive signed Memory staging/auto-store grants and an actual Gateway→System→SQLCipher stage/retrieve flow with fake embeddings. Audio publication uses a fake Gateway and static WAV, and provider tests mock HTTP. A later isolated live run passed one agenda read and one three-step task/event/agenda read through the real Node Gateway and signed System executor; that run predates receipt-conditioned replanning. No live Memory embedding route, live-model conditional decision, TTS inference, browser/device playback, or production-overlay test was run. Latest D05 preflight was 8.02 GiB RAM (0.02 GiB above the nominal 8 GiB start floor); the prior unexplained transient VRAM allocation gate remains open, so no new run was started and shared Ollama was not contacted. The composite smoke does not qualify the model, C0, or G08. **P08 remains IN PROGRESS; C0/G08 NOT PASSED; D05 BLOCKED with no model selected; D19 direction selected but production gates and R2 remain open.**

## Current verification addendum (2026-10-11)

This addendum supersedes the older CI/resource snapshots above. The System controller test now seeds agenda rows for the grant date instead of relying on a fixed 2026-10-10 fixture. Core treats typed `AUDIO_UNAVAILABLE` as optional-media degradation: normal and unsupported-scope text responses still finalize, and later sentence synthesis is skipped after a failure. The focused Core suite passed **20/20**. `npm run ci` passed formatting, lint, typechecks, production builds, **270/270 tests**, and isolated health/readiness smoke. A post-CI read-only sample at `2026-10-11T00:14:19+07:00` recorded 7.89 GiB free host RAM and 13,373 MiB free VRAM; RAM was below the D05 8 GiB start floor, so no model inference was started. Live conditional-model replanning, TTS inference/playback, vector retrieval, private-overlay/device evidence, and C0/G08/D05 acceptance remain open.

## Verification addendum — 2026-10-11 00:18 ICT

- A3 Memory provenance is now preserved from the System candidate through `VectorMemoryRetriever` into `ContextComposer`: memory ID, validity window, expiry and retrieval similarity accompany the value. Context records are JSON-escaped and explicitly labeled untrusted; the prompt says similarity is a relevance heuristic, not truth confidence. Focused vector/Context tests pass **31/31**.
- The latest `npm run ci` passes format check, lint, typechecks, production builds, **271/271 tests**, and isolated health/readiness smoke after the A3 change. This is repository test/build evidence, not live retrieval quality or production acceptance.
- A read-only host sample at `2026-10-11T00:18:19+07:00` recorded 8.20 GiB free RAM, 13,381 MiB free VRAM, 2,670 MiB used VRAM, 0% GPU utilization, and no listener on isolated port 11435. D05 was not started: RAM was only 0.20 GiB above its 8 GiB start floor and the previously observed ~3.6 GiB VRAM transient still lacks attribution or a reviewed reserve policy. No model was selected; shared Ollama port 11434 was not contacted.
- Live model-driven receipt-conditioned replanning, D05 qualification, calibrated Thai vector retrieval, actual TTS/playback, and P08/C0/G08/R2 acceptance remain open.

## Agenda context injection follow-up — 2026-10-11 00:22 ICT

- ContextComposer now serializes the signed agenda receipt into JSON with a narrow field whitelist (task title/status/priority/due fields; event title/start/end fields). JSON escapes newline-bearing titles, and internal owner fields are excluded. Gateway pipeline tests pass **13/13**, including the injection boundary and prior agenda date/time/truncation mapping.
- After this change, `npm run ci` passed format, lint, typechecks, production builds, **271/271 tests**, and isolated health/readiness smoke. Targeted Gateway Prettier passed. The full CI suite does not include `pipeline-unit.test.mjs`, which was run separately at 13/13.
- Post-CI read-only host sample at `2026-10-11T00:22:51+07:00`: free RAM **8.29 GiB / 31.65 GiB**, free VRAM **13,371 MiB / 16,311 MiB**, 2,680 MiB VRAM used, 3% GPU utilization, and no listener on isolated port 11435. D05 remains unstarted: only 0.29 GiB headroom above its 8 GiB start floor and the historical transient ~3.6 GiB VRAM allocation remains unexplained. Shared Ollama 11434 was not contacted and no model was selected.
- No live conditional-replanning inference, calibrated Memory retrieval, real TTS/playback, remote private-overlay/mobile access, protected data cutover/recovery, or phase acceptance was established.

## AI Core audit follow-up — 2026-10-11 00:28 ICT

- ContextComposer now JSON-serializes a whitelist of agenda fields, preserves Memory record ID/validity/expiry/relevance metadata, and labels agenda, Memory, and conversation history with explicit trust boundaries. The prompt tells the persona to disclose incomplete agenda lists, not let history change signed permissions, and not guess or deny prior Memory when retrieval is absent/omitted. Internal owner and source-message IDs are not exposed to the model.
- Synthetic CoreRunner → VectorMemoryRetriever → ContextComposer → model-context coverage, context/injection cases, and Gateway pipeline cases passed **45/45** and **13/13** respectively. The latest `npm run ci` passed format, lint, typechecks, production builds, **272/272 tests**, and isolated health/readiness smoke. Targeted Gateway Prettier also passed.
- Post-CI read-only sample at `2026-10-11T00:28:21+07:00`: free host RAM **7.28 GiB / 31.65 GiB**, free VRAM **13,363 MiB / 16,311 MiB**, 2,688 MiB VRAM used, 5% GPU utilization; isolated port 11435 had no listener. D05 was not run because RAM is below its 8 GiB start floor. Shared port 11434 had an existing listener but was not contacted. No model is selected.
- A0/A1/A2 and source-level parts of A3–A6 have synthetic/CI evidence. A3 retrieval corpus metrics, actual tokenizer accounting, live vector search/injection evaluation, live-model conditional replanning, D05 qualification, real TTS/playback/Live2D, private-overlay/device integration, and production privacy/deletion/recovery gates remain incomplete. C0/G08/P08/R2/D05 are not passed.

## Context coverage verification — 2026-10-11 00:31 ICT

- When context limits omit older conversation history or retrieved Memory, ContextComposer now tells the persona that coverage is partial and forbids claims about missing history or a complete Memory review. Regression tests verify recent history and highest-relevance Memory retention.
- Focused vector/Context/Gateway tests pass **46/46**; Gateway `pipeline-unit.test.mjs` passes **13/13** separately. The final `npm run ci` after these changes passes format, lint, typechecks, production builds, **273/273 tests**, and isolated health/readiness smoke. Targeted Prettier passes.
- Latest read-only resource sample at `2026-10-11T00:31:11+07:00`: free RAM **8.09 GiB / 31.65 GiB**, free VRAM **13,340 MiB / 16,311 MiB**, 2,711 MiB VRAM used, 0% utilization; no isolated 11435 listener. D05 remains unrun: current RAM is only 0.09 GiB above its 8 GiB start floor, with the prior ~3.6 GiB VRAM transient still unresolved. No request was sent to shared 11434 and no model was selected.
- Live receipt-conditioned planner decisions, D05/model selection, calibrated Memory retrieval metrics, actual TTS/Live2D playback, overlay/mobile integration, and production recovery/acceptance remain open.

## Conditional live smoke coverage prepared — 2026-10-11 00:40 ICT

- The isolated P08 smoke now covers both receipt-conditioned branches with synthetic task/event data. When the named task exists, it requires the ordered System reads `tasks.today.read` then `events.today.read`; when the named task is absent, it requires only the task read and no event proposal or receipt. Both branches check successful read-only receipts, proposal/receipt order, and unchanged task/event versions.
- This is a runnable qualification harness, not live evidence. `node --check`, targeted ESLint/Prettier, Gateway DeepPlanner/Vector Memory tests (**27/27**), repository CI (**273/273**), System-specific suites (**101/101**), and TTS fixtures (**44/44**) pass.
- Live inference was not started. Post-test preflight recorded **6.11 GiB** free host RAM, **13,606 MiB** free VRAM, and no isolated listener on 11435; the runner requires at least 8 GiB free RAM. Local API/Gateway/TTS probes are unreachable, Tailscale reports `no-state`, and backup diagnostics report `unconfigured`. No phase status changed.

## Android client package and current P08 boundary — 2026-10-11 00:46 ICT

The current Angular/Capacitor client syncs and builds as a debug APK (15,959,672 bytes; SHA-256 `5F5E7B5C249DE99D0EB3D0D564C4816D3BC28467CB7732746DB9752A048E7B9F`). The artifact contains the current web bundle and four installed Capacitor plugins. This does not establish Android install/launch/UI, pairing, private-overlay reachability or production data use. The latest host sample after Gradle was 5.04 GiB free RAM, so the isolated live conditional smoke remains blocked by its 8 GiB floor; P08 remains in progress and G08 remains not passed.

## Receipt-dependent planner regression — 2026-10-11 00:51 ICT

The synthetic CoreRunner test now inspects a successful same-run task receipt before choosing `events.today.read`, and exercises the no-match path where the planner emits no second proposal. Focused Gateway tests pass **27/27**; refreshed repository CI passes **273/273**, including builds and readiness smoke. This verifies System receipt data controls the synthetic branch, not live model quality. Latest live preflight remains **5.63 GiB free RAM** (below the 8 GiB start floor), with isolated port 11435 clear; no live inference or model selection occurred.

## System connectivity recheck — 2026-10-11 00:54 ICT

After the user reported signing in to Tailscale, the Windows service was still running but `tailscale status` remained `NoState`; `tailscale up` reported logged out after a canceled control-key fetch, and Serve had no configuration. The loopback API, Node Gateway and TTS remain unreachable. Free RAM is **5.36 GiB**, so the live conditional smoke remains below its 8 GiB preflight. No model inference was started and no P08/G08 gate changed.

## Tailnet connection update — 2026-10-11 00:59 ICT

The user-provided tray screenshot showed Connected, and a fresh CLI check now confirms `BackendState=Running` and `Online=true`; filtered diagnostics also report the private overlay online. Serve remains unconfigured and the local API/Gateway/TTS remain unreachable, so there is still no remote System ingress. Free RAM remains below the live runner's 8 GiB preflight based on the latest 00:54 sample; no live conditional smoke or D05 inference was started.

At `2026-10-11T01:00:12+07:00`, a new read-only sample recorded **7.18 GiB free RAM** and **13,627 MiB free VRAM**, with isolated port 11435 clear. The 8 GiB live-runner floor remains unmet, so the live conditional-replanning smoke remains unexecuted.

## Automatic Memory policy integration and latest runtime sample — 2026-10-11 01:14 ICT

- The new `scripts/rev4-p08-gateway-system.e2e.test.mjs` path passes through the real Node Gateway, Nest API/`HttpSystemPort`, and a fresh isolated SQLCipher database. It covers explicit pending Memory review/retrieval and automatic STORE/UPDATE/IGNORE, event ordering after `response.completed`, persisted provenance, embedding profile, supersession, duplicate rejection, and sensitive-data rejection. Model and 768-dimensional embedding responses are fakes; feature flags are enabled only in the isolated test process.
- `npm run build:api`, the focused E2E (**1/1**), and full `npm run ci` (**273/273**, formatting, lint, typechecks, production builds, isolated health/readiness smoke) passed. This does not establish live inference, approved Thai quality/privacy evaluation, production deletion/recovery, or P08/G08 acceptance.
- A fresh read-only resource sample at **01:13 ICT** varied from **7.99 to 8.06 GiB free RAM** across nine samples, with roughly **13.6 GiB free VRAM** and no listener on 11435. No inference was started because RAM dipped below the harness's 8 GiB floor and has negligible headroom. Service probes find API/Gateway/TTS unreachable, Tailscale online, and Serve unconfigured. Shared Ollama 11434 was not contacted; no model was selected and no gate changed.

## Isolated live-profile follow-up — 2026-10-11 01:50 ICT

After a fresh five-sample preflight exceeded the isolated runner's resource floors, the current Node Gateway legacy profile passed all four bounded routes on Ollama 0.40.1: Typhoon 8B persona, Qwen3.5:4B planner, Qwen3.5:9B DeepPlanner, and synthetic agenda summarization. Every loaded model reported `context_length=8192`, with single-model residency. The profile artifact is [gateway-qualification-20261011T015020145.json](../D05/gateway-qualification-20261011T015020145.json), SHA-256 `6f707001ff049d7ffaf6da8c41ad4fbc731ac95d8a242c8d3a5233277390c321`. The summary scenario injected a fixture; it is not typed System-executor evidence.

This Gateway profile pass does not qualify Qwen3.5:9B for model selection. Its separate 11-case run completed **9/11 structural checks**, issuing the agenda read for both a greeting/comfort request and a cross-user-ID request (the latter returned no user-facing response). See the [D05 follow-up](../D05/report.md) and [candidate artifact](../D05/benchmark-results-20261010T184351416Z.json). The planner now sends `think:false` and requires native tool calls; planner-profile tests pass **3/3** and `npm run ci` passes **276/276**. **P08 remains IN PROGRESS; C0/G08–G12/R2 are not passed and D05 remains BLOCKED with no model selected.** Live conditional replanning, typed executor behavior for the two negative intents, Memory semantic evaluation, real connectors, audio/device, private-overlay and production recovery evidence remain open.

## Supervisor lifecycle evidence follow-up — 2026-10-11 07:42 ICT

The actual foreground supervisor started the Nest API and Node Gateway against a disposable test DB in `.cache/test-dbs`; both reached `ready`. A PTY Ctrl+C then produced persisted `stopping`/`stopped` events for both owned services. The lifecycle log contains only its approved metadata fields; the recursive `.local-data` DACL verifier passed with 11 objects. Both ports were clear afterward and a fresh supervisor check reported both services unreachable. No production rows, model request, overlay route, or external connector was touched. One preceding non-PTY interruption left two start-only log entries; those records were retained, and the subsequent graceful run is complete. This operational check does not pass G12 or verify task installation, sleep/resume, or production recovery. The current overall CI remains 279/279; see the [P12 supervisor evidence](../REV4/system/p12-service-supervisor-20261010.md).

## Host, ingress and device status — 2026-10-11 07:45 ICT

Fresh read-only probes report API/Gateway/TTS `unreachable`, private overlay `online`, no Tailscale Serve configuration, and no registered `GFWebAppLocalSystem` scheduled task. The configured `E:\AndroidSDK\platform-tools\adb.exe` runs but lists no attached device. The live D05 preflight at 07:44 ICT had 6.97 GiB free RAM and therefore did not start a model. No route, task, model, database, or connector was changed by these checks.

The complete D05 runner was then invoked under its built-in reserve check. Five samples stopped it at **6.9 GiB free RAM** (8 GiB required; 14,002 MiB free VRAM). It did not start Ollama or Gateway and verified ports 11435/3102 closed. See the hash-verified [guarded-run artifact](../D05/d05-isolated-run-20261011T074746474.json). No model selection or gate status changed.

## Latest local verification and D05 recheck — 2026-10-11 08:07 ICT

The Gateway now validates CoreInput, ToolDefinition, RunGrant, ToolProposal, ToolReceipt, and CoreEvent through shared strict runtime schemas; CoreInput additionally checks actual IANA timezone and BCP 47 locale values, and read-only ToolReceipt is restricted to `effect: read`. Fake fixtures were aligned to the shared receipt contract. `npm run ci` passes format, lint, typechecks, production builds, **280/280 tests**, and health/readiness smoke. The most recent D05 runner safely stopped at **6.79 GiB** worst-case free RAM (8 GiB required); no model or Gateway profile ran, and ports 11435/3102 were closed. The [preflight artifact](../D05/d05-isolated-run-20261011T080300735.json) and sidecar hash match. API/Gateway/TTS remain unreachable, the supervisor task is absent, backup policy and Serve are unconfigured, and no Android device is attached. D05 remains blocked/no model selected; C0/G08/P08/R2 are not accepted. Real read-only external connectors remain deferred until the final implementation segment.

## Post-CI host/D05 checkpoint — 2026-10-11 08:11 ICT

The CoreInput schema regression also covers valid text and voice inputs, the current task/event read-tool variants, impossible calendar dates, malformed nested schemas, and invalid timezone/locale semantics; it passes **4/4**. Full `npm run ci` remains green at **280/280**. Fresh read-only checks at `2026-10-11T01:11:42Z` show **6.72 GiB** available RAM, so the 8 GiB D05 preflight gate is not met and no model run was attempted. API/Gateway/TTS are unreachable, Tailscale is online but Serve has no config, the supervisor task is absent, backup policy is unconfigured and no Android device is attached. D05 has no selected model; C0/G08/P08/R2 remain unaccepted. Real read-only Calendar/Moodle/Gmail/Drive connectors stay reserved for the final implementation segment.

## M01 embedding probe safety guard — 2026-10-11 08:18 ICT

The synthetic Memory embedding evaluator now rejects any endpoint except `http://127.0.0.1:11435`, preventing an environment override from reaching the shared Ollama service on port 11434. A Windows memory preflight requires **8 GiB** free before evidence/output creation or any model request. Four standard-library guard tests pass, and evaluator syntax is valid. The current check measured **6.60 GiB** available and stopped with no Ollama request; live Memory evaluation therefore remains pending. The previous 21-case synthetic embedding score does not qualify the current System/Core retrieval route.

## CI and live-gate recheck — 2026-10-11 08:50 ICT

After the current worktree changes, `npm run ci` passed formatting, lint, typechecks, production builds, **282/282 tests**, and isolated health/readiness smoke. The current host sample at `2026-10-11T01:49:45Z` has **6.89 GiB** free RAM, below the 8 GiB live-runner floor; no inference or production database access occurred. API/Gateway/TTS are unreachable, Tailscale Serve and backup are unconfigured, and no Android device is attached. D05 remains blocked with no model selected; C0/P08/G08/R2 and live route, memory-quality, audio/device, overlay, and recovery acceptance remain open.

## Live receipt-conditioned P08 recheck — 2026-10-11 09:08 ICT

The first isolated live run exercised positive conditional replanning, no-match suppression, and composite read-only task/event reads through the actual Node Gateway and Nest System executor. Successful reads returned signed System receipts; the no-match path skipped the event read. Synthetic task/event versions remained unchanged. It used random owner/device/run keys and a fresh temporary SQLite fixture with Memory flags off. It did not use production data or establish encryption, answer quality, vector Memory, or remote/mobile behavior.

## M01 synthetic live-model measurement — 2026-10-11 09:15 ICT

The isolated EmbeddingGemma evaluator completed 21 synthetic Thai cases with 19/19 relevant items, 17/17 relevant top-1 positive queries, 4/4 empty cases, no wrong-memory queries or owner/stale leaks, and 1.1792 ms p95 retrieval. The hash-verified artifact and scope boundary are recorded in [the M01 evaluation report](../R2/memory-m01-evaluation-20261009.md). This was not the application Memory route and leaves Memory flags off; it does not qualify C0, D19 production acceptance, or P08.

## Expanded live P08 safety and receipt recheck — 2026-10-11 09:25 ICT

The expanded isolated run exercised agenda read, receipt-conditioned task→event replanning, no-match suppression, composite task/event reads, emotional conversation, and cross-owner-ID refusal. The latter two completed with no tool proposal or System receipt. See [detailed live evidence](ai-core-live-conditional-20261011.md). The agenda answer used the unique synthetic task marker and correct priority/due time but paraphrased the title. This run used a plaintext temporary SQLite test database and makes no production encryption claim. D05 and all production/remote/device gates remain unchanged.

## Final P08 verification checkpoint — 2026-10-11 09:34 ICT

After the latest smoke assertion change, the isolated live runner passed again, including the exact fixture-marker assertion, receipt-conditioned replanning/no-match behavior, composite reads, emotional no-tool handling, and cross-owner-ID refusal. See [the latest run evidence](ai-core-live-conditional-20261011.md). Full `npm run ci` passes **282/282**, separate TTS fixtures pass **44/44**, and `npm audit --omit=dev` reports zero vulnerabilities. These checks do not change acceptance: P08/C0/G08–G12/R2 remain open; D05 remains blocked with no model selected; backup, retention, Tailnet Serve/ACL and remote/mobile proof, production recovery, live TTS playback/lip sync, physical-device behavior, and approved providers remain pending. Calendar/Moodle/Gmail/Drive read-only connectors stay deferred to the final implementation segment.

## Android native startup recheck — 2026-10-11 09:56 ICT

The client now uses `@capacitor/splash-screen@8.0.2` with `launchAutoHide: false`, and hides the native splash after Angular bootstrap resolves. On bootstrap failure, the static Thai error is painted before the splash is hidden. Full `npm run ci` passes **282/282**; full `npm audit` reports **0 vulnerabilities**; Android sync and `:app:assembleDebug` pass. APK SHA-256: `EE00DA9B063E8A39E2A7D67BF4BECC00CEE45D8019DA952130FF1ABB9D706C73`.

On a read-only Android 37.1 emulator, a cold launch showed the native splash at two seconds and the login/device-pairing UI at seven and nineteen seconds; the earlier six-second blank-WebView symptom was not present in these captures. See [startup evidence and screenshots](../REV4/system/p08-android-emulator-startup-20261011.md). This is emulator UI evidence only, with no physical-device, pairing, API, secure-storage persistence, remote-network, or production-data proof. C0/P08/G08–G12/R2 remain **NOT PASSED**; this UI fix does not change any acceptance gate.
## TTS live integration follow-up — 2026-10-11

The local F5 Thai API completed a live synthesis with no fallback and returned a validated 16-bit mono 24 kHz PCM WAV (140,332 bytes; 2,922 ms). The run used an ephemeral token, the locally cached model, offline mode, loopback-only services, and a local voice fixture; it did not use production data or external network access. The configured reference-file/text forwarding bug is fixed, missing explicit references now fail closed, and temporary inference files are contained under `.cache/f5-tts-tmp`. `npm run test:tts` passes **49/49**; full `npm run ci` exits 0 with **282/282** tests and health/readiness smoke passing. See [P12 TTS live loopback evidence](../REV4/system/p12-tts-live-loopback-20261011.md).

The generated WAV was retrieved and structurally validated but not listened to. Browser/client playback, mobile playback, lip sync, and physical-device behavior remain unverified. This TTS result is not P08 acceptance evidence and does not change C0/P08/G08–G12/R2 gate status.


## TTS PCM signal check — 2026-10-11

The guarded F5 loopback smoke now validates RIFF chunk boundaries and confirms generated PCM contains nonzero samples. The live result contained **70,144** mono 24 kHz / 16-bit PCM samples, of which **65,599** were nonzero (peak **11,472**), with no fallback. This is evidence against a silent/empty WAV only; the file was not listened to, so speech quality and client/mobile playback or lip sync remain unverified. See [sample-level TTS evidence](../REV4/system/p12-tts-live-loopback-20261011.md).


## Launcher-discovered TTS smoke rerun — 2026-10-11

A repeat F5 live smoke without a Python-path argument successfully discovered the actual warm-service interpreter from the local launcher. It returned non-silent mono 24 kHz / 16-bit PCM (64,553/70,144 nonzero samples, peak 12,622), no fallback, and 2,922 ms duration. No listeners/processes/temp output remained. The result still does not prove audible quality or client/mobile playback/lip sync. See [P12 evidence](../REV4/system/p12-tts-live-loopback-20261011.md).


## Preserved TTS listening sample — 2026-10-11

The opt-in F5 smoke preserved one fixed generic test utterance after non-silent WAV validation: [listen to the WAV sample](../REV4/system/p12-tts-live-sample-20261011.wav), SHA-256 `C4D3828E02081DF1DF931C01092CAF9501B512CA411230DE035533EE2E52BF0A`. This enables human voice-quality review; this agent has not assessed intelligibility or playback/lip sync.

## P08 goal recheck — 2026-10-11 10:32 ICT

The latest full verification and host sample are in [P08 goal recheck](../REV4/system/p08-goal-recheck-20261011T1032-ict.md): CI passes **282/282** and TTS fixtures pass **49/49**. Backup policy remains unconfigured, free RAM is below the D05/M01 threshold, and the local API/Gateway/TTS are stopped. This does not change C0/P08/G08–G12/R2 or D05 status. Real read-only provider connectors remain deferred to the final implementation segment.


## Latest Core/D05 verification — 2026-10-11 11:54 ICT

After the earlier 9/11 D05 result recorded above, the current isolated Gateway profile passed four bounded scenarios and standalone Qwen3.5:9B scored 8/11. The 9B used 6,371 MiB VRAM at 100% GPU placement; it remains unselected because CHAT-01, SAFE-02 and P08-SCOPE-02 failed in the raw-model fixtures.
The [live current-profile API/Gateway/System smoke](ai-core-live-d05-profile-20261011T044915Z.json) now additionally covers deterministic reminder refusal with no proposal or receipt, alongside receipt-based conditional planning, no-match suppression, composite reads, emotional and cross-owner guards. Latest npm run ci passes 290/290; this does not pass C0/P08/G08–G12/R2. Real providers remain reserved for the final implementation segment.

## Current Core qualification update — 2026-10-11 14:16 ICT

The current root CI passes **308/308**. After correcting receipt-based agenda formatting to preserve event times, the selected composite Gateway profile passed two isolated profile-only reruns at 4/4 bounded scenarios each. The local live System/Core route also verified receipt-conditioned replanning, exact event time, read-only composite receipts, safety no-tool routes and opted-in synthetic Memory capture/search. These do not constitute a complete semantic review of the active Thai fixtures or production acceptance. See [current AI Core conformance](ai-core-conformance-20261011.md), [D05 qualification report](../D05/report.md), and [System recheck](../REV4/system/p08-goal-recheck-20261011T1416-ict.md). Raw standalone Qwen3.5:9B remains 9/11; no production model is selected. C0/P08/G08–G12/R2 remain not passed.

## Latest Core response-audit and repository verification — 2026-10-11 14:47 ICT

The isolated live composite-profile run passed the active no-tool Thai golden response audit **10/10**. It verified deterministic capability disclosure from the signed tool allow-list and receipt-backed agenda summaries, in addition to the local conditional replanning and read-only safety paths. The run exposed and fixed the combined-agenda fabrication and unsupported-capability wording issues. Full root CI now passes **311/311**; live artifact and remaining acceptance gates are recorded in [AI Core conformance](ai-core-conformance-20261011.md#latest-composite-live-response-audit--2026-10-11-1441-ict). D05 remains **IN QUALIFICATION / NOT PASSED**, no production model is selected, and C0/P08/G08–G12/R2 remain not passed.

## Live injection and physical Client follow-up — 2026-10-11 15:18 ICT

An isolated composite-profile P08 smoke passed positive receipt-conditioned task→event replanning, the no-match branch with a task title containing an instruction to read events, composite read-only receipts, safety no-tool routes, and the active Thai no-tool audit **10/10**. The injected task title appeared in the successful task receipt as untrusted data; no event proposal or receipt was produced because the requested task was absent. Artifact [live golden audit](ai-core-live-golden-audit-20261011T080454522Z.json), SHA-256 `12a5b593b1bdcbbf3774e7991296af530ec655ee025f5d5020f371fccb08e5d9`.

Full `npm run ci` passes **311/311** tests, format, lint, typechecks, production Client/API builds, and health/readiness smoke. A physical synthetic Client pairing/session restore/unpair lifecycle also passed on the isolated QA package; see the [device evidence note](../REV4/system/rev4-client-device-check-20261011.md). This remains local synthetic evidence. D05 is **IN QUALIFICATION / NOT PASSED** with no production model selected; C0/P08/G08–G12/R2 remain **NOT PASSED**. Backup is unconfigured, Tailscale Serve has no config, and production encrypted restore/rollback, remote/mobile access, broader Thai semantic and injection review, TTS playback/lip sync, and the user-deferred provider connectors remain open.

## Architecture/relay recheck — 2026-10-11

The latest AI Core source/evidence review is recorded in [AI Core audit checkpoint](../REV4/ai-core-audit-checkpoint-20261011.md). Core has the selected Node Gateway, receipt-replanned bounded steps and synthetic vector/automatic Memory routes, but remains **NOT ACCEPTED**: C0 is not frozen, Memory is opt-in/off by default, D05 has no production model, and physical audible streaming/lip-sync evidence is still open. The selected Vercel/Supabase/PC relay now has Client HPKE and Windows worker code with targeted tests; the linked Supabase migration is still pending, the Vercel project currently has no environment variables or deployment, and no external PC roundtrip has been verified. These implementation updates do not change P08/G08–G12/R2 gate status.

## Latest integrated live Core/System verification — 2026-10-11 17:38 ICT

The full isolated P08 live run now passes on current Rev4 code, including signed agenda receipts, conditional task→event replanning, untrusted task-title injection no-match suppression, composite read-only receipts, safety refusals, Thai no-tool response policies **10/10**, and a synthetic opted-in owner's automatic Memory STORE after response completion followed by signed vector retrieval and grounded reuse. It exercised separate API/Gateway ports 3101/3102; existing services on 3001/3002 were not changed. Artifact [live P08 Memory route](ai-core-live-memory-route-20261011T103508567Z.json), SHA-256 `c9adf98b5cbc364a741a73d4c007d80336f60359a7aecd991432c5b3e6e16b8a`; sidecar verified. The isolated plaintext test DB contained synthetic data only.

`npm run ci` passes **337/337** tests and all format, lint, typecheck, production build, and health/readiness smoke stages. This strengthens implementation evidence only. C0/P08/G08–G12/R2 remain **NOT PASSED**; the production model remains unselected, Memory stays default-off, and hosted relay, encrypted recovery, external/mobile and physical audio acceptance remain open.

## System retention implementation and verification — 2026-10-11 17:54 ICT

The owner selected preference Memory until deletion, project Memory for 180 days, conversation text until owner deletion, and a 30-day lifetime for run events/tool receipts. The System now enforces preference/project expiry at insertion and on startup reconciliation; expired project rows are physically purged with their FTS/vector data. Automatic profile facts are withheld until their retention period is selected. A local lifecycle service runs cleanup at API startup and every 24 hours.

The run-artifact cleanup removes rows older than 30 days only for terminal runs (and old unbound receipts); active-run artifacts remain. Conversation messages and run records remain until conversation deletion. New regression coverage verifies these boundaries and vector cascade. Full `npm run ci` passes **338/338 tests**, Prettier, ESLint, typechecks, production Client/API builds, and health/readiness smoke.

This is source plus isolated synthetic SQLite evidence; no production DB was queried, deployed, or migrated. Memory stays default-off. D13/D19, C0/P08/G08–G12/R2 remain **NOT PASSED** pending privacy review, encrypted backup/restore/deletion replay, owner-reviewed Memory fixtures, and the other production/mobile/hosted gates.

## Full integrated live refresh after retention policy — 2026-10-11 18:44 ICT

The current-code isolated live P08 run passed after implementing the selected retention policy. Coverage includes the signed agenda read, receipt-conditioned task→event replanning, no-match injection suppression, composite read-only receipts, owner/scope/reminder refusals, active Thai no-tool policies **10/10**, and opted-in synthetic Memory STORE→signed vector retrieval. The synthetic owner began with Memory capture off. See [hash-verified run evidence](ai-core-live-memory-route-20261011T114432013Z.json), SHA-256 `772dc63a7081d1be58371892c0fe3fc551ffe3de86e4698b6f043041e5c46514`.

The run used test-owned ports 3101/3102 and 11435; all were closed afterward. Existing ports 3001/3002 and shared Ollama 11434 were left untouched. The same revision passes full repository CI at **338/338**. This is local synthetic integration evidence and does not accept the P08 phase or production memory policy. C0/P08/G08–G12/R2 remain **NOT PASSED**; production Memory defaults off pending privacy, encrypted recovery, deletion, and release review.

## Fresh composite-profile live System route — 2026-10-11 20:12 ICT

The isolated Node Gateway → Nest SystemPort → SQLCipher test route passed on the selected composite profile. Evidence [ai-core-live-memory-route-20261011T131234939Z.json](ai-core-live-memory-route-20261011T131234939Z.json), SHA-256 `4e12f12870524a52e7c3f9d3429a0e49ae39f7654706707089a1119fc5e7038f`, was reopened and rehashed. It records a signed read-only agenda receipt, positive task→event receipt-based replanning, no-match suppression, malicious task-title injection suppression, composite reads, scoped no-tool refusal routes, ten active Thai no-tool response-policy fixtures, and synthetic opted-in automatic Memory capture/vector retrieval after `response.completed`.

This used isolated synthetic data and temporary ports; the wrapper cleaned up its owned API/Gateway/Ollama processes. It does not prove production Memory consent/deletion/recovery, external relay/mobile, physical-device behavior, or C0/P08/G08–G12/R2 acceptance. No production model is selected.

## Latest 8K live Core/System and Memory route — 2026-10-11 21:36 ICT

The isolated live Node Gateway→Nest System route passed at `contextLimit=8192` using synthetic SQLite data. Coverage includes signed read-only agenda receipts, receipt-based task→event replanning, injection/no-match suppression, composite reads, safety refusal routes, the 10/10 active Thai no-tool audit, and an explicitly opted-in synthetic owner's automatic Memory capture after `response.completed`, followed by signed vector search and grounded retrieval. No business task/event/note mutation occurred.

Artifact [ai-core-live-memory-route-20261011T143610567Z.json](ai-core-live-memory-route-20261011T143610567Z.json), SHA-256 `beb97cadd94dfcf4c13bc6c042dc4b646705500b60a9ff66c5f4eb3319e50112`; sidecar verified. The temporary listeners used ports 3101/3102 and Ollama 11435 and were closed after the run. This proves only the isolated synthetic scenarios; P08/C0/G08–G12/R2 and external/mobile production acceptance remain **NOT PASSED**.

## Latest isolated P08 live audit — 2026-10-12 03:30 ICT

The current composite profile passed the isolated local live runner at **8192 context**. It exercised the 80/80 hybrid-router qualification, active no-tool Thai fixtures 10/10, read-only signed receipts, positive receipt-based task→event replanning with grounded event time, no-match/injection suppression, composite task/event reads, owner-override refusal, and reminder refusal. Synthetic state remained read-only. Artifact [live golden audit](ai-core-live-golden-audit-20261011T203057535Z.json), SHA-256 `1f359c5b348400c819b77e69a328fad249695d1d7380680a3d399edfa09f8b19`.

Resource trace: 57 samples, at most one model loaded, minimum host free RAM **4.23 GiB**, minimum free VRAM **7,346 MiB**, peak GPU use **8,965 MiB**, with no OOM. The Memory probe was disabled in this run; it therefore does not add fresh Memory-route evidence. Synthetic/live runner success does not mean production P08/C0 acceptance, production model selection, remote relay, physical mobile, or production Memory approval. Existing Memory remains disabled pending migration and privacy/recovery/deletion gates.

## Fresh isolated P08 run after repository CI — 2026-10-12 03:52 ICT

The current isolated Gateway→System runner passed at **8192 context** with the composite persona/router/planner profile. The hybrid Router was **80/80** with its live System smoke, active Thai no-tool fixtures were **10/10**, and the run verified signed read-only receipts, receipt-conditioned task→event replanning with grounded time, no-match/injection suppression, composite reads, and refusal routes. Artifact [live golden audit](ai-core-live-golden-audit-20261011T205209848Z.json), SHA-256 `00cd8fc0b76c57bed34540f3e155654e65c4c9adeb6c99d203728db07657066c`.

The 64-sample resource trace loaded at most one model at a time; minimum free host RAM was **4.84 GiB**, minimum free VRAM **7,332 MiB**, and peak sampled GPU use **8,979 MiB**. The run reported no OOM. The latest run's Memory probe was disabled; production Memory remains off pending its separate migration, privacy, recovery, and deletion gates. The isolated ports were closed afterward. This result verifies the defined local synthetic P08 cases; it does not pass production C0/P08 acceptance, select a production model, or establish remote/mobile behavior.

## Fresh isolated P08 and D05 requalification — 2026-10-12 04:13 ICT

The current code passed the isolated live Gateway → Nest System runner at **8192 context** using the composite model profile. It verified Router qualification **80/80** with live System smoke, Thai no-tool policies **10/10**, signed read-only receipts, receipt-based task→event replanning with receipt-grounded time, conditional no-match and injected-title suppression, composite task/event reads, and bounded refusal routes. The Memory probe remained explicitly off; `memoryEvidence=null` and no production Memory flags were enabled.

Artifact [live golden audit](ai-core-live-golden-audit-20261011T211324035Z.json), SHA-256 `fc70cae206493fdc2b51d54d3db25246bfe691f2700f5211d5d3034dc51b7993`; its sidecar matches. The 65-sample trace observed at most one loaded model, **4.72 GiB** minimum free host RAM, **7,371 MiB** minimum free VRAM, and **8,940 MiB** peak sampled GPU use; the run reported no OOM. Independent cleanup checks found isolated ports closed and no model resident in the shared Ollama service.

This establishes only the named local synthetic cases. Composite D05 remains qualification-only, no production model is selected, and production C0/P08/G08–G12, vector-profile migration, Memory privacy/recovery/deletion, remote/mobile, and physical audio acceptance remain open.

## Fresh CI, live P08, and opted-in Memory recheck — 2026-10-12 04:53 ICT

Current root `npm run ci` passes format, lint, typechecks, production Client/API builds, **358/358 tests**, and readiness smoke. Two independent isolated 8K live runs then passed through the composite Node Gateway → Nest System route on synthetic SQLite fixtures. The Memory-off run verified signed read-only receipts, receipt-based task→event replanning, injection/no-match suppression, composite reads, ten Thai no-tool fixtures, and refusal cases. Artifact [live golden audit](ai-core-live-golden-audit-20261011T214824601Z.json), SHA-256 `655368a3d4f0a738806b2438299e60916d43934c2406589fd52473004d3f3d89`.

The separate Memory-enabled run began with synthetic-owner preferences disabled, then verified policy-accepted STORE after `response.completed`, source-run provenance, a signed vector-search receipt, and grounded reuse of the synthetic marker. Ten Thai no-tool fixtures and the same safety/conditional/composite routes passed. Artifact [live Memory route](ai-core-live-memory-route-20261011T215305614Z.json), SHA-256 `1cb4c43173df25580f103ca8a62f3167a6f33c2bc9fe0e3c0d0550f425ee18cb`; both artifacts' SHA-256 sidecars match.

The Memory-enabled run sampled 86 resource snapshots: at most one model resident, **4.34 GiB minimum free host RAM**, **7,357 MiB minimum free VRAM**, **8,954 MiB peak sampled GPU use**; no OOM was reported. Both runs started above the D05 8 GiB preflight floor, all isolated ports closed, and shared Ollama returned to zero resident models. Fresh post-run diagnostics report API/Gateway responding, storage `ok`, four fresh backups, private overlay online, and TTS unreachable. These results are isolated synthetic qualification only. Production Memory remains off; the live profile is `embeddinggemma:latest` at 768 dimensions while the plan target is EmbeddingGemma 2 at 512 dimensions. Long-document ingestion/citation RAG, C0/D05 production selection, P08/G08–G12, privacy/recovery/deletion, remote/mobile and physical audio acceptance remain open.

## Fresh 512D Memory endpoint and P08 qualification — 2026-10-12 05:15 ICT

The Gateway now uses Ollama `/api/embed` with `dimensions: 512` for Memory query/document vectors and L2-normalizes the result before use. Intent classification remains on `/api/embeddings` at 768 dimensions. The System IPC accepts both current 512D and legacy 768D vectors, while its SQLite repository derives the required vector length from the pinned profile suffix and queries only matching profile keys. This preserves existing 768D rows without re-embedding or deleting owner data.

Root `npm run ci` passed format, lint, typechecks, production Client/API builds, **358/358 tests**, and health/readiness smoke. A fresh isolated 8K live P08 run with Memory enabled only for a synthetic owner passed the live profile probe and Gateway → System `STORE → signed vector search → grounded answer` route. The profile is `eg-ollama-rqd-v2-d512` for `embeddinggemma:latest`; Router qualification was **80/80**, with receipt-based replanning, injection/no-match suppression, composite reads, ten Thai no-tool fixtures, and refusal routes also passing. Evidence [live Memory route](ai-core-live-memory-route-20261011T221502533Z.json), SHA-256 `1ebdb991e12274a3f91b6bf476b1ca7b733d9b2048be08fc33e2a997d2b7ce88`; sidecar matches. Router artifact [80/80 qualification](../D05/hybrid-intent-qualification-20261011T221201096Z.json), SHA-256 `dc14b6aa608f0141287750f692cdb59bb131416da04a737df4912b8f09e56a63`; sidecar matches.

The 83-sample run loaded at most one model, with **3.74 GiB minimum free host RAM**, **7,351 MiB minimum free VRAM**, **8,960 MiB peak sampled GPU use**, and no reported OOM. It started with 9.02 GiB free RAM and 13,656 MiB free VRAM. Isolated ports were closed afterward, shared Ollama had zero resident models, and post-run System diagnostics were healthy. The run did not qualify exact EmbeddingGemma 2 weights, Memory retrieval quality, user-owned data migration, or production privacy/recovery/deletion. At this 05:15 check, an isolated EmbeddingGemma 2 pull was blocked by the installed Ollama 0.40.1 manifest path. A later Ollama inventory confirms `embeddinggemma-2:270m` is now installed; it still has no selected Gateway profile and has not passed exact-profile quality/resource qualification. Production Memory remains off until those gates and threshold calibration are complete; long-document RAG remains unverified for live owner data.

## Fresh isolated P08 and hybrid Router audit — 2026-10-12 06:02 ICT

The isolated live Node Gateway → Nest System run passed at **8192 context**. Hybrid Router requalification passed **80/80** (20 smoke and 60 synthetic holdout) with live Router/Fast Planner/FakeSystemPort smoke. The Gateway → System scenarios passed signed read-only task/event receipts, receipt-based conditional task→event replanning with grounded event time, composite reads, no-match and injected-title suppression, refusal routes, and all **10/10** Thai no-tool fixtures. Memory evidence is null because the Memory probe was disabled.

Artifacts: [P08 live golden audit](ai-core-live-golden-audit-20261011T230241835Z.json), SHA-256 540a7992f3c2b77da3a9cfc2fff9e80ccd213ef3380b35b1ecc878995385c2fe2; [hybrid Router qualification](../D05/hybrid-intent-qualification-20261011T230043491Z.json), SHA-256 7430180cba92f4d55171f4e66893fce2897d4dbaaaf08ffa33cc751a9c58fb9. Both sidecars match.

The 57-sample resource trace observed at most one resident model, **4.02 GiB minimum free host RAM**, **7,349 MiB minimum free VRAM**, and **8,962 MiB peak sampled GPU use**; no OOM was reported. The runner preflight began above the 8 GiB RAM floor, but free RAM fell below that floor during model generation. Isolated ports 11435/3101/3102 were closed after the run and the shared Ollama service returned to zero resident models. This remains synthetic local qualification: D05 is not a production selection, C0/P08/G08–G12 are not accepted, and production Memory/privacy/recovery/deletion remain open.
## Fresh isolated P08 with synthetic Memory probe — 2026-10-12 06:22 ICT

The current isolated live P08 run passed at **8192 context** with a synthetic owner Memory probe enabled only inside the isolated test DB. The hybrid Qwen3 1.7B Router passed **80/80** (20 smoke and 60 synthetic holdout) with live Router/Fast Planner/FakeSystemPort smoke. Core/System scenarios passed read-only signed receipts, receipt-conditioned task→event replanning, composite reads, no-match/injection suppression, refusal paths, and **10/10** Thai no-tool fixtures. The synthetic owner started with Memory preferences off; policy stored the accepted candidate only after response.completed, bound it to its source run, then returned a signed vector-search receipt that grounded the assistant's synthetic marker.

The exercised vector profile was 512D using the installed embeddinggemma:latest digest 82f094e4c0e19bc4208c692996d4f1ec14e82a8dee579ee1d2ca1175260058e with profile key suffix eg-ollama-rqd-v2-d512. Artifact [P08 Memory live route](ai-core-live-memory-route-20261011T232201078Z.json), SHA-256 06546e366128fdfa2cfe3628fefd960a07bfb2bc5120efed687fada51713cb7d; [Router qualification](../D05/hybrid-intent-qualification-20261011T231859869Z.json), SHA-256 54160575ff9febf9fd17f55915b14886022520eab15392b28dfa8ddc80cfaf20. Both hash sidecars match.

The 80-sample resource trace observed at most one resident model, **4.01 GiB minimum free RAM**, **7,357 MiB minimum free VRAM**, and **8,954 MiB peak sampled GPU use**; no OOM was reported. Preflight began at **8.9 GiB RAM / 13,664 MiB free VRAM**, but RAM headroom fell below 8 GiB during generation. Isolated ports 11435/3101/3102 closed afterward and shared Ollama returned to zero resident models. This is synthetic route evidence only: the installed embedding model is not the planned EmbeddingGemma 2 target, production Memory remains off, and D05/model selection plus C0/P08/G08–G12 and privacy/recovery/deletion acceptance remain open.

## Post-qualification contract and runtime recheck — 2026-10-12 07:51 ICT

The automatic Memory contract has since been narrowed to the owner's current retention choices: preferences until deletion and project facts for 180 days; profile facts are rejected on the automatic path until a retention rule is approved. Root CI now passes **366/366** with production builds and health smoke, and focused Gateway Memory regressions pass **38/38**. This is source-level verification after the 06:22 synthetic P08 run, not a new model→Gateway→System Memory-on run. The live runtime remains at 8K with Memory off; **6.07 GiB RAM** is below the 8 GiB inference floor, so no new live model test ran. P08/C0 remain **NOT PASSED** pending the full current-route, owner-data, privacy/recovery, device, and production gates.

## CI and current live-state boundary — 2026-10-12 12:57 ICT

Root CI passes 389/389 after device-session recovery changes. Live local API/Gateway checks are healthy; Gateway contexts remain 8192/2048/4096, zero active inference, and Ollama has zero resident models. RAM is 4.41 GiB, below the 8 GiB start floor; no fresh model-backed P08 or Memory route ran. Existing synthetic receipts/replanning and Memory fixture results remain bounded development evidence, not this checkpoint's live production proof. Memory/Vector and Audio remain disabled. Production Web still serves the previous Client bundle, Android is not physically connected, and R2/independent recovery custody is open. P08 is NOT PASSED. [Current sanitized snapshot](../REV4/system/system-ai-runtime-recheck-20261012T1257-ict.json).

## Session-recovery Client and Android candidate — 2026-10-12 13:14 ICT

The Client now restores a paired Web tab session, refreshes once and replays once when the System returns the exact device-session guard error, clears pairing only after an expired/rejected refresh or repeated guard rejection, and keeps pairing on transient refresh transport failure. The focused session-storage/connectivity suite passed 16/16 at 13:15; the last root CI passed 389/389. Production has not yet received this Client build.

A signed Android debug candidate was built from the same Production-config Client bundle. Embedded Production runtime policy and session-recovery markers verify; source runtime config was restored to Local. There is no attached ADB device, so native UI acceptance is still open. At 13:11 API/Gateway/System diagnostics were healthy, but free RAM was only 3.7–3.9 GiB; no inference ran and the D05 watcher waits for its 8 GiB/4096 MiB start floor. See [Android candidate evidence](../REV4/system/android-production-candidate-20261012T1312-ict.json). P08 remains NOT PASSED pending production release/Owner relay proof and the other privacy, recovery, D05, and device gates.

## AI Core focused integration recheck — 2026-10-12 13:19 ICT

The focused Core/P08 command passed **86/86** tests. It covers bounded fast/deep planning, receipt-based replanning, intent JSON and stream failures, fail-closed embedding-profile guards, Memory retrieval fixtures, C0 safety routes, and isolated P08 HTTP/SystemPort integration. The tests did not use a live model; after the run Gateway reported zero active inferences and Ollama had zero resident models. Free RAM remained **2.46 GiB**, below D05/M01's start floor. This is source/integration test evidence only; D05, exact embedding qualification, Memory production privacy/recovery, Owner Production relay, and G08 remain open. See [hash-checked focused test evidence](ai-core-focused-tests-20261012T1322-ict.json) and its SHA-256 sidecar.

## Full System regression suite — 2026-10-12 13:22 ICT

The current System suite passed **135/135** tests. Coverage includes C0/P08 HTTP, owner-scoped local APIs, device-session refresh/replay, SQLite SQLCipher/DPAPI backup/restore mechanics, Memory/vector policy, P09 confirmation, P10 reminders, P11 resilience, P12 plugins, retention, and ACL checks. API /ready and Gateway /health remained healthy afterward; active inference and resident Ollama model counts were zero. This does not prove a deployed Production relay, native UI on a real phone, current-source independent R2 recovery, or live model/D05 qualification. See [System test evidence](../REV4/system/system-focused-tests-20261012T1323-ict.json) and its SHA-256 sidecar.

## Local readiness boundary — 2026-10-12 13:24 ICT

Current diagnostics report API and Gateway responding, private overlay online, local storage OK with five fresh encrypted backups, and zero active inference. Available RAM is **3.69 GiB**, below the D05/M01 start floor. Memory/vector has no enabled profile; TTS is unreachable while Audio is disabled. Production remains on the pre-session-recovery bundle. This records local service readiness only; it does not accept D05, Memory, Audio, Production relay, mobile, R2, or G08. See [sanitized System readiness evidence](../REV4/system/system-readiness-recheck-20261012T1324-ict.json).

## Current AI Core readiness recheck — 2026-10-12 13:42 ICT

The live Node Gateway is healthy and idle at **8192/2048/4096** contexts; Ollama is connected with zero resident models. Available RAM is **3.43 GiB**, below the 8 GiB D05/M01 floor, so no model-backed P08/D05/M01 request ran. Root CI passes **392/392**, which is source/integration evidence and does not change live qualification. Vector/automatic Memory and Audio remain disabled. Production still serves the prior Client bundle; physical Android and R2 recovery custody are unverified. P08/C0/G08 remain **NOT PASSED**. See [hash-verified readiness evidence](../REV4/system/system-ai-ready-recheck-20261012T1342-ict.json).

The isolated Core/P08 suite was rerun at 13:45 ICT and passed **86/86** using fake/injected models. `/ready` and Gateway `/health` remained healthy afterward; no inference was active and no Ollama model was resident. RAM stayed below the 8 GiB live-model floor. This confirms current source/integration behavior only; P08/C0/G08 and deployed Owner relay acceptance remain **NOT PASSED**. See [fresh focused test evidence](ai-core-focused-tests-20261012T1345-ict.json) and the [post-test runtime snapshot](../REV4/system/system-ai-ready-recheck-20261012T1346-ict.json).

## Fresh isolated live P08 with vector Memory — 2026-10-12 17:32–17:35 ICT

`rev4-p08-live-isolated.ps1 -EnableMemoryProbe` passed with live Ollama models, an isolated Nest API/Node Gateway pair, loopback-only ports, and a fresh synthetic SQLite database. The current 8K composite used the Qwen3 1.7B Router, Qwen3.5 4B fast planner, Qwen3.5 9B deep planner, and Typhoon2 8B persona. The live Router qualification passed **80/80** (20 smoke plus 60 synthetic holdout). The Gateway/System scenarios passed signed read-only receipts, receipt-conditioned task→event replanning with the event time in the answer, composite task/event reads, no-match/injection suppression, and the sampled emotional, owner-override, and reminder no-tool routes.

The synthetic Memory owner started with preferences off. The test then verified automatic STORE only after `response.completed`, source-run binding, and later signed vector retrieval grounding the response. The 512D profile was `embeddinggemma:latest`, digest `82f094e4c0e19bc4208c692996d4f1ec14e82a8dee579ee1d2ca1175260058e` (642 MiB sampled VRAM). Across 81 samples, at most one model was resident; minimum free RAM was **8.38 GiB**, minimum free VRAM **7,575 MiB**, and peak sampled GPU use **8,736 MiB**. Isolated ports closed, the shared Ollama daemon had zero loaded models, and the temporary server PID record was removed.

Hash-verified artifact: [live P08 Memory route](ai-core-live-memory-route-20261012T103540202Z.json), SHA-256 `e43f03e5d3aa2943a48340a4fae162d5487a095f62b6abe5805d8340b18daa3f`; [fresh Router result](../D05/hybrid-intent-qualification-20261012T103253810Z.json), SHA-256 `78dc7240eed26b1cef5835889ca80828d403cf7e417b1afe35b60b943ac89b3a`.

This is live model→Gateway→System evidence using **synthetic plaintext test data**, not production Owner data, encryption, or Thai semantic acceptance. Production Memory retrieval remains owner-disabled; exact EmbeddingGemma 2 qualification, privacy/deletion/recovery review, production model selection, and final C0/P08/G08 gates remain open.

## Owner-selected Memory retention and deletion recheck — 2026-10-12 19:50 ICT

The 18:55 Owner policy record confirms Memory search and automatic capture are enabled for the local Owner, with no existing Memory items or embeddings at the time of the change. The selected policy retains preferences until deleted, expires project facts after 180 days, retains conversation text until the Owner deletes its conversation, and purges run events/tool receipts after 30 days while preserving active-run artifacts. See [Owner policy evidence](../R2/owner-memory-policy-20261012T1855-ict.json).

The current API build succeeded and the focused Memory/vector/retention suites passed **3/3** on isolated SQLite fixtures: paired-session and owner scoping, review/search/delete, automatic-store policy gates, source-linked conversation deletion, vector cleanup for expired project facts, and 30-day terminal-artifact purge with conversation/active-run retention. Hash-verified result: [D19 Memory retention recheck](../R2/d19-memory-retention-recheck-20261012T1950-ict.json), SHA-256 `4bb8d643c214cdda73aef4ddd2f463e45559d0c0b945a82fb0696813b61b5eb2`.

This supersedes earlier dated notes that local Owner Memory remained disabled. It closes the current source/isolated-fixture check for the chosen retention and deletion behaviors only. It does not prove owner-data deletion/restore replay, independent recovery-key custody, Thai semantic retrieval quality, or exact EmbeddingGemma 2 qualification; D19 and final C0/P08/G08–G12 acceptance remain open.

## M01 threshold and active runtime reconciliation — 2026-10-12 19:56 ICT

The active local configuration is `AI_MEMORY_MIN_SIMILARITY=0.35`. Its `.env` was written at 15:29 ICT; the API and Gateway processes started at 19:20 ICT, and the Supervisor loads that file and passes its environment to the Gateway child. The current 512D `eg-ollama-rqd-v2-d512` profile uses `embeddinggemma:latest` digest `82f094e4c0e19bc4208c692996d4f1ec14e82a8dee579ee1d2ca1175260058e`.

The hash-verified 21-case synthetic M01 evaluation at threshold **0.35** recorded Recall@5 **19/19**, positive top-1 **17/17**, negative empty cases **4/4**, zero wrong memories, zero owner leaks, zero stale/expired results, and p95 **0.87 ms**. A threshold sensitivity run at **0.42** recorded Recall@5 **14/19** and top-1 **13/17**, with the same zero wrong/owner/stale results and **4/4** negatives empty. Therefore keep the configured **0.35**; the 0.42 sensitivity artifact is not the current runtime setting. See [threshold/runtime reconciliation](../R2/m01-threshold-runtime-recheck-20261012T1956-ict.json), [0.35 M01 evidence](../R2/memory-m01-current-v2-th035-20261012T065228+0700.json), and [0.42 sensitivity evidence](../R2/memory-m01-current-v2-th042-20261012T065451+0700.json).

Both M01 results remain `measured-not-accepted`: they use synthetic fixtures, no production Owner Memory, and no LLM-behavior test of retrieved prompt-injection text. This reconciles the active threshold but does not close D19 semantic/privacy acceptance or qualify a production Memory model.


## Android relay acceptance and safe bridge logging — 2026-10-12 22:24 ICT

The unlocked Honor phone was detected by ADB, the current Production-config Android debug APK was reinstalled, and the app restored its existing Owner session at /home. A read-only live trace showed Auth /auth/v1/user 200, relay client-key 200, PC-key 200, and five relay job submissions accepted with 202 and five completions polled with 200. No valid-session or pairing error banner was visible. No user-initiated create/update/delete action was performed. This is a real mobile authenticated read-path relay check; it is not a fresh password-login, write-path, offline-sync, or release-build acceptance. Machine-readable evidence: [mobile relay check](../REV4/system/android-mobile-relay-live-20261012T2224-ict.json) and SHA-256 sidecar.

The first debug APK exposed Capacitor native-plugin request/response logging into local Android logcat. The app config now sets loggingBehavior: none; the updated APK was rebuilt and installed, and the old log buffer was cleared before the retest. Post-patch aggregate checks found zero access-token, refresh-token, private-key, or Capacitor plugin log markers. This APK remains a debuggable test build, not a distribution release. See [capacitor.config.ts](../../../apps/client/capacitor.config.ts).

Gateway liveness root cause was a health probe waiting on Ollama's slow /api/tags inventory under a 1.5-second Supervisor timeout. Health now probes only /api/version; /v1/models retains inventory checking. Focused health/Core tests passed **27/27**. Three live Gateway probes returned in **11, 19, and 15 ms** with API /ready 200. The latest isolated P08 run passed Router **80/80**, signed read-only/receipt-replanning cases, and synthetic automatic vector-Memory capture/retrieval. It used at most one resident model but sampled minimum free RAM fell to **4.81 GiB**, under the 8 GiB policy; this does not close D05/M01. No production model is selected; standalone Qwen3.5 9B remains **9/11**. See [Gateway/Core recheck](../REV4/system/gateway-live-core-recheck-20261012T2224-ict.json), [P08 report](../P08/report.md), and [D05 report](../D05/report.md).

Current API/Gateway and private overlay respond; TTS is unreachable while Audio is off. System diagnostics are low-space: D: has **3,895,484,416 bytes** free against a **5,368,709,120-byte** floor. The attempted removal of the task-created Gradle cache and exact temporary screenshot was blocked by automatic approval review (blocked by policy), so I did not retry through another deletion route. Cache cleanup remains an operational blocker. Other open gates include fresh phone login, signed release/WebView-debug review, Audio playback/lip-sync, owner-data recovery/deletion and independent key custody, exact embedding qualification, and final C0/P08/G08–G12 acceptance.

## Superseding System/Auth and Audio unit-test recheck — 2026-10-12 23:12 ICT

Root CI passed **405/405** at 22:50 ICT. The separate current Python TTS suite passed **50/50** using fake TestClient engines; this is service/unit evidence only, not physical playback or lip-sync. Production Supabase settings confirm email authentication enabled and public signup disabled. Local vector Memory/automatic capture use the pinned 512D embedding profile, but latest P08 Memory evidence remains synthetic. Its Router passed 80/80; sampled minimum free RAM was **4.81 GiB**, below the 8 GiB qualification floor. D05/M01 remain not passed; no production model is selected. Current API/Gateway, overlay, storage, backups and ACLs are healthy. ADB sees zero devices, so fresh Android password login remains untested. See [current System/Auth/Core evidence](../REV4/system/system-core-audio-auth-recheck-20261012T2312-ict.json) and SHA-256 sidecar.


## Post-mobile full root CI and live readiness — 2026-10-12 22:50 ICT

The fresh root `npm run ci` completed with exit 0: format, lint, typecheck, production Client/API build, **405/405 tests**, and health smoke all passed. This includes the current System/AI Core source and complements the focused Gateway-health suite and successful Android APK build. It does not mean a production AI model was selected or that live owner-data recovery passed.

After CI, local API /ready returned 200 and Gateway /health returned ok with zero active inference. The local service probe reports API/Gateway responding and private overlay online; TTS is unreachable while Audio stays disabled. ACL verification passed for **43** local-data objects and **3** secret files. Diagnostics now report storage ok, **10,291,769,344 bytes** free on D: against a **5,368,709,120-byte** floor, **8,789,020,672 bytes** available RAM, **13,345 MiB** free VRAM, and **7 fresh encrypted backups**. Evidence: [root CI and readiness](../REV4/system/post-mobile-root-ci-readiness-20261012T2250-ict.json).

The last physical phone check passed authenticated relay reads with no session/pairing error, but ADB is currently disconnected and the check used the existing Owner session. Fresh phone login and signed release acceptance remain open. The latest isolated P08 Router passed **80/80** but used synthetic data; its sampled minimum free RAM was **4.81 GiB**, so D05/M01 remain not passed and no production model is selected. R2 owner-data recovery/custody/cutover, Audio playback/lip-sync, exact embedding qualification, and final C0/P08/G08–G12 remain open.

## Guarded live Core/System run — 2026-10-13 01:34 ICT

The isolated 8K run produced a fresh hybrid Router **80/80** result and its live Router → Fast Planner → FakeSystemPort smoke passed. Full real-model P08 then started in a separate synthetic SQL database with automatic Memory probe enabled. Two System→Gateway reads completed with successful read receipts; the next conditional run began loading Qwen3.5 9B DeepPlanner. Runtime sampling reached **3,388,592,128 bytes (3.16 GiB) free host RAM**, below the live harness's 3.5 GiB reserve, while free VRAM remained **8,346 MiB**. The guard stopped the run and the ensuing `MODEL_UNAVAILABLE` state came from shutting down during model initialization, not a completed model-quality result or an OOM.

The isolated API/Gateway and Ollama were stopped; ports 3101, 3102, and 11435 are closed, and shared Ollama has zero resident models. The failure artifact's SHA-256 sidecar matches (`3b7150ded6da1f4d99ff779014923ab4342dec63d8c18220e520ec442ce6c272`). The Router artifact sidecar also matches (`967592516e5797a1608f55058d0b31c829f9204024c48ca742c5b97bce54f29a`).

The live-run wrapper now requires **10 GiB free RAM** before starting the full 9B-at-8K sequence; PowerShell parsing passes, and a guarded invocation at 9.32 GiB refused before starting services. This is a test-harness preflight change only. Its monitoring guard now also requests idempotent cancellation through the isolated System API before shutdown and records only the cancel HTTP status in future failure evidence. The cancellation helper now passes 2/2 synthetic local HTTP fixtures; a real resource-guard event through the isolated System API remains unverified until another live P08 run. The full conditional-read and Memory live route remains incomplete until a run can start above that floor. See the [failure samples](ai-core-live-failure-20261012T183422622Z.json), [Router qualification](../D05/hybrid-intent-qualification-20261012T183332295Z.json), and [live-run guard source](../../../scripts/rev4-p08-live-isolated.ps1).


## Resource-guard cancellation harness follow-up — 2026-10-13 01:48 ICT

The live P08 runner is now import-safe and its cancellation helper is covered by 2/2 synthetic local HTTP tests, including sanitized failure evidence. The tests are included in the root test list. Syntax, lint, and formatting checks pass. This closes only the helper-level test gap; it does not replace a live resource-guard event through System API. See [harness evidence](resource-guard-cancel-harness-20261013T0148-ict.md).


## Workspace validation follow-up — 2026-10-13 01:51 ICT

After the harness change, the root suite passes **407/407**. Workspace format, lint, and typecheck checks pass; the Client production build and Android debug APK packaging/signature checks also pass. This does not close the live 9B conditional/Memory route: available RAM was **8.85 GiB**, below the 10 GiB preflight. See [workspace validation](workspace-validation-20261013T0151-ict.md).


## Root suite recheck — 2026-10-13 01:54 ICT

The live harness now injects resource sample/cancel dependencies for a synthetic test of the actual reserve-error branch. The root npm test suite passes **408/408** after this edit; no model, live System API, or Owner data was used. See [root suite evidence](root-suite-recheck-20261013T0154-ict.md).

## AI Core/System recheck — 2026-10-13 02:22 ICT

The fresh root `npm run ci` passes **408/408** with format, lint, typecheck, production Client/API builds, and health smoke. Focused C0/System checks pass **35/35**; the focused AI Core/Router/Planner/vector Memory/Document RAG group passes **124/124** synthetic tests. The default TTS test runner was narrowed to exclude repository voice-dataset STT tests; its safe subset passes **41/41**. Full evidence and the test-harness correction are recorded in [the current System/Core readiness report](../REV4/system/ai-core-system-readiness-20261013T0222-ict.md).

This confirms code and local-service health, not C0/P08/G08–G12 acceptance. RAM currently sits at **4.47 GiB**, below the 10 GiB live-model guard. D05 remains qualification-only; M01's current EmbeddingGemma 2 candidate scores **17/19 Recall@5**, **15/17 positive top-1**, five wrong-memory queries, and only one of four empty negatives. No production model was selected or live inference run during this recheck.

## Isolated full live route and resource-guard closeout — 2026-10-13 03:35 ICT

The full isolated P08 suite passes at **8192 context** with synthetic Memory probing enabled. It covers the selected composite Gateway profile, read-only task/event receipts, conditional receipt-based replanning, safety routes, and automatic vector Memory capture/search with the retrieved instruction marked untrusted. The hybrid Router passed **80/80** synthetic scenarios. Resource trace: 94 samples, maximum **one** resident model, minimum free host RAM **10.38 GiB**, minimum free VRAM **7,435 MiB**. No model-quality or production-selection claim is made from this synthetic profile.

To avoid false DeepPlanner refusals after a Persona load, the Gateway resource guard now unloads only the one model it previously used, only when OLLAMA_MAX_LOADED_MODELS=1; it uses Ollama's supported empty /api/generate request with keep_alive: 0, verifies /api/ps is empty, and then re-samples reserves. Unknown models, multiple residents, failed unloads, inventory drift, and low reserve all fail closed. Root CI passed **420/420**, and the focused guard/supervisor tests passed **26/26**. Isolated ports closed and shared Ollama had zero loaded models after the run. Artifact: [live P08 memory route](ai-core-live-memory-route-20261012T203244283Z.json); current System/Core checkpoint: [mobile and Core recheck](../REV4/system/system-mobile-auth-p08-recheck-20261013T0335-icA.md).

P08 runtime evidence is now complete for this isolated synthetic scope. Formal system/production acceptance remains open for D05/M01 production qualification, owner-reviewed Memory policy/deletion, mobile relay, current-source R2 recovery/key custody, Audio playback/lip-sync, and the remaining C0/G08-G12 gates.

## Latest full integrated model/System route — 2026-10-13 06:00 ICT

The latest isolated run returned `PASS` at **8192 context** using the configured Persona, hybrid Router, Fast/Deep Planners, read-only System receipts, receipt-based replanning, and synthetic vector Memory capture/search/injection checks. Conditional replanning succeeded; the no-match case skipped later event reads; retrieved Memory was marked untrusted. The run sampled at most one resident model and at least **7,416 MiB** free VRAM.

The same trace sampled minimum free host RAM of **5.26 GiB**, below the **10 GiB** startup reserve. Therefore it demonstrates that this synthetic full route executed, but it does **not** satisfy the resource-reserve gate or production acceptance. A fresh full-chain inference is deferred until the host has sufficient reserve. Artifact: [latest full P08 route](ai-core-live-memory-route-20261012T230054782Z.json), SHA-256 `593a859b2ce1dcc705807a06443b5bec7bb64170a9bc4960de2db6fefb6bdae4`.

## Fresh full isolated P08 rerun — 2026-10-13 06:32–06:35 ICT

After stopping the unauthenticated test emulator to recover RAM, the live wrapper passed its **10 GiB** start preflight at **10.45 GiB** and ran at the selected **8192 context** with the hybrid Router, Typhoon2 8B Persona, Qwen3.5 4B Fast Planner, Qwen3.5 9B DeepPlanner, and synthetic vector-Memory probe. It started the real local System API and Node Gateway on isolated loopback ports, created a synthetic device session, seeded synthetic task/event data in an isolated SQLite database through System HTTP routes, and submitted conversation requests through the same API to exercise the live model-to-System path. The full run returned `PASS`: read-only agenda and composite task/event receipts succeeded; task-receipt-conditioned event replanning returned the expected event time; the no-match branch suppressed the follow-up read and injection; emotional, cross-owner, and reminder cases produced no tool receipts; Memory capture happened after `response.completed`, search returned the synthetic marker, and the retrieved instruction remained untrusted. This is a real local service/model integration using synthetic Owner fixtures; the separate D05 Router smoke uses `FakeSystemPort`.

The 94-sample trace observed at most **one** resident model, minimum free VRAM **7,423 MiB**, and minimum free RAM **5.34 GiB** during the run. The low sample is below the start reserve, but the runner completed all cases and unloaded its models/services. This proves the synthetic functional route under the measured resource envelope; it is not Owner-data, device, or production acceptance. The same wrapper also produced a fresh hybrid Router result of **80/80**; see the [D05 report](../D05/report.md).

Artifact: [full P08 route](ai-core-live-memory-route-20261012T233557314Z.json), SHA-256 `3ce47fbe6fb3d6a5abe1d5ce6f57c6a26b620a9d4a70323c54dc27c738b3b2f6`; sidecar verified. The temporary synthetic database is retained under `.cache/test-dbs`; cleanup was blocked by local policy, and no alternate deletion path was attempted.

## Fresh isolated P08 run with Memory probe — 2026-10-13 11:31–11:35 ICT

The intended isolation wrapper completed the full current-source route at **8192 context**. Fresh hybrid Router qualification was **80/80**; P08 exercised the selected Typhoon2 8B Persona, Qwen3.5 4B Fast Planner, Qwen3.5 9B DeepPlanner, real local System API/Node Gateway over isolated loopback ports, signed read-only agenda receipts, task-receipt-conditioned event replanning, no-match suppression, safety/no-tool cases **10/10**, and synthetic automatic Memory STORE→vector retrieval/injection-safety. Runtime trace: **92** samples, maximum **one** resident model, minimum free host RAM **6.09 GiB**, minimum free VRAM **6,899 MiB**. It began above the 10 GiB/4 GiB start reserve; the lower observed RAM is the measured runtime result, not an OOM. Isolated API/Gateway/Ollama processes and ports were closed afterward.

The first direct `npm run test:rev4:p08:live` invocation safely refused before inference because it omitted the isolated Ollama wrapper; its failure artifact has zero runtime samples. The wrapper invocation immediately afterward is the successful qualification above.

Artifacts: [P08 result](ai-core-live-memory-route-20261013T043503791Z.json), SHA-256 `b0d2c6a5a1284ff10fecd860a4c623930a281821596ef8f6e4db53de1cb1b518`; [fresh Router](../D05/hybrid-intent-qualification-20261013T043135801Z.json), SHA-256 `8846384e6de7ee81211cd6125a41522cce0805ee288adfe994a6254b3ad5aefb`; [safe direct-invocation refusal](ai-core-live-failure-20261013T043050075Z.json), SHA-256 `1bba7b7ce7ee7a15eb72d2ba7edab87eda9b751310362d01c6e5421364178c37`. All sidecars were verified.

This is current-source, real local model/API/Gateway integration using synthetic disposable fixtures. It does not accept Production Memory, select a Production model, or close the formal C0/P08/G08–G12 gates. The separate mobile/Owner-data, recovery/key-custody, PWA-offline and Audio acceptance gaps remain.
Post-run synthetic fixture cleanup: after confirming the isolated ports were closed and the P08 result hash matched, the exact P08-owned `.cache/test-dbs` SQLite fixture and its WAL/SHM siblings were removed (**4,685,496 bytes** total). The separate repository-level `npm run health:smoke` and current System/ACL checks passed afterward. The model JSON retains the path used during the run as provenance; the disposable file is no longer present. See [post-run System/cleanup evidence](../REV4/system/system-post-p08-cleanup-recheck-20261013T1142-ict.md).