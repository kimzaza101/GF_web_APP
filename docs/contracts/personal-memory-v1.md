# Personal Memory V1 contract

- Status: Draft; Codex owns design, user approval required before durable Memory is enabled
- Date: 2026-10-09 (Asia/Bangkok)
- Related: ADR-0008, D19, `docs/plans/ai-assistant-v2-integration-plan-th.md`

## Purpose and boundary

Memory is a small, owner-controlled cross-session store for facts that are useful beyond the current conversation. It is separate from working context, chat transcripts, and Tasks/Events/Notes. The target file is on D: in an ignored data directory; no Memory text, DB file, encryption key, or owner credential may enter Git, logs, queue messages, or benchmark artifacts.

The Home worker obtains owner identity only from a verified, short-lived run capability issued by NestJS. The P08 proposal uses Ed25519 signing on NestJS and a public verification key on local endpoints; the G07 synthetic path remains HMAC and is not the P08 Memory grant. Local endpoints bind to loopback and still validate the capability. A model proposal, tool argument, or SQLite row cannot select another owner or widen tool permissions. P08 must work when Memory is disabled or unavailable.

## V1 choices

- SQLite is the only durable store; structured lookup plus FTS5 is the retrieval baseline.
- No vector index, graph database, automatic web ingestion, or self-editing agent memory in V1.
- Retrieval is just-in-time and bounded to at most five items and a configurable token budget (default 1,024 tokens). Return item ID, source date, and validity metadata with each item.
- Extracted facts become `pending` candidates. An explicit “remember this” instruction may activate a validated item but must produce a user-visible confirmation of the exact saved meaning. Other inferred preferences require review before activation.
- A Memory write failure is recorded locally for retry and does not block an otherwise valid assistant response. Never claim that Memory was saved until the transaction commits.

## Logical records

### `memory_items`

Required fields:

| Field | Meaning |
|---|---|
| `id` | Stable UUID primary key |
| `owner_id` | Server-derived single owner identifier |
| `kind` | `preference`, `profile_fact`, `project`, `habit`, `schedule_pattern`, `important_fact`, `open_loop`, or `temporary_state` |
| `key` | Optional normalized subject/property for exact lookup |
| `value` | Small plain-text fact, not a copied transcript |
| `status` | `pending`, `active`, `superseded`, `expired`, or `deleted` |
| `confidence` | Extractor signal for review ordering only; never consent or authorization |
| `source_conversation_id`, `source_message_id`, `source_run_id` | Provenance identifiers when available |
| `source_created_at` | Time the source was authored, in UTC |
| `created_at`, `updated_at` | Store timestamps in UTC |
| `valid_from`, `valid_until` | Temporal interval for facts that can change |
| `expires_at` | Optional expiry for temporary facts |
| `supersedes_id` | Prior version when a fact changes |

### `memory_fts`

An FTS5 index of the active searchable `key` and `value`. Updates and deletion must be transactional with `memory_items`; a deleted item must no longer match search.

### `memory_deletion_audit`

Content-free record of deletion time and operation ID only. Do not retain deleted Memory text, source excerpts, or reversible content hashes in this table.

The physical schema and migrations are not frozen by this draft. Use foreign keys, bounded field lengths, owner/status/validity indexes, serialized writes, and schema versioning when implementation begins.

## State transitions and invariants

1. New extraction creates `pending`, unless the user explicitly asked to remember the fact and the candidate passes validation.
2. Review can activate, edit, reject, or delete a candidate. User edits create an auditable new value/version rather than overwriting temporal history without trace. Rejecting a pending candidate discards its text and FTS entry immediately; do not add a retained `rejected` status or keep the value after the user declines it. Keep only a content-free operation audit.
3. A changed fact supersedes the prior active version and records `valid_until` on the old version. Current retrieval returns only the active value; historical queries may use validity intervals.
4. Expiry marks temporary facts `expired`; it must not leave the expired text searchable as active.
5. Deleting a Memory removes its text from both the table and FTS index and writes only a content-free audit event.
6. Deleting a source conversation removes every Memory derived from it, including superseded versions, then removes the provenance links. If a fact has several source conversations, deletion of any one source still removes the derived fact in V1; this favors predictable deletion over preserving a synthesis with partial provenance.
7. All operations validate the single owner server-side. Never trust a caller-supplied `owner_id`.

## Retrieval behavior

1. Filter by verified owner, `status='active'`, `valid_from <= reference_now`, and `(valid_until IS NULL OR valid_until > reference_now)`; exclude expired items.
2. Try exact `kind`/`key`/entity match, then FTS5 over the bounded searchable fields. Do not rank by recency alone when a newer item is unrelated.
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

The follow-up synthetic SQLCipher review harness passed 8/8 checks for pending suppression, owner authorization, approval, versioned edit/supersede, rejection that discards content, content-free review audit, and encrypted backup/restore with schema/owner/status/FTS reconciliation. Evidence: `../evidence/R2/memory-review-restore-rehearsal-20261009.md`, JSON SHA-256 `7f0b674c58fd592626d46e185e86c988205d40c8a35aebf81c7abfcf2417f2f7`. This closes only the workflow prototype gap. The physical production schema, UI/API review, user-approved fixtures, real store backup/recovery and tombstone replay, and LLM untrusted-memory behavior remain open.
