# Production release and System/Core integration checkpoint — 2026-10-12 16:45 ICT

## Verified in this pass

- `npm run ci` passed formatting, lint, typecheck, Client/API/contract builds, **397/397 tests**, and `/health` + `/ready` smoke.
- `npm run test:tts` passed **50/50** Python tests. These are automated tests; they do not prove live TTS synthesis or device playback.
- Vercel Production deployment `dpl_DLNpixLq6X9WbALHk4xVkzS8qA2w` reached `READY` and was aliased to `https://gf-web-app-secretary.vercel.app`.
- Production runtime config reports `systemDataBackend=local`, `remoteRelayEnabled=true`, `publicSignupEnabled=false`, Memory/File/Document RAG enabled, and Audio disabled. No environment secret values were read or printed.
- Through authenticated Vercel requests, `/`, `/manifest.webmanifest`, `/ngsw.json`, and `/ngsw-worker.js` returned **HTTP 200** with their expected content types.
- Production serves `main-CSDC2QZM.js`; the bundle contains the browser `rev4-device-session` restore path and `recoverRejectedAccessToken` rejection recovery.
- Local API `/ready` and Node Gateway `/health` are healthy. The current sample is **7.86 GiB available RAM** and **13,962 MiB free VRAM**. No inference was started. `E:\AndroidSDK\platform-tools\adb.exe devices -l` found no attached device.
- System source now starts optional loopback F5/TTS under supervisor ownership, lazy-loads F5 weights, checks RAM/VRAM before inference, requires a warm-service credential, and identifies CUDA OOM responses. Production Audio remains disabled until live playback acceptance.

## Remaining acceptance gates

- Complete a fresh authenticated Owner pairing against this Production release, then verify Web → encrypted relay → PC System → SQLite continuity across reload/session refresh. The production bundle is correct, but that live Owner path was not exercised in this pass.
- D05/M01 live model qualification is still blocked at **7.86 GiB RAM**, below the accepted 8 GiB start floor. Prior fixture/synthetic outcomes are not a production model selection.
- R2 still needs a protected current Owner export, independent recovery custody, restore verification, and reviewed canonical cutover/rollback.
- Physical Android install/pairing/screen acceptance remains open because no ADB device is connected.
- Live TTS synthesis/playback/lip-sync/interruption remains unaccepted; Production Audio is off. Real provider credentials/connector activation remain deferred to the final implementation segment per the user.

## Build/deploy and cleanup notes

- The first local `vercel build --prod` could not run its `npm ci`: Windows rejected unlinking the native SQLite `.node` file while the local API was serving. The normal cloud `vercel deploy --prod` completed successfully without stopping the PC System.
- A requested cleanup of the exact generated Gradle/Pytest cache directories (about **1.82 GB**) was rejected by automatic approval review. No cache files were deleted. `.gitignore` now excludes these generated directories from Git status; the files remain on disk.

This checkpoint records source/build/deployment evidence only; it does not mark C0, P08, G08, R2, D05, Audio, or Android acceptance as passed.
