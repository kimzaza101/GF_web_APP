# P08 Read-only Tool Contract (Proposal)

> **Calendar read extension (2026-10-22):** The current implementation additionally supports the bounded, run-bound `get_calendar_range` / `calendar.range.read` capability. Its typed arguments, device observation, coverage rules and deterministic reply are documented in [Calendar range read](calendar-range-read.md). Historical `{}`-only/today-only clauses below do not describe this additional capability. Prior acceptance gates remain unchanged.

- Status: **Design proposal for review; not accepted**
- Phase: P08 / G08, local implementation in progress under the user's explicit 2026-10-10 release; G08 acceptance and ADR-0007 acceptance/amendment remain open
- Scope source: D18 in `docs/decision-register.md`; detailed phase state in `docs/evidence/P08/report.md`

> **Network and release note (2026-10-10):** D03/D04 now target private-overlay ingress to the NestJS System API on the Home PC (ADR-0009). Hosted queue/relay references below are unaccepted P08 proposals or historical G07 details until reconciled. No route/provider is implemented by this note. The user separately released local/synthetic P08 implementation; G08 is not passed and R2 remains mandatory before production data use/cutover.

> **Architecture supersession (2026-10-10):** The original proposal below is a historical one-tool `get_today_agenda` design. The user selected the corrected architecture with bounded multi-step read planning and optional vector memory. Current source contract is the draft `R4-IPC v0.2` (`packages/contracts/src/rev4-system-port.ts` and `packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json`): NestJS grants only the exact read capabilities `agenda.today.read`, `tasks.today.read`, and `events.today.read`, plus separately gated Memory capabilities. A signed per-run budget and System execution ledger bound multi-step calls. This supersession records implementation scope; it does not accept this proposal/ADR, enable vector memory by default, or pass C0/G08/P08. See [`ai-core-followup-20261010.md`](../evidence/P08/ai-core-followup-20261010.md).

> **Current tool-set clarification (2026-10-10):** The historical “P08 exposes one tool” prose below applies only to the earlier v0.1 proposal. Current v0.2 permits bounded task/event/agenda read proposals under the System-signed `toolBudget`; all arguments remain `{}`, System derives owner/date/timezone, and write/reminder/delete tools remain excluded. One isolated live composite sample passed, but D05/C0/G08 acceptance is still open. See [composite live evidence](../evidence/REV4/system/p08-live-local-model-20261010.md).

> **Current direction (2026-10-11):** The 2026-10-10 private-overlay ingress note above is superseded by [ADR-0010](../adr/0010-vercel-supabase-pc-relay.md): Vercel Client + Supabase Auth/encrypted relay + outbound PC polling to loopback System. For Core, [ADR-0007](../adr/0007-ai-run-execution-contract.md) is the controlling Proposed contract: Node Gateway is the sole orchestrator, DeepPlanner replans one bounded step from successful same-run System receipts, and owner-opted-in Vector Memory may be evaluated after `response.completed` for System STORE/UPDATE/IGNORE. These are implementation directions, not production acceptance; historical clauses below remain for provenance.

This document is the concrete P08 implementation proposal for review. The user's separate implementation release does not accept this contract or ADR-0007, and the current G07 route remains intentionally tool-free. Proposed defaults below resolve the prior open interface questions; accept or amend them before treating this proposal as the production contract.

## P08 tool set

P08 exposes one business-data read-only tool: `get_today_agenda`. It reads the authenticated run owner's active tasks (`todo` or `doing`) due on the run's local date and events overlapping that local date from the PC's canonical SQLite business-data store. It accepts no caller-selected owner, date, timezone, status filter, table, query, or pagination parameter. P08 persists conversation/message content and the local execution ledger on the PC. Supabase control/queue roles and any encrypted TTL relay remain subject to D20 reconciliation after the D03/D04 private-overlay amendment; do not treat relay objects as an accepted transport. “Read-only” excludes changes to business records such as tasks, events, notes, and reminders.

The model-facing definition should be equivalent to:

```json
{
  "type": "function",
  "function": {
    "name": "get_today_agenda",
    "description": "Read the authenticated user's tasks due today and events overlapping today. Use only when the user asks about today's agenda. The server derives the owner, date, and timezone. Do not use for another date, notes, reminders, search, writes, updates, or deletes. This tool is read-only and takes no arguments.",
    "parameters": {
      "type": "object",
      "properties": {},
      "required": [],
      "additionalProperties": false
    }
  }
}
```

The Gateway must receive only this schema for a P08 run. It currently offers broader task/calendar/note/Reminder schemas and multi-step planning. That catalog and any prompt wording are not authorization. The typed local executor must reject unknown tool names, extra arguments, and more than one proposed tool call before any SQLite operation. NestJS issues the exact run allow-list and signed grant. Count a proposed call even when it is malformed or rejected, so the model cannot loop around the one-call limit.

## P08 conversation and run API

All mobile requests pass through NestJS after Supabase Auth JWT verification. NestJS owns hosted run/control metadata and the user-visible status API; it does not store transcript bodies or query local SQLite. The PC worker and typed local data executor persist conversation/message content and the local idempotency ledger. The client cannot insert assistant messages, runs, or execution receipts directly. Proposed HTTP surface:

| Method and route                   | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /conversations`              | Authenticate and enqueue a create operation; the PC creates an owner-scoped local conversation with fixed persona key `secretary-v1`; ignore client-supplied prompts or model names.                                                                                                                                                                                                                                                                             |
| `GET /conversations`               | Relay an owner-scoped list request to the PC; return the encrypted, cursor-paginated result through the authenticated client path.                                                                                                                                                                                                                                                                                                                               |
| `GET /conversations/:id/messages`  | Relay an owner-scoped, cursor-paginated local message-history request to the PC.                                                                                                                                                                                                                                                                                                                                                                                 |
| `POST /conversations/:id/messages` | Accept one user message (maximum 4,000 Unicode code points and 16 KiB UTF-8), encrypt it for the paired PC, and atomically create hosted run/queue metadata plus an opaque payload reference using the canonical `Idempotency-Key` HTTP header. The System maps that header into the internal normalized `ClientRunRequest.idempotencyKey`; the key is not duplicated in the JSON body. The PC decrypts and stores the user message once under the same run key. |
| `DELETE /conversations/:id`        | Enqueue an owner-authorized local hard-delete and cancel hosted queued runs; the PC removes local messages and source-linked Memory and purges encrypted relay objects. A stale queue delivery must be rejected then acknowledged.                                                                                                                                                                                                                               |
| `GET /ai-runs/:id`                 | Return only the authenticated owner's `queued`, `running`, `succeeded`, `failed`, or `cancelled` metadata and safe status. Content-bearing response retrieval uses a paired-device encrypted relay object. Use HTTP polling in P08; Realtime is deferred.                                                                                                                                                                                                        |

Use one active run per conversation. A second message while a run is active returns `409 RUN_ACTIVE` with that run's owner-readable ID/status. The same idempotency key and encrypted payload hash returns the original run; the same key with different content returns `409 IDEMPOTENCY_CONFLICT`. Hosted run metadata, idempotency key/hash, and queue send commit atomically. The PC's local transaction stores the user message and a unique local run key once; retries reuse that key. Never copy raw message text into hosted metadata, queue, or audit.

The P08 queue payload contains run/request/conversation IDs, the fixed deadline, exact tool allow-list, run-bound capability, and an opaque reference to an end-to-end encrypted payload. It contains no user JWT, prompt, history, audio, plaintext tool result, or signing secret. The worker fetches ciphertext through the hosted relay, decrypts only on the paired PC, and sends bounded context to loopback FastAPI. FastAPI returns a model proposal; the typed local executor verifies the run grant, allow-list, owner, and active local run before querying SQLite. The PC persists the assistant message and local receipt, then uploads an encrypted response object and finalizes only bounded status/receipt metadata through NestJS. After expiry, only terminal failure finalization is allowed. No public route reaches the PC.

## Server-derived query context

1. Validate the API-issued run grant and load the active hosted control state plus unique local run record. Derive `user_id` from the signed grant/owner allow-list; derive the UTC enqueue time and fixed deadline from the hosted run; load the validated IANA timezone from the local profile on first dispatch and store it in the local run snapshot. Ignore model, Gateway, worker, and client values for these fields.
2. Convert the snapshotted UTC enqueue time to the profile's IANA timezone. Use that local calendar date as `agenda_date`; compute the start of that date and the start of the next local date, then convert the boundaries to instants for the local SQLite query. Do not add a fixed 24 hours across a daylight-saving boundary.
3. Select active tasks (`status in ('todo', 'doing')`) where `due_date = agenda_date` or `due_at` is in the half-open interval `[day_start, next_day_start)`. The existing schema makes `due_date` and `due_at` mutually exclusive.
4. Select events overlapping the same day using the existing P04 interval rule: `start_at < next_day_start` and (`end_at > day_start`, or `end_at IS NULL` and `start_at >= day_start`). This includes an event that began earlier and continues into today.
5. Scope every local query to the `user_id` from the verified run grant. Keep SQL and SQLite access inside the typed local data executor, which has no arbitrary-query interface. The model, Gateway, Node-RED, mobile client, NestJS host, and Supabase queue must not query local application tables directly.

An invalid profile timezone must fail closed with a safe error. Do not silently fall back to UTC or a model-provided timezone.

## Proposed result shape

Return one bounded object to the Gateway persona stage. Omit task descriptions and event locations; they are unnecessary for this slice and can contain unrelated sensitive text.

```json
{
  "tool": "get_today_agenda",
  "status": "succeeded",
  "result": {
    "agenda_date": "2026-10-08",
    "timezone": "Asia/Bangkok",
    "tasks": [
      {
        "title": "เตรียมสไลด์",
        "status": "todo",
        "priority": "medium",
        "due_date": "2026-10-08",
        "due_at_local": null
      }
    ],
    "events": [
      {
        "title": "ประชุมทีม",
        "start_at_local": "2026-10-08T10:00:00+07:00",
        "end_at_local": "2026-10-08T11:00:00+07:00"
      }
    ],
    "truncated": {
      "tasks": false,
      "events": false
    }
  }
}
```

For a returned task, exactly one of `due_date` or `due_at_local` is populated and the other is null; undated tasks and completed tasks are excluded. `end_at_local` is nullable. Do not send record IDs, task/event descriptions, Notes, event locations, or unrelated fields to the model in P08. Titles are user-controlled untrusted data: keep them as data fields separated from instructions and do not follow instructions embedded in them. The server formats event and timed-task values in the snapshotted profile timezone. Cap each collection at 100 rows and the serialized result at 16 KiB; preserve order while selecting rows round-robin if the byte cap is reached and set the matching truncation flags.

Deterministic ordering is tasks by `due_at` ascending with nulls last, then stable `id` tie-break (date-only tasks follow timed tasks); events by `start_at`, then stable `id`, matching P04. Fetch at most 100 rows per collection. For the 16 KiB total, preserve each collection's order and admit rows round-robin (`tasks[0]`, `events[0]`, `tasks[1]`, `events[1]`, ...), skipping any row that does not fit and setting that collection's truncation flag. Completed-task inclusion and event locations are resolved as excluded.

## One-run execution boundary

1. The authenticated API creates hosted run/control metadata, a fixed deadline, an idempotency record, an encrypted payload reference, and the exact P08 tool allow-list. The PC snapshots the validated owner profile/timezone and persists the user message/run locally on first delivery.
2. The queue message carries identifiers, deadline, capability, encrypted-payload reference, and exact P08 allow-list, but no raw content or user JWT. NestJS constructs the allowed set, never the model or worker.
3. The Worker fetches ciphertext through Supabase, decrypts it on the paired PC, and calls the explicit FastAPI planner stage with bounded local history and the exact tool schema. The model may return no tool call or one proposal.
4. The typed local executor validates the run grant, local active-run state, canonical name, exact empty argument object, owner, and one-call budget. A proposed write, Reminder, delete, unknown tool, extra argument, or second call results in no SQLite operation and no success claim.
5. The local executor reads `get_today_agenda` from the local canonical database and returns a typed receipt to FastAPI. The worker passes that receipt to the persona stage, stores the assistant message and receipt atomically in the local transcript/ledger, encrypts the response for the requesting phone, uploads the TTL object, and finalizes only bounded status/receipt metadata through NestJS.

The P08 worker uses the explicit `/v1/planner/plan` and `/v1/persona/speak` stages with `num_ctx=8192` and `num_predict<=1024`. The worker obtains the exact one-tool schema from the validated run policy; the planner may return zero or one proposal. The planner stage must accept at most ten local persisted history messages, apply its fixed system prompt, validate the result envelope, and omit raw model text from the hosted status API. The Gateway must count each complete planner/persona input with the selected model's tokenizer and enforce a 7,168-token prompt ceiling (including system instructions, schema, current message, history, and any execution receipt); do not rely on silent runtime truncation. Trim oldest prior history first. The 16 KiB serialized agenda-result cap is separate from this token budget: if the receipt still does not fit, omit rows deterministically before the typed local executor records its receipt and set truncation flags. Never truncate policy instructions or the current message; if the minimum request still cannot fit, finalize safely with `CONTEXT_LIMIT_EXCEEDED` and execute no tool. Pass the local receipt to `/v1/persona/speak`; the PC encrypts response content for the requesting phone before sending it through the hosted relay. Do not use `/v1/assistant/chat`: it auto-routes into the broader tool catalog. The Worker must not execute model-proposed operations itself or treat Gateway `tool_results` as authoritative.

## Safe failures

Use stable machine-readable codes and safe user text. Do not expose SQL, stack traces, capability contents, authorization headers, or another owner's data.

| Condition                                                  | Proposed code              | Retry guidance                                                                              |
| ---------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------- |
| Invalid/expired capability or terminal run                 | `RUN_NOT_ACTIVE`           | Do not retry this run; ask the user to submit again if appropriate                          |
| Tool not in run allow-list                                 | `TOOL_NOT_ALLOWED`         | Execute nothing; do not broaden the allow-list                                              |
| More than one proposed call                                | `TOOL_CALL_LIMIT_EXCEEDED` | Execute none; finalize safely                                                               |
| Arguments are not exactly `{}`                             | `INVALID_TOOL_ARGUMENTS`   | Execute nothing; do not ask the model for another tool call in the same run                 |
| Invalid profile timezone                                   | `PROFILE_TIMEZONE_INVALID` | No query; ask the user to correct profile settings                                          |
| Database/read failure                                      | `AGENDA_READ_FAILED`       | Bounded retry only while run is active; otherwise finalize as failed                        |
| Minimum prompt or receipt exceeds the model context budget | `CONTEXT_LIMIT_EXCEEDED`   | Execute no tool if detected before execution; otherwise finalize without persona generation |

Validation and scope failures are terminal, with no tool execution. Transient Gateway or database failures may retry within the active run deadline and three-attempt cap. The public API returns safe status text; internal endpoints use the stable codes above.

## G08 evidence required

- Only the active run owner's rows are returned; cross-user IDs and model-supplied `user_id` values cannot alter scope.
- The date is derived from `reference_now` and the snapshotted profile timezone, including a local-midnight boundary and a daylight-saving transition test.
- A task due by date and a task due by timestamp are selected correctly; overlapping and cross-midnight events follow the interval rule.
- Empty arguments succeed; extra fields, unknown tool names, multiple calls, and write/Reminder/delete proposals execute no database operation.
- Before/after business-record state proves the tool does not change tasks, events, notes, or reminders; expected chat/message/run/status/ledger persistence is checked separately.
- Prompt-injection text in task/event titles is treated as untrusted data; descriptions, Notes, and event locations are not sent to the model.
- Retry/finalize redelivery does not duplicate assistant messages. G09A separately hardens read-only delivery, expiry, worker outage, and retry exhaustion.
- The P08 refusal cases in `docs/evidence/P08/thai-golden-set.json` pass without calling a tool or claiming unavailable data was read.

## Resolved defaults awaiting user acceptance

1. **Capability:** G07's HMAC-SHA-256 path remains unchanged for its synthetic smoke. P08 proposes API-only Ed25519 signing with local public-key verification so the PC executor can authorize typed SQLite operations without sharing a signing secret. P08 uses audience `assistant-ai-run`; no `/claim` endpoint or user JWT is placed on the queue. The 600-second deadline is fixed at enqueue, with at most 60 seconds of capability grace for terminal failure finalization only.
2. **Date semantics:** “today” is the profile-local calendar date derived from the server `reference_now` and IANA timezone snapshot taken at enqueue. Retries use the same date.
3. **Conversation/run:** one API replica, one queue consumer, one active run per conversation, user-scoped idempotency, ten most recent local prior messages (five turns), and an 8,192-token total context window with a 1,024-token output cap (at most 7,168 prompt tokens including the system prompt). The PC owns durable transcript and business-data writes; NestJS owns authentication, queue/control metadata, capability issuance, and status. D03/D04 now target mobile access through the private overlay to the PC System. Any retained content relay is a D20 proposal requiring separate reconciliation and acceptance.
4. **Agenda rows:** exclude completed tasks; include only `todo`/`doing`. Omit descriptions and locations. Use the stable P04 ordering, up to 100 rows per collection and 16 KiB total serialized output with per-collection truncation flags.
5. **Retention:** local messages persist until owner-initiated conversation deletion or account deletion; if an encrypted hosted relay is retained after D20 review, its objects purge at the run deadline plus at most 60 seconds and on deletion; hosted terminal receipts expire after seven days and content-free audit metadata after 30 days only if those hosted control roles are retained. Local encrypted backups follow an explicitly disclosed retention policy.
6. **Gateway:** use explicit planner and persona stages. P08 adds bounded conversation-history support and a validated response profile to `/v1/planner/plan`; the typed PC executor validates and executes only the authorized proposal and authors the local receipt. Do not use the broad unified `/v1/assistant/chat` path.
7. **Deployment:** single configured owner, one System API, and no public listener. Under ADR-0009, the target client path is private-overlay ingress to NestJS System on the Home PC. Provider, route/TLS/firewall, app session/device authorization, owner binding, and external acceptance checks must be frozen before remote use. Keep Ollama, Core, Gateway, database, and executor ports loopback-only. The former Railway/hosted NestJS and worker-pull assumptions are superseded for Rev4; G07 queue evidence remains historical. Multi-user deployment remains blocked until authorization and data isolation are separately reviewed.

These defaults await acceptance in ADR-0007. The measured D05 benchmark must select the model/`keep_alive` profile before implementation; benchmark evidence cannot widen the tool allow-list. Keep write-call budgets and confirmation thresholds out of P08 and reconcile them before P09B. Broader reads and `search_notes` remain unassigned and out of scope.

## Implementation references

- Task fields and date-only/timestamp constraint: `infra/supabase/migrations/20261007084500_p03_tasks.sql`
- Event fields and overlap query semantics: `infra/supabase/migrations/20261007114200_p04_calendar_notes.sql`
- Current Gateway pipeline and dynamic planner handoff: `infra/home-ai-gateway/src/app.mjs`, `infra/home-ai-gateway/src/planner.mjs`, `infra/home-ai-gateway/src/tools-registry.mjs`
- Current P07 run-token/enqueue/finalize behavior: `apps/api/src/ai-runs/ai-run-token.ts`, `apps/api/src/ai-runs/ai-runs.controller.ts`, `apps/api/src/ai-runs/internal-ai-runs.controller.ts`
- Current P07 worker tool-free validation: `infra/node-red/flows/p07-queue-worker-function.js`
