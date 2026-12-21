# P12 local TTS live loopback verification — 2026-10-11

## Result

The F5 Thai engine completed a live synthesis through the local TTS HTTP API and the generated audio was retrieved and validated. The smoke run reports `status=passed`, `fallback_used=false`, synthesis duration **2,922 ms**, and payload size **140,332 bytes**. The returned WAV is PCM, mono, 24 kHz, 16-bit.

The smoke ran with the locally cached F5 model, offline flags enabled, an ephemeral API token, and loopback-only services. The selected reference was the local `voice_0001.wav` fixture. Host telemetry during the run was **6.50 GiB free RAM** and **14,162 MiB free VRAM**. No external network access or production data was used.

## Defect corrected

The warm F5 adapter previously discarded configured `reference_audio` and `reference_text`, allowing the service to silently use the first dataset reference. The adapter now forwards both settings. A resolver confines configured references to the local voice library and rejects a missing explicit file rather than silently switching voices. The inference wrapper confines F5 temporary WAVs to `.cache/f5-tts-tmp`, uses a per-request temporary directory, restores the prior temp directory after synthesis, and suppresses F5 library stdout during inference to avoid writing transcript or generated text to service logs.

The reusable local smoke is `scripts/rev4-tts-live-local-smoke.ps1`. It checks memory and port preconditions, starts only owned loopback services, validates health and a real synthesis response, retrieves and inspects the WAV, then stops services and removes its temporary logs/audio.

## Verification

- `npm run test:tts`: **49 passed**, 1 upstream Starlette/httpx deprecation warning.
- `npm run ci`: exit code **0**; format/lint/typechecks, production web/API builds, **282/282 tests**, and health/readiness smoke passed.
- Python AST checks and PowerShell parser check passed for the touched runtime/smoke files.
- The smoke process stopped; ports **8090/8092** were clear afterward. Smoke logs and returned audio were removed.

## Limits

This confirms local API synthesis and retrieval of a structurally valid WAV. The audio was **not listened to**; perceived voice quality, client/browser playback, mobile playback, lip sync, and physical-device behavior remain unverified. It does not pass C0, P08, G08–G12, or R2. D05 remains blocked with no selected model. Production data, remote overlay routing, and provider connectors were not accessed.


## PCM signal-level live recheck — 2026-10-11

A follow-up live run used the F5 interpreter declared by `infra/tts-service/run_web.bat` (`SM120_PYTHON`, resolved to `D:\AML\sm120-windows\Scripts\python.exe`). Offline loopback synthesis passed without fallback. The strengthened WAV verifier parsed RIFF chunks and confirmed PCM format, exact payload length, mono 24 kHz / 16-bit audio, and nonzero samples: **70,144** total, **65,599** nonzero, peak absolute amplitude **11,472**. Available RAM at guarded run was **6.13 GiB**, free VRAM **14,073 MiB**.

The smoke now rejects truncated/malformed chunks, an unexpected encoding/format, and an all-zero PCM stream. It also reports a safe failure stage and Python exception class without printing service logs. PowerShell parsing and launcher-path resolution passed. Cleanup was verified: ports **8090/8092** had no listeners, no owned F5/API process remained, and no smoke audio/log files remained. The WAV was not listened to; this still does not verify intelligibility, client playback, mobile playback, or lip sync.


## Launcher-discovered interpreter live recheck — 2026-10-11

The smoke was run again **without** `-PythonPath`; it resolved `SM120_PYTHON` from `infra/tts-service/run_web.bat` and completed successfully. It again returned F5 with `fallback_used=false`, **140,332-byte** mono 24 kHz / 16-bit PCM; the latest waveform had **70,144** samples, **64,553** nonzero samples, peak absolute amplitude **12,622**, and synthesis duration **2,922 ms**. Guarded start reported **6.22 GiB** available RAM and **14,073 MiB** free VRAM. Post-run checks found no 8090/8092 listeners, owned service processes, or smoke temp files. These measurements confirm a non-silent buffer, not intelligibility or listening quality.


## User-listenable sample capture — 2026-10-11

An opt-in `-SaveSample` run preserved the fixed generic test utterance as [WAV sample](p12-tts-live-sample-20261011.wav), **140,332 bytes**, SHA-256 `C4D3828E02081DF1DF931C01092CAF9501B512CA411230DE035533EE2E52BF0A`. The no-argument launcher discovery was used; F5 returned no fallback, **70,144** mono 24 kHz / 16-bit PCM samples, **65,138** nonzero, peak **12,784**, duration **2,922 ms**. It ran offline on loopback. Cleanup left ports 8090/8092 clear, no owned service process and no temporary smoke output. The preserved sample is intended for the user to hear; this agent has not assessed perceptual quality or client/mobile playback/lip sync.

## Missing-checkpoint repair and latest live smoke — 2026-10-11

The latest TTS start failure was caused by a missing F5 checkpoint despite the model-cache directory existing. The guarded smoke preflight now checks the pinned repository revision, checkpoint, vocabulary, and checkpoint SHA-256 before starting services; failure output identifies the stage and error class without dumping service logs. The official [F5-TTS-THAI checkpoint](https://huggingface.co/VIZINTZOR/F5-TTS-THAI/blob/main/model_1000000.pt) was fetched at pinned revision `af023c707f4208e5fc1fce59c1fd1501cfc3fc22`; local size is **1,348,642,003 bytes** and SHA-256 is `304db1ac0ff1d0a92f3cc14951ee053e52e25ae13abfdb5dc339cdb9b3bebc62`.

The repaired loopback smoke then passed using F5 with `fallback_used=false`: **140,332-byte**, mono 24 kHz / 16-bit PCM WAV; **70,144** samples, **64,285** nonzero, peak **9,525**, synthesis **2,922 ms**. It ran offline and stopped its temporary services; ports 8090/8092 were clear afterward. This confirms a non-silent structurally valid waveform, not perceived voice quality, client/browser or phone playback, or lip sync. The TTS service is not left running.

## Fresh F5 CUDA smoke — 2026-10-12 02:44 ICT

The guarded smoke passed again from the launcher-discovered interpreter. F5 ran on CUDA with no fallback and synthesized the fixed Thai utterance in **2,922 ms**. The returned WAV was **140,332 bytes**, mono 24 kHz / 16-bit PCM, with **70,144** samples and **68,955** nonzero samples (peak amplitude **12,321**). Preflight reported **7.47 GiB RAM** and **13,440 MiB free VRAM**. The run was offline and loopback-only; its temporary audio was removed by the smoke script and no sample was saved in this run. Follow-up diagnostics confirmed API/Gateway/overlay healthy, TTS stopped, storage and backups healthy, 7.08 GiB RAM and 13,651 MiB free VRAM. This verifies live local synthesis and a non-silent WAV, not listening quality, browser/phone playback, or lip sync.

## Fresh F5 CUDA smoke — 2026-10-12 06:25 ICT

The reusable guarded loopback smoke passed again with F5 and no fallback. Synthesis took **2,922 ms** and returned a **140,332-byte** mono 24 kHz / 16-bit PCM WAV with **70,144** samples, **68,758** non-silent samples, and peak amplitude **9,660**. Telemetry reported **9.14 GiB available RAM** and **13,392 MiB free VRAM**. It ran offline with loopback-only services; no audio sample was saved. Post-run diagnostics passed for API/Gateway, overlay, SQLite storage, and four fresh backups. TTS and isolated Core ports **8090/8092/11435/3101/3102** were clear, and shared Ollama had no resident model. The WAV was not listened to, so this does not verify perceived quality, browser/phone playback, or lip sync; Audio remains disabled and the TTS service is stopped.

## F5 CUDA smoke recheck — 2026-10-12 09:20 ICT

The guarded offline/loopback smoke passed with `f5_thai`, no fallback, and a 2,922 ms synthesis. The returned mono WAV is 24 kHz / 16-bit PCM with 70,144 samples and 67,728 non-silent samples; no sample was saved. Preflight had 5.54 GiB RAM and 13,344 MiB free VRAM. Post-smoke, API/Gateway, SQLCipher, and four fresh backups remained healthy; ports 8090/8092, TTS service processes, and temporary smoke files were all clear. This confirms local synthesis only; Audio remains disabled and browser/phone playback, perceived quality, and lip sync are not accepted. Machine evidence: [TTS smoke artifact](tts-live-smoke-20261012T0920-ict.json), SHA-256 recorded in its sidecar.
