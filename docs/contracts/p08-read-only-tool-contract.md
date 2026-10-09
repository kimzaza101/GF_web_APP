# P08 Read-only Tool Contract (Proposal)

- Status: **Design proposal for review; not accepted**
- Phase: P08 / G08, only after the user lifts the existing hold and ADR-0007 is accepted or amended
- Scope source: D18 in `docs/decision-register.md`; detailed phase state in `docs/evidence/P08/report.md`

This document is the concrete P08 implementation proposal for review. It does not release P08, accept ADR-0007, or authorize implementation. The current G07 route remains intentionally tool-free. Proposed defaults below resolve the prior open interface questions; the user still needs to accept or amend them before P08 starts.

## P08 tool set

P08 exposes one business-data read-only tool: `get_today_agenda`. It reads the authenticated run owner's active tasks (`todo` or `doing`) due on the run's local date and events overlapping that local date. It accepts no caller-selected owner, date, timezone, status filter, table, query, or pagination parameter. P08 still writes its conversation, messages, run/status, and execution metadata; “read-only” excludes changes to business records such as tasks, events, notes, and reminders.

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

The Gateway must receive only this schema for a P08 run. It currently offers broader task/calendar/note/Reminder schemas and multi-step planning. That catalog and any prompt wording are not authorization. NestJS must reject unknown tool names, extra arguments, and more than one proposed tool call before executing anything. Count a proposed call even when it is malformed or rejected, so the model cannot loop around the one-call limit.

## P08 conversation and run API

All writes pass through NestJS after Supabase Auth JWT verification. The client cannot insert assistant messages, runs, or execution receipts directly. Proposed HTTP surface:

| Method and route | Contract |
|---|---|
| `POST /conversations` | Create an owner-scoped conversation with fixed server persona key `secretary-v1`; ignore client-supplied system prompts or model names. |
| `GET /conversations` | List only the authenticated owner's conversations, newest activity first. |
| `GET /conversations/:id/messages` | Return an owner-scoped, cursor-paginated message history. |
| `POST /conversations/:id/messages` | Accept one user message (maximum 4,000 Unicode code points and 16 KiB UTF-8) plus an `Idempotency-Key`; atomically persist the user message and enqueue a run. |
| `DELETE /conversations/:id` | Hard-delete the owner's conversation and messages and cancel/remove queued runs. A stale queue delivery has no prompt and must be rejected then acknowledged. |
| `GET /ai-runs/:id` | Return only the authenticated owner's `queued`, `running`, `succeeded`, `failed`, or `cancelled` status and safe user-facing result/error. Use HTTP polling in P08; Realtime is deferred. |

Use one active run per conversation. A second message while a run is active returns `409 RUN_ACTIVE` with that run's owner-readable ID/status. The same idempotency key and payload returns the original user message/run; the same key with different content returns `409 IDEMPOTENCY_CONFLICT`. The user message, run row, and queue send must commit atomically. Store the user message once in the conversation table; do not duplicate raw text into audit metadata.

The P08 queue payload contains run/request/conversation IDs, the fixed deadline, the exact tool allow-list, and the HMAC capability. It contains no user JWT, prompt, history, or tool result. The worker retrieves context from loopback NestJS `POST /internal/ai-runs/context`, submits a model proposal to `POST /internal/ai-runs/tools/execute`, and calls `POST /internal/ai-runs/finalize` with the assistant text and receipt ID. All three routes require the P08 run capability, verify active persisted state/expiry, and are loopback-only. After expiry, only terminal failure finalization is allowed.

## Server-derived query context

1. Validate the run capability and load the active run from server-owned state. Derive `user_id`, snapshotted profile timezone, `reference_now`, and deadline from that run; ignore model, Gateway, worker, and client values for these fields.
2. Convert the snapshotted `reference_now` to the profile's IANA timezone. Use that local calendar date as `agenda_date`; compute the start of that date and the start of the next local date, then convert the boundaries to instants for the database query. Do not add a fixed 24 hours across a daylight-saving boundary.
3. Select active tasks (`status in ('todo', 'doing')`) where `due_date = agenda_date` or `due_at` is in the half-open interval `[day_start, next_day_start)`. The existing schema makes `due_date` and `due_at` mutually exclusive.
4. Select events overlapping the same day using the existing P04 interval rule: `start_at < next_day_start` and (`end_at > day_start`, or `end_at IS NULL` and `start_at >= day_start`). This includes an event that began earlier and continues into today.
5. Scope every query to the `user_id` from the verified run. If a privileged database credential is used, apply this owner predicate explicitly and keep the executor inside NestJS. The Home Gateway and Node-RED must not query application tables directly.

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

1. The authenticated API creates the persisted user message/run and snapshots owner, timezone, and reference time.
2. The queue message carries identifiers, deadline, capability, and the exact P08 tool allow-list, but no raw message/history or user JWT. NestJS constructs the allowed set, never the model or worker.
3. The Worker fetches bounded run context and the tool schema from NestJS, then calls the explicit Gateway planner stage. The Gateway may return no tool call or one proposal.
4. NestJS validates run state, capability, canonical name, exact empty argument object, and one-call budget. A proposed write, Reminder, delete, unknown tool, extra argument, or second call results in no execution and no success claim.
5. NestJS executes `get_today_agenda` and returns a server-authored ledger receipt. The worker passes that receipt to the Gateway persona stage. Finalization references the receipt; NestJS reloads it from the ledger and transactionally stores at most one assistant message and terminal run status.

The P08 worker uses the explicit `/v1/planner/plan` and `/v1/persona/speak` stages with `num_ctx=8192` and `num_predict<=1024`. NestJS supplies the exact one-tool schema through the internal run-context response; the planner may return zero or one proposal. The planner stage must accept at most ten persisted history messages, apply its fixed system prompt, validate the result envelope, and omit raw model text from the P08 response. The Gateway must count each complete planner/persona input with the selected model's tokenizer and enforce a 7,168-token prompt ceiling (including system instructions, schema, current message, history, and any execution receipt); do not rely on silent runtime truncation. Trim oldest prior history first. The 16 KiB serialized agenda-result cap is separate from this token budget: if the receipt still does not fit, omit rows deterministically before issuing its server-authored receipt and set truncation flags. Never truncate policy instructions or the current message; if the minimum request still cannot fit, finalize safely with `CONTEXT_LIMIT_EXCEEDED` and execute no tool. After NestJS returns the receipt, the worker may pass it to `/v1/persona/speak`. Do not use `/v1/assistant/chat`: it auto-routes into the broader tool catalog. The Worker must not execute model-proposed operations itself or treat Gateway `tool_results` as authoritative.

## Safe failures

Use stable machine-readable codes and safe user text. Do not expose SQL, stack traces, capability contents, authorization headers, or another owner's data.

| Condition | Proposed code | Retry guidance |
|---|---|---|
| Invalid/expired capability or terminal run | `RUN_NOT_ACTIVE` | Do not retry this run; ask the user to submit again if appropriate |
| Tool not in run allow-list | `TOOL_NOT_ALLOWED` | Execute nothing; do not broaden the allow-list |
| More than one proposed call | `TOOL_CALL_LIMIT_EXCEEDED` | Execute none; finalize safely |
| Arguments are not exactly `{}` | `INVALID_TOOL_ARGUMENTS` | Execute nothing; do not ask the model for another tool call in the same run |
| Invalid profile timezone | `PROFILE_TIMEZONE_INVALID` | No query; ask the user to correct profile settings |
| Database/read failure | `AGENDA_READ_FAILED` | Bounded retry only while run is active; otherwise finalize as failed |
| Minimum prompt or receipt exceeds the model context budget | `CONTEXT_LIMIT_EXCEEDED` | Execute no tool if detected before execution; otherwise finalize without persona generation |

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

1. **Capability:** retain the G07 API-only HMAC-SHA-256 design. P08 uses audience `assistant-ai-run`; no `/claim` endpoint or user JWT is placed on the queue. The 600-second deadline is fixed at enqueue, with at most 60 seconds of capability grace for terminal failure finalization only.
2. **Date semantics:** “today” is the profile-local calendar date derived from the server `reference_now` and IANA timezone snapshot taken at enqueue. Retries use the same date.
3. **Conversation/run:** one API replica, one queue consumer, one active run per conversation, user-scoped idempotency, ten most recent prior messages (five turns), and an 8,192-token total context window with a 1,024-token output cap (at most 7,168 prompt tokens including the system prompt). NestJS owns all writes; clients read only owner-scoped conversation, message, and run status.
4. **Agenda rows:** exclude completed tasks; include only `todo`/`doing`. Omit descriptions and locations. Use the stable P04 ordering, up to 100 rows per collection and 16 KiB total serialized output with per-collection truncation flags.
5. **Retention:** messages persist until owner-initiated conversation deletion or account deletion; run result bodies purge after 24 hours; terminal run receipts after seven days; content-free audit metadata after 30 days. Backups follow the selected provider retention policy.
6. **Gateway:** use explicit planner and persona stages. P08 adds bounded conversation-history support and a validated response profile to `/v1/planner/plan`; NestJS supplies the exact schema, executes proposals, and authors the result receipt. Do not use the broad unified `/v1/assistant/chat` path.
7. **Deployment:** single configured owner, local Web only, one API replica and one queue consumer. Multi-user, Android, remote, and public hosting remain blocked until tenant-partitioned queue/API authorization and reachable HTTPS are verified.

These defaults await acceptance in ADR-0007. The measured D05 benchmark must select the model/`keep_alive` profile before implementation; benchmark evidence cannot widen the tool allow-list. Keep write-call budgets and confirmation thresholds out of P08 and reconcile them before P09B. Broader reads and `search_notes` remain unassigned and out of scope.

## Implementation references

- Task fields and date-only/timestamp constraint: `infra/supabase/migrations/20261007084500_p03_tasks.sql`
- Event fields and overlap query semantics: `infra/supabase/migrations/20261007114200_p04_calendar_notes.sql`
- Current Gateway pipeline and dynamic planner handoff: `infra/home-ai-gateway/src/app.mjs`, `infra/home-ai-gateway/src/planner.mjs`, `infra/home-ai-gateway/src/tools-registry.mjs`
- Current P07 run-token/enqueue/finalize behavior: `apps/api/src/ai-runs/ai-run-token.ts`, `apps/api/src/ai-runs/ai-runs.controller.ts`, `apps/api/src/ai-runs/internal-ai-runs.controller.ts`
- Current P07 worker tool-free validation: `infra/node-red/flows/p07-queue-worker-function.js`
