# M10 spike: F5-TTS-THAI in the browser (onnxruntime-web + WebGPU)

Date: 2026-11-02. Branch: `claude/adoring-jang-b0fd9c`, based on `migration/cloud` (`aaa94ab`).

## Verdict

**Ship on desktop only, behind the capability gate. Use NFE 16. On the phone F5 works but is too slow for chat (27–58 s per short sentence), so the phone stays on text or system TTS for now.**

- F5-TTS-THAI v1 + Vocos run end to end in Chromium over WebGPU. Output matches the Python pipeline: the tokens are identical and the waveform tracks the ORT-CPU fixture (correlation 0.93). The audio level and spectrum match the PyTorch reference.
- On the RTX 5060 Ti in foreground Chrome 156, NFE 16 gives RTF ≈ 1.5 (5.7 s for 3.8 s of audio). NFE 32 gives RTF ≈ 3.7 (13.8 s). That fits "show text first, audio later". The old CUDA service took about 2 s per call (per the `f5_service.py` docstring).
- The cost is a 743 MB model download per device and about 1.45 GB of browser memory, plus 9–48 s to create the session on cold load.
- The phone `DNP_NX9` (Snapdragon 8 Gen 3, Adreno 750, 11 GB) ran it in Chrome 156 over WebGPU on 2026-11-04. A 3.8 s sentence took about 58 s at NFE 16 (RTF ≈ 15.5) and about 27 s at NFE 7 (RTF ≈ 7). The ORT-CPU path took 1163 s for 3.7 s of audio, so a WASM fallback is not viable. A device without WebGPU + shader-f16 must stay text-only.

## 1. What the Python service runs

Source: `infra/tts-service/scripts/f5_service.py` → `f5_tts_th.tts.TTS(model="v1")` (pip `f5_tts_th` 1.0.9, sm120 venv). Note: `app/engines/f5_thai.py` is only a sine-wave stub with test hooks.

| Item | Value |
| --- | --- |
| Checkpoint | `hf://VIZINTZOR/F5-TTS-THAI/model_1000000.pt` (snapshot `af023c70…`, 1,348,642,003 B, EMA weights, loaded as fp16) |
| Vocab | `hf://VIZINTZOR/F5-TTS-THAI/vocab.txt`, char tokenizer ("custom"), unknown char → 0 |
| Model | DiT dim 1024, depth 22, heads 16, ff_mult 2, text_dim 512, conv_layers 4, pe_attn_head 1, text_mask_padding False |
| Vocoder | `charactr/vocos-mel-24khz` (snapshot `0feb3fdd…`), mel 100 bins, n_fft 1024, hop 256, ISTFT padding `center` |
| Sampling | Euler ODE, NFE 32 (linspace; EPSS table for NFE ≤ 16), sway −1.0, CFG 2.0 (cond + uncond batched), speed 1.0 |
| Duration | `ref_frames + len(th_to_g2p(gen)) * 5/speed`, doubled if < 50 frames |
| Text | `normalize_text` (strip symbols, repeat before ๆ via ssg syllables, Thai number words) → `chunk_text` (pythainlp words, ≤ 100 chars); tokens = `ref_text + ". " + " " + " " + gen` |
| Reference | `preprocess_ref_audio_text` (pydub clip ≤ 15 s, trim silence edges, +50 ms) → mono, RMS-normalise to 0.1, 24 kHz; output scaled back by `rms/0.1` |

`voices/secretary_main.wav` (7.78 s) has no stored transcript. I transcribed it with faster-whisper large-v3-turbo and fixed obvious ASR errors by hand. No one has checked it by listening:
`ตอนเด็กๆไม่ยอมกินผัก แม่คะยั้นคะยอว่ากินเถอะนะ ชีวิตผู้ใหญ่มันขมกว่านี้ เราถึงยอมทาน`.
**Action:** the owner should confirm this text. A wrong ref_text degrades cloning.

## 2. ONNX export (`infra/tts-service/scripts/export_onnx.py`)

- `f5_flow_fp16.onnx` holds one CFG-guided flow evaluation `(x, cond, text, t, cfg) → flow`. Inputs and outputs are fp32, the inside is fp16, and the text embedding is recomputed every step. Export uses the legacy TorchScript exporter at opset 17, with dynamic `n` and `nt`.
- `vocos_decode.onnx` maps mel `[1,100,F]` to wav. The ISTFT is rewritten as a real-DFT matmul plus a `conv_transpose1d` overlap-add, so the graph has no FFT op.
- The reference mel is precomputed (`ref_mel.f32`, 688 frames). The Euler loop, sway schedule, tokenizer and duration estimate run in JS.
- Parity on ORT-CPU vs torch with random inputs: flow max |diff| 0.168 (|ref| max 16.9, fp16), Vocos max |diff| 5.7e-7.
- Every output, download and cache is on D:, as D15 requires. The ONNX files are in `D:\GF_web_APP\.cache\m10\out`, the whisper model in `D:\GF_web_APP\.cache\m10\hf`, and TEMP in `D:\GF_web_APP\.cache\m10\tmp`. I installed nothing; the script uses the existing `D:\AML\sm120-windows` venv. **No weights are committed.**

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| f5_flow_fp16.onnx | 680,888,763 | ad16fe3f0dbfbd75f01ff81bda751aa7a1896019903d8f27c311293ef45bb632 |
| vocos_decode.onnx | 62,558,499 | 9f610f6258f27a62d6ed69c955a8cf726597ea2ea4b4d708e3c5308d6722243e |
| ref_mel.f32 | 275,200 | f42a58e089ea472fbc9b2d06c5ce7936e8d91206309dd624e4f2259fb937ba3e |
| manifest.json | 27,653 | 845cdb07f411cd027f60dac39d23308055f89f10b9932a31f7f52be082342be2 |
| fixture/noise.f32 | 415,200 | 1fed9e66d865d72c736b3cc48fec881b0d7f1261b4a7ba98879bcbf54c2a7239 |
| fixture/expected.f32 | 357,376 | 465df0f8485338cd58b4a26ab7a39c88273b1f42f8894d13d02fb9f9bafb05a2 |
| fixture/expected.wav | 178,732 | 6b499c710b5a2f4a44e6c042b1dfd917350c223f8701a6fe7be61cf6fc30dd31 |
| fixture/torch_reference.wav | 178,732 | 80c1c3cc8d477acb658680d9b2bbc98da1d9e949a3c305fa0f3119217d562778 |

I skipped the fp32 flow graph (about 1.35 GB). It is above what browsers can comfortably hold, and fp16 is what the Python service already runs.

To reproduce:

```bash
D:\AML\sm120-windows\Scripts\python.exe infra\tts-service\scripts\export_onnx.py --ref-text-file D:\GF_web_APP\.cache\m10\ref_text_fixed.txt
```

## 3. Client code

- `apps/client/src/app/audio/f5-thai-text.ts` ports `normalize_text`, `number2text` and `chunk_text`. It keeps the Python quirks on purpose. `scripts/f5-thai-text.test.mjs` asserts against outputs produced by Python f5_tts_th, and both tests pass. The test is wired into `npm test`.
  - Shortcut 1: pythainlp/ssg are replaced by `Intl.Segmenter("th")`. Only ๆ after a multi-syllable word can differ.
  - Shortcut 2: `th_to_g2p` length is approximated by a calibrated ratio, `ipaPerChar` = 1.62 (range 1.52–1.83 over 8 sentences). The fixture gave 1043 JS frames vs 1038 in Python.
- `apps/client/src/app/audio/f5-onnx-engine.ts`:
  - `checkF5Support()` never throws. It returns `unsupported` when `navigator.gpu` is missing, there is no adapter, `shader-f16` is missing, or `deviceMemory` < 4 GB.
  - `F5OnnxEngine.load(ort, baseUrl)` loads the models. `ort` is injected, so the client gets no new npm dependency yet.
  - `synthesize(text, {nfeStep, speed})` runs the pipeline, and `toWavBlob()` turns the result into a WAV.
- Harness: `node scripts/m10-f5-harness/serve.mjs`, then open `http://localhost:8787/?auto=1&runs=5&nfe=16`. It serves the TS engine through Node 24 type-stripping, loads ORT-web 1.30.0 from jsDelivr, runs the parity check against the Python fixture (`parity=0` skips it), and POSTs JSON results to `D:\GF_web_APP\.cache\m10\results`.

Checks run: the text test passes, eslint is clean on the new files, and `tsc --strict` is clean on the engine.

## 4. Measurements (PC: RTX 5060 Ti 16 GB, Windows 11)

The sentence is `สวัสดีค่ะ วันนี้มีนัดประชุมตอนบ่ายสองโมงนะคะ`: 355 generated frames, 3.78 s of audio, 1043 total frames including the 688 reference frames.

| Run | Browser | NFE | Synthesis (s) per run | RTF |
| --- | --- | --- | --- | --- |
| A | Chrome 156, foreground window, isolated profile on D: | 32 | 14.2, 13.8, 15.1, 14.0, 13.7 | ~3.7 |
| B | Chrome 156, foreground | 16 (EPSS) | 6.3, 5.7, 5.7, 5.8, 5.6 | ~1.5 |
| C | Claude desktop built-in Chromium 152, hidden pane (background tab) | 32 | 16.5, 18.3, 24.2 / 33.8, 23.6, 22.0 | 4.4–8.9 |

Vocos takes 26–35 ms per chunk, so the cost is almost entirely the 22-layer DiT.

| Load / memory | Value |
| --- | --- |
| Download (localhost) | 3.3–11.4 s for 743 MB |
| Session create | cold 24–48 s (shader compile); warm 8.7 s |
| JS heap after load | 713 MB (model buffers held during create); 14–16 MB after runs |
| `measureUserAgentSpecificMemory` | 1,448 MB after load, flat across runs (no growth) |
| GPU memory (nvidia-smi delta, run C) | +1.2 GB (2.6 → 3.8 GB) |

Parity in the browser vs the ORT-CPU fixture, with the same noise and duration: tokens identical, waveform correlation 0.934, max |diff| 0.45. Those numbers fit fp16 drift accumulating over 32 Euler steps; they do not indicate a logic error. The fixture WAV and the torch WAV have matching RMS (0.097 vs 0.103), peak (0.77 vs 0.76) and band energies. **No human has listened to any output yet**, including NFE 16 against NFE 32. Listening is the next check.

### Phone `DNP_NX9` (measured 2026-11-04)

Android 16, Snapdragon 8 Gen 3 (`pineapple`, Adreno 750), 11 GB RAM, Chrome 156.0.8078.73. The harness was reached over `adb reverse tcp:8787 tcp:8787`, so the page counts as a localhost secure context. The adapter reported `qualcomm adreno-7xx` with shader-f16.

| NFE | Synthesis (s) per run | RTF |
| --- | --- | --- |
| 16 (EPSS) | 59.2, 58.4 | ~15.5 |
| 7 (EPSS) | 27.1, 26.3 | ~7.0 |

| Load / memory | Value |
| --- | --- |
| Download over adb | 26.0 s for 743 MB |
| Session create | 14.1–16.2 s |
| `measureUserAgentSpecificMemory` | 1,448 MB after load, flat across runs |

The thermal status was 2 (moderate) after the runs, so long sessions may get slower.

The Capacitor WebView (156.0.8078.47) was **not** measured, because the installed APK is a release build and cannot be inspected. Chrome on the same device is the proxy. The WebView needs its own WebGPU check before anyone relies on it.

## 5. What worked and what failed

Worked:
- The fp16 DiT graph on the WebGPU EP.
- The in-graph ISTFT.
- int64 text input.
- The dynamic sequence length.
- The JS Euler loop.
- Cross-origin isolation for the memory API.

Failed or limited:
1. ORT-CPU/WASM is about 300× slower than real time, so there is no CPU fallback.
2. The cold session-create time is high.
3. The 743 MB download must be cached (Cache Storage/OPFS) before production use.
4. The hidden or background tab is throttled, so timings from it are pessimistic.

Not tried yet, in rough order of expected gain. The first item matters most for the phone:
- Shorten the reference clip. It is 688 of 1043 frames, and attention is quadratic, so a ~3 s ref could roughly halve the time.
- Keep `cond`/`text` on the GPU across steps with `Tensor.fromGpuBuffer`.
- Use int8/q4 weight-only quantization to shrink the download.
- Measure on the phone.

## 6. Plugging into AudioQueue

`AudioQueueService.enqueue({ id, url, text })` plays any URL through `<audio>`, and `LipSyncService` analyses that element. Integration needs no change to the audio or character code:

```ts
const support = await checkF5Support();
if (support.status !== "supported") return; // device stays text-only
const engine = await F5OnnxEngine.load(ort, modelBaseUrl); // once, after first idle
const res = await engine.synthesize(sentence, { nfeStep: 16 });
audioQueue.enqueue({ id: `${msgId}-${i}`, text: sentence, url: URL.createObjectURL(toWavBlob(res.samples, res.sampleRate)) });
// revoke the object URL when the item finishes
```

Feed sentence by sentence (the gateway chunker already splits on Thai boundaries) so playback of chunk 1 overlaps synthesis of chunk 2. Run the engine in a Worker when this is wired into the app, so the 32-step loop does not block the UI thread.
