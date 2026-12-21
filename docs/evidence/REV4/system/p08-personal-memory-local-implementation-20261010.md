# P08 Personal Memory local System implementation

> **Historical scope note (2026-10-10):** This report records the earlier System-only FTS5 Memory implementation. The user later selected vector Memory; its opt-in R4-IPC v0.2 integration, embedding table, exact cosine route, and current test evidence are recorded in [`../../P08/ai-core-followup-20261010.md`](../../P08/ai-core-followup-20261010.md). The old “not connected/no vector decision” statements below describe this report's snapshot only.

- Checked: 2026-10-10 (Asia/Bangkok)
- Scope: source and isolated HTTP-test evidence for the opt-in Personal Memory feature in the local System API and Ionic client.
- Status: local implementation evidence only. The Personal Memory V1 contract and D19 remain Draft; this report does not pass C0, G08–G12, or R2.

## Implemented surface

- Shared request/response contracts define bounded Memory candidate, review, list, and operation payloads in `packages/contracts/src/personal-memory.ts`.
- `PersonalMemoryRepository` stores owner-scoped records and FTS5 entries in the local SQLite database. It supports pending candidates, approval, versioned edit/supersede, rejection that removes the candidate text, temporal filtering, search, fact-group deletion, and content-free deletion audit.
- Candidate source validation and insertion run in one immediate SQLite transaction. When a source conversation is specified, it must belong to the authenticated owner, remain live, and contain the cited user message/run. This prevents a concurrent conversation deletion from leaving a new candidate behind.
- `PersonalMemoryController` requires an authenticated paired-device session and `LOCAL_MEMORY_ENABLED=true`; owner identity comes from the verified server-side session. The feature is disabled by default.
- Conversation deletion marks the conversation before cleanup, cancels active runs, then transactionally purges source-linked Memory, receipts, messages, runs, and the conversation. The source-deletion path is covered through the System HTTP test.
- The Ionic Memory page supports local review and management when enabled. Client and server feature gates are separate; a client flag alone cannot enable the server API.

## Verification

- `scripts/rev4-memory-system.test.mjs` passed **1/1** in the latest root CI and System suite.
- The HTTP test covers disabled-by-default behavior, rejection without paired authentication, strict input, forged source rejection, owner isolation, approval/edit/versioning/rejection, temporal search, deletion/audit, conversation source purge, and rejection of a late candidate for a tombstoned conversation.
- The full repository CI passed **179/179** root tests; `npm run test:rev4:system` passed **84/84** on 2026-10-10.

## Boundaries

- Memory is not connected to AI extraction, Core retrieval, run grants, or the R4-IPC v0.1 `memory.candidate` capability.

> **Superseded implementation snapshot:** The corrected R4-IPC v0.2 follow-up later added gated vector retrieval and post-`response.completed` automatic preference STORE/UPDATE/IGNORE under a separate signed capability. This report remains evidence for the manual-review System API only; see [`../../P08/ai-core-followup-20261010.md`](../../P08/ai-core-followup-20261010.md).
- V1 uses SQLite/FTS5; no vector index is used by this feature. Vector Memory remains a separate decision and evaluation gate.
- Production use remains disabled pending contract review, D: volume/ACL verification, production-shaped store and migration checks, protected recovery-key custody, backup/restore and rollback, restore-time deletion replay, and user-approved Memory evaluation.
- Tests use isolated synthetic databases and fixtures. They do not prove physical-device behavior, hosted data migration, production recovery, or LLM prompt-injection resistance.

See [Personal Memory V1 contract](../../../contracts/personal-memory-v1.md), [R2 Memory evaluation](../../R2/memory-m01-evaluation-20261009.md), and the [System component audit](system-component-audit-20261010.md).
