# Emulator, System, and AI Core smoke — 2026-10-13 06:25 ICT

## Results

- Root `npm run ci`: **422/422** tests passed; format, lint, typecheck, production Client/API builds, and health smoke passed.
- Fresh focused local integration: **2/2** passed. The P08 test routed a synthetic request through the actual System HTTP port with a fake model provider; the data API test covered owner isolation, validation, paging, and versions against an isolated test database.
- Android emulator `emulator-5554` launched `app.gfweb.secretary` and rendered the Thai login and device-pairing form. No login was attempted; no credentials, Owner session, or business records were read. [Screen capture](emulator-login-screen-20261013T0620-ict.png), SHA-256 `680eccbab3ef103c46fbee3522363427e43fd3a430984c119d61fa83d6005912`.
- The APK's packaged runtime config points to the configured Vercel Client and Supabase, with relay enabled and public signup disabled. A no-credential emulator DNS/ICMP probe resolved and reached the Supabase host. From the PC, the production login returned HTTP 200, and Supabase Auth health returned HTTP 200 using the APK's bundled publishable key (the key was not displayed). These checks do **not** prove password authentication or relay pairing.
- The installed APK is a **debuggable** build; the available release APK is **unsigned**. It is suitable for emulator checks, not final distribution acceptance.
- Local API and Node Gateway health each returned HTTP 200. System diagnostics report storage **ok**, eight fresh encrypted backups, private overlay online, D: free space **9.05 GiB**, RAM available **8.45 GiB**, and GPU free VRAM **12,917 MiB**. TTS is unreachable while Audio remains disabled. Shared Ollama has zero resident models.

## Model evidence

- The latest earlier full isolated P08 route returned **PASS** at **8192 context** across Persona, hybrid Router, Fast/Deep Planner, read-only System receipts, receipt-based replanning, and synthetic vector Memory capture/search/injection checks. Its sampled minimum free RAM was **5.26 GiB**, below the **10 GiB** startup reserve; see [P08 result](../../P08/ai-core-live-memory-route-20261012T230054782Z.json). It proves the synthetic route executed, not that the memory reserve or production gates passed.
- The selected composite Gateway profile separately passed **4/4** D05 scenarios at 8K, with one model resident at a time and minimum sampled free RAM **9.03 GiB**; see [D05 report](../../D05/report.md).
- A fresh M01 run at 06:25 used the exact configured 512D embedding digest, and `expected_model_digest` now matches the loaded/tag digest. Recall@5 **19/19**, positive top-1 **17/17**, empty negatives **4/4**, and wrong-memory/owner-leak/stale results **0**. It remains synthetic and **measured-not-accepted**; see [M01 result](../../R2/memory-m01-active-512d-th035-20261013T0625+0700.json).
- No new full-chain model run was started: current RAM **8.45 GiB** is below the P08 **10 GiB** start reserve. The M01 evaluator did pass its separate 8 GiB preflight. No production model has been selected.

## Still open

Fresh Owner login and device pairing/relay on the physical phone remain for tomorrow; the exact login error has not been observed on the emulator. Signed Android release, PWA offline reload/recovery, Audio playback/lip-sync, Owner-reviewed Memory and deletion acceptance, current-source R2 recovery/key custody, production-model acceptance, and final C0/P08/G08–G12 gates remain open. Provider connectors stay deferred to the final segment as requested.

The temporary emulator screenshot/XML, two isolated synthetic test databases, and M01 runner logs created during this check were removed from `.cache`; the screenshot is retained here as review evidence. No Owner data or credentials were accessed.
