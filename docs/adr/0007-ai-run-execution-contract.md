# ADR-0007: AI run identity, delivery, and tool safety contract

- Status: Proposed for P08; G07 subset implemented on 2026-10-08, but this ADR is not accepted for P08
- Date: 2026-10-08 (Asia/Bangkok)
- Last reviewed: 2026-10-09 (Asia/Bangkok)
- Scope: G07 hosted roundtrip prerequisites, P08 run contracts and first read-only tool slice, then gated write-tool rollout
- Depends on: ADR-0006

## Context

NestJS verifies the user's JWT while the queue worker authenticates with a worker-only identity. The worker cannot use its own JWT as the user's identity. G07 has since verified a hosted, synthetic, tool-free request path: NestJS issues an API-signed HMAC capability, the worker calls the loopback Gateway, and the result is durably finalized through NestJS. The old result-queue path is removed. This evidence is limited to G07 and does not implement P08 chat or tools.

The user requested that G07 be completed with a hosted roundtrip. The hosted project and worker identity/local credentials are provisioned, the Node-RED flow now loads those credentials, and the synthetic tool-free roundtrip plus lifecycle fault checks passed. The P08 design in this proposal remains unaccepted and P08 remains on hold.

Scope direction recorded on 2026-10-08: after the hold is explicitly lifted, P08 includes persisted multi-turn chat/run/status and the first read-only end-to-end tool, `get_today_agenda`. P08 grants no write, Reminder, or delete tools. G09A remains the read-only acceptance/fault gate; write tools are deferred until after it and the write-safety contract is ready. Reminders remain deferred until their P10B schema gate. This user scope decision does not accept this ADR or release the P08 hold.

A separate supplied security/delivery draft was reviewed with this scope update. It proposes a `/claim` endpoint with a JWT run-token and also proposes different tool-call/write budgets and confirmation thresholds. Treat those as unaccepted alternatives, not a second ADR-0007: the verified G07 path issues an API-signed HMAC capability and finalizes through NestJS. Reconcile token/claim design before P08 implementation and reconcile budgets/confirmation rules before P09B writes. The phase-tagged Thai fixture is `docs/evidence/P08/thai-golden-set.json`; the concrete, still-unaccepted first-tool interface proposal is `docs/contracts/p08-read-only-tool-contract.md`.

## Proposed decisions

### 1. Run-bound capability, not a user JWT

1. NestJS verifies the user's JWT at enqueue, derives `user_id` from that verified identity, creates the run, and snapshots the profile timezone and reference time.
2. The worker continues to use its worker-only Supabase identity for queue operations. It never receives the user's access or refresh token.
3. At enqueue, NestJS signs a short-lived run capability with an API-only HMAC-SHA-256 secret, matching the verified G07 implementation. Claims include `run_id`, `request_id`, `user_id`, the exact `allowed_tools`, `iss`, `aud`, `iat`, `exp`, and `jti`. The P08 audience is `assistant-ai-run`; the existing P07 smoke token keeps its finalize-only audience during the smoke-path lifetime. The capability is a bearer credential carried only in the worker-readable queue message. No `/claim` endpoint or JWT run-token is part of this proposal.
4. Context, tool-execution, and finalize endpoints validate signature, issuer, audience, expiry, active run state, and database run ownership. Tool execution also validates the canonical requested tool against the capability allow-list. `user_id` in an unsigned body, tool arguments, model output, or queue fields is never authoritative. Terminal runs reject further use of the capability.
5. Queue access is restricted to the worker role; queue retention is bounded. Do not write the capability or authorization headers to application, Node-RED, or Gateway logs.
6. The current worker identity can read all jobs in its queue. This proposal is for a private, single-owner deployment; partition work and authorization by tenant before enabling unrelated users on one shared worker queue.

### 2. Idempotent tool effects and renewable queue lease

1. Every proposed tool call receives a stable zero-based `step_index`. The idempotency key is `(run_id, step_index)` and has a unique constraint in the server-side execution ledger. P08 permits only `step_index=0`; rejected and malformed proposals still consume that one-call budget.
2. The ledger stores the canonical tool name, canonical input hash, terminal state, and server-issued receipt. A retry with the same key and input returns the existing receipt and bounded result. Reuse of the key with different input fails with conflict.
3. For P08, the NestJS database operation reads today's agenda and stores the bounded read receipt in one transaction. Future business-record mutations and their successful ledger receipts must commit atomically. A run retry reuses the same step index and never invents a new key after a worker restart.
4. While a run is active, the worker renews the queue visibility lease every 30 seconds to a 180-second horizon. It never extends beyond `expires_at`. The worker acknowledges the request only after NestJS confirms that a terminal result was durably finalized.
5. `MAX_ATTEMPTS=3`. On exhaustion, persist a metadata-only dead-letter receipt (`run_id`, request ID, attempt count, terminal code, timestamps), set the run to failed, and return a user-visible message. Do not retain prompt or tool payload in the dead-letter record.
6. A duplicate delivery or duplicate finalize callback must not repeat a committed side effect or assistant message.

### 3. Finite run lifetime and user-visible expiry

1. Request TTL is 600 seconds from server enqueue. The deadline never moves forward on redelivery or lease renewal.
2. The capability may remain cryptographically valid for a 60-second failure-finalization grace after the deadline, matching G07. NestJS rejects context retrieval and tool execution at or after the run deadline; only a terminal failure may be finalized during grace. A success arriving after the deadline is stored as `request_expired`, never as success. The worker checks expiry before each model stage and tool call.
3. Expired runs and exhausted retries become terminal `failed` runs with a safe user-facing status such as “AI is offline; this request expired. Please ask again.” Queue cleanup follows the same bounded retention policy.
4. The first Home UI reports queued/offline status and the expiry time. The user must reissue a stale request; the system does not reinterpret it later in a changed time context.

### 4. One result path: NestJS finalize API

1. Supabase Queue carries work requests only. The worker posts success or terminal failure directly to the NestJS finalize API; there is no separate results-queue consumer.
2. To avoid making G07 depend on the P08 chat schema, P07 added a minimal durable receipt record and finalize route for a fixed synthetic test job. The worker forwards the API-signed run capability; the finalize route does not treat the worker's JWT as the user's identity.
3. In P08, extend or replace this minimal route with the conversation, tool-step, confirmation, and user-facing status contracts selected after this ADR is accepted or amended. The API response remains the durable-finalize receipt; the client reads status/result through an owner-scoped run API and the agreed HTTP/realtime path.
4. G07 retired `q_assistant_ai_results` publication/read functions in the queue migration. P08 continues with one durable result authority: the NestJS finalize API. A committed finalize followed by a lost HTTP response is retried with the same run and idempotency key.

### 5. Read-only vertical slice before writes

1. The first end-to-end assistant tool, included in the P08/G08 scope, is one server-defined `get_today_agenda` read operation over today's tasks and events in the profile timezone. It has no task/event write, Reminder, or delete tools in its capability allow-list and is limited to one tool call per run. “Read-only” here means no business-record mutation; P08 still persists chat, messages, run status, and execution metadata.
2. Retrieved task/event text is serialized as untrusted data, clearly separated from system instructions. Prompt wording cannot add tools or widen the server-issued allow-list.
3. The read-only slice permits one tool call per run. When writes are introduced, the proposed hard cap is three tool calls per run, enforced server-side. Any run proposing multiple record mutations requires explicit user confirmation before the first mutation. Delete tools remain out of scope.

### 6. Deterministic Thai date interpretation

1. The model may extract a structured date/time expression and preserve the original Thai text; it must not produce the authoritative ISO timestamp.
2. A deterministic NestJS parser resolves the expression against the run's snapshotted `reference_now` and profile timezone, then emits ISO-8601. Ambiguous expressions require clarification instead of a guessed write.
3. Before write tools, add golden fixtures for “หนึ่งทุ่ม”, “ตีสอง”, “วันศุกร์หน้า”, relative days, and Buddhist Era years, including timezone and ambiguous-weekday cases.

### 7. P08 pre-start contract defaults (proposed; requires user acceptance)

1. **Deployment and tenant boundary:** P08 is a private, single-owner, local-Web slice. A server-only `AI_SINGLE_OWNER_USER_ID` allow-list rejects enqueue from every other account. Use one API replica and one queue consumer. Do not enable unrelated users, Android clients, remote clients, or public hosting until queue reads and internal API authorization are partitioned by tenant and the API is reachable over HTTPS. G08 local-browser evidence does not imply those later gates passed.
2. **Persisted conversation:** NestJS owns conversation creation, user-message insertion, run creation, assistant-message insertion, and deletion. User JWT plus owner predicates protect every conversation/message/status read. Clients cannot insert assistant messages or tool receipts directly. Permit one active run per conversation; return a stable conflict/status response while it is active. Enqueue uses a user-scoped idempotency key; same key and payload returns the existing run, while changed payload conflicts.
3. **Time and context:** At enqueue, snapshot `reference_now` from the API clock and the profile's validated IANA timezone. `get_today_agenda` always uses the local date derived from this snapshot, including on retries. Give the model the current user message and at most the ten most recent persisted messages (five turns), within an 8,192-token total context window and a 1,024-token output cap (at most 7,168 input tokens including system prompt). Older history is omitted, not summarized by another model. Invalid timezone or oversized current input fails safely.
4. **Queue payload and API handoff:** The queue body contains identifiers, deadline, the exact allow-list, and the capability; it contains no user JWT, raw message, conversation history, or tool result. Node-RED fetches bounded run context and the one permitted tool schema from a loopback-only NestJS internal endpoint, submits model proposals to a loopback-only NestJS executor, and finalizes through NestJS. The worker and Gateway never query application tables. Gateway calls use the explicit planner/persona stages; do not use `/v1/assistant/chat`, which auto-routes across broader tool schemas.
5. **P08 tool:** The only capability is `get_today_agenda` with exactly `{}` arguments and at most one proposal per run. NestJS derives owner, day, and timezone from the active persisted run. Return only active tasks (`todo` or `doing`) due on that local date and events overlapping it; exclude completed tasks, descriptions, Notes, and event locations. Preserve stable ordering, cap at 100 rows per collection and 16 KiB serialized output, and mark per-collection truncation. Titles remain untrusted data. See `docs/contracts/p08-read-only-tool-contract.md` for query boundaries and response fields.
6. **Retention and deletion:** Keep conversation messages until the owner deletes that conversation or the account is deleted. Deletion is hard deletion of the conversation and messages and cancels/removes its queued run; because queue bodies carry no prompt, a stale delivery can only be rejected and acknowledged. Purge run result bodies after 24 hours and terminal run receipts after seven days, matching G07. Keep only content-free audit metadata (run/step IDs, tool name, hashes, status, timestamps, error code) for 30 days; never log prompts, retrieved titles, result bodies, capabilities, or authorization headers. Provider backup expiry remains governed by the selected Supabase retention policy and must be disclosed before public release.
7. **Model profile:** Keep the D05 model choice, `keep_alive`, and cold/warm resource limits unpinned until the Thai fixture benchmark is complete. Do not widen the P08 allow-list based on benchmark results. Use a measured model only if it fits an 8,192-token total context window (including a 1,024-token output cap) and the 16 GB VRAM budget with a single active inference.

These defaults make the implementation contract reviewable; they do not accept this ADR, release the hold, or pass G08. The user must accept or amend this ADR and explicitly release P08 before any P08 schema, API, queue, or UI implementation begins.

## Adjacent readiness corrections

- `OLLAMA_NUM_GPU=0` remains an explicit CPU fallback; it is not RTX GPU evidence. Ollama `0.40.1` with its official Vulkan runtime was verified on the RTX 5060 Ti. D05 benchmarked candidate models against 14 P08 Thai fixtures, measuring cold/warm latency and VRAM footprint (`docs/evidence/D05/report.md`); model profile freeze awaits P08 start and user acceptance. Benchmark F5-TTS separately; TTS is not a P08 entry requirement. Serialize heavyweight model use and set `keep_alive` from measured cold/warm memory rather than loading all models together.
- The Gateway currently exposes backward-compatible duplicate task aliases, while future tool plans include `update_event` and `update_note`; the P08 slice exposes only the canonical `get_today_agenda` read tool. Do not expose `create_reminder` until its P10B storage contract exists. Decide recurrence, all-day events, and reminders explicitly before freezing Calendar scope.
- The character controller currently maps six visuals. The model has twelve expressions and includes `Surprised` and `LookAway` motion groups; verify visual matches before adding the remaining logical emotions.
- `worried`, `shy`, `sad`, and `surprised` currently fall back to neutral in the CharacterController. Map them only after checking the actual visual result of an expression/motion pair.
- Static inspection found `ParamMouthOpenY` in `model/sparks.cdi3.json` and the `LipSync` group in `model/sparks.model3.json`. The current working tree now contains candidate wiring from `LipSyncService.mouthOpen` to that parameter plus debug controls; those source edits have no runtime/visual evidence yet. This corrects earlier “empty LipSync IDs” documentation without claiming lip sync is verified.
- Removed obsolete `N8N_*` entries from `apps/api/.env.example`; n8n remains optional. Local API binding at `127.0.0.1` is valid for development; the production API must have a reachable HTTPS address for Web/Android, with the hosting/binding decision completed before P12. Keep Ollama and the Gateway loopback-only.
- Benchmark `bge-m3` or multilingual-e5 against Thai fixtures before selecting an embedding model. Add `pg_trgm` only with a query/index plan for Notes search and representative data. These do not block the read-only agenda slice.
- Emit privacy-safe logs correlated by `run_id`, with latency by router/planner/tool/persona/finalize stage, queue depth, retry count, dedupe hits, and terminal reason. Enforce a finite retention policy for queue bodies and receipts; never log full prompts, Notes content, authorization headers, or capabilities.

## G07 subset implemented (2026-10-08; not an acceptance of this ADR for P08)

- NestJS verifies the user JWT and derives `user_id`; the user JWT is not sent to the queue. G07 issues an HMAC-SHA-256 capability bound to issuer, audience, `run_id`, `request_id`, `user_id`, `allowed_tools`, issue/expiry, and `jti`. The server-only signing secret is held in the ignored API environment. P08 retains HMAC-SHA-256 unless the user accepts a later amendment.
- The request queue is the only queue path. NestJS `POST /internal/ai-runs/finalize` is loopback-only for this test API, validates the capability, and persists the first terminal result. A duplicate finalize returns the existing receipt so the worker can safely acknowledge a redelivered request.
- G07 uses `allowed_tools=[]`, a fixed synthetic conversation, a 600-second request TTL, and a 60-second capability grace after expiry for failure finalization only. The worker checks request expiry before inference, renews a 60-second initial visibility to a 180-second horizon every 30 seconds, and acknowledges only after finalization returns.
- The hosted cleanup cron runs once per minute, fails expired runs with a safe user message, removes their queue messages, purges result bodies after 24 hours, and deletes terminal receipts after seven days. Retry exhaustion after three reads creates a metadata-only dead letter.
- Hosted success, idempotent enqueue replay, regular-user/worker authorization checks, expiry, three-attempt exhaustion, finalize/ack-loss redelivery, and accelerated 24-hour/seven-day retention checks passed. Detailed run IDs, test limits, and evidence: `docs/evidence/P07/hosted-roundtrip.md`.
- This is a synthetic P07 smoke path bound locally to `127.0.0.1:3003`; it does not deploy a public API and is not the P08 conversation/status design. The full hosted implementation evidence is in `docs/evidence/P07/hosted-setup.md`.

## Gate and implementation order

1. **G07 passed on 2026-10-08** for the hosted synthetic, tool-free request path. The result path, migration, credential wiring, hosted roundtrip, expiry, retry exhaustion, redelivery, and retention checks are documented in `docs/evidence/P07/hosted-roundtrip.md`.
2. Complete the P08 contract and D05 model benchmark, then accept or amend this ADR before P08 schema/API/UI implementation.
3. Keep P08 on hold until G07 is technically passed, the user explicitly lifts the hold, and the ADR plus schema/auth/retention/run contracts are accepted and frozen.
4. Implement persisted conversation/run/status contracts and the first read-only agenda slice in P08/G08. Use the unblocked P08 cases in `docs/evidence/P08/thai-golden-set.json`; G09A hardens and accepts that read-only path with duplicate delivery/finalize, expired capability, worker outage/TTL, and exhausted-retry checks; retain broader G11 resilience tests for later.
5. Enable write tools only after G09A passes and the confirmation/idempotency ledger contract is ready, beginning at P09B/G09B. Keep Reminders deferred until their P10B schema gate; delete tools remain out of scope.

## Consequences if accepted

- User identity is established by NestJS and never inferred from the worker account or model output.
- A queue redelivery, callback retry, or lost response can be reconciled from the server ledger without repeating a committed mutation.
- Offline requests fail visibly after a finite deadline instead of running against a later context.
- The API becomes the sole durable result authority; the result queue is removed from the runtime contract.
- Hosted credentials and an explicit release of the existing P08 hold remain required before technical phase work starts.
