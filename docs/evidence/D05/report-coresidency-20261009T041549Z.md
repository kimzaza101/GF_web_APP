# D05 Hardware VRAM & Co-residency Benchmark Report

- **Run ID:** `D05-VRAM-CORESIDENCY-20261009T041549Z`
- **Timestamp:** 2026-10-09T04:15:49.800057+00:00 (Bangkok: UTC+7)
- **Endpoint:** `http://127.0.0.1:11435` (Strictly isolated port 11435)
- **Host / GPU:** NVIDIA GeForce RTX 5060 Ti (Driver 610.62), 16,311 MiB Total VRAM
- **Storage Rule D15:** All caches, models, and evidence strictly on D: (`D:\GF_web_APP`)
- **Qualification Scope:** Hardware VRAM, context scaling, and co-residency/concurrency benchmarks only (no semantic scoring).

---

## 1. Executive Summary & VRAM Headroom Evaluation

| Requirement / Gate | Measured Value | Threshold Criterion | Status |
|---|---|---|:---:|
| **Co-residency VRAM Headroom** | **4.839 GiB free** (4,955.0 MiB) | **>= 2.00 GiB** | **PASS** |
| **Simultaneous Co-residency** | Both `qwen3.5:4b` + `qwen3.5:9b` loaded | Both resident in `/api/ps` | **PASS** |
| **Alternating Inference** | 4 alternating requests without eviction | Zero reload / zero eviction | **PASS** |
| **Simultaneous Concurrency** | Parallel execution in 23,444.81 ms | Safe parallel generation | **PASS** |
| **VRAM Recovery after Unload** | Delta: -181.0 MiB from baseline | Return to baseline | **PASS** |

> [!IMPORTANT]
> **Co-residency Criterion Met:** With both `qwen3.5:4b` (8K context) and `qwen3.5:9b` (8K context) simultaneously resident in VRAM, the RTX 5060 Ti utilized **11,356.0 MiB** out of 16,311 MiB, leaving **4.839 GiB (4,955.0 MiB) of free VRAM**, comfortably surpassing the >= 2.0 GiB headroom margin.

---

## 2. Single-Model Context Profiles (RTX 5060 Ti)

Options: `num_predict: 1024`, `temperature: 0.1`

| Model | Context | Cold Latency (Load) | Warm Mean Latency | Warm Eval Throughput | Cold VRAM Delta | Peak VRAM Used | Free VRAM Headroom |
|---|:---:|---:|---:|---:|---:|---:|---:|
| `qwen3.5:9b` | 8K | 27,786.35 ms (7,172.78 ms) | 15,751.61 ms | 61.98 tok/s | +6,246.0 MiB | 7,506.0 MiB | 8.599 GiB |
| `qwen3.5:9b` | 16K | 23,307.0 ms (6,638.26 ms) | 15,956.3 ms | 62.12 tok/s | +6,421.0 MiB | 7,674.0 MiB | 8.435 GiB |
| `qwen3.5:9b` | 32K | 20,813.85 ms (6,894.39 ms) | 15,761.8 ms | 61.79 tok/s | +6,709.0 MiB | 8,062.0 MiB | 8.056 GiB |
| `qwen3.5:4b` | 4K | 21,561.76 ms (10,391.46 ms) | 12,231.23 ms | 84.9 tok/s | +3,584.0 MiB | 5,084.0 MiB | 10.964 GiB |
| `qwen3.5:4b` | 8K | 24,415.62 ms (11,830.7 ms) | 12,488.58 ms | 83.03 tok/s | +3,759.0 MiB | 5,213.0 MiB | 10.838 GiB |

---

## 3. Co-residency & Concurrency Profile (8K Context)

Profile: `num_ctx = 8192`, `num_predict = 1024`, `temperature = 0.1`

### 3.1 VRAM Allocation with Both Models Resident

- **Baseline GPU VRAM:** 1,454.0 MiB
- **GPU VRAM after 4B loaded:** 5,112.0 MiB
- **GPU VRAM with both 4B + 9B resident:** **11,356.0 MiB**
- **Available Free Headroom:** **4.839 GiB** (4,955.0 MiB)
- **Active Models in `/api/ps`:** `qwen3.5:9b`, `qwen3.5:4b`
- **Ollama Process Tree Working Set:** 7,965.7 MiB

### 3.2 Alternating Warm Requests (No Eviction)

| Sequence | Model | Wall Latency | Eval Throughput | System VRAM | Resident Models |
|:---:|---|---:|---:|---:|---|
| 1 | `qwen3.5:4b` | 11,193.85 ms | 92.68 tok/s | 11,351.0 MiB | qwen3.5:4b, qwen3.5:9b |
| 2 | `qwen3.5:9b` | 16,582.25 ms | 62.27 tok/s | 11,351.0 MiB | qwen3.5:9b, qwen3.5:4b |
| 3 | `qwen3.5:4b` | 11,419.64 ms | 90.78 tok/s | 11,350.0 MiB | qwen3.5:4b, qwen3.5:9b |
| 4 | `qwen3.5:9b` | 16,584.46 ms | 61.42 tok/s | 11,498.0 MiB | qwen3.5:9b, qwen3.5:4b |

*Observation: Both models remained 100% resident across alternating calls with zero eviction or cold-load overhead.*

### 3.3 Simultaneous Parallel Concurrency Test

- **Parallel Requests:** 1x `qwen3.5:4b` + 1x `qwen3.5:9b` launched concurrently via thread pool.
- **Total Concurrent Wall Time:** **23,444.81 ms**
- **4B Individual Wall Duration:** 19,969.06 ms (51.82 tok/s)
- **9B Individual Wall Duration:** 23,437.47 ms (38.53 tok/s)
- **Peak GPU VRAM during Concurrency:** 11,310.0 MiB (Free: 4.884 GiB)
- **Result:** Both models generated complete, valid responses in parallel without OOM or throttling errors.

---

## 4. Unload / Reload Transition & Memory Recovery

- **Pre-unload VRAM:** 11,310.0 MiB
- **Explicit Unload (`keep_alive: 0`):** Both models evicted via API.
- **Post-unload VRAM:** 1,273.0 MiB
- **Baseline GPU VRAM:** 1,454.0 MiB
- **Recovery Delta:** **-181.0 MiB** (clean return to baseline within 2 seconds).
- **Reload Transition:** Successfully reloaded both models into VRAM cleanly.

---

## 5. Artifact Verification & Checksums

- **Raw Benchmark JSON:** `benchmark-results-coresidency-20261009T041549Z.json`
  - **SHA-256:** `39dc9f6e0a38b0a2b9b548ad501ddc4c2ed0899bf9473e417427191364a24ff9`
- **Markdown Evidence Report:** `report-coresidency-20261009T041549Z.md`
  - **Path:** `D:\GF_web_APP\docs\evidence\D05\report-coresidency-20261009T041549Z.md`

## Review note — interpretation limits (2026-10-09)

The raw JSON supports the VRAM, timing, model-residency, and unload/reload values above as measurements from this run. It does not establish valid user-facing output for every request. The harness records only `len(message.content)` and does not retain or validate `message.thinking`; the artifact reports zero content characters for the concurrent 4B request and for all eight 4B single-model samples, many of which reached `num_predict=1024`. Therefore, the generated report's statement that both concurrent responses were complete and valid is not supported by the saved measurements. Interpret these as completed API requests and hardware measurements only; output behavior needs a separate corrected run/evaluation.

The earlier transient ~3.6 GiB VRAM increase also remains unexplained, and this run records only a single baseline per profile. The 4.839 GiB result is an observed-run reserve, not stable-environment qualification. No deliberate VRAM-pressure or OOM test was performed. No model was selected.
