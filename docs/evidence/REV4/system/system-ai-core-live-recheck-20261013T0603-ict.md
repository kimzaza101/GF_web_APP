# System and AI Core live recheck — 2026-10-13 06:03 ICT

## Change made

The P08 live run exposed a single-model Gateway switching failure: after DeepPlanner completed, Ollama still reported the 9B model resident, so the final Persona stream was rejected by the 8 GiB new-model reserve. `RuntimeResourceGuard` now unloads the exact last model used by this Gateway before any role switch when `OLLAMA_MAX_LOADED_MODELS=1`. After an owned unload it waits up to 15 seconds for the existing RAM/VRAM start reserves to return. It never unloads an unknown model, and the configured thresholds were not lowered. A regression test covers delayed host-memory recovery before switching from DeepPlanner to Persona.

## Verification

- Focused resource-guard, Gateway-guard, and P08 cancellation tests: **15/15 passed**.
- `npm run ci`: exit **0**. Format check, lint, typechecks, production Client/API builds, **422/422 tests**, and `/health` + `/ready` SQLite smoke passed. The two AI Gateway files were separately checked with Prettier because the root formatter list does not include that directory.
- Isolated D05 Gateway profile at 8192 context: **4/4 scenarios passed** with Persona 8B, Fast Planner 4B, and DeepPlanner 9B. Hybrid Router: **80/80**, including a live Router/Fast-Planner/FakeSystemPort read smoke. One model was resident at a time; isolated services cleaned up. The standalone 9B-only candidate matrix was skipped by the selected composite-profile scope.
- Isolated live P08/System at **8192** context: **PASS**. Receipt-based conditional replanning executed task-read then event-read, the no-match condition correctly skipped the later event step, scope/safety cases passed, and composite read receipts remained read-only. Synthetic automatic Memory capture occurred after response completion; vector search retrieved the synthetic marker with untrusted-context handling. Maximum resident models: **1**; sampled minimum free RAM: **5.26 GiB**; sampled minimum free VRAM: **7,416 MiB**. No OOM occurred.
- P08 JSON SHA-256 verified against its sidecar: `593a859b2ce1dcc705807a06443b5bec7bb64170a9bc4960de2db6fefb6bdae4`. D05 summary, profile, and Router hashes match the referenced artifacts.
- Fresh local diagnostics: storage `ok`, eight encrypted backups `fresh`, D: free **9.07 GiB** against a **5 GiB** floor, API and Node Gateway responding, private overlay online. TTS is unreachable while Audio remains disabled. Ollama is idle after the isolated runs.

## Login and remaining acceptance

The Android 16 `Medium_Phone` emulator is booted with `MainActivity` foreground at `/login`, no visible auth error, and no credentials entered. ADB sees only the emulator, not the physical phone. Production Supabase email Auth is enabled and public signup is disabled, but a fresh password login has not been attempted; pairing, authenticated relay, and relay-to-SQLite acceptance therefore remain open. The native offline shell check does not prove browser PWA Service Worker/offline restart behavior; the WebView had no registered Service Worker.

D05/M01 remain **IN QUALIFICATION / NOT PASSED** and no production model is selected. The standalone 9B candidate matrix, signed Android release, physical-phone login/relay, owner-reviewed Memory privacy/deletion, current-source R2 restore/cutover and independent key custody, Audio playback/lip-sync, real plugin connectors, and final C0/P08/G08–G12 acceptance remain open. Provider connectors remain deferred per the user's direction.

The CI build regenerated `apps/client/src/assets/runtime-config.json` with local loopback URLs and relay disabled. Treat that file as a local development asset; the hosted Production runtime config was verified separately. No deployment, credentials, user business data, staging, or commit occurred in this recheck.

## Artifacts

- [Machine-readable checkpoint](system-ai-core-live-recheck-20261013T0603-ict.json)
- [P08 live evidence](../../P08/ai-core-live-memory-route-20261012T230054782Z.json)
- [D05 run summary](../../D05/d05-isolated-run-20261013T055428121.json)
- [D05 composite profile](../../D05/gateway-qualification-20261013T055550055.json)
- [D05 Router evaluation](../../D05/hybrid-intent-qualification-20261012T225623222Z.json)

## Current configured M01 profile rerun — 2026-10-13 06:14 ICT

The current `embeddinggemma:latest` 512D profile (digest matches the local Gateway configuration) produced **19/19 Recall@5**, **17/17 positive top-1**, zero wrong-memory/owner-leak/stale results, and **4/4** correctly empty negative cases across 21 synthetic fixtures. It used automatic GPU placement; model-reported VRAM was 681,417,113 bytes. Temporary SQLCipher artifacts were removed; the isolated 11435 runner stopped, and shared Ollama had zero loaded models afterward. Hash-verified result: [M01 profile rerun](../../R2/memory-m01-active-512d-th035-20261013T061350+0700.json). This is measured-not-accepted synthetic evidence only; it does not close Owner review, D19, D05/M01 production selection, or phase gates. One evidence limitation: `expected_model_digest` is null because the launcher ran in a child PowerShell process; the startup manifest and observed model digest were independently checked against the configured digest.

## Browser PWA offline probe — blocked before execution

The Codex IAB reused an existing authenticated browser session, so I stopped without further page inspection or interaction. A separate headless Edge/CDP launch was rejected by the local tool policy before process creation. No isolated browser profile was created; no credentials were entered and no app data was changed. Production `ngsw.json` and `ngsw-worker.js` are served, but Service Worker control, offline reload, and online recovery remain unverified. No alternate UI route was used to bypass the policy block.

## Browser PWA offline probe — blocked before execution

The Codex IAB reused an existing authenticated browser session, so I stopped without further page inspection or interaction. A separate headless Edge/CDP launch was rejected by the local tool policy before process creation. No isolated browser profile was created; no credentials were entered and no app data was changed. Production `ngsw.json` and `ngsw-worker.js` are served, but Service Worker control, offline reload, and online recovery remain unverified. No alternate UI route was used to bypass the policy block.
