# ADR-0006: Home-pull AI jobs through Supabase Queues

- Status: Accepted by the user on 2026-10-08
- Supersedes: the cloud-to-home tunnel decision in ADR-0005; local gateway/Ollama security decisions remain in force
- Scope: P07/G07 routing and future P08 request/status integration

## Context

P07 already has a loopback-only Home AI Gateway in front of Ollama. At the time this ADR was accepted, the original route required a cloud orchestrator to initiate an inbound connection to the home gateway through a tunnel; no hosted project or cloud credentials had been configured. The user wants the host to initiate its own internet connection.

Supabase Queues is a durable, pull-based Postgres queue. A consumer can poll it over outbound HTTPS, so the home host does not need a public listener or a tunnel. The home gateway can stay bound to 127.0.0.1.

## Decision

1. Use a project-local Node-RED 5 runtime on the home host to execute the queue-consumer flow. n8n remains installed as an optional fallback, but is not the active runtime or a production dependency.
2. The authenticated cloud API validates the user and enqueues a bounded AI job in Supabase Queues, then returns a run identifier. It does not hold an HTTP request open during inference.
3. The Node-RED flow on the home host polls Supabase over outbound HTTPS with a worker-only identity. It calls only the loopback Home AI Gateway, then posts a bounded result/status receipt to the NestJS finalize endpoint. The request queue is acknowledged only after the durable finalization response. The earlier `infra/home-ai-worker` remains reference code and local unit-test evidence, not the selected runtime.
4. Keep Ollama on 127.0.0.1:11434 and the Home AI Gateway on 127.0.0.1:3002. Do not open inbound firewall ports, publish either service, or configure a tunnel for this route.
5. The worker must not receive a Supabase service-role/secret key. Queue access is limited to the worker identity and queue operations. User ownership is established by the cloud API from a verified JWT; never trust user_id supplied by an LLM or worker payload.
6. Queue messages use bounded schemas and run IDs. Protect enqueue/claim/complete with idempotency, visibility timeout, bounded retry, failure handling, expiry/retention, and logs that omit raw prompts, model output, authorization headers, and credentials.
7. P08 remains on hold. Its conversation schema, chat UI, and user-facing run/status endpoints do not start under this ADR; this decision only changes the route and its prerequisite contract.

## Consequences

- Cloud-to-home communication becomes asynchronous. The client will later observe a run ID/status and retrieve the committed response instead of waiting for a tunnel-backed inference request.
- If the home host is offline, jobs remain queued until it reconnects; the product must report queued/degraded status and enforce a finite job expiry.
- G07 now requires a real hosted Supabase queue and a live enqueue → host poll → loopback inference → result/status round trip. Local-only tests cannot pass the cloud gate.
- At the initial gate review, Node-RED 5.0.7 was installed under `infra/node-red`; its authenticated editor binds to `127.0.0.1:1880`, and `flows/p07-supabase-queue-worker.json` is the selected local consumer. G07 was then recorded as **CLOSED BY USER — NOT PASSED** before hosted evidence existed.
- The user authorized and provisioned the hosted target and worker identity/local credentials (see `docs/evidence/P07/hosted-setup.md`). The completed G07 hosted roundtrip and lifecycle fault evidence is in `docs/evidence/P07/hosted-roundtrip.md`.
- The cloud API deployment provider remains a separate decision. Vercel can serve the static app and bounded enqueue/status handlers; no long-running n8n process is required there.
- The installed local n8n runtime is optional and can be retained for experimentation; its process is stopped and its local state is preserved. It is not evidence for G07.

## G07 result-path clarification (2026-10-08)

For G07, use one result path: the worker posts to NestJS `POST /internal/ai-runs/finalize`, which persists the receipt before returning. There is no `assistant_ai_results` publisher or consumer; the legacy queue remains inactive. The hosted request → worker → Gateway → NestJS receipt path and the expiry, retry, redelivery, and retention fault checks passed; see `docs/evidence/P07/hosted-roundtrip.md`.

This clarifies the P07/G07 implementation path. ADR-0007 remains proposed for P08 decisions, and the user's P08 hold remains in force. The local G07 API listener does not establish public HTTPS hosting or Android reachability.

## Network-direction amendment for Rev4 (2026-10-10)

The user amended D03/D04 on 2026-10-10 to permit private-overlay ingress to the NestJS System API on the Home PC; see [ADR-0009](0009-private-overlay-ingress.md). This supersedes only ADR-0006's no-inbound rule as the **Rev4 target network direction**. The accepted G07 queue implementation and its evidence above remain historical evidence for the hosted synthetic tool-free queue path. No overlay provider/configuration or remote route is selected or verified, and the Node-RED queue worker must not be retired until a separate migration/rollback/retention decision is accepted. P08 remains on hold and R2 remains a mandatory pre-P08 gate.
