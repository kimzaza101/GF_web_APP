# P08 / G08 recheck

- Checked: 2026-10-08 (Asia/Bangkok)
- P08 status: NOT STARTED — remains on hold per the user's instruction.
- G08 status: NOT PASSED — required application and workflow evidence is absent.
- Entry gate: G07 **PASSED** for the synthetic, tool-free hosted queue slice; see `../P07/hosted-roundtrip.md`. P08 remains on hold per the user's instruction.

## P07 and G07 evidence

- Ran `npm test` in `infra/home-ai-gateway`: **15/15 passed** with live Ollama `0.40.1` (verified in 40.6s–108.8s), including live Ollama chat, tool calling, structured output, busy guard, 768-dimensional embedding, Persona synthesis, sanitized tool results, and multi-turn gateway input. Root workspace `npm test` passes 81/81 tests.
- Those earlier local G07 checks exercised only the gateway/model layer. The later hosted worker → Gateway → NestJS receipt and lifecycle evidence is documented in `../P07/hosted-roundtrip.md`.
- The selected Node-RED worker now loads the hosted worker credentials and has completed the hosted queue route. The earlier `infra/home-ai-worker` remains reference/test code, not the selected runtime.
- Listener inspection found Ollama on `127.0.0.1:11434`. Node-RED `5.0.7` is now the selected local flow runtime at `127.0.0.1:1880`; its flow is loaded, unauthenticated Admin API access returned HTTP 401, and an authenticated flow inventory returned HTTP 200. The earlier n8n process on port 5678 was stopped after Node-RED was selected; package and local state were retained.
- At the initial Node-RED boot checkpoint, its environment still had placeholders and had not polled the hosted queue. That state is superseded by the hosted verification below.
- **G07 verdict: PASSED for the synthetic tool-free slice.** This does not pass G08 or release the P08 hold.

## P08 implementation inventory

The repository has P02–P04 core-data migrations, the P07 queue/run-receipt migrations, and minimal P07 smoke/status/finalize endpoints. No P08 conversation/message/persona/tool-step ledger or chat API has been added. The client Chat route remains the documented P01 placeholder. Node-RED is the selected local queue runtime; n8n remains an optional fallback.

The P07 path is correctly tool-free: enqueue issues `allowed_tools=[]`, and the worker rejects jobs with a non-empty allow-list or Gateway result containing tool calls. This is not a P07 defect. It is a P08 prerequisite: NestJS must construct the exact run allow-list and enforce canonical tool name, arguments, one-call limit, ownership, and no-mutation behavior at the server-side executor. The current Gateway still exposes broader task/calendar/note/Reminder schemas and a multi-step planner; its prompt or schema surface is not an authorization boundary. Proposed tool schema, server-derived query, response shape, failure behavior, and G08 evidence are in `../../contracts/p08-read-only-tool-contract.md`.

## Scope decision before restart (2026-10-08)

- P08 is intended to deliver persisted multi-turn chat, owner-scoped asynchronous run/status handling, and the first end-to-end read-only tool slice: `get_today_agenda` over today's tasks and events in the profile timezone, with one tool call per run and no mutation to business records. Persisting chat/messages/run status/tool execution metadata remains part of P08.
- Every tool request and result must be authorized or authored by NestJS; the LLM and Home Gateway never access the application database directly. The server-issued run capability allow-list contains only the approved read-only tool for this first slice.
- Defer write tools until G09A passes and the confirmation/idempotency contract is ready (P09B). Defer Reminders until their schema gate (currently P10B). Delete tools remain out of scope.
- The companion fixture `thai-golden-set.json` makes `READ-01` the P08 `get_today_agenda` case and includes active no-call refusals for task/event writes, Reminders, deletes, and reads outside today's agenda. Broader read cases and `search_notes` remain blocked with an unassigned later phase; they must not be treated as P09B scope. Bulk-write confirmation thresholds are explicitly marked unapproved.
- This records scope only: P08 remains **NOT STARTED / ON HOLD**, G08 is not passed, and ADR-0007 remains Proposed. This scope agreement does not release the hold.

| G08 criterion | Evidence found | Result |
|---|---|---|
| Persisted multi-turn chat | No conversation/message schema or chat API | Missing |
| Structured response validated by Nest | P07 synthetic finalizer stores a bounded Gateway receipt; no P08 chat/assistant response contract | Missing for P08 |
| First read-only tool path | No P08 NestJS-authorized `get_today_agenda` execution/finalize path | Missing |
| User/conversation isolation | Existing non-AI CRUD uses JWT/RLS; no conversation route to exercise | Missing for P08 |
| Queue retry/resume does not duplicate assistant messages | No P08 run/message idempotency ledger | Missing |
| Raw tokens absent from logs | Node-RED Debug node emits status/request ID only; no end-to-end log test exists | Partial configuration only |
| Fabricated `tool_results` discarded | Gateway unit test covers sanitized tool results (AI02); no Nest/Node-RED persisted-run path exists | Model-layer evidence only |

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

## Next gate work

P08 remains on hold despite G07 passing. After the user explicitly lifts the hold, accept or amend ADR-0007, freeze the P08 schema/auth/retention/run contracts, then implement conversation integration and the read-only `get_today_agenda` path. G08 evidence must cover isolation, validation, no business-record mutation, assistant-message retry idempotency, secret handling, and rejection of fabricated tool results. G09A hardens and accepts the read-only path; write-tool idempotency/confirmation and mutation fixtures belong to P09B/G09B after G09A. Reminders remain deferred until their P10B schema gate.

## Pre-start design review (2026-10-09)

The design reconciliation and hosted environment audit are recorded in [`preflight.md`](preflight.md). The P08 contract proposal now matches the verified G07 HMAC/finalize path and specifies the single-owner local-Web boundary, persisted chat/API surfaces, run context, retention, and the one-tool agenda query. The first D05 GPU matrix completed on the RTX 5060 Ti with Ollama 0.40.1 Vulkan, but no candidate passed the active structural fixtures and its temporary raw checkpoint disappeared; the follow-up run is recorded separately in [`docs/evidence/D05/report.md`](../D05/report.md). The original `benchmark-results.json` is historical and is not evidence for the follow-up run. The design packet remains a proposal pending user acceptance of ADR-0007/contracts, a qualified model profile, and explicit release of the P08 hold. P08 is still **NOT STARTED / ON HOLD** and G08 remains **NOT PASSED**. No P08 schema, API, queue, or UI implementation was started.
