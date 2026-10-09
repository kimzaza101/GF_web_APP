# Memory V1 M01 retrieval prototype

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **MEASURED; not qualified for D19 acceptance**
- Scope: isolated SQLCipher databases with synthetic Thai/English Memory fixtures only
- JSON evidence: `memory-m01-evaluation-20261009-run3.json`
- JSON SHA-256: `d93782ee3a87f807003aac3703aa0e43ee5aad14fb6db053afca45ef7c41f150`
- Evaluator: `scripts/r2_memory_m01_eval.py` (`r2-memory-m01-0.2`), schema prototype `memory-v1-prototype-1`
- Runtime: Python 3.14.6, SQLCipher 4.12.0 community, 9 fixture IDs and 9 query cases per tokenizer

## Results

| Retrieval path | Recall@5 | Relevant items found | Unexpected results | p50 / p95 query latency | Encrypted DB size |
|---|---:|---:|---:|---:|---:|
| Structured key + FTS5 `unicode61` | 5/7 (71.43%) | 5 of 7 | 0 queries | 0.034 / 0.181 ms | 45,056 bytes |
| Structured key + FTS5 `trigram` | 6/7 (85.71%) | 6 of 7 | 0 queries | 0.065 / 0.198 ms | 45,056 bytes |

Both paths retrieved the exact-key preference, current timezone (not the superseded value), and both overlapping current office-location candidates. Both correctly returned empty results for expired and irrelevant data, excluded the other synthetic owner, removed the source-linked item and FTS entry on deletion, and kept the deletion audit to `operation_id` and `deleted_at` only. A replacement transition superseded the prior timezone record; a duplicate-ID insert was rejected without creating a duplicate row. Both retrieved the prompt-injection fixture only with the wrapper's `untrusted` marker. The evaluator did not run an LLM, so it does not prove resistance to an instruction embedded in Memory text.

Both FTS paths missed `M01-THAI-PARAPHRASE`; `unicode61` also missed `M01-PROJECT-DECISION`. The trigram tokenizer improves this tiny fixture set but still misses the paraphrase. That is a measured gap, not a D19 pass. The Memory contract provides no numeric M01 acceptance threshold, and these nine hand-written cases are not user-approved. The retrieval/tokenizer choice and pass criteria need a broader Thai fixture review before D19 can be accepted.

## Limitations

- Every row is synthetic; fixture text is not included in the JSON report.
- The schema is an isolated prototype, not a production Memory migration or store.
- No extraction model, application executor, real device, or user-approved query set was used.
- FTS retrieval does not establish semantic paraphrase quality, prompt-injection safety, or production latency.
- DPAPI key wrapping is current-user-only and does not provide an independently protected recovery copy.

The prototype files and temporary databases stay on D:. No durable Memory store was enabled and no user data was read or written.

## Later embedding fallback prototype (2026-10-09)

A second evaluator version added an embedding fallback after structured-key and FTS5-trigram lookup. It used the installed EmbeddingGemma 768-dimensional model through a separate Ollama process bound to `127.0.0.1:11435`, with each request forced to `num_gpu=0`. The model appeared with `size_vram=0`; system GPU memory did not rise during the run. The shared Ollama service on `11434` was not sent an inference request.

The expanded corpus contains 14 synthetic Memory rows and 21 Thai query cases. Pass criteria are documented in `../../contracts/personal-memory-v1.md`: Recall@5 ≥95%, top-1 relevant on ≥90% of positive queries, no wrong-memory results, complete suppression of irrelevant/expired/deleted/other-owner cases, no stale/owner leaks, and retrieval p95 ≤50 ms.

| Measure | Result | Prototype gate |
|---|---:|---:|
| Relevant items retrieved | 19/19 (100% Recall@5) | ≥95% |
| Positive queries with relevant top-1 | 17/17 (100%, includes two conflict queries) | ≥90% |
| Queries with unexpected Memory | 0 | 0 |
| Negative cases correctly empty | 4/4 | 100% |
| Owner leaks / stale or expired results | 0 / 0 | 0 / 0 |
| Retrieval p50 / p95 | 0.95 / 1.36 ms | p95 ≤50 ms |
| Encrypted SQLCipher DB | 114,688 bytes | encrypted, integrity checks pass |

Source-linked deletion removed the Memory row and its FTS record, then wrote one tombstone containing only `source_id`, `deleted_at`, and `operation_id`. The retrieved prompt-injection fixture carried the wrapper's untrusted marker; no LLM was invoked, so this is not a prompt-injection resistance test.

- JSON evidence: `memory-m01-embedding-20261009T140800+0700.json`
- SHA-256: `14D12BA886B70001BF669BC6E30EC6D585E43B59EBDF7F2B124B438E41A0975F`
- Reproduction: `../../../../scripts/r2_memory_embedding_eval.py` with `--threshold 0.42`; the isolated model store is under the Git-ignored D: cache, and `scripts/start-m01-ollama.ps1` starts/stops the loopback runtime.
- Scope limit: this synthetic prototype does not qualify D19 or production Memory. Review/edit/rejection, the frozen production schema, production backup/restore, restore-time deletion replay, external-device testing, and user review of fixture content remain open.
