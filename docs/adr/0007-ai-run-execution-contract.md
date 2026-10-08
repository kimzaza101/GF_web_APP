# ADR-0007: AI run identity, delivery, and tool safety contract

- Status: Proposed for user review; not accepted
- Date: 2026-10-08 (Asia/Bangkok)
- Scope: G07 hosted roundtrip prerequisites, P08 run contracts, and the first P09 read-only tool slice
- Depends on: ADR-0006

## Context

The NestJS API verifies the user's JWT, while the queue worker authenticates as a dedicated worker account. The worker cannot use its own JWT as the user's identity. The current queue flow uses a 180-second visibility timeout and a 90-second Gateway request timeout, does not renew visibility while processing, and publishes to `q_assistant_ai_results`. The Blueprint also mentions a NestJS finalize API, but no result-queue consumer or finalize endpoint exists yet.

The user has now requested that G07 be completed with a hosted roundtrip, superseding the earlier instruction to close it before hosted evidence. Current repository evidence shows no hosted Supabase URL or worker credentials configured in the Node-RED worker environment, so G07 remains **NOT PASSED**. This proposal does not claim a pass and does not start P08 implementation.

## Proposed decisions

### 1. Run-bound capability, not a user JWT

1. NestJS verifies the user's JWT at enqueue, derives `user_id` from that verified identity, creates the run, and snapshots the profile timezone and reference time.
2. The worker continues to use its worker-only Supabase identity for queue operations. It never receives the user's access or refresh token.
3. At enqueue, NestJS signs a short-lived run capability using an API-only asymmetric signing key. Claims include `run_id`, `user_id`, exact `allowed_tools`, `aud`, `iat`, `exp`, and `jti`. The capability expires no later than the run deadline and is carried only in the worker-readable queue message.
4. Tool and finalize endpoints validate signature, issuer, audience, expiry, active run state, database run ownership, and the requested tool against the capability allow-list. `user_id` in an unsigned body, tool arguments, model output, or queue fields is never authoritative. Terminal runs reject further use of the capability.
5. Queue access is restricted to the worker role; queue retention is bounded. Do not write the capability or authorization headers to application, Node-RED, or Gateway logs.
6. The current worker identity can read all jobs in its queue. This proposal is for a private, single-owner deployment; partition work and authorization by tenant before enabling unrelated users on one shared worker queue.

### 2. Idempotent tool effects and renewable queue lease

1. Every tool step receives a stable `step_index`. The idempotency key is `(run_id, step_index)` and has a unique constraint in the server-side execution ledger.
2. The ledger stores the canonical tool name, canonical input hash, terminal state, and server-issued receipt. A retry with the same key and input returns the existing receipt. Reuse of the key with different input fails with conflict.
3. The application mutation and successful ledger receipt commit atomically. A run retry resumes the same step indexes; it does not reset them or invent a new key after a worker restart.
4. While a run is active, the worker renews the queue visibility lease every 30 seconds to a 180-second horizon. It never extends beyond `expires_at`. The worker acknowledges the request only after NestJS confirms that a terminal result was durably finalized.
5. `MAX_ATTEMPTS=3`. On exhaustion, persist a metadata-only dead-letter receipt (`run_id`, request ID, attempt count, terminal code, timestamps), set the run to failed, and return a user-visible message. Do not retain prompt or tool payload in the dead-letter record.
6. A duplicate delivery or duplicate finalize callback must not repeat a committed side effect or assistant message.

### 3. Finite run lifetime and user-visible expiry

1. Initial proposed request TTL is 10 minutes from server enqueue, within the 5–10 minute range under review. The run deadline never moves forward on redelivery or lease renewal.
2. The capability expires at the run deadline. The worker checks the deadline before each model stage and tool call; it does not execute an expired queued instruction.
3. Expired runs and exhausted retries become terminal `failed` runs with a safe user-facing status such as “AI is offline; this request expired. Please ask again.” Queue cleanup follows the same bounded retention policy.
4. The first Home UI reports queued/offline status and the expiry time. The user must reissue a stale request; the system does not reinterpret it later in a changed time context.

### 4. One result path: NestJS finalize API

1. Supabase Queue carries work requests only. The worker posts success or terminal failure directly to the NestJS finalize API; there is no separate results-queue consumer.
2. To avoid making G07 depend on the P08 chat schema, P07 first adds a minimal durable receipt record and the same finalize route for synthetic, non-user test jobs. That P07 smoke path authenticates the worker identity and stores only a bounded test receipt.
3. In P08, NestJS upgrades that route to require the run capability, check persisted run owner/status, and persist the assistant result or safe failure state idempotently. The API response is the durable-finalize receipt; the client reads status/result through the owner-scoped run API and the agreed HTTP/realtime path.
4. Retire `q_assistant_ai_results` publication/read functions in a migration before the hosted G07 contract is called passed. A committed finalize followed by a lost HTTP response is retried with the same idempotency key.

### 5. Read-only vertical slice before writes

1. The first end-to-end assistant tool is one server-defined `get_today_agenda` read operation over today's tasks and events in the profile timezone. It has no write tools in its capability allow-list and is limited to one tool call per run.
2. Retrieved task/event text is serialized as untrusted data, clearly separated from system instructions. Prompt wording cannot add tools or widen the server-issued allow-list.
3. The read-only slice permits one tool call per run. When writes are introduced, the proposed hard cap is three tool calls per run, enforced server-side. Any run proposing multiple record mutations requires explicit user confirmation before the first mutation. Delete tools remain out of scope.

### 6. Deterministic Thai date interpretation

1. The model may extract a structured date/time expression and preserve the original Thai text; it must not produce the authoritative ISO timestamp.
2. A deterministic NestJS parser resolves the expression against the run's snapshotted `reference_now` and profile timezone, then emits ISO-8601. Ambiguous expressions require clarification instead of a guessed write.
3. Before write tools, add golden fixtures for “หนึ่งทุ่ม”, “ตีสอง”, “วันศุกร์หน้า”, relative days, and Buddhist Era years, including timezone and ambiguous-weekday cases.

## Adjacent readiness corrections

- `OLLAMA_NUM_GPU=0` is the verified CPU fallback after the recorded CUDA runner incompatibility; it is not RTX GPU evidence. Keep the fallback until a compatible GPU run is measured. Benchmark the planned models and F5-TTS against the 16 GB VRAM budget, serialize heavyweight model use, and set model `keep_alive` from measured cold/warm latency and memory rather than loading all models together.
- The Gateway currently exposes backward-compatible duplicate task aliases, while future tool plans include `update_event` and `update_note`; the initial slice must expose only canonical read tools. Do not expose `create_reminder` until its storage contract exists. Decide recurrence, all-day events, and reminders explicitly before freezing Calendar scope.
- The character controller currently maps six visuals. The model has twelve expressions and includes `Surprised` and `LookAway` motion groups; verify visual matches before adding the remaining logical emotions.
- `worried`, `shy`, `sad`, and `surprised` currently fall back to neutral in the CharacterController. Map them only after checking the actual visual result of an expression/motion pair.
- Static inspection found `ParamMouthOpenY` in `model/sparks.cdi3.json` and the `LipSync` group in `model/sparks.model3.json`. The current working tree now contains candidate wiring from `LipSyncService.mouthOpen` to that parameter plus debug controls; those source edits have no runtime/visual evidence yet. This corrects earlier “empty LipSync IDs” documentation without claiming lip sync is verified.
- Removed obsolete `N8N_*` entries from `apps/api/.env.example`; n8n remains optional. Local API binding at `127.0.0.1` is valid for development; the production API must have a reachable HTTPS address for Web/Android, with the hosting/binding decision completed before P12. Keep Ollama and the Gateway loopback-only.
- Benchmark `bge-m3` or multilingual-e5 against Thai fixtures before selecting an embedding model. Add `pg_trgm` only with a query/index plan for Notes search and representative data. These do not block the read-only agenda slice.
- Emit privacy-safe logs correlated by `run_id`, with latency by router/planner/tool/persona/finalize stage, queue depth, retry count, dedupe hits, and terminal reason. Enforce a finite retention policy for queue bodies and receipts; never log full prompts, Notes content, authorization headers, or capabilities.

## Gate and implementation order

1. Configure an approved hosted Supabase project and worker-only credentials, then run the real G07 enqueue → host-pull → Gateway → NestJS durable receipt → status roundtrip using synthetic non-user jobs. Verify expiry, redelivery, and retention. Current placeholders are not sufficient to run this gate.
2. Accept or amend this ADR before P08 schema/API/UI implementation.
3. Keep P08 on hold until both G07 is technically passed and the user explicitly lifts the hold.
4. Implement persisted conversation/run/status contracts, then the read-only agenda slice. Inject duplicate delivery, finalize timeout after commit, expired capability, worker outage/TTL, and exhausted retries at these gates; retain broader G11 resilience tests for later.
5. Enable write tools only after read-only G09 evidence and the confirmation/idempotency ledger contract are in place.

## Consequences if accepted

- User identity is established by NestJS and never inferred from the worker account or model output.
- A queue redelivery, callback retry, or lost response can be reconciled from the server ledger without repeating a committed mutation.
- Offline requests fail visibly after a finite deadline instead of running against a later context.
- The API becomes the sole durable result authority; the result queue is removed from the runtime contract.
- Hosted credentials and an explicit release of the existing P08 hold remain required before technical phase work starts.
