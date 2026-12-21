# System and AI Core post-CI / Production recheck — 2026-10-13 02:33 ICT

## Verified in this pass

- Full root CI passed **408/408** with formatting, lint, type checks, Production Client/API builds, all root tests, and local API health smoke.
- Local API and Node Gateway respond; SQLite/storage and encrypted backups report healthy, with **7 fresh backups**. The private tailnet is online. TTS is unreachable while Audio remains disabled.
- Host snapshot: **6,883,823,616 bytes available RAM**, **13,235 MiB free VRAM**, and **9,960,153,088 bytes free on D:**. No Ollama model was loaded. The 10 GiB reserve for another live 9B/P08 run is not met.
- Production serves `main-LAL6IF6O.js`; its SHA-256 matches the current Client build exactly: `d08cc0213a8085eeef2dc371e76617d8c311b09ddaf4b5d38ea449b3bdaca6bb`. The deployed bundle contains the tab-session restore and device-token refresh code.
- Public Production runtime config parses as JSON and reports local SQLite, remote relay enabled, public signup disabled, Memory, File Storage and Document RAG enabled, and Audio disabled. No key or URL value was copied into this evidence.
- Production `/login`, `/home`, `/calendar`, `/tasks`, `/settings`, `/ngsw-worker.js`, `/ngsw.json`, and `/manifest.webmanifest` returned HTTP 200 with their expected HTML, JavaScript, JSON, or manifest content types.
- `adb devices -l` remains empty. Windows exposes no Android/MTP/HONOR/ADB device; the only Android-named PnP item is the virtual spacedesk control.

## AI Core qualification remains bounded

- CI covers the current synthetic Router, Fast/Deep Planner, receipt-conditioned replanning, SystemPort, Memory/vector, Document RAG, cancellation, audio-event, and security regressions. It does not qualify live model quality or enable production model selection.
- Current qualification evidence remains hybrid Router **80/80 synthetic**, composite Gateway **4/4 synthetic**, standalone Qwen3.5 9B **9/11**, and M01 EmbeddingGemma 2 below its target (**17/19 Recall@5**, **15/17 positive top-1**, 5 wrong-memory queries, **1/4** empty negatives).
- No live inference was started in this pass. The full live multi-step P08/Memory route remains unpassed under the current resource floor. C0/P08/G08–G12 are not accepted.

## Remaining gates

- Free at least **10 GiB RAM** before the guarded live model/P08 qualification; qualify and select the production model and embedding profile.
- Reconnect the physical Android device in USB file-transfer / USB-debugging mode for fresh login, session pairing, relay, and native UI acceptance. Configure an owner-approved signing key before signed distribution.
- Verify authenticated offline PWA restart and a real network switch; verify authenticated Client audio playback/interruption/lip-sync before enabling Audio.
- Complete owner-reviewed Memory privacy/deletion/recovery and current-source R2 restore, rollback, and independent recovery-key custody.
- Finish final C0/P08/G08–G12 acceptance. Real provider connectors remain deferred to the final implementation segment by the user's direction.

No hosted configuration, production business data, or Owner Memory preferences/content were changed or read in this pass.
