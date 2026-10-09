# D05 Gateway, TTS, and VRAM Observation — Partial Evidence

- **Date:** 2026-10-09 12:23:16 Asia/Bangkok (`2026-10-09T05:23:16Z`)
- **Status:** **Partial observation only; D05 remains BLOCKED and no model is selected**
- **Hardware Target:** NVIDIA GeForce RTX 5060 Ti (Total VRAM: 16,311 MiB / 15.93 GiB), Driver 610.62
- **Upstream LLM:** Ollama on `127.0.0.1:11434` (PID 12800) running `qwen3.5:9b` (Q4_K_M, 16,384 context length)
- **Home AI Gateway:** `127.0.0.1:3002` (Node.js/Express, Auth Bearer token, Persona Engine, Tool Planner)
- **TTS Service:** `127.0.0.1:8090` (FastAPI/Uvicorn, primary `f5_thai`, fallback `vachana`, 24kHz WAV)
- **Automated Harness:** `scripts/test_full_system_e2e.py`
- **Raw Benchmark Artifact:** [full_system_e2e_results.json](full_system_e2e_results.json)

---

## 1. Executive Summary & Verification Objective

This local run exercised Gateway/Ollama responses followed by separate TTS requests, and sampled VRAM while qwen3.5:9b was resident. It does not qualify D05. The raw artifact shows two semantic failures: the tool-planning scenario used an injected simulated result and repeated the user prompt as its “confirmation”; the persona scenario also repeated the user prompt. The TTS calls followed completed Gateway responses, so the harness did not test token-to-audio streaming.

$$\text{User Thai Input} \longrightarrow \text{Home AI Gateway} \longrightarrow \text{Ollama (qwen3.5:9b)} \longrightarrow \text{Persona Synthesis} \longrightarrow \text{TTS Service (f5\_thai)} \longrightarrow \text{WAV Audio Output}$$

### Observations:
1. The 419 `nvidia-smi` samples recorded a maximum of **7,828 MiB used** and minimum free VRAM of **8,223 MiB (8.03 GiB)** while the model was already resident. This is one observed run, not proof of a stable baseline or resolution of the earlier unexplained allocation.
2. Three downloaded artifacts have valid RIFF/WAVE headers at 24 kHz, mono, 16-bit PCM. Header validity alone does not establish intelligible or semantically appropriate speech.
3. The 25 ms first-chunk TTS value is the duration of a separate TTS HTTP request after the complete Gateway response had arrived. It is not first-audio streaming latency; measured request-to-first-audio was **18.608 seconds** in scenario 1.
4. The scenario 2 tool result was constructed by the harness and passed back to the Gateway. No tool executor ran. The returned confirmation text exactly matches the user prompt. Scenario 3's returned persona text also exactly matches its user prompt.

---

## 2. Real-Time GPU VRAM Profile (`nvidia-smi`)

During the entire benchmark run, a dedicated profiler thread continuously sampled `nvidia-smi` at 100 ms intervals across 419 discrete sample points:

| Metric | MiB | GiB | % of Total VRAM | Status |
|---|---|---|---|---|
| **Total Available VRAM** | 16,311.0 MiB | 15.93 GiB | 100.00% | Hardware baseline |
| **Model Resident Baseline** (`qwen3.5:9b` in VRAM) | 7,679.0 MiB | 7.50 GiB | 47.08% | Ollama resident |
| **Peak observed used VRAM** | **7,828.0 MiB** | **7.64 GiB** | **47.99%** | During this local run |
| **Minimum observed free VRAM** | **8,223.0 MiB** | **8.03 GiB** | **50.41% FREE** | Observed-run result only |

The monitor started after the Gateway and TTS processes were launched and after Ollama had loaded the model. The script records this model-resident sample as its baseline; it does not collect the claimed clean desktop baseline. Gateway inference and TTS HTTP calls run sequentially, so “simultaneous inference + TTS” is not supported by the harness.

### Resident LLM Process Details (from Ollama `/api/ps`):
- **Model Name:** `qwen3.5:9b`
- **Digest:** `c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a`
- **Parameter Size:** 9.7B (`Q4_K_M`)
- **Active Context Window (`num_ctx`):** 16,384 tokens
- **Runner:** `llamacpp` (100% GPU offloaded)
- **Size in VRAM:** 5,779,782,367 bytes (~5.38 GiB)

---

## 3. Sequential Gateway and TTS scenarios

### Scenario 1: Conversational Briefing (Eisenhower Matrix)
- **User Prompt:** `"สวัสดีครับคุณเลขา วันนี้ช่วยสรุปแนวทางการจัดลำดับความสำคัญของงาน (Eisenhower Matrix) ให้เข้าใจง่ายๆ 3 ข้อหน่อยครับ"`
- **Gateway LLM Latency:** 18.58 s (comprehensive Thai structured advice)
- **Local text chunking:** 19 chunks extracted after the full reply arrived
- **First chunk TTS request:** **0.025 s** (reported chunk duration: 990 ms); this is not streamed from the LLM
- **Full Response TTS Latency:** **0.116 s** (Audio duration: 10,000 ms)
- **Total E2E First-Chunk TTFB:** 18.61 s
- **Audio Output File:** [sample_scenario1_response.wav](sample_scenario1_response.wav)
  - Size: 480,044 bytes
  - Format: RIFF/WAVE, 24,000 Hz, Mono, 16-bit PCM
  - Engine Used: `f5_thai`

### Scenario 2: Tool planning with an injected simulated result
- **User Prompt:** `"ช่วยจดบันทึกโน้ตว่า พรุ่งนี้ 14:00 น. มีประชุมสถาปัตยกรรมระบบ AI กับทีมอินฟรา"`
- **Step 2A (Tool Planner):** 4.09 s latency -> Planned Tool: `create_note` with title `"ประชุมสถาปัตยกรรมระบบ AI"` and content `"พรุ่งนี้ 14:00 น. มีประชุมสถาปัตยกรรมระบบ AI กับทีมอินฟรา"`
- **Step 2B:** Harness injects a hard-coded simulated tool result; no `create_note` executor runs. The saved `confirmation_reply` exactly repeats the user prompt, so it is not a success confirmation.
- **Step 2C (TTS Synthesis):** **0.036 s** latency (Audio duration: 6,600 ms)
- **Audio Output File:** [sample_scenario2_confirmation.wav](sample_scenario2_confirmation.wav)
  - Size: 316,844 bytes
  - Format: RIFF/WAVE, 24,000 Hz, Mono, 16-bit PCM
  - Engine Used: `f5_thai`

### Scenario 3: Persona response
- **User Prompt:** `"เหนื่อยกับงานวันนี้มากเลย ช่วยให้กำลังใจหน่อยได้ไหมครับ"`
- **Gateway Persona Latency:** 16.97 s (Emotion: `neutral`, Action: `smile`); saved `persona_reply` exactly repeats the user prompt rather than giving encouragement.
- **TTS Synthesis Latency:** **0.053 s** (Audio duration: 5,210 ms)
- **Audio Output File:** [sample_scenario3_encouragement.wav](sample_scenario3_encouragement.wav)
  - Size: 250,124 bytes
  - Format: RIFF/WAVE, 24,000 Hz, Mono, 16-bit PCM
  - Engine Used: `f5_thai`

---

## 4. Harness configuration observations

1. The harness sets `TEMP` and `TMP` to `D:\GF_web_APP\.cache\tmp`, writes its artifacts under `docs\evidence\D05`, and starts Gateway/TTS on `127.0.0.1`. This shows intended paths and bind addresses, not an independent filesystem trace proving zero writes to `C:`.
2. The harness sends a Bearer token for its requests but does not test unauthorized requests; rejection behavior is not evidenced by this artifact.
3. The script's `finally` block requests termination of the spawned Gateway and TTS processes. The raw JSON does not include process exit codes or service logs.

---

## 5. D05 gate assessment

| Requirement | Target Criteria | Measured / Observed | Result |
|---|---|---|---|
| **Model selection** | Thai semantic quality, required tool shape/execution, and intended Gateway runtime | Structural 11/11 score only; scenario 2 used a simulated result and echoed the prompt; scenario 3 echoed the prompt | **NOT QUALIFIED** |
| **VRAM** | At least 2 GiB free under reviewed environment conditions | 8.03 GiB free in this sample with qwen3.5:9b resident; prior transient spike remains unexplained | **OBSERVED; ENVIRONMENT GATE OPEN** |
| **WAV containers** | Valid audio payloads | 3/3 files have valid 24 kHz mono 16-bit RIFF/WAVE headers; semantic/audio quality not reviewed | **STRUCTURE VERIFIED ONLY** |
| **Streaming latency** | Measure first audio while LLM response is streaming | TTS call was made after the complete Gateway response; 18.608 s request-to-first-audio in scenario 1 | **NOT TESTED** |
| **Storage isolation (D15)** | Verify all writes stay on D: | Harness config points temporary files and artifacts to D:; no filesystem trace collected | **CONFIGURED; NOT INDEPENDENTLY VERIFIED** |

## 6. Later Gateway qualification run

After this initial run exposed empty model content hidden by a user-prompt fallback, the Gateway was changed to reject empty/textless persona output and request `think:false` for persona generation. The system prompt now explicitly preserves Thai-only output, verified tool facts, and exact 24-hour times. The later live check used the same Gateway, Ollama 0.40.1 and `qwen3.5:9b` digest `c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a`.

- Automated checks passed for an empathetic Thai reply without prompt echo or CJK characters, one `get_today_agenda({})` call for the P08 agenda request, and a synthetic agenda summary containing both fixture items and the exact 15:00–16:00 event time without invented priority/deadline.
- Raw artifact: [gateway-qualification-20261009T135141951.json](gateway-qualification-20261009T135141951.json); SHA-256: `baeec248b8026b3f5ff5254f1412226cea166dd30c44f47872db32af255050d5`.
- Reproduction harness: [`scripts/verify-d05-gateway.ps1`](../../../scripts/verify-d05-gateway.ps1). It requires a local `D05_GATEWAY_TOKEN` and writes a unique artifact without recording the token.
- Limit: the agenda result was injected by the harness. No typed local executor, real SQLite business store, owner/timezone filter, external mobile relay, or streaming path was tested. This does not resolve the earlier VRAM transient or qualify the full D05 fixture set.

**Conclusion:** D05 remains **BLOCKED; no model selected**. The later run qualifies only these bounded Gateway/model behaviors. It does not establish executor correctness, full semantic-fixture accuracy, or stable-environment qualification. P08 remains on hold.
