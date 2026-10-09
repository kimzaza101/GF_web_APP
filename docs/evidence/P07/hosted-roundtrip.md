# G07 hosted queue roundtrip and lifecycle evidence

- Date: 2026-10-08 (Asia/Bangkok)
- Hosted project: `gf-web-app` (`urkhlsfhbxuwsdtshpfb`), `ap-southeast-1`, Free plan
- Gate result: **PASSED for the synthetic, tool-free hosted queue slice**
- API under test: NestJS bound to `127.0.0.1:3003`
- Home services: Node-RED worker `127.0.0.1:1880`, Gateway `127.0.0.1:3002`, Ollama `127.0.0.1:11434`
- Full hosted setup and credential boundary: [hosted setup](hosted-setup.md)

## Implemented request contract

1. `POST /ai-runs/g07-smoke` is enabled only in the local G07 environment. NestJS verifies the caller's Supabase access token through Auth and takes `user_id` from that verified user. Worker identities are rejected. The request body is ignored; the server enqueues one fixed synthetic conversation with no task, note, or calendar content and `allowed_tools=[]`.
2. An `Idempotency-Key` UUID is scoped to the verified user. Replaying it with the same request returns the first run receipt. The user JWT is never included in the queue message.
3. NestJS signs a short-lived HMAC capability bound to issuer, audience, `run_id`, `request_id`, `user_id`, `allowed_tools`, issue/expiry times, and a unique `jti`. The capability is carried only in the request queue message. The signing secret and Supabase secret key are stored in the ignored, ACL-protected API environment; the host worker has neither.
4. The worker reads request messages with a 60-second initial visibility and renews the lease every 30 seconds to a maximum 180-second horizon, capped by the immutable run expiry. The Gateway request timeout is 300 seconds and the Node-RED function limit is 330 seconds. Test-only settings shortened visibility to 30 seconds; normal worker configuration was restored afterward.
5. The worker sends the bounded success/failure receipt to `POST /internal/ai-runs/finalize`. NestJS verifies the run capability and loopback source, calls the service-only finalization RPC, and returns only after a durable receipt exists. The worker acknowledges the request queue only after that response. There is no result-queue publisher or consumer.
6. TTL is 600 seconds. The capability has a 60-second grace period after the run deadline solely so the worker can finalize an expiry receipt; expired jobs cannot proceed to inference. A minute cron marks queued expired runs failed and removes their queue messages. It purges result bodies after 24 hours and receipts after seven days. Dead letters contain only run/user IDs, a bounded terminal code, attempt count, and timestamp.

## Hosted roundtrip

- Run `b65115bb-468e-4e07-b852-f2ae345edd00`, request `6ac44c6d-8eaf-4f4e-be39-ff3c680187ec`: **succeeded** through verified user → hosted PGMQ → worker Auth claim → loopback Gateway/Ollama → NestJS finalizer → owner-scoped status API. End-to-end time was 12,141 ms. The returned synthetic text was `G07 hosted roundtrip verified.`; response intent was `conversation`, with zero tool calls.
- Replaying the same user/idempotency key returned the same `run_id` and `duplicate=true`; no second queue message was enqueued.
- A regular user calling `ai_queue_worker_read_job` was denied by the worker-claim check. A worker Auth token attempting to enqueue a user run received HTTP 403.
- The worker and Gateway used loopback HTTP only. The G07 smoke used `qwen2.5-coder:1.5b` with `OLLAMA_NUM_GPU=0`, because the repository's verified runner path for the RTX 5060 Ti remains the CPU fallback. The 16 GB GPU path was not measured by this gate.

## Fault and retention checks

| Check | Synthetic run | Injected condition | Observed durable result |
|---|---|---|---|
| Lease extension RPC | `0d5d4fb5-2872-4f1b-93ce-623a9f032358` | Worker claimed with 30-second visibility and requested renewal to 180 seconds | Hosted `ai_queue_worker_renew_job` returned true; a signed terminal receipt persisted before worker ack. This isolates the lease/finalize/ack RPCs and does not replace the full inference roundtrip above |
| Expired request | `167974f1-be06-44e8-895e-0e0ef8b46f67` | Worker stopped; only this test row's deadline was advanced to the past | Cron set `failed/request_expired`, wrote a zero-attempt dead letter, deleted the queue message, and the API returned a Thai “expired; send again” message |
| Retry exhaustion | `25aa9646-7894-4ac3-8bc9-f41da62232ae` | Gateway stopped; worker visibility shortened to 30 seconds | Attempts 1, 2, and 3 were observed; the run became `failed/retry_exhausted`, dead-letter attempt count was 3, the user received a safe retry message, then the worker acked the queue |
| Finalize then lost ack | `5e959a96-223b-491f-8a43-075c5eb814b0` | A local one-shot fault hook skipped the first queue ack after NestJS had committed success | After redelivery, NestJS returned the existing receipt with `finalization_duplicate=true`; the worker then acked. The run remained `succeeded` with no tool calls |
| Result retention | `5e959a96-223b-491f-8a43-075c5eb814b0` | The synthetic success timestamp was advanced past 25 hours | Cron removed the result body while retaining the terminal receipt |
| Receipt retention | `5e959a96-223b-491f-8a43-075c5eb814b0` | The same synthetic receipt timestamp was advanced past eight days | Cron deleted the receipt |

The accelerated timestamp changes were limited to disposable synthetic runs; they verify the cleanup predicates and cascade behavior, not 24-hour or seven-day wall-clock waiting. Test users were deleted after each test, which cascaded their remaining profile/run/dead-letter rows. The one-shot fault hook is disabled in the restored worker environment.

## Database and code verification

- Linked SQL verified six applied migrations, `pgmq 1.5.1`, `pg_cron 1.6.4`, and one cleanup job.
- `supabase db advisors --linked --type all --level warn --fail-on error --workdir infra` returned no error-level findings. It warned that the claim-checked worker queue RPCs are callable by the broad `authenticated` role and that leaked-password protection is disabled. The functions check the protected `app_metadata.ai_queue_worker` claim before reading, renewing, or acking the queue; enable leaked-password protection as a separate hosted Auth hardening item.
- `npm --prefix apps/api run build` and `npm --prefix apps/api run lint` passed.
- `npm --prefix infra/home-ai-gateway test` passed **15/15** in 108.8 seconds, including live Ollama chat, tool calling, structured output, embeddings, persona, multi-turn response, and concurrency handling.
- The canonical Node-RED function and embedded flow both parsed successfully; the active ignored runtime flow matches the checked-in flow and its function timeout is 330 seconds.
- `git diff --check` passed. Local credentials and temporary smoke scripts are ignored by Git.

## Limits and next phase

- G07 verifies the hosted queue and database with a loopback NestJS API; it does not deploy that API to a reachable HTTPS host. Public API hosting, domain/TLS, and Android reachability remain for their planned deployment gate.
- This run used no tools and had no side effects. It does not implement the future `(run_id, step_index)` write ledger, Thai date parser, prompt-injection policy for retrieved Notes/Tasks, multi-item confirmation, calendar recurrence/all-day/reminder scope, or shared multi-tenant worker isolation.
- P08 remains **ON HOLD**. No conversation/message schema, Chat UI, read-only agenda tool, or write tool was implemented in this gate.
