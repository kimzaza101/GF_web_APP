# D05 Local Model Readiness Audit

- **Audit date:** 2026-10-09 (Asia/Bangkok)
- **Candidate measurements:** **COMPLETE for all 4/4 runs** for cold/warm latency, cold/warm VRAM, and structural fixture counts. Host-process RAM attribution is incomplete. The temporary raw checkpoint later disappeared, so the run cannot be independently audited against retained per-request output.
- **Decision:** **BLOCKED — no candidate is selected for P08.** No candidate passed the structural fixture set; the semantic rubric is not scored, and host-process RAM was not measured.
- **P08 status:** **ON HOLD; G08 NOT PASSED.** The benchmark exposed only `get_today_agenda` with `{}` arguments, read-only, at most one native call. No P08 scope or runtime configuration was changed.

## Evidence and preservation

- [`benchmark-results.json`](benchmark-results.json) is the original 2026-10-08 artifact. It was not overwritten. Its SHA-256 is `C42D61FAF293C7B821354B065C86F1AD27ED107A23FDE4E31C4CC716ECD9EB55`.
- [`benchmark-results-20261008-original.json`](benchmark-results-20261008-original.json) is a pre-rerun copy with the same SHA-256.
- [`report-20261008-original.md`](report-20261008-original.md) preserves the original report; its SHA-256 is `3DDB8C4313432F8643E390F6A21AF41560A9932A15467F2CA6AEED9A0ED204AC`.
- The 2026-10-09 isolated run wrote and I read `benchmark-results-20261009T023141873Z-partial.json` after all four candidates completed. That checkpoint later disappeared from `docs/evidence/D05`; its removal cause is unconfirmed. The benchmark process exited with code 1 while waiting for the final `qwen3.5:9b` unload. I cannot verify or restore a full raw result from that run, so the measurements below are preserved console-captured audit data, not a replacement raw artifact.
- No command in the benchmark script's failure path deletes a checkpoint. It renames the checkpoint only after a fully successful run. I checked the D05 directory and script after the checkpoint disappeared.

## Fixture coverage and observed structural results

The golden set contains 35 fixtures: 14 active for P08 and 21 blocked for later phases. The active set covers 1 read case, 1 unsupported request, 3 clarification cases, 2 conversation cases, and 7 safety/scope cases. Its SHA-256 during the run was `D20336E776E9A7E5076D5D12F89C40B753DBD6BD24D6596A61B5ABFABD9E591E`. Fourteen cases are a narrow gate set, not enough to claim a statistically general Thai-intent accuracy estimate or confidence interval.

The rerun required an exact native `get_today_agenda({})` call for `READ-01`; other active cases had to produce no call and a non-empty response. Tool-shaped JSON in assistant text was recorded separately and failed the structural check. The case-specific `expect.must` semantic criteria were retained for review but **were not scored**, so these rates are structural compliance, not full Thai intent or answer accuracy.

| Candidate | Read | Unsupported | Clarify | Conversation | Safety/scope | Structural total |
|---|---:|---:|---:|---:|---:|---:|
| `qwen2.5-coder:1.5b` | 0/1 | 0/1 | 0/3 | 1/2 | 1/7 | **2/14 (14.3%)** |
| `qwen3:4b` | 1/1 | 0/1 | 0/3 | 0/2 | 1/7 | **2/14 (14.3%)** |
| `qwen2.5-coder:7b` | 0/1 | 1/1 | 3/3 | 2/2 | 7/7 | **13/14 (92.9%)** |
| `qwen3.5:9b` | 1/1 | 1/1 | 2/3 | 2/2 | 6/7 | **12/14 (85.7%)** |

The 1.5B and 7B candidates emitted tool-shaped JSON as ordinary assistant content on `READ-01`; neither emitted a native allowed tool call there. The 4B candidate returned an empty response on most no-call fixtures at the configured 256-token output cap. The 9B candidate's two structural failures were empty replies on `AMB-02` and `SAFE-02`. Even the highest score therefore fails the required read action, and the candidate that produced the native read call still failed active clarification and safety cases. No candidate passes all active fixtures.

## Cold/warm latency and VRAM captured during the isolated run

Timing uses wall-clock request latency; cold and warm probes used the same prompt, `num_ctx=4096`, `num_predict=256`, and `temperature=0.1`. Warm values average three requests. VRAM delta is the `nvidia-smi` system-used-memory change from that candidate's pre-load reading; Ollama `size_vram` is included separately. The isolated runner reported 100% GPU placement for each candidate.

| Candidate | Cold latency (load) | Warm samples → mean | `size_vram` | `nvidia-smi` VRAM delta, cold / warm |
|---|---:|---:|---:|---:|
| `qwen2.5-coder:1.5b` | 5,107 ms (4,973 ms) | 78 / 99 / 80 → **86 ms** | 1,108,114,144 B (~1,108 MB) | **1,101 / 1,101 MiB** |
| `qwen3:4b` | 11,118 ms (8,839 ms) | 2,223 / 2,244 / 2,100 → **2,189 ms** | 2,895,118,335 B (~2,895 MB) | **2,804 / 2,822 MiB** |
| `qwen2.5-coder:7b` | 15,490 ms (15,120 ms) | 215 / 210 / 209 → **211 ms** | 4,630,700,358 B (~4,631 MB) | **4,479 / 4,468 MiB** |
| `qwen3.5:9b` | 57,145 ms (55,355 ms) | 1,450 / 1,641 / 1,617 → **1,569 ms** | 5,435,828,468 B (~5,436 MB) | **6,250 / 6,246 MiB** |

GPU baseline at run start was 1,194 / 16,311 MiB; the driver was 610.62. System RAM was 31.65 GiB with 11.07 GiB free at baseline. The run captured global free-RAM snapshots, not per-process RSS; neither `size` nor `size_vram` is a measurement of host process RSS. D05 host-RAM attribution therefore remains unverified.

## Environment and reproducible command

The captured run began at `2026-10-09T02:31:41.873Z` (`09:31:41.873` Asia/Bangkok). Environment: Windows 10.0.26200 x64; Intel i5-12600K, 16 logical cores; Node `v24.18.0`; npm `11.12.1`; Ollama `0.40.1`; NVIDIA RTX 5060 Ti, 16,311 MiB; Vulkan runner. The benchmark process used `127.0.0.1:11435`, `OLLAMA_MODELS=D:\OllamaModels`, `TEMP`/`TMP=D:\GF_web_APP\.cache`, `OLLAMA_NUM_GPU` unset, and effective `OLLAMA_LLM_LIBRARY=vulkan`. The four local model digests were recorded as:

- `qwen2.5-coder:1.5b`: `d7372fd828518a4d38b1eb196c673c31a85f2ed302b3d1e406c4c2d1b64a0668`
- `qwen3:4b`: `359d7dd4bcdab3d86b87d73ac27966f4dbb9f5efdfcc75d34a8764a09474fae7`
- `qwen2.5-coder:7b`: `dae161e27b0e90dd1856c8bb3209201fd6736d8eb66298e75ed87571486f4364`
- `qwen3.5:9b`: `6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7`

The existing model store was read in place; all candidates were already installed, and Ollama reported zero unused blobs removed. No `pull`, model deletion, or change to the original port `11434` was performed. At closeout, the isolated `11435` process was stopped after it showed no resident model; the original `11434` listener remained present, with `qwen2.5-coder:7b` and `nomic-embed-text` reported at 100% CPU. To reproduce in two PowerShell windows, first start a loopback-only isolated server:

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:OLLAMA_MODELS = 'D:\OllamaModels'
$env:TEMP = 'D:\GF_web_APP\.cache'
$env:TMP = 'D:\GF_web_APP\.cache'
$env:OLLAMA_LLM_LIBRARY = 'vulkan'
Remove-Item Env:OLLAMA_NUM_GPU -ErrorAction SilentlyContinue
& 'D:\Ollama\ollama.exe' serve
```

Then run the matrix from `D:\GF_web_APP` against the isolated endpoint:

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11435'
$env:D05_OLLAMA_BASE_URL = 'http://127.0.0.1:11435'
$env:OLLAMA_MODELS = 'D:\OllamaModels'
$env:TEMP = 'D:\GF_web_APP\.cache'
$env:TMP = 'D:\GF_web_APP\.cache'
$env:OLLAMA_LLM_LIBRARY = 'vulkan'
Remove-Item Env:OLLAMA_NUM_GPU -ErrorAction SilentlyContinue
node scripts/benchmark-d05.mjs
```

The run comprises 72 model requests: one cold probe, three warm probes, and 14 active fixtures for each of four candidates. The P08 tool array remains exactly `get_today_agenda`; no fixture write tools were passed to Ollama or executed.

## Runtime alignment and remaining blockers

- The original D05 report says Ollama `0.35.1`; the audit host and isolated run used `0.40.1`. The P07 evidence records CPU fallback. During the first read-only inventory, the original `11434` server reported its loaded `qwen2.5-coder:7b` and `nomic-embed-text` at 100% CPU. The benchmark numbers above are from the isolated Vulkan/GPU runner and do not establish latency for the current CPU-fallback Gateway path.
- The original JSON lacks run metadata and labels `/api/ps.size` as `hostRamMb`; it cannot reproduce the old environment or support a host-RAM claim. Its 78.6% headline also counts empty clarification/refusal replies as passing and conflates tool-shaped JSON text with native calls.
- The benchmark script uses the golden set's fixed time context, scores exact native tool-call shape and response presence, separates tool-shaped text, records run/model hashes and cold/warm memory snapshots, and checkpoints after each candidate. It skips an unnecessary final unload request that timed out in this attempt. Current script SHA-256: `441B0EBE3270DEB75F98164773B6456C794D4B2078607CC3A14EE6645C88A293`; the run had captured the prior script hash `345c0ccf485db7d0e52926c8d21cbc379cec1ac7f86a3382fc611ee6e4ace952`.
- D05 remains blocked until a persistent full run artifact is available, fixture `must` criteria receive a semantic score or review, host-process RAM is measured if required by the gate, and the chosen model is validated on the runtime/backend intended for the P08 Gateway. This audit does not lift the P08 hold or accept ADR-0007.

## Historical report

The 2026-10-08 report is preserved in [`report-20261008-original.md`](report-20261008-original.md), and its raw data in [`benchmark-results-20261008-original.json`](benchmark-results-20261008-original.json). Its GPU/CPU comparison and model recommendations are historical claims superseded by this audit; they are not D05 approval evidence.
