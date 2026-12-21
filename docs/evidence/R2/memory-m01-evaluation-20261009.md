# Memory V1 M01 retrieval prototype

- Checked: 2026-10-09 (Asia/Bangkok)
- Result: **MEASURED; not qualified for D19 acceptance**
- Scope: isolated SQLCipher databases with synthetic Thai/English Memory fixtures only
- JSON evidence: `memory-m01-evaluation-20261009-run3.json`
- JSON SHA-256: `d93782ee3a87f807003aac3703aa0e43ee5aad14fb6db053afca45ef7c41f150`
- Evaluator: `scripts/r2_memory_m01_eval.py` (`r2-memory-m01-0.2`), schema prototype `memory-v1-prototype-1`
- Runtime: Python 3.14.6, SQLCipher 4.12.0 community, 9 fixture IDs and 9 query cases per tokenizer

## Results

| Retrieval path                    |     Recall@5 | Relevant items found | Unexpected results | p50 / p95 query latency | Encrypted DB size |
| --------------------------------- | -----------: | -------------------: | -----------------: | ----------------------: | ----------------: |
| Structured key + FTS5 `unicode61` | 5/7 (71.43%) |               5 of 7 |          0 queries |        0.034 / 0.181 ms |      45,056 bytes |
| Structured key + FTS5 `trigram`   | 6/7 (85.71%) |               6 of 7 |          0 queries |        0.065 / 0.198 ms |      45,056 bytes |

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

| Measure                                |                                      Result |                   Prototype gate |
| -------------------------------------- | ------------------------------------------: | -------------------------------: |
| Relevant items retrieved               |                       19/19 (100% Recall@5) |                             ≥95% |
| Positive queries with relevant top-1   | 17/17 (100%, includes two conflict queries) |                             ≥90% |
| Queries with unexpected Memory         |                                           0 |                                0 |
| Negative cases correctly empty         |                                         4/4 |                             100% |
| Owner leaks / stale or expired results |                                       0 / 0 |                            0 / 0 |
| Retrieval p50 / p95                    |                              0.95 / 1.36 ms |                       p95 ≤50 ms |
| Encrypted SQLCipher DB                 |                               114,688 bytes | encrypted, integrity checks pass |

Source-linked deletion removed the Memory row and its FTS record, then wrote one tombstone containing only `source_id`, `deleted_at`, and `operation_id`. The retrieved prompt-injection fixture carried the wrapper's untrusted marker; no LLM was invoked, so this is not a prompt-injection resistance test.

- JSON evidence: `memory-m01-embedding-20261009T140800+0700.json`
- SHA-256: `14D12BA886B70001BF669BC6E30EC6D585E43B59EBDF7F2B124B438E41A0975F`
- Reproduction: `../../../../scripts/r2_memory_embedding_eval.py` with `--threshold 0.42`; the isolated model store is under the Git-ignored D: cache, and `scripts/start-m01-ollama.ps1` starts/stops the loopback runtime.
- Scope limit: this synthetic prototype does not qualify D19 or production Memory. Review/edit/rejection, the frozen production schema, production backup/restore, restore-time deletion replay, external-device testing, and user review of fixture content remain open.

## Evaluator v0.2 safety update — 2026-10-11

The evaluator now has an exact `http://127.0.0.1:11435` endpoint allowlist and an **8 GiB** Windows free-RAM preflight before creating output/database files or sending model requests. The JSON evidence schema is bumped to `memory-v1-embedding-prototype-2`; the historical v0.1 result above is unchanged. Four standard-library guard tests pass. At the latest check, only **6.60 GiB** was available, so the preflight stopped before contacting Ollama. This does not change the previous synthetic retrieval metrics or qualify the live Core/System Memory route.

## Isolated live EmbeddingGemma rerun — 2026-10-11 09:15 ICT

The initial startup attempt failed closed because Ollama exposed EmbeddingGemma's manifest-declared `ggml`/`llamacpp` runner aliases alongside duplicate `embeddinggemma:latest` rows. The start script now validates aliases against the isolated v2 manifest and cleans up only its recorded Ollama PID after a startup validation failure. The successful run used Python 3.14.6 with the repository's SQLCipher dependency path, Ollama 0.40.1, EmbeddingGemma's 768-dimensional embeddings, and a fresh synthetic SQLCipher database. Requests went only to `http://127.0.0.1:11435` with `num_gpu=0`; Ollama reported the loaded model at `size_vram=0`, and system GPU memory stayed at 2,331 MiB before and after. No shared Ollama endpoint or application Memory route was used.

| Measure | Result | Prototype target |
| --- | ---: | ---: |
| Relevant items retrieved | 19/19 (Recall@5 100%) | ≥95% |
| Positive queries with relevant top-1 | 17/17 (100%) | ≥90% |
| Wrong-memory queries | 0 | 0 |
| Negative/empty cases | 4/4 correct | 4/4 |
| Owner leaks / stale or expired results | 0 / 0 | 0 / 0 |
| Retrieval p50 / p95 | 0.7368 / 1.1792 ms | p95 ≤50 ms |

The 21-case run wrote [synthetic live-evaluator evidence](memory-m01-live-20261011T0920-ict.json), SHA-256 `4870e76c68e8bac54a5d52293afad7c26fc96dddf9cb386394cb7b73fe2178ee`; its sidecar matches. Temporary SQLCipher files were removed and the isolated Ollama server was stopped; port 11435 and its PID artifact are absent. The benchmark status remains **measured-not-accepted**: fixtures are synthetic, the JSON omits fixture text, no LLM injection behavior or active Gateway→System Memory route was tested, and production schema, consent/privacy, recovery, deletion replay, external-device, and owner-reviewed fixture gates remain open. Memory feature flags remain off.

## Digest correction and current-profile rerun — 2026-10-11 13:10 ICT

An audit found that the 09:15 v0.2 report used a hard-coded `MODEL_DIGEST` (`82f094…0058e`) while the isolated M01 Ollama `/api/ps` model was actually `b600f705…b8c4`. Those 19/19 metrics therefore do not establish retrieval quality for the model profile used by the app. The v0.3 evaluator now uses asymmetric EmbeddingGemma query/document prefixes, derives the model key from the loaded digest, checks `/api/tags` and `/api/ps`, and can fail closed against an expected profile digest.

The current application profile is EmbeddingGemma digest `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`, prompt profile `eg-ollama-rqd-v1-d768`. M01 used CPU-only requests intentionally as a controlled retrieval-quality measurement; the separate live P08 application route verified automatic GPU placement.

| Threshold | Recall@5 | Positive top-1 | Wrong-memory queries | Negative cases empty | Owner/stale leaks | p50 / p95 | Result |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 0.42 | 14/19 (73.68%) | 13/17 (76.47%) | 0 | 4/4 | 0 / 0 | 1.0619 / 1.6833 ms | Measured; misses 4 expected items |
| 0.35 | 19/19 (100%) | 17/17 (100%) | 0 | 4/4 | 0 / 0 | 1.1503 / 1.5877 ms | Meets the synthetic prototype criteria |

The 0.35 result is a candidate threshold for this exact digest/profile only. The 21 hand-written Thai fixtures remain synthetic and user-unreviewed, so these results **do not accept D19 or authorize production Memory**. Keep Core/System Memory feature flags off until the production privacy, consent, recovery, deletion-replay, and owner-reviewed-fixture gates pass.

- Threshold 0.42 JSON: [memory-m01-p08-profile-20261011T1310+0700.json](memory-m01-p08-profile-20261011T1310+0700.json); SHA-256 `7d0c0d6ad7443055dc73b767ba4fda1c87e91270490e9e00ff089ad25c9dd90e` (sidecar verified).
- Threshold 0.35 JSON: [memory-m01-p08-profile-th035-20261011T1320+0700.json](memory-m01-p08-profile-th035-20261011T1320+0700.json); SHA-256 `b6210520fd91cfbb69fa2e88960bf604dbc771e1471822f9ba60e50fc631b2e7` (sidecar verified).
- The first v0.3 run against the older isolated M01 model store loaded digest `b600f705…b8c4` and measured 14/19 Recall@5 at 0.42; it is retained as a model-store comparison, not an app-profile result. Its JSON hash is `c0b0ff267da19ce1177486c0f44ffd0d696dcdafa7606a82d3f7dd81796524b5` (sidecar verified).

## Current application-aligned 512D reruns — 2026-10-12 06:52–06:54 ICT

The M01 evaluator was aligned with the current Node Gateway Memory request: Ollama `/api/embed`, the app's query/document prefixes, `dimensions=512`, L2 normalization, profile key `eg-ollama-rqd-v2-d512`, and the pinned current model digest. Placement was automatic GPU placement. Both runs used the isolated Ollama model store and synthetic SQLCipher fixtures; the evaluator ran 21 synthetic Thai/English query cases.

| Threshold | Recall@5 | Positive top-1 | Wrong-memory queries | Negative cases empty | Owner/stale leaks | p50 / p95 | Result |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 0.35 | 19/19 (100%) | 100% | 0 | 4/4 | 0 / 0 | 0.5088 / 0.8666 ms | Meets the synthetic prototype criteria |
| 0.42 | 14/19 (73.68%) | 76.47% | 0 | 4/4 | 0 / 0 | 0.5130 / 0.5704 ms | Misses 5 expected items |

Both artifacts report 512 dimensions, digest `82f094e4c0e19bc4208c692996d4f1ec14e82a8dee579ee1d2ca1175260058e`, automatic GPU placement, 681,417,113 model VRAM bytes, and successful temporary-file removal. The two results preserve the expected threshold tradeoff on this small synthetic fixture set; do not change the production retrieval threshold based on these cases alone.

- Threshold 0.35 JSON: [memory-m01-current-v2-th035-20261012T065228+0700.json](memory-m01-current-v2-th035-20261012T065228+0700.json), SHA-256 `594ecf5a2914387d11198c244639f703dbd3d714e0cf27b7983dbfac02fd6e61` (sidecar verified).
- Threshold 0.42 JSON: [memory-m01-current-v2-th042-20261012T065451+0700.json](memory-m01-current-v2-th042-20261012T065451+0700.json), SHA-256 `3df955b79279d232fb2837a8c06047adf11cf66833cb44cea06c7571a30734db` (sidecar verified).

These are current-protocol synthetic measurements, **not D19 acceptance and not production Memory authorization**. The weights are the available `embeddinggemma:latest`, not EmbeddingGemma 2. The fixture set is not owner-reviewed and does not test LLM behavior against injected Memory text, production privacy, recovery/deletion replay, or end-to-end live-data retrieval. Keep Memory disabled pending those gates.

## EmbeddingGemma 2 exact-runtime preflight — 2026-10-12 07:18 ICT

The exact installed `embeddinggemma-2:270m` manifest and both referenced blobs were copied to a separate D: model store and hash-verified. Ollama 0.40.1 advertised only that tag on the isolated loopback listener. The evaluator's RAM check after startup found 8,534,073,344 bytes free versus 8,589,934,592 required, so it sent no `/api/embed` request. The isolated server stopped cleanly and port 11435 closed. This is startup/inventory evidence only; it supplies no embedding dimension, relevance, latency, VRAM-placement, or OOM result. See [preflight JSON](m01-embeddinggemma2-preflight-20261012T0714-ict.json) and SHA sidecar.

## Exact model-load retry — 2026-10-12 15:00 ICT

The pinned `embeddinggemma-2:270m` tag and manifest digest (`b1c5cd86…e3f995`) were verified in the isolated D: store and exposed only at `127.0.0.1:11435` by Ollama 0.40.1. A fresh evaluator request reached Ollama, but the model runner returned HTTP 500 before producing an embedding. Its `llama-server` log identifies the cause as `unknown model architecture: 'gemma-embedding2'`; this is a backend compatibility failure, not an OOM or a retrieval-quality result. The host had 9.3 GiB free RAM and about 14.8 GiB free VRAM at load, CUDA device discovery succeeded, and `/api/ps` was empty after failure. The isolated runner was stopped by its ownership-checked stop script and port 11435 closed.

No profile or feature flag was changed. The earlier 512-dimensional `embeddinggemma:latest` run remains a measured synthetic candidate only (19/19 Recall@5 at threshold 0.35); it is not D19 acceptance or approval to enable Memory. Requalify only after using a backend that supports `gemma-embedding2`, or select the already measured compatible candidate through the normal Memory profile gate.

## Local profile selected for readiness — 2026-10-12

Because the installed Ollama backend cannot load `embeddinggemma-2:270m`, the PC runtime is configured to use the already measured, installed `embeddinggemma:latest` 512D profile at threshold 0.35. This is the compatible fallback candidate from the current-protocol M01 artifact above; its metrics remain synthetic and do not claim owner-reviewed or production acceptance. The context remains 8192 with one concurrent request.

The local API and Gateway feature gates are configured for vector Memory, policy-based automatic capture, and document RAG. Per-owner Memory search/capture remains disabled until the authenticated Owner is bound and enables the stored preferences. Document RAG still needs the local services restarted and a real client workflow check. This prepares the local build; it does not mark D19/G08 passed.


## EmbeddingGemma 2 runtime and retrieval comparison — 2026-10-13 01:20 ICT

A hash-verified llama.cpp b11574 Windows/Vulkan server loaded the local embeddinggemma-2-Q8_0.gguf file (SHA-256 6f1bd4ac6c5df7444f9cca7ca36cafe6cfa34cd6f49fefb1e0b4be8143aed8bc) on the RTX 5060 Ti host and returned native 768D embeddings. A test-only loopback adapter translated the evaluator's Ollama-shaped requests to llama.cpp /v1/embeddings; it truncated to 512 dimensions and L2-renormalized following Google's Matryoshka guidance. No EmbeddingClient, Gateway, model-selection, owner-preference, or production configuration changed. References: [llama.cpp EmbeddingGemma 2 implementation](https://github.com/ggml-org/llama.cpp/blob/b11574/src/models/gemma-embedding2.cpp), [Google MRL truncation guidance](https://ai.google.dev/gemma/docs/embeddinggemma/inference-embeddinggemma-with-sentence-transformers), and [llama.cpp b11574 Windows/Vulkan release](https://github.com/ggml-org/llama.cpp/releases/tag/b11574).

A two-input embedding smoke returned finite, unit-normalized 768D vectors with cosine 0.94263 for one semantically similar Thai pair in 133 ms. This is one sample, not a latency benchmark. The full M01 evaluator then ran 21 synthetic fixtures against an encrypted temporary SQLCipher database:

| Dimensions | Similarity threshold | Recall@5 | Positive top-1 | Wrong-memory queries | Negative cases empty | Owner/stale leaks | Retrieval p95 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 512D MRL | 0.35 | 17/19 (89.47%) | 15/17 (88.24%) | 5 | 1/4 | 0 / 0 | 0.8164 ms |
| 512D MRL | 0.42 | 17/19 (89.47%) | 15/17 (88.24%) | 5 | 1/4 | 0 / 0 | 0.7009 ms |
| Native 768D | 0.42 | 17/19 (89.47%) | 15/17 (88.24%) | 5 | 1/4 | 0 / 0 | 1.1860 ms |

All three exact-model runs miss the current prototype targets (Recall@5 >=95%, positive top-1 >=90%, zero wrong-memory queries, and 4/4 negative queries empty). Thresholds 0.35 and 0.42 had identical 512D results. Confused or false retrievals are M01-EMB-006, 009, 010, 016, and 020. The evaluator p95 covers local candidate ranking, not embedding generation.

The isolated runs completed without OOM after the 8 GiB free-RAM preflight. The server was built for Vulkan and invoked with -ngl 99; device-global memory moved from 2,746 MiB idle to at most 3,040 MiB loaded. Windows WDDM did not expose the process-specific Vulkan allocation through nvidia-smi, so this is not an exact per-model VRAM measurement or a full-system co-residency qualification. This remains synthetic measured-not-accepted evidence; it does not test production retrieval, injected-memory behavior, Owner-reviewed fixtures, privacy, recovery, or deletion replay.

- 512D / 0.35: [JSON](m01-embeddinggemma2-llamacpp-512d-035-20261013T0116-ict.json), SHA-256 7dfaf6aeb6e9dd3b54321f1e77495078cf8e2298e171e2dd6d3fa49a0492699c.
- 512D / 0.42: [JSON](m01-embeddinggemma2-llamacpp-512d-042-20261013T0117-ict.json), SHA-256 9b480e44a59a1bef8c6ace997e0269b726757bd89dfab3939c858963c3d5be9b.
- Native 768D / 0.42: [JSON](m01-embeddinggemma2-llamacpp-768d-042-20261013T0117-ict.json), SHA-256 0dd1cb84f3991d5f3acbe433b8bf7476dabaffb7cd86dc4a2ae359185c9cf6ca.

Recommendation: retain the previously measured application-compatible embeddinggemma:latest 512D profile at 0.35 for this prototype. Do not advance EmbeddingGemma 2 or send production traffic through llama.cpp until the retrieval confusions and backend integration are addressed and remeasured.
## Current configured 512D profile rerun — 2026-10-13 06:14 ICT

The isolated runner used the same `d05-isolated-models` store as the Gateway profile and validated the `embeddinggemma:latest` manifest before serving only on `127.0.0.1:11435`. The active local API Memory key pins digest `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`; the evaluator observed that exact digest in both model tag and loaded model. It produced 512D vectors using `eg-ollama-rqd-v2-d512` with automatic GPU placement. The artifact sidecar matches.

| Metric | Result |
| --- | ---: |
| Synthetic fixture set | 21 cases |
| Recall@5 | 19/19 (100%) |
| Positive top-1 | 17/17 (100%) |
| Wrong-memory / owner leaks / stale results | 0 / 0 / 0 |
| Negative cases empty | 4/4 |
| Source deletion | 1 memory + 1 FTS row removed; content-free tombstone retained |
| Retrieval p95 | 0.4878 ms |
| Model-reported VRAM | 681,417,113 bytes |
| Free RAM at evaluator preflight | 8.22 GiB |

This is still synthetic, measured-not-accepted evidence: the fixture set is not Owner-reviewed, the evaluator did not exercise full LLM behavior against injected Memory, and it does not pass D19 or authorize production Memory. `expected_model_digest` is null in this artifact because the launcher ran in a child PowerShell process; however, the launcher validated the isolated manifest and the observed loaded/tag digest independently matches the configured local digest. See [machine-readable result](memory-m01-active-512d-th035-20261013T061350+0700.json) and its SHA-256 sidecar (`911bc0c5d4bad9c09ac583b537e178ba3ed9266a593ed24cdec00a8dba15eb30`).

## Fresh pinned 512D repeat — 2026-10-13 06:25 ICT

The M01 evaluator was rerun from the D:-resident Python 3.13 SQLCipher environment. Its startup reserve check measured **8.36 GiB** available against the 8 GiB floor. The isolated Ollama tag, loaded digest, and evaluator's expected digest all matched `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`; placement was automatic GPU with **681,417,113 bytes** of model VRAM. On the 21 synthetic fixtures, Recall@5 was **19/19**, positive top-1 **17/17**, empty negatives **4/4**, wrong-memory queries/owner leaks/stale results **0**, and deletion removed the source row and FTS row. Retrieval p95 was **0.548 ms**. Temporary SQLCipher files were removed, the isolated Ollama server stopped, and shared Ollama returned to zero resident models.

The expected digest is now present in the artifact, fixing the prior evidence gap. This remains **measured-not-accepted**: fixtures are synthetic and not Owner-reviewed, this evaluator does not test full LLM behavior against injected Memory, and it does not pass D19 or authorize production Memory. See [machine-readable result](memory-m01-active-512d-th035-20261013T0625+0700.json), SHA-256 `21c0c3ca342214e4251981dd14551e1e4c9b273d585f7d42edf252b19bb7dd3c`.
