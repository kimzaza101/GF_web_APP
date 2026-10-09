# Rev4 AI Core C0 Draft Status

- Date: 2026-10-10 (Asia/Bangkok)
- Status: **PROTOTYPE HARNESS ONLY — C0 NOT PASSED; cross-agent freeze not ready**
- Branch: `codex/rev4-ai-core`
- Baseline: `codex/p05-live2d-loader`
- Evidence Classification: **SYNTHETIC / ISOLATED HARNESS** (zero GPU, Ollama, TTS, network, or DB dependencies used)
- Hashes: see [c0-draft-hashes-20261010.sha256](c0-draft-hashes-20261010.sha256)

---

## 1. Summary of Deliverables

In accordance with [Rev4 Migration — AI CORE](../../../plans/rev4-ai-core-agent-plan-th.md) and the shared R4-IPC v0.1 contract draft, Agent A delivered an isolated prototype. This source is not a frozen or accepted C0 implementation:

1. **New AI Core Modules (`infra/home-ai-gateway/src/rev4/`):**
   - `contracts.mjs`: Partial manual runtime guards for `CoreInput`, `ToolProposal`, `ToolReceipt`, `CoreEvent`, `RunGrant`, and the normalized `ClientRunRequest`; Draft 2020-12 schema validation remains authoritative. CoreEvent payload validation is not yet complete.
   - `system-port.mjs`: `SystemPort` abstract interface and `FakeSystemPort` with mock storage, grant validation, and call tracking.
   - `model-provider.mjs`: `ModelProvider` abstract interface and `FakeModelProvider` supporting deterministic plain-text token streaming, agenda planning, and error simulation.
   - `speech-provider.mjs`: `SpeechProvider` interface and `FakeSpeechProvider` producing synthetic 24kHz PCM WAV chunks.
   - `input-normalizer.mjs`: Validates input structure, normalizes Thai Unicode (NFC), trims whitespace, and enforces 8 KiB text limit.
   - `intent-router.mjs`: Deterministic classifier distinguishing `conversation`, `command`, and `system`. Implements immediate stop/cancel handling without LLM latency, and guards against false tool calls on emotional messages (e.g., "เหนื่อยกับงาน").
   - `tool-planner.mjs`: Enforces one-call read budget, strict `{}` argument schema, and restricts calls to `agenda.today.read` (`get_today_agenda`). Calls `systemPort.executeTool` for authoritative receipts.
   - `context-composer.mjs`: Assembles trusted persona instructions, operational time/timezone metadata, verified tool receipts, bounded memories, and trimmed history.
   - `persona-engine.mjs`: Streams plain-text tokens (replacing old JSON output) and extracts sentence boundaries for downstream behavior and speech.
   - `behavior-adapter.mjs`: Directly bridges sentence-level chunks to the pure TypeScript `@secretary/behavior-planner` (`RuleBasedBehaviorPolicy`) to generate canonical `BehaviorIntent`s with chunk association.
   - `speech-orchestrator.mjs`: Synthesizes sentence chunks via `speechProvider`, publishes audio to `systemPort.publishAudio`, and emits `audio.chunk` events.
   - `memory-extractor.mjs`: Extracts candidate facts from completed turns and stages them through `systemPort.stageMemory` without direct DB writes.
   - `core-runner.mjs`: Coordinates the end-to-end turn pipeline, enforces sequence monotonicity, and handles cancellation / failure lifecycles.
   - `index.mjs`: Module re-export.

2. **Automated Test Harness (`scripts/rev4-ai-c0.test.mjs`):**
   - The original pre-review run passed 14/14 synthetic tests; the later 16/16 recheck is recorded in section 5. Thirteen checks are v0.1-adjacent; audio publication, memory staging, and late-audio cancellation are prototype-only paths outside v0.1 and excluded from C0 acceptance.
   - Verified against the official Agent S fixtures in `packages/contracts/schemas/rev4/fixtures/`:
     - `conversation-greeting.json`: zero tool calls, monotonic sequence, terminal `completed`.
     - `agenda-read-01.json`: exactly one `tool.proposal`, `systemPort.executeTool` executed, final plain-text summary emitted.
     - `security-lifecycle-cases.json`:
       - `wrong-owner`: rejected with `UNAUTHORIZED`, 0 business reads.
       - `expired-grant`: rejected with `RUN_EXPIRED`, 0 business reads.
       - `unsupported-write`: rejected with `TOOL_NOT_ALLOWED`, 0 mutations.
       - `replayed-event-sequence`: deduplicated, 0 side effects.
       - `late-audio-after-cancel`: prototype-only case; dropped, 0 playback in the fake harness, excluded from v0.1 acceptance.
       - `model-unavailable`: emits retryable `run.error`, terminal `failed`.
     - `client-owner-override-invalid.json`: client-supplied principal strictly rejected.
     - Emotional chat ("วันนี้เหนื่อยกับงานจังเลย"): correctly routed to conversation, 0 tool proposals.
     - Audio chunk synthesis and publishing via SystemPort explored in a fake-only prototype; this is outside v0.1 scope and not acceptance evidence.
     - Mid-run cancellation stops generation immediately and emits `run.state` (`cancelled`).
     - Explicit remember request ("ช่วยจำว่า...") extracts/stages memory in a fake-only prototype; memory scope is disabled in v0.1 and this is not acceptance evidence.

---

## 2. Original Agent A Test Execution Results

This is the original pre-review run; the 2026-10-10 recheck after C0 corrections is recorded below.

Command:
```powershell
node --test scripts/rev4-ai-c0.test.mjs
```

Output:
```text
✔ Rev4 C0 AI Core: conversation-greeting fixture passes with 0 tool calls (3.4ms)
✔ Rev4 C0 AI Core: agenda-read-01 fixture executes one authorized get_today_agenda (2.3ms)
✔ Rev4 C0 AI Core: emotional message 'เหนื่อยกับงาน' does NOT trigger tool call (0.9ms)
✔ Rev4 C0 AI Core: security case 'wrong-owner' rejects with UNAUTHORIZED (0.4ms)
✔ Rev4 C0 AI Core: security case 'expired-grant' rejects with RUN_EXPIRED (0.4ms)
✔ Rev4 C0 AI Core: unsupported tool write rejected with TOOL_NOT_ALLOWED (0.4ms)
✔ Rev4 C0 AI Core: model-unavailable emits retryable run.error (0.5ms)
✔ Rev4 C0 AI Core: client-supplied principal is strictly rejected (0.4ms)
✔ Rev4 C0 AI Core: oversize input text >8192 bytes rejected with CONTEXT_LIMIT (0.5ms)
✔ Rev4 C0 AI Core: audio chunk synthesis and publishing via SystemPort (1.4ms)
✔ Rev4 C0 AI Core: run cancellation stops generation and marks state 'cancelled' (1.3ms)
✔ Rev4 C0 AI Core: explicit remember query extracts and stages memory candidate (1.7ms)
✔ Rev4 C0 AI Core: security case 'replayed-event-sequence' deduplication check (0.5ms)
✔ Rev4 C0 AI Core: security case 'late-audio-after-cancel' drops playback (0.3ms)
ℹ tests 14
ℹ suites 0
ℹ pass 14
ℹ fail 0
ℹ duration_ms ~128ms
```

---

## 3. Boundary & Invariant Audit

| Requirement | Implementation in AI Core C0 |
|---|---|
| Single tool budget | Enforced in `tool-planner.mjs` (max 1 read tool). |
| Read-only boundary | Write tools (`tasks.create`, `delete`) rejected as `TOOL_NOT_ALLOWED`. |
| SystemPort authoritative | The v0.1 accepted operation is only the read-only agenda tool. Memory/audio/command paths in this harness are prototypes and not enabled v0.1 capabilities. |
| Zero direct DB credentials | AI Core modules contain zero database connection logic or credentials. |
| Plain-text streaming | `persona-engine.mjs` streams plain text tokens; no JSON / markdown wrapper. |
| Behavior integration | `behavior-adapter.mjs` invokes pure TypeScript `RuleBasedBehaviorPolicy`. |
| Cancellation isolation | `signal.aborted` terminates generation and emits `cancelled`; dropping late audio is prototype-only and excluded from v0.1 acceptance. |
| Sequence monotonicity | Monotonic `seq` counter (1, 2, 3...) on all emitted `CoreEvent`s. |

---

## 4. Current Gates & Next Steps for Agent A

- **C0 Freeze**: Not ready. Reconcile the scope table with prototype code, validate all event payloads against the shared schema, and close the remaining signature, event, limit, timezone, and lifecycle decisions. The fake System-run-service ↔ Node Gateway HTTP/NDJSON cross-check passed; real SystemPort controller integration remains open.
- **A1 Preparation**: Model provider profiles for Ollama (Qwen3.5-4B Q4, Typhoon-S-8B-Instruct, EmbeddingGemma-2) to be defined without altering baseline shared services.
- **Holds Preserved**: P08 remains **ON HOLD / NOT STARTED**; D05 remains blocked; no live inference or real DB migration has been initiated.

## 5. C0 Recheck — 2026-10-10

- `node --test scripts/rev4-ai-c0.test.mjs`: **16/16 passed** with fake components. Thirteen checks are v0.1-adjacent; audio publication, memory staging, and late-audio cancellation are three prototype-only checks and do not count toward C0 acceptance.
- `npm run test:rev4:c0:system`: API TypeScript build passed and the fake System-run-service ↔ Node Gateway cross-check passed **1/1** on an ephemeral loopback port. The Node Gateway uses fake model and SystemPort adapters; the NestJS executor/controller and local DB are not exercised. See `../system/mockcore-crosscheck-20261010.md`.
- Python `jsonschema` Draft 2020-12 + `FormatChecker`: **41 mapped payloads passed** and the two intended invalid payloads were rejected.
- New focused checks confirm the normalized request rejects a missing header-mapped idempotency key/unknown fields and that an HTTP 403 is not converted into a fabricated tool receipt.
- This recheck does not validate every event payload against JSON Schema, exercise the real `Rev4SystemPortController`/`AgendaExecutor`/local DB, prove grant signatures, or pass C0. The separate fake System `Rev4RunsService` ↔ Node Gateway stream cross-check passed 1/1 as recorded above.
- The branch labels above are source provenance from the isolated Agent A handoff; they do not establish a branch transition or acceptance in the current checkout.
