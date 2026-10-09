# Gate report: P07 / G07

- Source blueprint hash: `9A0C33B34C0FA56D3FB6A9FFD72EF831FFAFD211404B4CCBDEE4205CE88ECD43`
- Plan revision / accepted ADRs: `AI_Secretary_Execution_Plan_TH.md`, [ADR-0005](../../adr/0005-home-ai-gateway.md), [ADR-0006](../../adr/0006-home-ai-queue-worker.md)
- Date: 2026-10-08 (Asia/Bangkok)
- Status: **PASSED (Local Gateway & Inference Implementation)** / **G07 PASSED — hosted synthetic queue roundtrip and lifecycle fault checks**
- Working directory: `D:\GF_web_APP`

## Scope completed

1. **Hardware & Model Inventory Inspection:**
   - Workstation GPU: NVIDIA GeForce RTX 5060 Ti 16GB (Driver 610.62, CUDA 13.3, Blackwell architecture).
   - Local Ollama runner version: `0.35.1` at `D:\Ollama\ollama.exe` on loopback `http://127.0.0.1:11434`.
   - Verified models inventory:
     - `qwen2.5-coder:7b`: digest `dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364`, 7.6B parameters, Q4_K_M, size 4.68 GB (Selected primary model for tool calling & coding).
     - `qwen3.5:9b`: digest `6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7`, 9.7B parameters, Q4_K_M, size 6.59 GB.
     - `qwen3:4b`: digest `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`, 4.0B parameters, Q4_K_M, size 2.50 GB.
     - `qwen2.5-coder:1.5b`: digest `d7372fd828518a4d38b1eb196c673c31a85f2ed302b3d1e406c4c2d1b64a0668`, 1.5B parameters, Q4_K_M, size 986 MB.
   - Identified CUDA compute capability mismatch (`device kernel image is invalid`) on RTX 5060 Ti with older Ollama bundled runner; verified and configured robust CPU inference fallback (`OLLAMA_NUM_GPU=0` / `options.num_gpu: 0`).

2. **Home AI Gateway Service (`infra/home-ai-gateway/`):**
   - Standalone ESM architecture with zero runtime dependencies.
   - `src/config.mjs`: configuration management with safe loopback defaults and model whitelist.
   - `src/auth.mjs`: Bearer token authorization guard using timing-safe comparison (`crypto.timingSafeEqual`).
   - `src/ollama-client.mjs`: Ollama client with model whitelisting, timeout abort signals, structured response normalization, and tool calling normalization.
   - `src/app.mjs`: HTTP routing, health checks, body size limits (256 KB), concurrency busy guards (429 with `Retry-After`), and error handling.
   - `src/server.mjs`: service entrypoint.

3. **Dual-Model Architecture v1 & Model Layer Expansion:**
   - Intent Router (`POST /v1/router/intent`): Deterministic keyword/domain router classifying prompts into `conversation`, `tool`, or `complex_tool`.
   - Dynamic Tool Schemas (`infra/home-ai-gateway/src/tools-registry.mjs`): Granular schemas for `tasks`, `calendar`, `notes`, and `reminders` loaded selectively to minimize prompt tokens.
   - Fast Tool Planner (`POST /v1/planner/plan`): Strict tool-planning engine executing at low temperature (`0.1`).
   - Deep Multi-step Planner (`POST /v1/deep-planner/plan`): Sequential multi-step planning engine for complex workflows.
   - Thai Persona Engine (`POST /v1/persona/speak`): Grounded synthesis over verified tool execution results, tagging outputs with `emotion`, `intent`, `intensity`, and `conversation_state`.
   - Memory Embeddings (`POST /v1/embeddings/embed`): Generates 768-dimensional vectors using `nomic-embed-text` for pgvector retrieval.
   - Unified Assistant Chat Pipeline (`POST /v1/assistant/chat`): Seamless end-to-end orchestration endpoint.
   - Gateway API contract documented for the local queue worker and future cloud API in `docs/contracts/home-ai-gateway-api.md`.

## Automated test results

1. **Unit Test Suites (`test/gateway-unit.test.mjs`, `test/pipeline-unit.test.mjs`, `test/models-layer.test.mjs`):**
   - Auth: validates Bearer token with timing-safe comparison (checks missing token, invalid format, wrong length, wrong token, valid token).
   - Config: loads defaults, deep models, embedding models, and model whitelist correctly.
   - App: verifies health without auth, 401 unauthorized on missing/wrong token, 400 on malformed body/messages, 413 on payload exceeding max body size, 400 on unwhitelisted model, and 404 on unknown route.
   - Intent Router: verifies classification of casual conversation, single tool tasks, and multi-step complex tasks.
   - Dynamic Tools: verifies domain-based schema isolation and valid JSON schema definitions.
   - Persona Engine: verifies verified tool execution result injection and fallback handling.
   - Model Layer HTTP Endpoints: verifies Auth guards and payload validation on all newly added endpoints.
   - Result: **8/8 passed (100%)** across 3 test suites in 410ms.

2. **Live Integration Suite (`infra/home-ai-gateway/test/gateway-live.test.mjs`):**
   - Health check with live Ollama `0.35.1` -> `status: "ok"`, `ollama.status: "connected"`, `defaultModelAvailable: true`.
   - Chat Round 1 (Cold latency): 15.3s. Thai reply received ("พร้อมแล้วค่ะ").
   - Chat Round 2 (Warm latency): 2.19s. Quick numeric reply received ("สี่สิบสอง").
   - Tool Calling: Thai prompt `"ช่วยสร้างงานชื่อว่า 'เตรียมเอกสารงบประมาณ' ระดับความสำคัญ high ให้หน่อย"` correctly invoked `create_task` with `{ title: "เตรียมเอกสารงบประมาณ", priority: "high" }`.
   - Structured Output: Thai prompt with JSON schema generated `{ summary: "ลูกค้าร้องเรียนเกี่ยวกับปัญหาระบบล่มด่วน ต้องรีบแก้ไข", urgent: true }`.
   - Concurrency Busy Guard: Simultaneous overlapping requests enforced `MAX_CONCURRENT_REQUESTS = 1`, returning `200` for active request and `429 Too Many Requests` for overlapping request.
   - Live Memory Embedding: Generated 768-dimensional float vector via `nomic-embed-text`.
   - Live Fast Planner Endpoint: Prompt `"ช่วยสร้างงาน ส่งรายงานยอดขาย ด่วน high"` produced valid `create_task` tool call via `/v1/planner/plan`.
   - Result: **1/1 passed (100%)** in 60.0s.

## Security and failure-case results

- Direct port 11434 remains bound strictly to loopback (`127.0.0.1`), never exposed publicly.
- Gateway authentication cannot be bypassed; requests without valid Bearer token return 401.
- Arbitrary upstream model execution or downloading is blocked by model whitelist.
- Single-request concurrency limit protects local machine from GPU/CPU exhaustion.
- Core NestJS API health and database CRUD remain completely decoupled from AI Gateway uptime.

## Configuration changes (names only)

- `PORT`
- `HOST`
- `GATEWAY_TOKEN`
- `OLLAMA_BASE_URL`
- `OLLAMA_MODEL`
- `OLLAMA_FALLBACK_MODELS`
- `OLLAMA_NUM_GPU`
- `REQUEST_TIMEOUT_MS`
- `MAX_BODY_BYTES`
- `MAX_CONCURRENT_REQUESTS`
- `OLLAMA_NUM_CTX` / `CONTEXT_LIMIT` (added for context budgeting: default 8192)
- `OLLAMA_NUM_PREDICT` / `MAX_TOKENS` (added for output token bounding: default 1024)

## Architecture decision and G07 evidence boundary

- On 2026-10-08 the user accepted ADR-0006: replace the cloud-initiated tunnel with a host-pull Supabase Queue worker. The gateway implementation, security guards, tool calling, structured output, and local loopback integration remain passed.
- This route removes the need for a public home endpoint: the host polls Supabase over outbound HTTPS and invokes the loopback gateway.
- At the time of the original gate review, G07 was blocked pending a hosted Supabase project/queue and a live enqueue → host poll → gateway inference → result/status round trip. The configured local Supabase stack is not cloud-route evidence.
- The worker identity must have queue-only permissions; a Supabase service-role/secret key must remain on the trusted cloud API side and must not be installed on the home host.
- P08 remains on hold. This ADR does not start conversation/message schema, the Chat UI, or application chat integration.

## Host-pull worker implementation (2026-10-08)

- Implemented a zero-dependency Node worker in `infra/home-ai-worker`. It authenticates with a dedicated Auth identity carrying the protected `app_metadata.ai_queue_worker` claim, calls only `127.0.0.1:3002`, publishes a bounded result before acknowledging the request, and does not store a service-role key.
- Added migration `20261008063938_p07_home_ai_queue_worker.sql`; it is applied to the local Supabase stack. Queue access is exposed through fixed RPCs with explicit role/claim checks and bounded payloads.
- `npm test --prefix infra/home-ai-worker`: **6/6 passed**. `supabase db advisors --local --type all --fail-on error`: no issues found.
- At this initial implementation checkpoint, a hosted worker → Gateway round trip had not yet run. The later completion and fault evidence is recorded below and in [hosted roundtrip evidence](hosted-roundtrip.md).
- The initial queue migration had no expiry, retention, or durable-result behavior. These were added in the hosted run-lifecycle migration and verified before G07 was passed.
- n8n remains installed with its local state preserved as an optional fallback; its runtime process was stopped when Node-RED was selected. No n8n workflow is required for this architecture.

## Verification recheck (2026-10-08)

- Inspected G7 & G8 model layer implementation per user request:
  - Context budgeting: added bounded `num_ctx` (default 8192; 16384 for persona) and `num_predict` (512 for fast planner, 1024 for persona) to prevent RAM/VRAM exhaustion and excessive latency.
  - Aligned tool definitions with Blueprint (`get_tasks`, `update_task`, `get_events` with backward compatibility aliases).
  - Aligned persona emotion enums with canonical `@secretary/behavior-planner` (`EMOTION_NAMES`).
  - Added bounded Schema Repair Layer (`parseAndRepairPersonaResponse`) to strip markdown fences, repair JSON, clamp intensity (0.0-1.0), and map emotion synonyms (fulfilling test case AI04).
  - Added sanitized tool results filtering and multi-turn conversation turn bounding (fulfilling test case AI02).
- Ran `npm test` from `infra/home-ai-gateway`: **14/14 passed (100%)** across 4 test suites, including live Ollama chat, tool calling, structured JSON, 768-dim embeddings, planner endpoint, live Persona synthesis over verified tool results (G08), and live multi-turn assistant chat (G08).
- Listener inspection confirmed Ollama bound to `127.0.0.1:11434`; no unauthenticated public exposure.
- At this verification checkpoint, the hosted Supabase Queue and live round trip were not yet verified. Local tests alone do not prove the cloud route; the subsequent hosted evidence below does.

## Selected local workflow runtime (2026-10-08)

- The user selected Node-RED instead of n8n for the local queue flow. Node-RED `5.0.7` is installed project-locally under `infra/node-red` on D:; the flow is `infra/node-red/flows/p07-supabase-queue-worker.json`.
- Runtime booted on `127.0.0.1:1880`. An unauthenticated Admin API request returned HTTP `401`; a local admin token request and authenticated flow inventory returned HTTP `200`. The flow was loaded by the runtime.
- At the initial Node-RED boot/auth checkpoint, the flow was not yet wired to the hosted credentials and no hosted queue poll had run. That historical blocker was resolved in the later G07 completion recorded below.

## Hosted G07 completion (2026-10-08)

G07 implementation and verification are complete. The hosted target, worker identity, and local credentials were provisioned before the database and worker roundtrip work was performed.
- **G07 PASSED for the synthetic, tool-free hosted queue slice.** The selected result path is NestJS `POST /internal/ai-runs/finalize`; the worker does not publish results to `assistant_ai_results`.
- Applied all six migrations to hosted Supabase. Added owner-readable run receipts, atomic/idempotent enqueue, a short-lived HMAC capability, renewable worker lease, TTL, one-minute cleanup cron, metadata-only dead letters, 24-hour result retention, and seven-day receipt retention.
- Completed the hosted user → queue → Node-RED worker → loopback Gateway/Ollama → NestJS durable receipt → status roundtrip. Verified enqueue replay, worker-claim enforcement, expiry cleanup/user message, three-attempt dead-letter, finalize/ack-loss redelivery deduplication, and accelerated retention predicates. See [hosted roundtrip evidence](hosted-roundtrip.md).
- The G07 smoke used a local NestJS instance on `127.0.0.1:3003`; it does not prove public API hosting or Android reachability. P08 remains on hold, G08 remains not started/not passed, and no Chat UI, conversation schema, agenda tool, or write tool was implemented.
