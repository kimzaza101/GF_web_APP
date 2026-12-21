# Voice Studio — verification, 2 November 2026

User-authorized scope: own/authorized reference voice, separate local web app, hear a preview then apply to ARIA; restore the original voice. No profile has been activated on the Owner runtime during implementation.

## Checks completed

- 8 isolated tests pass: reference upload/reload; WAV/silence/duration/consent rejection; same-origin/Host boundary; synthesis HTTP contract and downloadable WAV; matching completed-preview requirement; activation/restore; busy/offline states; corrupted selection; ARIA cache identity and other-voice isolation. Synthesis transport in these tests returns synthetic WAV fixtures, not cloned speech.
- Existing safe TTS suite: 48/48 pass. Non-fatal installed Starlette/httpx deprecation warning remains; dependencies unchanged.
- JavaScript syntax, PowerShell parser and scoped Prettier checks pass.
- Actual browser: desktop and390px mobile screenshots inspected; no390px horizontal overflow. Sample-text control updates text/count; empty library correctly disables generation. No microphone permission/capture or real Owner recording was accessed for QA.
- Local HTTP status: Studio8095 and dedicated F5 engine8094 on127.0.0.1 only; ready/CUDA/assets available; model still lazy/not loaded. Existing ARIA API/Gateway/relay services were not started or restarted.
- Detector returned no regex findings, but ran in degraded mode without full parser/computed-contrast analysis. This is not a full automated accessibility certification.

## Limits

No new reference speech has been supplied. Real new-speaker inference, listening quality and actual Owner ARIA/phone playback still need the user to record/upload and try. No claims about clone fidelity or inference latency. No public hosting/deployment or commercial distribution approval.

Applying a voice writes only a local active pointer. The modified TTS route reads it on each new `secretary_main` request and snapshots a voice-specific cache key. An already-running old TTS process must reload once to pick up this new route; launching ARIA later from this workspace loads it. Previously generated audio remains unchanged.

Screenshots: [.impeccable/review/desktop.png](.impeccable/review/desktop.png), [.impeccable/review/mobile.png](.impeccable/review/mobile.png).

## Same-day resource failure repair and parameter controls

User reported generic synthesis failure. Direct replay returned503/TTS_RESOURCE_LIMIT (system RAM below the unchanged5GiB cold threshold; GPU memory sufficient). After user closed applications, availableRAM rose above11GiB. The originally failed request was retried with32steps/CFG2.0/speed1.0 and completed as087d56f65ea047dc9d74bc8fe6bd773e: real F5 WAV,24000Hz,1.22seconds, nonzero samples verified through the actual download endpoint. No Owner voice activation occurred and no acoustic/fidelity approval is inferred.

Health now exposes measured/required RAM/VRAM and inference_ready using the same guard as synthesis. Studio retains bounded upstream error codes and shows an actionable error; no arbitrary upstream text is copied. Steps/CFG are editable, validated and stored per preview; activation carries selected parameters and preview-specific cache identity through ARIA TTS/manager/F5adapter.11 isolated tests and existing48TTS tests pass; JavaScript syntax/scoped formatting pass.

Only idle session-owned Studio/F58094 processes were restarted; ARIA API/Gateway/relay were unchanged. The browser-control binding became unavailable during this follow-up, so new parameter controls have source/syntax validation but no fresh screenshot or actual slider/recording interaction verification. Reload the open page once to load new controls. Prior screenshots show the earlier UI.
