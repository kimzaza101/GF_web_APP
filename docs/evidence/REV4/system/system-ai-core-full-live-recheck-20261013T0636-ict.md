# System and AI Core full live recheck — 2026-10-13 06:36 ICT

## Verified in this pass

- The isolated P08 full path returned **PASS** at **8192 context** after passing a **10 GiB** start preflight (measured **10.45 GiB**). It exercised the selected Persona, hybrid Router, Fast/Deep Planner, read-only System receipts, receipt-based task→event replanning, no-match/injection suppression, no-tool safety routes, and synthetic automatic vector Memory capture/search. Artifact: [P08 full route](../../P08/ai-core-live-memory-route-20261012T233557314Z.json), SHA-256 `3ce47fbe6fb3d6a5abe1d5ce6f57c6a26b620a9d4a70323c54dc27c738b3b2f6`.
- The P08 run sampled at most **one** resident model, minimum free VRAM **7,423 MiB**, and minimum free host RAM **5.34 GiB**. It completed and cleaned up its isolated Ollama/API/Gateway processes; the minimum is below the 10 GiB start reserve but did not prevent this run from completing.
- The hybrid Router passed **80/80** fresh synthetic cases and its live Router→Fast Planner→FakeSystemPort smoke. The selected composite Gateway profile separately passed **4/4** in its 05:54 ICT D05 qualification. These are qualification runs, not production-model approval. See [D05 report](../../D05/report.md).
- The exact configured EmbeddingGemma 512D M01 profile was rerun with the expected digest present and matching. Recall@5 **19/19**, positive top-1 **17/17**, empty negatives **4/4**, and wrong-memory/owner-leak/stale results **0**; M01 remains **measured-not-accepted**. See [M01 result](../../R2/memory-m01-active-512d-th035-20261013T0625+0700.json).
- Current local API/Gateway respond, SQLite storage is healthy, **8** encrypted backups are fresh, private overlay is online, shared Ollama has **0** resident models, and isolated ports 11435/3101/3102 are closed. Current resources: **10.87 GiB** available RAM, **13,461 MiB** free VRAM, and **9.05 GiB** free on D:. TTS is unreachable while Audio remains disabled.
- Root CI passed **422/422** and the focused local System/Data integration passed **2/2** earlier in this continuation. Emulator login UI was verified with no credentials entered, then the test emulator was shut down to free RAM for P08; no physical phone is connected.

## Remaining acceptance gates

Fresh Owner login and device pairing/relay on the physical phone, signed Android release, PWA offline/service-worker reload, Audio playback/lip-sync, Owner-reviewed Memory and deletion acceptance, current-source R2 recovery/key custody, production-model selection, and final C0/P08/G08–G12 acceptance remain open. The local tool policy previously blocked isolated Edge/CDP automation before process creation; the PWA browser check was not retried by another automation route. Provider connectors remain deferred to the final segment as requested.

No Owner business records or credentials were read or changed. The P08 and M01 tests used synthetic fixtures only. This report supersedes the 06:25 System/Core resource snapshot for the current host state.
