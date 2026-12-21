# Rev4 AI Core C0 Draft Status

- Date: 2026-10-10 (Asia/Bangkok)
- Status: **PROTOTYPE HARNESS ONLY — C0 NOT PASSED; cross-agent freeze not ready**
- Branch: `codex/rev4-ai-core`
- Baseline: `codex/p05-live2d-loader`
- Evidence Classification: **SYNTHETIC / ISOLATED HARNESS** (zero GPU, Ollama, TTS, network, or DB dependencies used)
- Hashes: see [c0-draft-hashes-20261010.sha256](c0-draft-hashes-20261010.sha256)
- Current status checkpoint: see the [latest System and AI Core handoff](../../../agent-handoff.md) and [live P08 evidence](../../P08/report.md). The metadata above describes the original 2026-10-10 prototype snapshot; C0 remains a draft and is not accepted.

---

## Current checkpoint — 2026-10-13 02:22 ICT

The current implementation follows the user-selected **R4-IPC v0.2** scope: Node Gateway is the only Core orchestrator; Rules + a small model route ambiguous intent; bounded multi-step proposals replan from successful same-run System receipts; and Memory candidates are policy checked by System. The v0.1 and one-call-only material below is a historical prototype snapshot where it conflicts with this current scope.

Fresh verification: root CI **408/408**, C0/System **35/35**, and focused AI Core/Router/Planner/Memory/Document RAG **124/124** passed; the safe TTS subset passed **41/41**. This establishes code/test readiness only, not C0 freeze or production acceptance. D05 is qualification-only, M01 remains below target, RAM is **4.47 GiB** below the 10 GiB live-run guard, and physical Android, recovery/custody, privacy/deletion, offline PWA, live audio, and final C0/P08/G08–G12 remain open. See the [current System/Core evidence](../system/ai-core-system-readiness-20261013T0222-ict.md).

## 1. Summary of Deliverables

In accordance with [Rev4 Migration — AI CORE](../../../plans/rev4-ai-core-agent-plan-th.md) and the shared R4-IPC v0.1 contract draft, Agent A delivered an isolated prototype. This source is not a frozen or accepted C0 implementation:

1. **New AI Core Modules (`infra/home-ai-gateway/src/rev4/`):**
   - `contracts.mjs`: `CoreInput`/`ToolDefinition`, `ToolProposal`, `ToolReceipt`, `CoreEvent`, and `RunGrant` pass strict shared runtime schemas after their policy checks; normalized `ClientRunRequest` retains its exact manual allowlist. Draft 2020-12 cross-validation remains authoritative.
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

| Requirement                | Implementation in AI Core C0                                                                                                                                |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Single tool budget         | Enforced in `tool-planner.mjs` (max 1 read tool).                                                                                                           |
| Read-only boundary         | Write tools (`tasks.create`, `delete`) rejected as `TOOL_NOT_ALLOWED`.                                                                                      |
| SystemPort authoritative   | The v0.1 accepted operation is only the read-only agenda tool. Memory/audio/command paths in this harness are prototypes and not enabled v0.1 capabilities. |
| Zero direct DB credentials | AI Core modules contain zero database connection logic or credentials.                                                                                      |
| Plain-text streaming       | `persona-engine.mjs` streams plain text tokens; no JSON / markdown wrapper.                                                                                 |
| Behavior integration       | `behavior-adapter.mjs` invokes pure TypeScript `RuleBasedBehaviorPolicy`.                                                                                   |
| Cancellation isolation     | `signal.aborted` terminates generation and emits `cancelled`; dropping late audio is prototype-only and excluded from v0.1 acceptance.                      |
| Sequence monotonicity      | Monotonic `seq` counter (1, 2, 3...) on all emitted `CoreEvent`s.                                                                                           |

---

## 4. Current Gates & Next Steps for Agent A

- **C0 Freeze**: Not ready. Reconcile the scope table with prototype code, validate all event payloads against the shared schema, and close the remaining signature, event, limit, timezone, and lifecycle decisions. The fake System-run-service ↔ Node Gateway HTTP/NDJSON cross-check passed; real SystemPort controller integration remains open.
- **A1 Preparation**: Model provider profiles for Ollama (Qwen3.5-4B Q4, Typhoon-S-8B-Instruct, EmbeddingGemma-2) to be defined without altering baseline shared services.
- **Historical hold status**: The P08 hold recorded in this earlier review was explicitly released by the user on 2026-10-10. P08 System implementation is now in progress; D05 remains blocked and this evidence still does not establish live inference or real DB migration.

## Latest user scope direction (2026-10-10)

The user states that AI Core work is complete and authorized P08 implementation to proceed. System work uses the selected Node Gateway without starting a second orchestrator. This user scope direction does not upgrade the evidence status above: this file still records AI Core C0 as a prototype harness with incomplete acceptance checks, and the repository's D05 report still has no selected model. See `../../P08/report.md` for the current System/P08 verification and its mock/live-evidence boundary.

## 5. C0 Recheck — 2026-10-10

- `node --test scripts/rev4-ai-c0.test.mjs`: **16/16 passed** with fake components. Thirteen checks are v0.1-adjacent; audio publication, memory staging, and late-audio cancellation are three prototype-only checks and do not count toward C0 acceptance.
- `npm run test:rev4:c0:system`: API TypeScript build passed and the fake System-run-service ↔ Node Gateway cross-check passed **1/1** on an ephemeral loopback port. The Node Gateway uses fake model and SystemPort adapters; the NestJS executor/controller and local DB are not exercised. See `../system/mockcore-crosscheck-20261010.md`.
- Python `jsonschema` Draft 2020-12 + `FormatChecker`: **41 mapped payloads passed** and the two intended invalid payloads were rejected.
- New focused checks confirm the normalized request rejects a missing header-mapped idempotency key/unknown fields and that an HTTP 403 is not converted into a fabricated tool receipt.
- This recheck does not validate every event payload against JSON Schema, exercise the real `Rev4SystemPortController`/`AgendaExecutor`/local DB, prove grant signatures, or pass C0. The separate fake System `Rev4RunsService` ↔ Node Gateway stream cross-check passed 1/1 as recorded above.
- The branch labels above are source provenance from the isolated Agent A handoff; they do not establish a branch transition or acceptance in the current checkout.

## Corrected architecture implementation snapshot (2026-10-10)

The user selected bounded multi-step planning and vector memory as the target, superseding the v0.1 one-tool/FTS-only scope comparison above. R4-IPC v0.2, Node Gateway DeepPlanner/CoreRunner, and SystemPort implement paired signed capabilities, a per-run tool budget/step ledger, typed task/event/agenda receipts, gated vector retrieval, and pending-only explicit Memory staging. Focused integration passed 39/39; that snapshot's repository CI passed 236/236 tests plus production builds and isolated health smoke. Its isolated multi-step live attempt stopped at preflight (7.43 GiB available RAM vs. an 8 GiB floor). A later live composite model-to-System run is recorded in the latest implementation evidence below; live vector retrieval remains unqualified. D05 remains blocked; C0/G08/P08 remain unaccepted. See [`../../P08/ai-core-followup-20261010.md`](../../P08/ai-core-followup-20261010.md).

## Latest implementation evidence (2026-10-10)

The user later authorized automatic Memory STORE/UPDATE/IGNORE by System policy and approved the corrected audio direction. Source adds post-`response.completed` deterministic preference extraction and System policy; explicit remember requests stage pending candidates after `response.completed` under the distinct `memory.stage` capability. Automatic extraction is anchored to direct first-person statements, and explicit staging runs do not also receive auto-store capability. Source also includes signed audio publication, ordered bounded WAV chunks, client paired-session fetching/queueing, text stop/cancel/mute controls, and supervisor allowlisted environment propagation. Core refuses interrupt commands that bypass the paired-client path. The earlier explicit-stage-only and unimplemented-audio statements remain historical v0.1/v0.2 snapshots. The latest focused recheck passed contract extractor **11/11**, Gateway vector/CoreRunner **10/10**, and P08 System HTTP **1/1**; the latest full CI count is recorded in [`../../P08/ai-core-followup-20261010.md`](../../P08/ai-core-followup-20261010.md). P08 HTTP tests drive the guarded audio publish route using a fake Gateway and static WAV; the TTS provider test uses mocked HTTP. One isolated live local-model composite run passed task/event/agenda proposals through real signed System receipts; semantic answer quality was not scored, and live TTS inference, browser/native playback, and live vector retrieval remain unverified. Feature flags remain off. C0/G08/P08 remain unaccepted; D05 remains blocked; the D19 automatic-store direction is selected, while its production acceptance gates and R2 remain open. See [`../../P08/ai-core-followup-20261010.md`](../../P08/ai-core-followup-20261010.md).

## Shared runtime schema validation follow-up — 2026-10-11 08:03 ICT

Gateway runtime validation now delegates `CoreEvent`, `RunGrant`, `ToolProposal`, and `ToolReceipt` structure to the strict shared Zod schemas. This rejects malformed discriminated event payloads, unknown properties, malformed successful receipts, and write-effect receipts at the read-only AI Core boundary while retaining earlier authorization/error checks. `scripts/rev4-event-schema-compat.test.mjs` compares Draft 2020-12, shared Zod, and Gateway decisions for valid and invalid examples, including leaked fields and `effect: write`. Targeted tests pass **3/3**; full `npm run ci` passes **279/279** with format, lint, typechecks, production builds, and isolated health/readiness smoke. This closes these source-level schema alignment gaps only; C0 remains **NOT PASSED** while key rotation, receipt/event retention, lifecycle limits, authorization/timezone decisions, D05, and live qualification remain incomplete.

## Strict CoreInput runtime alignment — 2026-10-11 08:07 ICT

Added shared strict `Rev4CoreInputSchema` and `Rev4ToolDefinitionSchema`; Gateway now checks all nested CoreInput fields, history messages, exact tool-definition structure, ISO timestamps, and schema bounds after existing policy/error checks. Runtime also validates IANA timezone and BCP 47 locale because JSON Schema marks those as semantic runtime constraints. Draft/Zod/Gateway tests cover valid CoreInput, unknown nested fields, malformed history/tool schemas, and invalid timezone/locale. Compatibility tests pass **4/4** and full `npm run ci` passes **280/280**. This improves source-level validation but does not freeze C0 or satisfy live model, hardware, device, overlay, or production recovery gates.

## Post-CI host/D05 checkpoint — 2026-10-11 08:11 ICT

Expanded compatibility coverage includes text and voice inputs, task/event read-tool variants, malformed nested fields and required tool arguments, an impossible calendar date, and semantically invalid IANA timezone/BCP 47 locale values. The focused compatibility file passes **4/4**; `npm run ci` passes **280/280**, format, lint, typechecks, production web/API builds and isolated health/readiness smoke. Fresh read-only checks at `2026-10-11T01:11:42Z` report **6.72 GiB** free RAM, below D05's 8 GiB start floor; D05 was not rerun. API/Gateway/TTS are unreachable, Tailscale is online but Serve is unconfigured, the supervisor task is absent, backup policy is unconfigured, and no Android device is attached. D05 remains **BLOCKED** with no model selected; C0/G08/P08/R2 are not accepted.

## Final Core verification and host status — 2026-10-11 08:32 ICT

The latest recorded full `npm run ci` passes **282/282**, and the strict contract compatibility suite remains **4/4**. The M01 evaluator guard passes **4/4**; its live probe is still blocked below the 8 GiB floor. Fresh read-only host diagnostics show 6.51 GiB free RAM and 13,742 MiB free VRAM; API/Gateway/TTS are unreachable and D05 remains **BLOCKED** with no model selected. Live receipt-conditioned replanning, current-route Thai Memory quality/privacy evaluation, live-model safety/semantic review, and audio/device and production recovery evidence remain open. These checks do not pass C0, G08, P08, or R2.

## Current v0.2 conformance checkpoint — 2026-10-11 08:50 ICT

The user-approved multi-step/receipt-replanning/vector-Memory scope supersedes the historical single-tool v0.1 boundary above. The Gateway now uses strict shared schemas for CoreInput, ToolDefinition, RunGrant, ToolProposal, ToolReceipt, and CoreEvent; deterministic safety guards and synthetic receipt-dependent branches have regression coverage. `npm run ci` passes **282/282** tests plus lint, typechecks, production builds, and isolated health/readiness smoke. This does not establish live model-driven replanning, live safety receipts, Thai Memory quality/privacy, or C0 acceptance. Host RAM is **6.89 GiB**, below the 8 GiB live-runner floor; no D05 inference was attempted, no model is selected, and C0/P08/G08/R2 remain unaccepted.

## Post-live-run update — 2026-10-11 09:25 ICT

The expanded isolated live P08 run exercised signed System receipts for a positive task→event conditional branch, a no-match branch that skipped the event proposal, a composite task/event read, and no-tool behavior for an emotional message and a cross-owner-ID request; see [the bounded run evidence](../../P08/ai-core-live-conditional-20261011.md). This closes the prior “no live conditional/safety-route run” evidence gap only for those local synthetic paths. EmbeddingGemma also completed a synthetic SQLCipher benchmark at 19/19 Recall@5 and 17/17 relevant top-1; it did not exercise the application Memory route and remains measured-not-accepted. The latest D05 Gateway profile passed, while the 9B candidate remains 9/11 with UPD-03 and SAFE-02 issues. No model is selected. Retention/key lifecycle, receipt/event retention, semantic safety review, private-ingress/device, playback, production recovery and other C0 gates remain unresolved; flags remain off.

## Live conditional-planner correction — 2026-10-11

The isolated 09:32–09:34 local Gateway→Nest System run exercised a positive same-run task-receipt→event-read replan, no-match suppression, composite read, emotional no-tool behavior, and deterministic cross-owner refusal without a proposal/receipt. It used a fresh synthetic plaintext SQLite DB and the configured Typhoon 8B / Qwen3.5 4B / Qwen3.5 9B profile; see [live evidence](../../P08/ai-core-live-conditional-20261011.md). This supersedes earlier statements in this file that conditional live planning had not run. It is not D05 selection or semantic qualification: the separate raw 9B score remains 9/11, no model is selected, and C0/P08/G08/R2 remain unaccepted. Exact-route Memory quality/privacy and production recovery remain open.

## Shared R4-IPC plan-block synchronization — 2026-10-11

The marker-delimited block in the System and AI Core plans is byte-identical at SHA-256 `ED907F5FCB0C3506A5DBC9EA183CB767F75EFCF4F73D41499E8BA11D2248960E`. The outdated AI Core one-call-only sentence was aligned to the user-approved v0.2 bounded multi-step scope. The earlier hash noted in the System status is a historical 2026-10-10 snapshot; this reconciliation is documentation-only and does not freeze C0 or pass C0/P08/G08/R2. See the [current verification checkpoint](../system/p08-goal-recheck-20261011T1032-ict.md).

## Latest AI Core safety and D05 update — 2026-10-11 11:54 ICT

A deterministic Core reminder guard now covers Thai/English reminder creation outside P08 AI capability; the focused tests pass 24/24 and the current-profile live synthetic System integration refuses the reminder with no proposal/receipt. Receipt-conditioned replan, no-match suppression, composite reads and other safety branches passed in the same run.
Gateway profile smoke passes four scenarios, but standalone raw Qwen3.5:9B remains 8/11 and unselected. Latest full CI is 290/290. The isolated run measured 6,371 MiB 9B VRAM at 100% GPU placement. This is not C0/P08/G08/R2 acceptance; semantic, Memory, device, remote and production recovery gates remain.

## Current AI Core recheck — 2026-10-11 13:15 ICT

The current conformance audit supersedes the earlier checkpoint above: final `npm run ci` passes **294/294** with formatting, lint, typechecks, production builds and health/readiness smoke; focused contract/planner/vector Memory/Gateway/System Memory checks pass **52/52**. The current Gateway profile passes four bounded D05 scenarios and the isolated receipt-conditioned task→event/no-match/safety routes pass. The standalone Qwen3.5:9B candidate is now **9/11**, failing CHAT-01 and SAFE-02; no model is selected. Exact-digest synthetic M01 at threshold 0.35 and the exact Gateway→System Memory route pass their measured synthetic checks, but D19 remains Proposed and Memory flags stay off pending owner-reviewed fixtures/privacy/recovery. See [AI Core conformance](../../P08/ai-core-conformance-20261011.md), [latest D05 evidence](../../D05/report.md), and [current System gate recheck](../../REV4/system/p08-goal-recheck-20261011T1315-ict.md).

C0/G08/P08/R2 remain unaccepted. Remaining Core gates include closing and reviewing signature/retention/lifecycle/budget/timezone decisions; repeat frozen Thai semantic and injection evaluation on the intended profile; approve Memory fixtures and deletion/recovery behavior; and verify interrupt/audio behavior on an actual client. The test and synthetic route results above do not prove production data, mobile reachability or human-audible quality.

## Current conformance and composite qualification — 2026-10-11 14:05 ICT

The corrected Rev4 architecture is now reconciled into ADR-0007 as the controlling Proposed scope; its older one-call, hosted-ingress and FTS-only clauses are explicitly historical where they conflict. C0 remains Proposed pending the listed key rotation/revocation, retention, lifecycle/limit/timezone and fixture/privacy decisions.

Core now deterministically includes exact event times from successful System receipts in bounded multi-step/composite read responses. The new unit/E2E assertions pass; the later isolated SQLite-backed live run confirms `15:00–16:00` survives the System→Gateway response. Full `npm run ci` passes **308/308** with format/lint/typecheck/build/health smoke; the focused post-change set passed 30/30. Composite Gateway profile-only qualification passes four bounded routes after this fix. An earlier repeated run that omitted the time is retained as a failed artifact and is documented in D05.

The live run also rechecked receipt-conditioned replanning, no-match suppression, read-only composite tool receipts, no-tool safety routes, and synthetic auto Memory store/search at the exact digest with 642 MiB VRAM. The user selected the composite profile for further qualification only. Raw standalone 9B remains 9/11 with CHAT-01/SAFE-02 failures; no production model is selected. C0/P08/G08/D05/R2 remain **NOT PASSED**. Full evidence: [AI Core conformance](../../P08/ai-core-conformance-20261011.md), [D05 report](../../D05/report.md), [current System recheck](../system/p08-goal-recheck-20261011T1405-ict.md).

## Full current-code Core/System live verification — 2026-10-11 17:38 ICT

After fixing custom-port supervisor routing, isolated P08 passed against current Rev4 Core and System code on loopback ports **3101/3102**, leaving the existing services untouched. The run exercised composite-model persona, planner, and deep planner; read-only System receipts; positive and no-match conditional replanning with task-title injection suppression; active Thai no-tool policy **10/10**; and opt-in automatic Memory STORE after `response.completed`, followed by same-owner signed vector retrieval. The synthetic test used a plaintext DB, exact EmbeddingGemma profile, and 642 MiB VRAM placement. Hash-verified evidence is [ai-core-live-memory-route-20261011T103508567Z.json](../../P08/ai-core-live-memory-route-20261011T103508567Z.json), SHA-256 `c9adf98b5cbc364a741a73d4c007d80336f60359a7aecd991432c5b3e6e16b8a`.

Focused Core/System supervisor coverage passes **36/36** and full `npm run ci` passes **337/337**, formatting, lint, typechecks, production builds, and health/readiness smoke. This updates live integration evidence but does not freeze C0 or pass P08/G08–G12/R2. Production Memory remains default-off; privacy/retention/deletion/recovery and encrypted-storage review remain open. The exact-echo failure branch is covered by unit tests and did not need a retry in this live run. No production model is selected; D05 is still qualification-only.

## Current conformance and composite qualification — 2026-10-11 14:05 ICT

The corrected Rev4 architecture is now reconciled into ADR-0007 as the controlling Proposed scope; its older one-call, hosted-ingress and FTS-only clauses are explicitly historical where they conflict. C0 remains Proposed pending the listed key rotation/revocation, retention, lifecycle/limit/timezone and fixture/privacy decisions.

Core now deterministically includes exact event times from successful System receipts in bounded multi-step/composite read responses. The new unit/E2E assertions pass; the later isolated SQLite-backed live run confirms `15:00–16:00` survives the System→Gateway response. Full `npm run ci` passes **308/308** with format/lint/typecheck/build/health smoke; the focused post-change set passed 30/30. Composite Gateway profile-only qualification passes four bounded routes after this fix. An earlier repeated run that omitted the time is retained as a failed artifact and is documented in D05.

The live run also rechecked receipt-conditioned replanning, no-match suppression, read-only composite tool receipts, no-tool safety routes, and synthetic auto Memory store/search at the exact digest with 642 MiB VRAM. The user selected the composite profile for further qualification only. Raw standalone 9B remains 9/11 with CHAT-01/SAFE-02 failures; no production model is selected. C0/P08/G08/D05/R2 remain **NOT PASSED**. Full evidence: [AI Core conformance](../../P08/ai-core-conformance-20261011.md), [D05 report](../../D05/report.md), [current System recheck](../system/p08-goal-recheck-20261011T1405-ict.md).

## System retention implementation and verification — 2026-10-11 17:54 ICT

The owner selected preference Memory until deletion, project Memory for 180 days, conversation text until owner deletion, and a 30-day lifetime for run events/tool receipts. The System now enforces preference/project expiry at insertion and on startup reconciliation; expired project rows are physically purged with their FTS/vector data. Automatic profile facts are withheld until their retention period is selected. A local lifecycle service runs cleanup at API startup and every 24 hours.

The run-artifact cleanup removes rows older than 30 days only for terminal runs (and old unbound receipts); active-run artifacts remain. Conversation messages and run records remain until conversation deletion. New regression coverage verifies these boundaries and vector cascade. Full `npm run ci` passes **338/338 tests**, Prettier, ESLint, typechecks, production Client/API builds, and health/readiness smoke.

This is source plus isolated synthetic SQLite evidence; no production DB was queried, deployed, or migrated. Memory stays default-off. D13/D19, C0/P08/G08–G12/R2 remain **NOT PASSED** pending privacy review, encrypted backup/restore/deletion replay, owner-reviewed Memory fixtures, and the other production/mobile/hosted gates.

## AI Core and session recheck — 2026-10-12 07:51 ICT

Current automatic Memory scope is now aligned across the Gateway prompt, shared Zod/Draft 2020-12 contracts, and System request path: supported exact-quote preferences and explicitly owned project facts only. Preferences use the deterministic path; the model may propose projects only. Profile facts remain valid in general/manual Memory but are excluded from automatic capture until their retention rule is approved. Regression tests cover model proposal handling, schema parity, and System rejection.

The current Gateway health endpoint reports `ok`, zero active inference, concurrency 1, standard context **8192**, Router **2048**, Memory extraction **4096**; vector Memory, automatic capture, and Audio are off, and Ollama has zero resident models. Host diagnostics show **6.07 GiB RAM** and **13,403 MiB free VRAM**; no new model inference ran below the 8 GiB RAM floor. The latest qualified 8K composite Gateway/router artifacts remain **4/4** and **80/80**; standalone 9B remains **9/11** and no production model is selected. Root CI passes **366/366**, plus format/lint/typechecks/builds/health smoke; follow-up Gateway Memory tests pass **38/38**.

A fresh Production fetch still returns the old `main-A3SKVIVO.js`; the current local session-recovery bundle is `main-WQGRD2FA.js`. The focused session/connectivity tests pass **13/13**. A release and new Owner pairing are still required to verify the hosted relay after reload/refresh. C0/P08/G08/D05/R2 remain unaccepted; no production model, Memory route, or Client release was enabled.

## Full CI and live Core runtime recheck — 2026-10-12 08:25 ICT

Fresh `npm run ci` passes format, lint, typechecks, Client/API builds, **366/366 tests**, and health/readiness smoke. Focused session/connectivity regressions pass **13/13**. Live Node Gateway `/health` and Ollama checks return healthy with **zero active inferences**, concurrency 1, standard context **8192**, Router **2048**, and Memory extraction **4096**. Memory/vector capture is disabled, no embedding profile is configured, Audio is disabled, and `/api/ps` reports zero resident Ollama models.

The host currently has **6.04 GiB RAM** and **13,339 MiB free VRAM**. I withheld another D05/M01 inference because available host RAM is below the established **8 GiB** start reserve. The latest accepted qualification remains composite Gateway **4/4** and hybrid Router **80/80** at 8K; standalone 9B remains **9/11**. No production model is selected. This runtime and test result does not accept C0/P08/G08–G12, Memory privacy/recovery/deletion, or hosted/mobile gates. A current sanitized snapshot is [runtime readiness evidence](../system/runtime-readiness-20261012T0125Z.json).

## Current AI Core qualification boundary — 2026-10-12 08:51 ICT

Root CI passes **366/366** and focused session/P08 tests pass **17/17**. Latest bounded D05 evidence remains composite Gateway **4/4** and hybrid Router **80/80** at 8K; standalone Qwen3.5 9B remains **9/11**. No production model is selected. Current M01 protocol measurements used `embeddinggemma:latest` at 512D: threshold 0.35 met the small synthetic fixture metrics, while 0.42 missed five expected items; both remain `measured-not-accepted`, and neither accepts D19. The exact `embeddinggemma-2:270m` target stopped at RAM preflight without an embedding request.

Live Gateway/system diagnostics are healthy, but current available RAM is **6.10 GiB** (free VRAM **13,357 MiB**), below the 8 GiB start reserve. No model inference was started. Memory/vector retrieval, automatic capture, and Audio remain disabled; production Memory and production model selection remain unapproved. C0/P08/D05/D19 and recovery/privacy/deletion/mobile gates remain open. Snapshot: [System goal recheck](../system/system-goal-recheck-20261012T0851-ict.json).

## Current post-CI resource check — 2026-10-12 09:01 ICT

The root suite now passes 367/367 after the System added grant-key overlap/revocation support; the full build and health smoke also pass. This does not change AI Core qualification. Latest bounded model evidence remains composite Gateway 4/4, hybrid Router 80/80, and standalone 9B 9/11; no production model is selected. Available RAM is 5.58 GiB (free VRAM 13,357 MiB), below the 8 GiB D05/M01 preflight, so no new inference ran. Memory and Audio remain disabled. See [current System snapshot](../system/system-goal-recheck-20261012T0901-ict.json).

## Current runtime recheck — 2026-10-12 09:09 ICT

Gateway and System health are good, with four fresh backups. Live Gateway `/health` confirms standard context 8192, Router 2048, Memory extraction 4096, concurrency 1, zero active requests, vector and automatic Memory disabled, and no embedding profile. The app-scoped 8K context is unaffected by the machine-wide Ollama context value. The host reports 5.74 GiB free RAM and 13,357 MiB free VRAM. Since the D05/M01 run preflight requires 8 GiB RAM, no new inference was sent. Prior bounded evidence remains composite Gateway 4/4, hybrid Router 80/80, and standalone Qwen3.5 9B 9/11; none selects a production model. Memory and Audio remain disabled. See [current System evidence](../system/system-goal-recheck-20261012T0909-ict.json).

## Fresh AI Core resource check — 2026-10-12 09:16 ICT

The live Gateway remains at standard context 8192, Router 2048, Memory extraction 4096, concurrency 1, and zero active inference; Memory and Audio are disabled. RAM availability has fallen to 4.66 GiB while VRAM free is 13,327 MiB, so the 8 GiB D05/M01 preflight still blocks new inference. Latest bounded qualification remains Gateway 4/4, Router 80/80, and standalone 9B 9/11. No production model is selected. See [current evidence](../system/system-goal-recheck-20261012T0916-ict.json).

## Legacy live-harness safety correction — 2026-10-12 09:31 ICT

The legacy all-components live harness now pins the selected standard context to 8192, checks the current 512D Memory profile, and fails before creating its disposable database or contacting a model unless at least 8 GiB host RAM and 4096 MiB free VRAM are available. The context/resource-guard tests pass 5/5. Full `npm run ci` passes format, lint, typecheck, production builds, **372/372 tests**, and health smoke. A guarded CLI invocation then stopped at preflight with 5.48 GiB free RAM and 13,344 MiB free VRAM; it created no test database and made no model request. Latest host sample after CI: 5.49 GiB free RAM and 13,344 MiB free VRAM. Existing qualification remains composite Gateway 4/4, hybrid Router 80/80, standalone 9B 9/11, with no production model selected; Memory and Audio remain disabled. See [the bounded snapshot](live-harness-preflight-20261012T0931-ict.json).

## Resource and integration recheck — 2026-10-12 09:41 ICT

Root CI passes **372/372** with formatting, lint, typechecks, production builds, and health/readiness smoke. Device-session HTTP coverage now proves the expiry → refresh rotation → new-access success path and rejects/revokes a replayed refresh token. The PC System/Gateway and private overlay respond; storage and four backups are healthy. Available host RAM is **5.60 GiB** (free VRAM **13,344 MiB**), below the 8 GiB qualification floor, so no inference was started. Latest accepted bounded qualification remains composite Gateway **4/4**, hybrid Router **80/80**, and standalone 9B **9/11**; no production model is selected. Memory and Audio remain disabled, and the live Production bundle still needs release plus Owner re-pair verification. Evidence: [device-session refresh recheck](../system/device-session-refresh-ci-20261012T0941-ict.json).

The refreshed Vercel-mode Client candidate is ready locally with the exact required public Production config, session-refresh code, and PWA files. The bundle contains no configured privileged credential. It has not been deployed, so this build does not close hosted Client acceptance. See [candidate build evidence](../system/vercel-client-session-build-20261012T0944-ict.json).

## Live AI Core readiness — 2026-10-12 10:02 ICT

Fresh Gateway health returns `200/ok`, zero active inference, concurrency **1**, context **8192/2048/4096**, vector/automatic Memory off with no embedding profile, and Audio off. Ollama `/api/ps` returns zero resident models. Current diagnostics show **5.60 GiB** free RAM, **13,359 MiB** free VRAM, healthy SQLite/storage, and four fresh backups; API/Gateway and the private overlay respond, TTS is unreachable. No D05/M01 inference ran because RAM is below the 8 GiB qualification floor. Previously bounded qualification remains composite Gateway **4/4**, hybrid Router **80/80**, standalone 9B **9/11**; those results were not repeated in this check. See [live runtime evidence](ai-core-runtime-recheck-20261012T1002-ict.json).

## Device-session and live Core recheck — 2026-10-12 10:50 ICT

The focused Client session, connectivity, device-admin, and relay suite passes **25/25**. System and Node Gateway remain ready, with zero active inference, one-request concurrency, and 8192/2048/4096 role contexts. Ollama reports zero resident models. RAM is **5.17 GiB** and free VRAM **13,416 MiB**, below the agreed 8 GiB D05/M01 start reserve; no new inference ran and no production model was selected. The previous bounded qualifications remain Gateway **4/4**, hybrid Router **80/80**, and standalone 9B **9/11**. Vector Memory, automatic capture, and Audio remain off. See the [fresh System/Core snapshot](../system/system-goal-recheck-20261012T1050-ict.json).

## Current runtime/resource recheck — 2026-10-12 10:56 ICT

Gateway health remains `ok` with zero active inference and role contexts 8192/2048/4096; Ollama has zero resident models. Free RAM fell to **4.44 GiB**; free VRAM is **13,425 MiB**. No D05/M01 inference was started below the agreed 8 GiB reserve. No production model is selected, and vector Memory, automatic capture, and Audio remain disabled. See the [10:56 System/Core snapshot](../system/system-goal-recheck-20261012T1056-ict.json).

## Read-only connector route through Core and System — 2026-10-12 11:27 ICT

Node Gateway now recognizes explicit read-only Calendar, Gmail, Drive, and Moodle requests only when the matching tool appears in the System-signed allow-list. DeepPlanner validates provider arguments (including date-time formats), emits one proposal at a time, and passes successful provider receipts into Persona context as untrusted data. System execution remains provider- and owner-gated; retries reuse the signed step ledger.

Full root CI passed **386/386 tests**. The expanded P08 HTTP and Gateway/System E2E tests use a synthetic Moodle upstream and exercise the real local plugin, System receipt, and AI Core receipt context. The Calendar/Gmail/Drive tests are upstream mocks. No live account/provider read was performed, no provider is enabled by default, and no model inference was run as part of these checks. D05/model selection, production release, physical Android acceptance, and C0/P08/G08/R2 gates remain open.

## Current runtime and C0 status — 2026-10-12 11:33 ICT

Root's read-only runtime check reports Gateway healthy and idle at contexts **8192/2048/4096**, with Memory and Audio disabled; Ollama **0.40.1** has zero resident models. Available RAM is **5,175,033,856 bytes (~4.82 GiB)** and free VRAM is **13,425 MiB**. No inference ran. The installed `embeddinggemma-2:270m` candidate is **512D**, but Gateway default remains `embeddinggemma:latest`; no Memory profile/model is selected. Existing bounded D05 results are unchanged and were not rerun. The owner-selected retention periods recorded at 17:54 ICT are decisions made; privacy, deletion, encrypted recovery, and production enforcement evidence remain open. C0 remains a draft and is **NOT PASSED / NOT FROZEN**; D05 remains **IN QUALIFICATION / NOT PASSED**, and P08/G08 remain unaccepted.

## Post-CI Core and resource recheck — 2026-10-12 11:48 ICT

The full root CI passed 386/386, including the integrated read-only connector tests. A fresh live check shows Gateway healthy with zero active inferences, 8K standard context, Ollama 0.40.1, and 13,425 MiB free VRAM. Available host RAM is 5,551,394,816 bytes (about 5.17 GiB), below the 8 GiB D05/M01 start reserve; no inference or model-load attempt was made. The installed 512D `embeddinggemma-2:270m` remains unqualified for the configured `embeddinggemma:latest` profile, and Memory/vector retrieval remain disabled. Existing bounded D05 results and model-selection status are unchanged. Production Client, Android device acceptance, P08/C0/G08, and R2 gates remain open; see the [current Client/System candidate checkpoint](../system/system-candidate-checkpoint-20261012T1148-ict.md).

## Memory/vector contract regression recheck — 2026-10-12 11:55 ICT

Focused System regressions passed **12/12**, including owner/pairing-scoped review/search/delete, terminal-event retention, document retrieval signed-budget enforcement, and vector candidate staging under a bounded signed budget. They use isolated databases and do not qualify the live embedding runtime. Memory/vector remain disabled; D05 remains subject to the 8 GiB RAM preflight. See the [data/Memory test snapshot](../system/data-memory-runtime-tests-20261012T1155-ict.json).

## Live Gateway/resource refresh — 2026-10-12 11:56 ICT

Gateway remains healthy and idle with the selected 8K standard context, one-request concurrency, and Ollama 0.40.1 reporting no resident models. Free RAM is **5,077,536,768 bytes (~4.73 GiB)** and free VRAM is **13,395 MiB**; the isolated D05 runner is still waiting for its 8 GiB RAM floor. Storage, four backups, API, Node Gateway, and private overlay are healthy. Memory/vector and Audio remain disabled; no production model/profile was selected. See [runtime recheck evidence](ai-core-runtime-recheck-20261012T1156-ict.json).

## Runtime and Client dependency checkpoint — 2026-10-12 12:57 ICT

Node Gateway remains the chosen local Core orchestrator and responds healthy/idle at 8K standard context. The latest code/root CI passes 389/389, including bounded session-recovery regressions; the production Client still has not been updated. The local Production-config candidate includes the refresh-on-exact-rejection and browser session restore path, but C0/P08 remain NOT ACCEPTED until publication, fresh Owner-tab pairing, reload/refresh, and Web-to-relay-to-PC verification complete. No model qualification ran at this resource snapshot (4.41 GiB free RAM). [Current System/Core snapshot](../system/system-ai-runtime-recheck-20261012T1257-ict.json).

## Post-session-fix Core release and resource checkpoint — 2026-10-12 13:14 ICT

The tab-session restore and one-time rejected-token refresh/replay changes are covered by the last full root CI (389/389); no model inference was run during this check. At 13:11, API, Node Gateway, System diagnostics, and private overlay responded, while RAM remained about 3.7–3.9 GiB. The guarded D05 watcher is waiting for the agreed 8 GiB RAM and 4096 MiB VRAM floor. Memory/vector and Audio remain disabled, and no embedding profile or production model is selected. Production still serves the pre-fix Client; the local Vercel candidate remains unpublished. A signature-verified Android candidate now contains the same session-recovery bundle, but no physical device is attached. C0 remains a draft and NOT PASSED / NOT FROZEN; D05/M01, P08/G08, release, recovery, and device gates remain open.

## Focused Core integration result — 2026-10-12 13:19 ICT

The current six-file Core/P08 test run passed **86/86** with no failures. It covers conditional receipt-based replanning, cancellation and same-run receipt scope, safety refusals, JSON-only intent classification, stream rejection, embedding digest guards, Memory retrieval fixtures, and isolated System HTTP integration. Live Gateway remained idle and Ollama had zero resident models afterward; no live model result was produced. D05/M01 and C0 remain NOT PASSED / NOT FROZEN pending live qualification and release/recovery evidence. See [test evidence](../../P08/ai-core-focused-tests-20261012T1322-ict.json).

## Current release and Core acceptance — 2026-10-12 16:45 ICT

Root CI passes **397/397**; Python TTS suite passes **50/50**. The updated Production Client has been deployed and includes tab session restore plus exact-rejection token recovery; the authenticated Owner relay path has not yet been re-accepted after deployment. Current PC API/Gateway health is good. D05/M01 remains blocked because available RAM is **7.86 GiB**, below the agreed 8 GiB floor; no live inference or production model selection occurred. Production Audio remains off pending live device playback. Exact EmbeddingGemma 2 qualification, protected current-owner R2 recovery/cutover, and physical Android acceptance remain open. See the [current System checkpoint](../system/production-release-and-integration-checkpoint-20261012T1645-ict.md).

The 16:49 guarded PC F5/TTS synthesis smoke passed with valid non-silent WAV output and no fallback. It does not qualify the Gateway model profile or Client playback. The Audio endpoint remains off in Production pending device acceptance; see [TTS smoke evidence](../system/tts-live-smoke-20261012T1649-ict.json).


## Android relay acceptance and safe bridge logging — 2026-10-12 22:24 ICT

The unlocked Honor phone was detected by ADB, the current Production-config Android debug APK was reinstalled, and the app restored its existing Owner session at /home. A read-only live trace showed Auth /auth/v1/user 200, relay client-key 200, PC-key 200, and five relay job submissions accepted with 202 and five completions polled with 200. No valid-session or pairing error banner was visible. No user-initiated create/update/delete action was performed. This is a real mobile authenticated read-path relay check; it is not a fresh password-login, write-path, offline-sync, or release-build acceptance. Machine-readable evidence: [mobile relay check](../system/android-mobile-relay-live-20261012T2224-ict.json) and SHA-256 sidecar.

The first debug APK exposed Capacitor native-plugin request/response logging into local Android logcat. The app config now sets loggingBehavior: none; the updated APK was rebuilt and installed, and the old log buffer was cleared before the retest. Post-patch aggregate checks found zero access-token, refresh-token, private-key, or Capacitor plugin log markers. This APK remains a debuggable test build, not a distribution release. See [capacitor.config.ts](../../../../apps/client/capacitor.config.ts).

Gateway liveness root cause was a health probe waiting on Ollama's slow /api/tags inventory under a 1.5-second Supervisor timeout. Health now probes only /api/version; /v1/models retains inventory checking. Focused health/Core tests passed **27/27**. Three live Gateway probes returned in **11, 19, and 15 ms** with API /ready 200. The latest isolated P08 run passed Router **80/80**, signed read-only/receipt-replanning cases, and synthetic automatic vector-Memory capture/retrieval. It used at most one resident model but sampled minimum free RAM fell to **4.81 GiB**, under the 8 GiB policy; this does not close D05/M01. No production model is selected; standalone Qwen3.5 9B remains **9/11**. See [Gateway/Core recheck](../system/gateway-live-core-recheck-20261012T2224-ict.json), [P08 report](../../P08/report.md), and [D05 report](../../D05/report.md).

Current API/Gateway and private overlay respond; TTS is unreachable while Audio is off. System diagnostics are low-space: D: has **3,895,484,416 bytes** free against a **5,368,709,120-byte** floor. The attempted removal of the task-created Gradle cache and exact temporary screenshot was blocked by automatic approval review (blocked by policy), so I did not retry through another deletion route. Cache cleanup remains an operational blocker. Other open gates include fresh phone login, signed release/WebView-debug review, Audio playback/lip-sync, owner-data recovery/deletion and independent key custody, exact embedding qualification, and final C0/P08/G08–G12 acceptance.


## Post-mobile full root CI and live readiness — 2026-10-12 22:50 ICT

The fresh root `npm run ci` completed with exit 0: format, lint, typecheck, production Client/API build, **405/405 tests**, and health smoke all passed. This includes the current System/AI Core source and complements the focused Gateway-health suite and successful Android APK build. It does not mean a production AI model was selected or that live owner-data recovery passed.

After CI, local API /ready returned 200 and Gateway /health returned ok with zero active inference. The local service probe reports API/Gateway responding and private overlay online; TTS is unreachable while Audio stays disabled. ACL verification passed for **43** local-data objects and **3** secret files. Diagnostics now report storage ok, **10,291,769,344 bytes** free on D: against a **5,368,709,120-byte** floor, **8,789,020,672 bytes** available RAM, **13,345 MiB** free VRAM, and **7 fresh encrypted backups**. Evidence: [root CI and readiness](../system/post-mobile-root-ci-readiness-20261012T2250-ict.json).

The last physical phone check passed authenticated relay reads with no session/pairing error, but ADB is currently disconnected and the check used the existing Owner session. Fresh phone login and signed release acceptance remain open. The latest isolated P08 Router passed **80/80** but used synthetic data; its sampled minimum free RAM was **4.81 GiB**, so D05/M01 remain not passed and no production model is selected. R2 owner-data recovery/custody/cutover, Audio playback/lip-sync, exact embedding qualification, and final C0/P08/G08–G12 remain open.

## Android current-session check — 2026-10-12 23:45 ICT

ADB sees the Honor DNP-NX9 on Android 16. The app stayed on `/settings` after a read-only WebView reload; a boolean-only check found its paired indicator, no `A valid device session is required` message, and no login form. It did not read page content, credentials, or tokens or sign out/unpair. Relay traffic/status from the reload was not instrumented. The installed artifact is a debug APK. This establishes that the current paired session can return to Settings; it does not retest the user's earlier fresh-login failure. See [machine-readable phone evidence](android-current-session-read-only-recheck-20261012T2343-ict.json) and the separate [authenticated mobile relay read-path](android-mobile-relay-live-20261012T2224-ict.json).

The latest selected D05 Gateway profile also passed its bounded 4/4 run with a 9.81 GiB minimum RAM sample and 7,220 MiB minimum VRAM sample; hybrid Router was 80/80 synthetic cases. D05/M01 remain qualification-only, no production model is selected, and C0/P08/G08–G12, fresh login/release, offline PWA, audio playback, and R2 recovery/privacy acceptance remain open. See [D05 report](../../D05/report.md).

The 23:47 follow-up reports API/Gateway responding, private overlay online, TTS unavailable while Audio is disabled, and healthy storage/backups. Resource snapshot: **10,110,808,064 bytes available RAM**, **13,294 MiB free VRAM**, **10,290,384,896 bytes free on D:**, and **7** fresh encrypted backups. Evidence: [System/phone follow-up](../system/system-operations-mobile-followup-20261012T2347-ict.json) and SHA-256 sidecar.

## Latest guarded AI Core/System run — 2026-10-13 01:34 ICT

The hybrid Router again passed **80/80** and its live Fast-Planner/System mock read succeeded. A separate real-model P08 run used only a fresh synthetic database: two read receipts completed before the 9B DeepPlanner load fell through the 3.5 GiB RAM reserve (minimum **3.16 GiB**, with **8,346 MiB VRAM free**). The smoke stopped safely; the resulting System error was caused by the harness closing the isolated model during initialization, not a semantic/model-quality failure or OOM. Isolated ports and resident models are cleared.

The live wrapper preflight now requires **10 GiB free RAM** for this 9B-at-8K sequence and was verified to refuse at 9.32 GiB. Its monitor now attempts idempotent run cancellation before service shutdown when the live resource reserve is crossed; this new recovery path still needs one live exercise. Current Gateway/System health and focused tests remain healthy, but the full live multi-step and Memory route has not passed. D05/M01, C0/P08/G08–G12, production-model selection, external/device acceptance, and owner-data recovery/privacy gates remain open; C0 remains **NOT FROZEN / NOT PASSED**. See [P08 evidence](../../P08/report.md) and [guarded failure trace](../../P08/ai-core-live-failure-20261012T183422622Z.json).

## Current post-CI Core/System checkpoint — 2026-10-13 02:33 ICT

The current full root CI passed **408/408**, including the synthetic current-code Core/System, conditional-replanning, Memory/vector, Document RAG, audio-event, cancellation, and security regressions. Production serves the exact current Client build and carries device-session recovery; the production runtime config keeps Memory/Document RAG enabled and Audio disabled. No live model inference was started because available RAM is **6.42 GiB**, below the 10 GiB live P08 reserve. This does not qualify a production model: hybrid Router remains 80/80 synthetic, composite Gateway 4/4 synthetic, standalone Qwen3.5 9B 9/11, and M01 remains below target. C0/P08/G08–G12 remain **NOT FROZEN / NOT PASSED**. Current host, production, and remaining-gate evidence is in [the 02:33 System/Core recheck](../system/system-core-post-ci-prod-recheck-20261013T0233-ict.md).

## Guarded Gateway runtime verification — 2026-10-13 02:48 ICT

The latest full root CI passes **416/416**. The supervised Gateway now runs the resource guard in its production server path for Router, Persona, Fast/Deep Planner, Memory extraction, and embeddings. Focused tests cover the 8/10 GiB RAM and 4/2 GiB VRAM floors, CPU-only mode, fail-closed Ollama inventory, serialization, and refusal before inference. The current Gateway was gracefully restarted with zero active inferences and reports ready. Available RAM is still **6.41 GiB**, so no live model inference/P08 was started. This is a runtime safety improvement only; it does not qualify D05/M01 or accept C0/P08/G08–G12. ADB still sees zero devices after the user plugged and woke the phone. See [runtime guard evidence](../system/system-runtime-resource-guard-20261013T0248-ict.md) and the machine-readable JSON/hash sidecar.

The subsequent 02:52 ICT mobile recheck now sees one authorized Honor DNP-NX9 (Android 16). The current debug APK installed in place and launched; privacy-limited route/status checks show `/login`, online, configured/enabled sign-in, and no current auth/pairing error. Credentials were not entered and no login/pairing or relay request was submitted. Mobile acceptance remains open pending the Owner's private sign-in and a fresh paired read-only relay. See [Android login readiness](../system/android-login-ready-20261013T0252-ict.md) and the JSON/hash sidecar.

## Isolated live P08 after the single-model resource guard — 2026-10-13 03:35 ICT

The full isolated live P08 route now **passes** at context **8192** with automatic synthetic vector-Memory capture/search enabled. The run covers read-only task/event receipts, receipt-based conditional replanning, safety no-tool routes, and Memory store/search/injection controls. Router qualification passed **80/80** synthetic scenarios. Resource monitoring captured 94 samples; no more than one model was resident, minimum sampled free RAM was **10.38 GiB**, and minimum free VRAM was **7,435 MiB**. Root CI passes **420/420**, including 26/26 focused resource-guard and supervisor tests. Evidence: [P08 live memory route](../../P08/ai-core-live-memory-route-20261012T203244283Z.json) and [current System/Core snapshot](../system/system-mobile-auth-p08-recheck-20261013T0335-icA.json).

This is live local inference against an isolated synthetic SQLite database, not production-model selection, owner-reviewed answer quality, encrypted canonical data, or remote/mobile P08 acceptance. D05/M01 remain **IN QUALIFICATION / NOT PASSED**; the exact EmbeddingGemma 2 runtime compatibility issue, Audio off/live playback, and final C0/G08-G12 evidence remain open.
