# Rev4 P09 local write-executor hardening evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local executor validation and retry-safety slice verified; AI write tools and G09 remain NOT PASSED**.
- Data: isolated synthetic SQLite fixtures under ignored `.cache/test-dbs/`; no live user database or production data was opened.

## Implemented

- Task, event, and note writes validate against the shared strict contract schemas and reject unknown/owner-supplied fields before repository mutation.
- Event creation requires an explicit offset-aware start time, checks end-time ordering, and no longer invents a start time or one-hour duration. An omitted end time remains open-ended and is returned by the owner's day query.
- Update/complete operations require an explicit positive `expected_version`; patch fields are strictly allow-listed and validated before the repository call.
- Task-create retries hash the normalized payload with SHA-256. An exact key/payload retry returns the same task; reusing that key with a changed payload returns `IDEMPOTENCY_CONFLICT`.
- A separate System-side draft helper computes a canonical SHA-256 action fingerprint bound to owner UUID, run UUID, exact write tool, JSON arguments (including `expected_version`), and canonical UTC expiry. It rejects non-JSON values, cycles, accessors, hidden fields, and oversized input; fingerprint comparison uses `timingSafeEqual`.

## Verification

- `npm test`: **135/135 passed**; its pretest builds the shared contracts, behavior package, and API.
- `npm run test:rev4:system`: **43/43 passed**.
- `node --test infra/home-ai-gateway/test/pipeline-unit.test.mjs`: **11/11 passed**, including strict System agenda receipt mapping.
- `scripts/rev4-p09-confirmation.test.mjs`: **5/5 passed** for key-order stability, binding changes, fail-closed comparison, invalid JSON rejection, and accessor safety.
- Targeted ESLint and Prettier checks passed for changed source/tests/docs; `git diff --check` passed with only the repository's LF/CRLF normalization warnings.

## Limits

- `WriteToolExecutor` remains a direct local class used by tests; it is not registered as a client or AI execution route and is not in the v0.1 AI allow-list.
- This fingerprint is not a credential, signature, replay defense, one-time ledger, or authorization decision. No confirmation route/UI or executor/AI integration exists. A frozen confirmation contract, consumed-once state, accepted AI write policy, external-provider idempotency, and live application use remain open. Writes are still not exposed to AI; these tests do not pass G09.

## Draft confirmation fingerprint update (2026-10-10)

`apps/api/src/local-data/write-confirmation-hash.ts` now implements a pure canonical JSON SHA-256 fingerprint over owner, run, tool, exact arguments (including optimistic version), and canonical UTC expiry, plus timing-safe comparison. It rejects accessors, hidden fields, cycles, non-JSON values, invalid identifiers/tool names/timestamps, and oversized input. The helper is not registered in Nest or called by `WriteToolExecutor`/AI; because it is an unkeyed fingerprint, it is not proof of user approval or a replay-safe confirmation flow.

- `scripts/rev4-p09-confirmation.test.mjs`: **5/5 passed**.
- Latest aggregate suites after this addition: `npm test` **167/167** and `npm run test:rev4:system` **72/72**.
- Still required before any AI write: server-owned proposal state, user-visible confirmation bound to authenticated owner/run, expiry and consume-once behavior, durable reconciliation/idempotency policy, frozen contract/policy, and G09 acceptance. No write route was added.
