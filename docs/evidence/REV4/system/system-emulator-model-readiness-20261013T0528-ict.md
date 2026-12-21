# Emulator and AI Core readiness recheck — 2026-10-13 05:28 ICT

## Verified now

- `npm run test:rev4:c0:system`: **35/35 passed**. The suite includes the real System HTTP routes, scoped session/grant checks, persistence and the Core-to-System integration harness; model calls in this harness are not live inference.
- `node --test scripts/auth.test.mjs scripts/client-auth-guard.test.mjs scripts/device-session-storage.test.mjs scripts/vercel-relay.test.mjs`: **24/24 passed** for Auth guards, browser-session recovery, storage, and relay policy.
- Follow-up at 05:31 ICT: the complete Rev4 System suite passed **104/104**, and the non-live AI Core planner/router/context/memory/resource-guard suites passed **117/117**. These additional suites use test providers and do not start Ollama inference.
- Fresh System diagnostics report local SQLite/backups healthy (8 fresh backups), D: above its configured free-space floor, API and Node Gateway responding, and private overlay online. Audio is disabled; TTS is unreachable.
- A separate Windows Task Scheduler check confirms `GFWebAppRelayWorker` is **Running** and a matching worker process exists, so the PC-side relay consumer is available for an authenticated mobile request.
- Node Gateway `/health` is `ok`; Ollama 0.40.1 is connected, idle, and limited to one concurrent inference. The configured role/context profile is Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, Qwen3.5 9B DeepPlanner at **8192/2048/4096** tokens. All five configured model tags, including the pinned 512D `embeddinggemma:latest`, are present in Ollama's inventory.
- The Production-config debug APK contains the hosted Supabase/Vercel URLs with relay enabled. Its Supabase Auth health and Vercel `/login` both return HTTP 200. No key or user credential was printed or entered.
- Follow-up at 05:34 ICT used the already-open Android WebView's read-only DevTools channel: the installed emulator app itself fetched `assets/runtime-config.json` (200), resolved the hosted Supabase/Vercel hosts, confirmed relay on and signup off, and fetched Supabase Auth health (200, GoTrue). The publishable key was only used in memory for the GET header; it was not output. No password sign-in was attempted.
- Follow-up at 05:37 ICT emulated offline conditions only inside that WebView and reloaded the app: `https://localhost/login` reached `readyState=complete` and the Login form remained available. Network emulation was restored and the online reload also completed. The native Capacitor page has no Service Worker registration/controller, so this verifies the bundled app shell offline, **not** browser PWA service-worker/offline restart acceptance.
- After regression tests, Gateway remained `ok`, Ollama remained connected with **0 active/resident models**, and the inventory still contained 16 tags; System storage/backups remained healthy.
- ADB sees only `emulator-5554`. The foreground app is `app.gfweb.secretary` at a blank Login form; there is no visible error and no fresh login attempt. A production-config APK update was rejected because its signing certificate differs from the installed package. The installed app was not removed and its data was not cleared.

## Model and login limits

- Available host RAM was **5,728,817,152 bytes (5.34 GiB)** and free VRAM **13,062 MiB**. The live D05 and all-components runners require 8 GiB and 10 GiB free RAM respectively. No live model inference was started below those guards; available VRAM alone does not satisfy the RAM reserve.
- Existing evidence remains valid but bounded: the selected composite profile passed D05 **4/4** and the hybrid Router passed **80/80**; the full 8K synthetic-System P08 route passed with receipt-based replanning and vector-memory exercise. These do not close D05/M01 or select a production model. See [the previous combined Core/System recheck](system-ai-core-regression-recheck-20261013T0519-ict.md).
- The current unsigned release APK is stale for this deployment: its embedded runtime config points to loopback and has relay disabled. No `ANDROID_RELEASE_*` signing variables are configured. Do not use that artifact for mobile login. The existing Production-config debug APK is [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), but it cannot replace the installed package with a different certificate.
- Because the emulator form is blank, this check cannot identify whether the user's earlier login failure was a password/Auth rejection or a post-Auth device-pairing/relay problem. The generic “valid device session” message refers to the latter path and must not be mistaken for proof of a bad password.

## Outcome

System/Core code and mocked integration paths pass. Services, hosted login resources, and model inventory are ready; the complete current live model path and fresh Owner login → pairing → relay → SQLite read remain unverified in this run. No source code, account state, credentials, or business records were changed. This checkpoint is not final production acceptance.
