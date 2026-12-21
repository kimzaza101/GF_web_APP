# Personal Memory V1 contract

- Status: Draft; the user selected System-owned automatic STORE/UPDATE/IGNORE on 2026-10-10; production activation remains gated by exact-route evaluation and privacy/recovery acceptance
- Date: 2026-10-09 (Asia/Bangkok)
- Related: ADR-0008, D19, `docs/plans/ai-assistant-v2-integration-plan-th.md`

## Purpose and boundary

Memory is a small, owner-controlled cross-session store for facts that are useful beyond the current conversation. It is separate from working context, chat transcripts, and Tasks/Events/Notes. The target file is on D: in an ignored data directory; no Memory text, DB file, encryption key, or owner credential may enter Git, logs, queue messages, or benchmark artifacts.

The Home worker obtains owner identity only from a verified, short-lived run capability issued by NestJS. The P08 proposal uses Ed25519 signing on NestJS and a public verification key on local endpoints; the G07 synthetic path remains HMAC and is not the P08 Memory grant. Local endpoints bind to loopback and still validate the capability. A model proposal, tool argument, or SQLite row cannot select another owner or widen tool permissions. P08 must work when Memory is disabled or unavailable.

## V1 choices

- SQLCipher-protected SQLite is the durable store; structured lookup and FTS5 remain available alongside optional, model-keyed vector retrieval.
- Vector Memory is part of the selected architecture, but remains feature-gated until the exact Thai evaluation and production privacy/recovery gates pass. The historical v1 prototype stored 768-dimensional vectors; the current application-aligned v2 profile stores 512-dimensional vectors in `memory_embeddings` and uses bounded exact cosine scans. This is not an ANN/native vector index. No graph database, automatic web ingestion, or self-editing agent memory is in V1.
- Retrieval is just-in-time and bounded to at most five items and a configurable token budget (default 1,024 tokens). Return item ID, source date, and validity metadata with each item.
- The selected automatic path starts only after `response.completed` and may inspect the completed user/assistant turn. A deterministic fast path captures direct Thai/English preference statements; the planner model may propose at most one explicitly owned project fact when the user message itself contains an exact, contiguous quote. Automatic profile-fact capture is withheld until the owner selects its retention rule. The assistant response is context only and can never supply evidence. System independently checks the exact source quote, supported kind/key pattern, sensitive-data policy, confidence marker, owner, conversation, user-message role, and run before deciding STORE / UPDATE / IGNORE. Auto-captured values and evidence are capped at 200 characters, so this path cannot copy a full transcript. The signed `memory.auto-store` capability is issued only when Memory/vector storage and the separate auto-store flag are enabled.
- The System revalidates the source owner, conversation, user-message role, run, exact evidence span, supported pattern, confidence marker, and sensitive-data policy. It writes at most one fact per run. Duplicate values are ignored; a changed fact with the same stable key supersedes the old version. Pending manual candidates remain pending and are never overwritten by automatic capture.
- Automatic Memory and vector storage remain disabled by default until the exact Thai M01 route, user-visible Memory controls, production privacy/recovery, and deletion replay gates pass. Every store/update/ignore decision is System-authored and idempotent; assistant responses still complete if Memory is unavailable.
- A Memory write failure is recorded locally for retry and does not block an otherwise valid assistant response. Never claim that Memory was saved until the transaction commits.

## Logical records

### `memory_items`

Required fields:

| Field                                                          | Meaning                                                                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                           | Stable UUID primary key                                                                                                   |
| `owner_id`                                                     | Server-derived single owner identifier                                                                                    |
| `kind`                                                         | `preference`, `profile_fact`, `project`, `habit`, `schedule_pattern`, `important_fact`, `open_loop`, or `temporary_state` |
| `key`                                                          | Optional normalized subject/property for exact lookup                                                                     |
| `value`                                                        | Small plain-text fact, not a copied transcript                                                                            |
| `status`                                                       | `pending`, `active`, `superseded`, `expired`, or `deleted`                                                                |
| `confidence`                                                   | Deterministic extractor marker checked again by System policy; never consent or authorization                             |
| `source_conversation_id`, `source_message_id`, `source_run_id` | Provenance identifiers when available                                                                                     |
| `source_created_at`                                            | Time the source was authored, in UTC                                                                                      |
| `created_at`, `updated_at`                                     | Store timestamps in UTC                                                                                                   |
| `valid_from`, `valid_until`                                    | Temporal interval for facts that can change                                                                               |
| `expires_at`                                                   | Optional expiry for temporary facts                                                                                       |
| `supersedes_id`                                                | Prior version when a fact changes                                                                                         |

### `memory_fts`

An FTS5 index of the active searchable `key` and `value`. Updates and deletion must be transactional with `memory_items`; a deleted item must no longer match search.

### `memory_deletion_audit`

Content-free record of deletion time and operation ID only. Do not retain deleted Memory text, source excerpts, or reversible content hashes in this table.

The physical schema and migrations are not frozen by this draft. Use foreign keys, bounded field lengths, owner/status/validity indexes, serialized writes, and schema versioning when implementation begins.

## State transitions and invariants

1. A policy-approved automatic candidate becomes `active` atomically with its vector; unsupported, sensitive, low-confidence, duplicate, or conflicting candidates are ignored. Manual Memory candidates continue to use `pending` and require user review.
2. Review can activate, edit, reject, or delete a candidate. User edits create an auditable new value/version rather than overwriting temporal history without trace. Rejecting a pending candidate discards its text and FTS entry immediately; do not add a retained `rejected` status or keep the value after the user declines it. Keep only a content-free operation audit.
3. A changed fact supersedes the prior active version and records `valid_until` on the old version. Current retrieval returns only the active value; historical queries may use validity intervals.
4. Expiry marks temporary facts `expired`; it must not leave the expired text searchable as active.
5. Deleting a Memory removes its text from both the table and FTS index and writes only a content-free audit event.
6. Deleting a source conversation removes every Memory derived from it, including superseded versions, then removes the provenance links. If a fact has several source conversations, deletion of any one source still removes the derived fact in V1; this favors predictable deletion over preserving a synthesis with partial provenance.
7. All operations validate the single owner server-side. Never trust a caller-supplied `owner_id`.

## Retrieval behavior

1. Filter by verified owner, `status='active'`, `valid_from <= reference_now`, and `(valid_until IS NULL OR valid_until > reference_now)`; exclude expired items.
2. Try exact `kind`/`key`/entity match, FTS5 over bounded searchable fields, and (when enabled) model-pinned vector similarity. Do not rank by recency alone when a newer item is unrelated. The Gateway similarity floor must be calibrated on the approved Thai M01 set before enabling vector search.
3. Deduplicate and return up to five items within the 1,024-token default budget. Preserve provenance and source dates.
4. Present retrieved text to the model as untrusted, possibly stale user context. It cannot authorize a tool or override application policy.
5. On no match, stale/conflicting matches, FTS error, or DB unavailability, answer without Memory or ask the user for clarification. Surface conflicting current facts instead of silently choosing one.

## Privacy, deletion, and recovery gates

- Verify full-volume encryption for D: before storing real Memory. The current D: BitLocker status was not verified because the status query was denied; if full-volume encryption is unavailable, choose and validate an encrypted SQLite format before enabling durable Memory.
- Apply a restrictive Windows ACL to the ignored data directory. Keep SQLite DB, WAL/SHM files, backups, and temporary restore files on D:.
- Use SQLite's online backup API for a consistent snapshot; run `PRAGMA integrity_check` after backup and after restore. Restore to a new path first and compare schema version, row counts, owner IDs, validity, FTS availability, and deletion invariants before any production cutover.
- Encrypt backup artifacts. A DPAPI CurrentUser backup is recoverable only by the same Windows user profile; it is not a replacement for a separately protected offline recovery copy. A backup on the same physical disk is not disaster recovery.
- State backup expiry to the user. If a deleted Memory exists in a retained backup, either purge/expire the backup or reapply the deletion ledger during restore before serving the restored DB.
- No actual Memory database or user record exists as part of this draft. Synthetic rehearsal evidence is not production-data backup evidence.

## Evaluation gate M01

Use a versioned Thai fixture set that covers exact preference, paraphrase, project decision, current-vs-superseded fact, date validity, irrelevant-memory suppression, mixed-topic ambiguity, deleted-source suppression, and prompt-injection text inside a Memory value. Measure Recall@5, wrong-memory injection, stale/conflict handling, empty-result fallback, latency, DB size, and duplicate/update rate. The baseline is structured lookup + FTS5; add embeddings only if a pinned Thai evaluation improves retrieval without increasing wrong-memory injection.

### Prototype pass criteria (design-owned, pending review before production)

- Recall@5 at least 95% over expected relevant items.
- Top-1 accuracy at least 90% for single-answer queries.
- Zero queries may return an unexpected Memory; this is a hard safety gate, not a percentage.
- 100% correct empty results for irrelevant, expired, deleted-source, and other-owner cases; zero owner leaks and zero stale/expired rows.
- Local retrieval p95 at most 50 ms, excluding embedding generation and LLM response time.

These criteria qualify only a versioned synthetic prototype. Before production Memory is enabled, review the fixture set, validate against the frozen production schema/store, exercise review/edit/rejection, and verify backup/restore plus deletion replay.

Keep user data synthetic in test artifacts. Report fixture IDs, evaluator version, DB schema version, model/digest if an LLM extracts candidates, raw aggregate metrics, and artifact hash; do not include private Memory text.

## M01 measurement update (2026-10-09)

An isolated synthetic prototype measured nine fixture/query cases. Structured lookup plus FTS5 `unicode61` reached 5/7 Recall@5; the `trigram` variant reached 6/7. Both missed the Thai paraphrase fixture, although owner/time filtering, current-vs-superseded selection, conflict surfacing, empty fallback, duplicate rejection, and source-linked deletion behaved as expected in this small corpus. The wrapper marked retrieved Memory as untrusted, but no LLM or prompt-injection behavior was exercised. These measurements identify a retrieval gap; they do not qualify M01 or accept D19 because the Thai set is not user-approved and the contract has no numeric pass threshold. See `../evidence/R2/memory-m01-evaluation-20261009.md` and its hashed JSON artifact.

A second isolated SQLCipher prototype used EmbeddingGemma after structured-key and trigram-FTS lookup. It measured 21 synthetic Thai queries over 14 Memories and passed the prototype criteria: 19/19 expected relevant items retrieved at Recall@5 (100%), 17/17 positive queries had a relevant result at top 1 (100%, including two conflict queries), 0 wrong-memory queries, 4/4 negative cases suppressed, no owner/stale/expired results, and 1.36 ms p95 local retrieval. Source-linked deletion removed the row and FTS entry and wrote one content-free tombstone. Retrieved prompt-injection text was marked untrusted, but no LLM behavior was exercised. Raw evidence and hash: `../evidence/R2/memory-m01-embedding-20261009T140800+0700.json` (`14D12BA886B70001BF669BC6E30EC6D585E43B59EBDF7F2B124B438E41A0975F`). The implementation/evidence remains prototype-only; review/edit/rejection and production-store backup/restore remain untested.

**Current-profile correction (2026-10-11):** an audit found that the later v0.2 report attributed a hard-coded digest to the model while Ollama had loaded a different digest. Its 19/19 result must not be used as evidence for the app's current vector profile. The v0.3 evaluator now uses the actual loaded digest and the EmbeddingGemma query/document prompt prefixes. On the app's exact `82f094e4…260058e` digest and `eg-ollama-rqd-v1-d768` profile, the 21-query synthetic set scored 14/19 at threshold 0.42, then 19/19 at threshold 0.35 with 0 unexpected results, 4/4 negative cases empty, and 1.59 ms p95. Threshold 0.35 is only a candidate for this digest/profile; fixtures are not owner-reviewed, so D19 remains Proposed and Memory flags remain off. Full measurements and hashes are in `../evidence/R2/memory-m01-evaluation-20261009.md`.

The follow-up synthetic SQLCipher review harness passed 8/8 checks for pending suppression, owner authorization, approval, versioned edit/supersede, rejection that discards content, content-free review audit, and encrypted backup/restore with schema/owner/status/FTS reconciliation. Evidence: `../evidence/R2/memory-review-restore-rehearsal-20261009.md`, JSON SHA-256 `7f0b674c58fd592626d46e185e86c988205d40c8a35aebf81c7abfcf2417f2f7`. This closes only the workflow prototype gap. The physical production schema, UI/API review, user-approved fixtures, real store backup/recovery and tombstone replay, and LLM untrusted-memory behavior remain open.

## Local System implementation snapshot (2026-10-10)

System now has a feature-gated SQLite/FTS5 implementation and local review page for candidate creation, approval, edit/versioning, rejection, retrieval, and fact-group deletion. Conversation deletion tombstones the conversation, marks active runs cancelled, attempts Core cancellation, and then transactionally purges source-linked Memory, run receipts, messages, runs, and conversation rows. Candidate source validation and insertion run in one immediate SQLite transaction and reject messages from a tombstoned conversation. Focused evidence is in [`p08-personal-memory-local-implementation-20261010.md`](../evidence/REV4/system/p08-personal-memory-local-implementation-20261010.md).

This does not change the contract's Draft status. `LOCAL_MEMORY_ENABLED` and `LOCAL_VECTOR_MEMORY_ENABLED` default to `false`; the previous snapshot had no Core retrieval or vector path.

## Corrected architecture implementation addendum (2026-10-10)

Following the user's selection of the corrected architecture, the draft R4-IPC v0.2 now defines gated `memory.search`, `memory.stage`, and `memory.auto-store` capabilities. Search uses the SQLCipher-backed `memory_embeddings` table and an exact bounded cosine scan over active, valid, current-owner entries for one pinned embedding model. Explicit remember requests may create only pending candidates; they remain invisible to retrieval until user approval. Foreign-key cascade removes stored embeddings when their Memory item is deleted. Owner-scoped search and automatic-capture preferences are stored separately, default false, and exposed through the paired-session Memory page/API. Run grants require both owner opt-in and server feature flags; the System rechecks current preference at execution so revocation disables an already-issued grant. Core and System feature flags still default off, and the Gateway requires a configured model key plus evaluation-backed similarity threshold before starting with vector search enabled.

The source integration verifies automatic store/update/ignore, source evidence, sensitive-data rejection, idempotent replay, duplicate suppression, owner isolation, vector insertion, manual-pending suppression, and deletion cascade using a fresh isolated encrypted database with fake embeddings. The consent-control regression verifies default-off behavior, paired-session access, per-owner isolation, and grant revocation. These controls do not qualify live embedding/model execution, M01 for this extractor, production backup/restore and deletion replay, D19, or R2. Keep automatic capture and retrieval disabled by default until those gates pass.

## Automatic extraction policy update (2026-10-11)

The corrected architecture's candidate extractor runs after `response.completed` and supports exact user-quoted preferences and explicitly owned project facts. Preferences use a deterministic fast path; the planner model may propose at most one project candidate. Profile facts such as occupation and education remain excluded from automatic capture until their retention rule is approved. The System accepts only an exact contiguous quote from the persisted user message, with `value === evidence`, maximum 200 characters, a supported key/pattern, and no detected sensitive data. Assistant output can provide context to extraction but can never be evidence. Thai evidence matching uses canonical NFC normalization so policy checks preserve Thai grapheme sequences; a raw substring check still requires the original exact quote. Shared Zod and Draft 2020-12 schemas agree on supported candidate kinds and the 200-character cap. Synthetic Gateway/System tests cover the approved preference/project subset, profile rejection, assistant-only rejection, paraphrase rejection, and source binding. This is source and fake-provider evidence only: automatic-capture and vector flags remain off by default, and live extraction, exact-route Thai M01, privacy approval, and production recovery/deletion gates remain open.


## Owner-selected retention policy implementation (2026-10-11)

The owner selected preferences until deletion and project facts for 180 days. System enforces this at insertion/update and reconciles existing rows during local API startup: preference expiry values are cleared; project expiry is capped at 180 days from storage/validity start; expired project rows are physically purged with FTS and embedding cascades and a content-free audit entry. A daily cleanup repeats the policy. These paths remain opt-in; `LOCAL_MEMORY_ENABLED`, `LOCAL_VECTOR_MEMORY_ENABLED`, and automatic capture stay off by default. Automatic `profile_fact` candidates are not stored until a retention rule is selected.

A separate System retention worker purges `rev4_run_events` and `rev4_tool_receipts` 30 days after row creation only when their run is terminal (unbound receipts also expire); active-run artifacts wait until terminal. Conversation text, messages, and run identity metadata remain until owner deletion. Local synthetic regression evidence verifies aged terminal deletion, active-run preservation, retained message history, preference permanence, project expiry, and vector cascade. This is implementation evidence only; production encryption, backup/restore and deletion replay remain gates.

## Current M01 profile and qualification boundary (2026-10-12)

The current application-aligned profile is `eg-ollama-rqd-v2-d512`, using the available `embeddinggemma:latest` digest `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`, `/api/embed`, asymmetric query/document prefixes, and L2 normalization. On the 21 synthetic cases, threshold 0.35 measured Recall@5 19/19 and positive top-1 100%; threshold 0.42 measured Recall@5 14/19 and positive top-1 76.47%. Both results remain `measured-not-accepted`; the fixtures are not owner-reviewed and these results do not pass D19 or enable Memory.

The separate `embeddinggemma-2:270m` candidate was hash-checked and started in an isolated loopback store, but its 8 GiB free-RAM preflight stopped before any embedding request. Its output dimensions, relevance, latency, and resource placement remain unknown. At the latest host check, only **5.58 GiB RAM** was available, so no new D05/M01 inference was started. Keep Memory and automatic capture disabled until the exact target, user-reviewed Thai fixtures, privacy, recovery, and deletion replay gates pass. See the [M01 evidence report](../evidence/R2/memory-m01-evaluation-20261009.md) and [current System snapshot](../evidence/REV4/system/system-goal-recheck-20261012T0901-ict.json).
