# Android 35 emulator and Core smoke — 2026-10-13 03:43 ICT

**Result:** emulator app-shell/network checks and the complete Rev4 System regression passed. Authentication and physical-device acceptance remain open.

## Emulator

- Booted existing AVD Medium_Phone_2 (Android 35, Play Store x86_64), installed the debug-signed APK with the public Production runtime config, and launched pp.gfweb.secretary/.MainActivity.
- The Thai login and device-pairing screen rendered. The APK config points to the Production Vercel/Supabase hosts, uses local PC data behind relay, keeps public signup off, and has Audio off.
- From the WebView (https://localhost), Supabase Auth health returned HTTP 200 with the packaged publishable key. Vercel GET /api/relay/jobs returned the expected 401 authentication_required without an Owner session.
- DevTools network emulation set the WebView offline: 
avigator.onLine=false, the remote request failed, and the locally bundled login shell stayed visible. Network was restored and 
avigator.onLine returned true.
- No credentials or auth tokens were read or entered. Because this AVD has no Owner session, successful sign-in and relay-to-PC data reads are **not** claimed.

Screenshot: [blank login and pairing screen](android35-login-smoke-20261013.png).

## System regression and services


pm run test:rev4:system exited 0: **139/139 passed** (C0 cross-component 35/35; System, storage, relay, Memory, plugins and related checks 104/104). Local diagnostics reported API and Node Gateway responding, private overlay online, and no resident Ollama model. TTS was unreachable while Audio was disabled.

## AI Core model route

The current isolated P08 live artifact reports **PASS** with synthetic fixtures: Router, Persona, Planner, DeepPlanner, receipt-based replanning, read-only System tools, and vector Memory checks. Composite profile: qwen3:1.7b Router, Typhoon2 8B Persona, Qwen3.5 4B Planner, Qwen3.5 9B DeepPlanner, and embeddinggemma. It used 8,192-token context, 80/80 Router scenarios, one resident model maximum, 10.38 GiB minimum sampled free host RAM, and 7,435 MiB minimum free VRAM. See [P08 live artifact](../../P08/ai-core-live-memory-route-20261012T203244283Z.json).

This is local synthetic-route evidence; it does not certify production model quality or make a production model selection.

## Still open

- Physical phone login and authenticated relay → PC → SQLite read after reconnecting the phone tomorrow.
- Signed release acceptance, authenticated offline/reconnect flow, Audio playback/lip-sync, and remaining P08/G08–G12 review gates.

The JSON sidecar contains sanitized statuses and SHA-256 hashes; it contains no credentials or tokens.
