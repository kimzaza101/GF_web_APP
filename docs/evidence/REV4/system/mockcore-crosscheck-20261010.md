# Rev4 System ↔ Node Core mock cross-check — 2026-10-10

- Status: **PASS for this synthetic C0 slice only; C0 remains NOT PASSED**
- User decision: Node Gateway selected as the single Core orchestrator (D21).
- Command: `npm run test:rev4:c0:system`
- Result: API TypeScript build passed; the Node test passed **1/1**.

## Checked path

The test invokes the compiled `Rev4RunsService` System-side caller, which sends a text `agenda.today.read` run to the Node Gateway's real loopback HTTP/NDJSON endpoint. The Gateway uses `FakeModelProvider` and `FakeSystemPort`; the test asserts one read-only tool execution, the typed proposal, monotonic event sequence, matching run ID, terminal `completed`, and no audio or memory events.

The test binds an ephemeral listener to `127.0.0.1` and uses a test bearer token. It performs no external network access.

## Limits

This is a fake-only adapter/stream cross-check. `FakeSystemPort` replaces the NestJS `Rev4SystemPortController` and real `AgendaExecutor`; it does not prove controller authentication, grant signature verification, local SQLite behavior, full event-payload JSON Schema validation, a private overlay route, or live model behavior. Audio and memory remain outside the tested slice. The result does not freeze R4-IPC, pass C0, change R2, or release P08/G08.
