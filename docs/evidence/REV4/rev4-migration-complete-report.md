# Rev4 Prototype Implementation & Synthetic Verification Report

- **Date:** 2026-10-10 (Asia/Bangkok)
- **Status:** **PROTOTYPE IMPLEMENTATION PRESENT; C0 NOT PASSED; R2/P08 NOT RELEASED**
- **Active Branch:** `codex/rev4-ai-core`
- **Architectural Reference:** [Rev4 AI Core Plan](../../plans/rev4-ai-core-agent-plan-th.md), [Rev4 System Plan](../../plans/rev4-system-agent-plan-th.md), [R4-IPC v0.1 Logical Contract](../../plans/rev4-ai-core-agent-plan-th.md#6-shared-r4-ipc-v01-contract-and-boundary)

---

## 1. Executive Summary

This repository contains Rev4 System and Node Gateway implementation slices plus recorded local/synthetic test results. The user selected Node Gateway as the single Core orchestrator (D21) and private-overlay ingress to NestJS System as the target network direction (D03/D04 amendment). Those decisions do not accept/freeze R4-IPC or establish production integration. The checks below are prototype evidence only: the full-loopback test uses a fake model provider, the separate cross-check uses a fake SystemPort, and real overlay access, provider/session policy, production signing-key provisioning/rotation, schema-complete client/Core authorization, model selection, R2 cutover, and P08 acceptance remain open. See [C0 draft status](system/c0-draft-status.md) and [mock cross-check evidence](system/mockcore-crosscheck-20261010.md).

1. **PC-First / Local-First implementation prototype:**
   - Native Node.js 24 SQLite (`node:sqlite`, `DatabaseSync`) persistence engine in `apps/api/src/local-data/` with WAL mode, foreign keys, busy timeout, and transactions.
   - Storage resides exclusively on drive `D:` (`.local-data/local_secretary.db`), strictly isolated from network dependencies and git-ignored.
   - Dedicated local repositories for `tasks`, `events`, `notes`, `profiles`, supporting cursor pagination, optimistic locking versioning (`expected_version`), and idempotent creation keys.
   - Local session authority (`apps/api/src/local-auth/local-session.service.ts`) with 6-digit one-time device pairing codes and revocable bearer session tokens.

2. **R4-IPC v0.1 draft boundary & streaming transport:**
   - AI Core moved inside `infra/home-ai-gateway/src/rev4/`, completely decoupled from external databases and client-facing endpoints.
   - The Rev4 client-facing `/runs` and `/audio/:id` controllers are currently not registered in `AppModule`; source remains for isolated work while P08/auth/session/audio gates are open.
   - The System service contains an authenticated loopback HTTP/NDJSON Gateway client, but the client-facing run route is not registered and the private-overlay route is not deployed or verified.
   - The only registered SystemPort operation is guarded `POST /internal/rev4/execute-tool` for read-only `agenda.today.read`; prototype audio, memory, and system-command routes were removed from the System API.
   - Runtime Zod schemas for CoreEvent, ToolProposal, RunGrant, ExecuteToolRequest, and ToolReceipt are cross-checked against Draft 2020-12 fixtures and representative valid/invalid payloads.
   - The NDJSON consumer checks typed event payloads, run/epoch/sequence, lifecycle, terminal state, disabled v0.1 capabilities, and size bounds. The SystemPort returns the typed agenda receipt, using profile timezone, no record IDs, nullable event ends, explicit truncation, and a 16 KiB bound.

3. **Prototype Thai persona and local model adapters (no production model selected):**
   - **Persona Engine:** The report records a live local Ollama stream smoke using `scb10x/llama3.1-typhoon2-8b-instruct:latest`. This is not a selected P08 production model; D05 remains blocked and the output-quality/runtime gates remain open.
   - **Tool Planner:** `qwen3.5:4b` evaluating requests against authorized schemas. Enforces the strict 1-call read budget for `get_today_agenda({})`.
   - **Embeddings:** `embeddinggemma:latest` appears in prototype configuration only; Memory is out of the current v0.1 acceptance draft and no production adoption is approved.
   - **Behavior Planner:** Pure TypeScript `@secretary/behavior-planner` (`RuleBasedBehaviorPolicy`) synchronously blended with persona streaming tokens, driving Live2D motions (`talk_soft`, mouthForm, eyeOpen) with zero external dependencies.
   - **TTS Pipeline:** Sentence-level synthesis and caching via `AudioCacheService` (`/audio/:id`), publishing chunk UUIDs over `SystemPort`.

---

## 2. Prototype Model & Runtime Configuration (no production target selected)

| Component       | Prototype model / runtime              | Location                           | Evidence limits                                                               |
| --------------- | -------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------- |
| **Persona**     | `scb10x/llama3.1-typhoon2-8b-instruct` | `127.0.0.1:11434` (Ollama, GPU)    | Plain-text Thai conversational persona streaming, sentence boundary chunking. |
| **Planner**     | `qwen3.5:4b`                           | `127.0.0.1:11434` (Ollama, GPU)    | Tool calling planner with strict `{}` argument enforcement.                   |
| **Embeddings**  | `embeddinggemma:latest`                | `127.0.0.1:11434` (Ollama)         | 768-dimensional local vector embeddings.                                      |
| **Behavior**    | `@secretary/behavior-planner` (v1.0.0) | Pure TypeScript ESM                | Deterministic Live2D facial/motion target planning (0.007ms latency).         |
| **System DB**   | `node:sqlite` (`DatabaseSync`)         | Node.js 24 (`.local-data/`)        | Local SQLite in WAL mode; tasks, events, notes, profiles, pairings.           |
| **TTS Service** | FastSpeech2 / EdgeTTS / Coqui          | Python 3.14 (`infra/tts-service/`) | 24kHz PCM WAV chunk generation with fallback.                                 |

---

## 3. Recorded Test Results (not a C0 acceptance result)

The counts below are the results recorded when these suites were run. They describe synthetic/local checks, not production acceptance. The v0.1 scope, full event-payload validation, signed grant verification, external route, model choice, and R2 data cutover remain open.

### A. Whole-Repo Typecheck (`npm run typecheck`)

- `@secretary/contracts`: build clean (tsc)
- `@secretary/behavior-planner`: build clean (tsc)
- `@secretary/client`: typecheck clean (ngc)
- `@secretary/api`: typecheck clean (tsc)
- **Result:** `0 errors, exit code 0`.

### B. Rev4 AI Core Contract Test Suite (`scripts/rev4-ai-c0.test.mjs`)

- `14/14 passed (18ms)`:
  - conversation-greeting fixture passes with 0 tool calls
  - agenda-read-01 fixture executes one authorized `get_today_agenda`
  - emotional message ('เหนื่อยกับงาน') guarded against tool calling
  - security cases: wrong-owner (`UNAUTHORIZED`), expired-grant (`RUN_EXPIRED`), unsupported-write (`TOOL_NOT_ALLOWED`), replayed-event-sequence deduplication, late-audio-after-cancel dropped, model-unavailable retryable error
  - client-supplied principal strictly rejected
  - text size limit >8192 bytes rejected with `CONTEXT_LIMIT`

### C. Rev4 System Local Database & Repositories (`scripts/rev4-system-local.test.mjs`)

- `9/9 passed (65ms)`:
  - LocalDatabase initializes SQLite with WAL mode, foreign keys, and schema
  - ProfilesRepository CRUD and patching
  - TasksRepository CRUD, idempotency keys, optimistic locking (`VERSION_CONFLICT`), and `getTodayTasks`
  - EventsRepository CRUD, interval overlap search, and versioning
  - NotesRepository CRUD and text search
  - AgendaExecutor produces bounded typed result (<= 100 rows, no description leaks)
  - LocalSessionService handles 6-digit pairing codes, token redemption, and session revocation
  - AudioCacheService stores and retrieves chunks with TTL and memory bound
  - Rev4SystemPortController handles execute-tool and audio publishing loopbacks

### D. Gateway Unit & Rev4 Streaming Suite (`infra/home-ai-gateway/test/*.test.mjs`)

- `16/16 passed (730ms)`:
  - Auth: timing-safe Bearer token comparison
  - Config: defaults, whitelists, and model configuration
  - Concurrency: 429 BUSY guarding
  - Model layer endpoints: dedicated `/v1/deep-planner/plan`, `/v1/persona/speak`, `/v1/assistant/chat`
  - Intent router & dynamic tool schemas
  - Persona engine schema repair, emotion normalization, and tool sanitization
  - Rev4 Gateway endpoints: `POST /internal/rev4/runs` NDJSON streaming and `POST /internal/rev4/runs/:id/cancel`

### E. Rev4 Synthetic Full-Loopback Test and Separate Live-Model Smoke (`scripts/rev4-live-e2e.test.mjs`)

- `2/2 passed (526ms)`:
  - The full-loopback turn uses a fake model provider, synthetic task/event rows, and a local test HTTP handler that calls the controller directly. It is not a production NestJS controller/auth or overlay test.
  - A separate test calls the live Ollama persona provider when Ollama is reachable; this smoke does not integrate live model output with the System/executor and does not select a production model. The report's `2/2` includes any conditional skip behavior.

### F. TTS Service Suite (`pytest`)

- `31/31 passed (10.60s)`:
  - API, chunker, engine fallback, queue, STT tests green.

### G. Legacy Contract & Application Suites (`scripts/*.test.mjs`)

- `81/81 passed (1108ms)`:
  - Protected API auth, behavior planner (37 cases), tasks contracts, calendar/notes contracts all 100% green.

### H. AI CORE Full Component & TTS Live Integration Test (`scripts/test-ai-core-all-components-live.mjs`)

- **Status:** **PASSED (Exit code 0, 31.6s turn)**
- **All Core components + TTS Service verified concurrently in one live turn:**
  1. **Intent Router (Semantic Vector Classifier)**: Upgraded from regex to 768-dimensional `embeddinggemma:latest` cosine similarity + hybrid fast guardrails. Successfully classified `"วันนี้มีงานอะไรบ้าง ช่วยดูให้หน่อย"` -> `command` (`agenda.today.read`) with 0.793 confidence via `embedding_cosine`. Tested social query (`"สวัสดีตอนเช้า เป็นยังไงบ้าง"`) -> `conversation` (0.693 confidence) and emotional query (`"วันนี้เหนื่อยกับงานจังเลย"`) -> guarded `conversation` (0.98 confidence via `emotional_guard`).
  2. **Memory / RAG**: Extracted 768-dimensional vector embedding with `embeddinggemma:latest`, retrieved user preferences via `SystemPort.searchContext`, and staged memory candidates.
  3. **Tool Planner**: Evaluated request against authorized schema with `qwen3.5:4b` and executed `agenda.today.read` on local SQLite database (`AgendaExecutor`).
  4. **Context Composer**: Composed structured context combining SQLite agenda tasks/events, memory preferences, and system prompt under token budget.
  5. **Persona Engine**: `scb10x/llama3.1-typhoon2-8b-instruct` streamed live plain-text Thai response token-by-token without markdown fences or thinking tags.
  6. **Behavior Planner**: Concurrently processed sentence chunks with `@secretary/behavior-planner`, generating 6 synchronized Live2D motion frames (`talk_soft`, facial parameters).
  7. **TTS Speech Pipeline**: Concurrently synthesized Thai sentences via FastAPI TTS Service (`LiveSpeechProvider` calling `http://127.0.0.1:8090/v1/tts`), published WAV audio chunks to `AudioCacheService`, and emitted 6 `audio.chunk` events (first chunk 19,244 bytes WAV, duration 400ms).

---

## 4. Architectural Rules & Release Hold Status

### Current System work (2026-10-10)

- `npm run test:rev4:c0:system` passed 20/20 schema-equivalence, stream lifecycle, fake Gateway, local System, and Nest HTTP SystemPort checks. Ed25519 v1 grant signing/verification and expiry-boundary checks use ephemeral test keys. API build and targeted lint/format checks passed.
- The System stream path is still a prototype: there is no registered client run route, production key provisioning/rotation, receipt retention policy, app-session/device authorization on the route, live overlay ingress, or full DB-backed run/conversation integration. Exact same-`jti` retries return a persisted receipt; changed claims/proposals are rejected.
- The SystemPort is checked both directly against the local agenda DB and through the actual `AppModule` route for bearer-guard behavior. The HTTP test reaches controller validation with a malformed body; it does not prove successful guarded execution or external reachability. Local test DBs are fresh files under ignored `.cache/test-dbs/`.
- R4-IPC C0 remains **IN PROGRESS / NOT PASSED**. R2 remains a pre-P08 gate, D05 remains blocked with no selected model, P08 remains on hold, and G08 is not passed.

1. **P08 Hold Maintained:**
   - In strict compliance with the project plan, write-tool capabilities remain withheld behind the user confirmation release gate. The first operational business tool is strictly read-only: `agenda.today.read` (`get_today_agenda`).
2. **Local Data Isolation:**
   - No SQLite databases, WAL files, or audio buffers are stored in git (`.local-data/` added to `.gitignore`).
3. **No Breaking Changes:**
   - Legacy API controllers (`/tasks`, `/events`, `/notes`, `/ai-runs`) remain intact and backwards-compatible with existing test suites.
