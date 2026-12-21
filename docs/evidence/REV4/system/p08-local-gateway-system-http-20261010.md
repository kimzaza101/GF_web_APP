# Rev4 P08 local Gateway-to-System HTTP integration evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local HTTP and signed read-tool integration passed with a fake model; G08 remains NOT PASSED**.

## Verified path

- Authenticated device pairing → conversation/message/run API → the actual Node Gateway HTTP server and `CoreRunner` → the actual `HttpSystemPort` → guarded Nest `/internal/rev4/execute-tool` → Ed25519 grant verification → local `AgendaExecutor`/SQLite → persisted receipt and R4-IPC events.
- Test DB and agenda task are synthetic and isolated under `.cache/test-dbs/`. The model provider is `FakeModelProvider`; no Ollama request, real inference, production data, or external network was used.
- Assertions verify one exact empty-argument `agenda.today.read` proposal, a signed and stored successful receipt containing the seeded owner task, the task in Core's persona context, one planner call, and a completed persisted run.
- A strict receipt-shaped `ContextComposer` regression test separately verifies agenda date/timezone, task due time, event local start/end, truncation flags, and the instruction/data boundary.

## Verification

- `npm run test:rev4:system`: **43/43 passed**.
- `npm test`: **135/135 passed**.
- `node --test infra/home-ai-gateway/test/pipeline-unit.test.mjs`: **11/11 passed** after the context-mapping follow-up.
- Typecheck, production build, health/readiness smoke, and storage diagnostics are recorded in the P12 reports.

## Follow-up found at the Gateway/System boundary

- System's strict agenda receipt uses `agenda_date`, `timezone`, task `due_date`/`due_at_local`, event `start_at_local`/`end_at_local`, and category-specific `truncated` flags per `Rev4AgendaTodayDataSchema`.
- Gateway `ContextComposer` now maps those receipt fields into persona context and tells the model that agenda and memory text are user-controlled data, not instructions. A focused regression test covers the exact receipt shape. This closes the local source-level date/time presentation mismatch only; no live-model response-quality claim follows from the fixture test.

## Limits

- This is fake-model local integration plus receipt-mapping unit coverage, not D05 model qualification, live Core/model behavior, private-overlay/cellular access, physical mobile acceptance, or R2 production-data proof. G08 remains **NOT PASSED**.
