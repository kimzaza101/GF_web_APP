# Local AI Core runtime resource guard and CI — 2026-10-13 02:48 ICT

## Changes

- Raised the legacy full-stack live AI Core preflight to require **10 GiB free RAM** before its Persona/Router/Fast Planner/Deep Planner sequence. A new regression confirms that 9 GiB is refused even with ample VRAM.
- Added a runtime Ollama resource guard to the supervised Node Gateway. New non-Deep roles require **8 GiB RAM / 4,096 MiB VRAM**; a new DeepPlanner load requires **10 GiB / 4,096 MiB**; an already-resident model requires **3.5 GiB / 2,048 MiB**. Intentional CPU-only mode keeps RAM floors and skips VRAM sampling.
- Gateway model calls are serialized through the guard. It checks Ollama `/api/ps` and current resource samples before model requests, and fails closed if the inventory or required measurements are unavailable. The guard covers Intent Router, Persona streaming, Fast Planner, DeepPlanner, Memory extraction, and Embedding.
- Added regression tests for RAM/VRAM thresholds, CPU-only mode, failed Ollama inventory, serialization/release, and refusal before an inference request. The supervised System task was gracefully restarted with zero active inferences; its API and Gateway readiness checks passed afterward.

## Verification

- Root `npm run ci`: **416/416 tests passed**, format, lint, typecheck, Client/API production builds, and health smoke passed.
- Focused Gateway resource guard + AI Core planner tests: **30/30 passed**; focused ESLint and Prettier checks passed.
- Post-run System diagnostics: `status=ok`, storage healthy, **7** fresh encrypted backups, API/Gateway responding, private tailnet online. Audio/TTS remains disabled/unreachable by current policy.
- Latest resource sample: **6,881,042,432 bytes (~6.41 GiB) available RAM**, **13,235 MiB free VRAM**, and **9,945,219,072 bytes free on D:**. Ollama reported **0 resident models** and Gateway `active_inferences=0`. No live model inference was started because RAM is below the 10 GiB DeepPlanner/P08 floor.
- User reported the phone is plugged in and awake. The configured Android SDK still reports **0 ADB devices**; Windows lists only generic USB Composite entries in the relevant USB filter, with no recognized Android/MTP/ADB device. Physical install, fresh login, paired relay, and native UI acceptance could not run.

## Scope limits

This does not qualify a production model, pass D05/M01 or live P08, accept/freeze C0, complete G08–G12, or validate mobile behavior. Production hosting/configuration and business data were not changed. The latest production Client remains the previously hash-verified bundle; provider connectors remain deferred.
