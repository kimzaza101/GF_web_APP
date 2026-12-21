# AI Core and System readiness recheck — 2026-10-13 02:22 ICT

## Checks completed

- `npm run ci`: **408/408** passed, including format, lint, typecheck, Client/API production builds, the full root test set, and local health smoke.
- Focused `npm run test:rev4:c0:system`: **35/35** passed.
- AI Core C0, Router, Planner, pipeline, vector Memory, Document RAG, and behavior suites: **124/124** passed on synthetic fixtures.
- Safe TTS/API/cache/chunker/adapter/queue subset: **41/41** passed. After this change, `npm run format:check` and `npm run lint` passed again.
- Local-data ACL verification passed for **43** objects; local-secret ACL verification passed for **3** files.
- Live checks: API and Node Gateway responding; System supervisor and encrypted Relay Worker scheduled tasks are `Running`; backup task is `Ready` for its 03:00 run; storage/integrity diagnostic `ok`; **7 fresh backups**; private tailnet connected; Ollama has **0 resident models**. Available RAM was **4,803,178,496 bytes (4.47 GiB)**, free VRAM **13,235 MiB**, and D: free space **9,967,652,864 bytes**. TTS is unreachable while Audio is disabled.

## AI Core qualification boundary

- The hybrid Router's **80/80** and selected composite profile's **4/4** are synthetic qualification results, not production model acceptance. The standalone Qwen3.5 9B result remains **9/11**; no production model is selected.
- The latest live P08 route in the existing evidence passed its synthetic multi-step/System-receipt and Memory path at 8K, but its sampled minimum free RAM was **5,167,616,000 bytes**. A later live attempt safely hit the 10 GiB wrapper reserve and did not complete. No live inference was started in this recheck because RAM is below that floor.
- The latest M01 EmbeddingGemma 2 evaluation remains below its synthetic target: Recall@5 **17/19**, positive top-1 **15/17**, **5** wrong-memory queries, and only **1/4** empty negatives. Keep Memory preference-controlled and do not claim D19/model acceptance.
- C0/P08/G08–G12 remain unaccepted. Owner-reviewed Memory privacy/deletion/recovery, current-source R2 restore and independent key custody, offline PWA restart, physical Android login/relay, signed release, and live Client audio/lip-sync remain open. Real provider connectors remain deferred to the final segment per user direction.

## Android and network scope

- Debug and unsigned release APKs both built with the auth-storage backup exclusions; their rules were decoded from the packaged APK resources in the [Android backup evidence](android-backup-exclusions-20261013T0209-ict.md). Release signing remains unconfigured.
- ADB still lists **0** devices. Windows has generic USB Composite entries but no Android/MTP device, so no installation or physical UI check is claimed.
- Tailscale is connected, but Serve has no route **by design for the current application path**: the later user-selected ADR-0010 uses Vercel + Supabase encrypted relay + PC outbound polling and supersedes ADR-0009 for app traffic. No Tailscale configuration was changed.

## Test-harness privacy correction

The first unfiltered `npm run test:tts` run included STT tests that locally opened a sample from the repository voice dataset. That run is not counted as a synthetic-only result; no audio or transcript was copied into chat or evidence. The default runner now allowlists tests that do not use the voice dataset, and the isolated safe subset passed **41/41**. STT accuracy remains unverified by this recheck.
