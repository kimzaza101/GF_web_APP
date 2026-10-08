# P08 / G08 recheck

- Checked: 2026-10-08 (Asia/Bangkok)
- P08 status: NOT STARTED — remains on hold per the user's instruction.
- G08 status: NOT PASSED — required application and workflow evidence is absent.
- Entry gate: G07 is **CLOSED BY USER — NOT PASSED**; the required hosted Supabase Queue and live host-pull round trip remain absent (ADR-0006).

## P07 and G07 evidence

- Ran `npm test` in `infra/home-ai-gateway`: **15/15 passed** (about 103 seconds), including live Ollama chat, tool calling, structured output, busy guard, 768-dimensional embedding, Persona synthesis, sanitized tool results, and multi-turn gateway input.
- The G07 tests exercise the local gateway/model layer. They do not show a hosted Supabase queue reaching the home worker and gateway.
- The host-pull worker is implemented in `infra/home-ai-worker`; its unit suite passes **6/6**, and the P07 queue migration is applied locally with no Supabase advisor findings. No hosted worker credential or hosted Supabase route is configured.
- Listener inspection found Ollama on `127.0.0.1:11434`. Node-RED `5.0.7` is now the selected local flow runtime at `127.0.0.1:1880`; its flow is loaded, unauthenticated Admin API access returned HTTP 401, and an authenticated flow inventory returned HTTP 200. The earlier n8n process on port 5678 was stopped after Node-RED was selected; package and local state were retained.
- The Node-RED worker environment contains placeholders. No hosted Supabase endpoint or worker credentials are configured, so no cloud queue was polled and no cloud-to-home request was made. Local runtime/auth checks are not a queue roundtrip.
- **G07 verdict: CLOSED BY USER — NOT PASSED.** The hosted queue, end-to-end roundtrip, expiry/retention, and duplicate-result behavior remain unverified.

## P08 implementation inventory

The repository has P02–P04 core-data migrations and the P07 queue-worker migration. No P08 conversation/message/persona/run/ledger/audit migration, conversation API, AI run/status endpoint, or Nest finalization endpoint was found. The client Chat route is still the documented P01 placeholder. Node-RED is now the selected local queue runtime; n8n remains an optional fallback.

| G08 criterion | Evidence found | Result |
|---|---|---|
| Persisted multi-turn chat | No conversation/message schema or chat API | Missing |
| Structured response validated by Nest | Gateway model-layer validation exists; no Nest chat/finalize path | Missing end-to-end evidence |
| User/conversation isolation | Existing non-AI CRUD uses JWT/RLS; no conversation route to exercise | Missing for P08 |
| Queue retry/resume does not duplicate assistant messages | No P08 run/message idempotency ledger | Missing |
| Raw tokens absent from logs | Node-RED Debug node emits status/request ID only; no end-to-end log test exists | Partial configuration only |
| Fabricated `tool_results` discarded | Gateway unit test covers sanitized tool results (AI02); no Nest/Node-RED persisted-run path exists | Model-layer evidence only |

**G08 verdict: NOT PASSED.** Gateway-level tests for persona output, in-memory history, and sanitized tool results are useful partial evidence, but do not prove persisted chat or queue retry idempotency.

## Local workflow runtime selection

- Node-RED `5.0.7` is installed at `infra/node-red` on D:. `start-local.ps1` runs an authenticated editor bound to `127.0.0.1:1880`; the P07 queue flow uses only core nodes and calls the Gateway over loopback.
- Admin password and credential-encryption secret are generated locally and stored under ignored `infra/node-red/.local-user/admin.env`; worker placeholders are in ignored `infra/node-red/.local-user/worker.env`. No secret is included in this report.
- Node-RED boot/auth were checked locally. This proves neither hosted queue connectivity nor the G07 route.

### Previous n8n runtime (retained as optional fallback)

- Pinned local package: n8n `2.42.4` under `infra/n8n`; runtime state, generated encryption key, and database stay under ignored D: paths. Runtime temp files use `.cache/n8n-temp` on D:, and logs remain in the terminal.
- `infra/n8n/start-local.ps1` bound to `127.0.0.1:5678`, disabled telemetry/version notifications, and disabled execution payload saving. The n8n and task-runner processes were stopped after Node-RED was selected; package and local state are retained.
- At the earlier check, the open tab was authenticated and showed n8n's built-in Assistant welcome page. Its `Get started` / `Set up later in Settings` choices were optional n8n Assistant onboarding, not owner registration or the project's P08 workflow; neither was configured. Startup warned that the internal Python task runner had no virtual environment; the JavaScript runner and editor initialized successfully.
- No queue worker credential, application workflow, or public port forwarding was added.
- This prior runtime is no longer selected; its local installation/state are retained as an optional fallback and are not G07 evidence.

## Follow-up design review (2026-10-08)

- Drafted [ADR-0007](../../adr/0007-ai-run-execution-contract.md) as Proposed. It covers the run-bound capability, `(run_id, step_index)` idempotency, renewable queue lease, finite expiry/dead-letter, a single NestJS finalize path, and read-only-first tool rollout.
- The latest user direction is to complete G07 with a hosted roundtrip. The recorded historical verdict remains not passed; this is now the next requested gate work, pending an approved hosted target and worker-only credentials.
- Verified the Node-RED worker environment still contains placeholders; hosted G07 cannot run until an approved hosted Supabase target and worker-only credentials are configured.
- G07 must first add a minimal durable receipt path for synthetic non-user jobs so the hosted roundtrip does not depend on P08 conversation tables. P08 stays on hold and is not started.

## Next gate work

P08 remains on hold. After the user lifts that hold and G07 is technically passed, accept or amend ADR-0007, freeze the schema/auth/retention/run contracts, then implement the conversation/run schema and owner-scoped API, connect it to the Node-RED queue flow, and collect end-to-end G08 evidence for isolation, validation, retry idempotency, secret handling, and fabricated tool-result rejection.
