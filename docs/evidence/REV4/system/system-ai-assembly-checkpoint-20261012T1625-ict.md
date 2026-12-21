# System assembly and AI Core source audit — 2026-10-12 16:25 ICT

## Scope and evidence boundary

This checkpoint records a current source review and implementation work toward a PC-ready System. No test suite, model inference, live Owner pairing, Production deployment, audio synthesis, or physical-device action was run in this pass. The prior local runtime and deployment state is referenced from the [16:00 readiness checkpoint](system-ready-checkpoint-20261012T1600-ict.md) and [15:41 System/Core checkpoint](system-current-status-checkpoint-20261012T1541-ict.md); it was not re-exercised here.

## AI Core source review

- The live configuration defaults to an **8,192-token Core context**, a **2,048-token Router context**, and **4,096 tokens for Memory extraction**. The configured roles are Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, and Qwen3.5 9B DeepPlanner.
- Intent routing first runs deterministic rules. Only the default/ambiguous path asks the small Router. Its Ollama request supplies no tool definitions, constrains JSON to one `CHAT | TOOL | COMPLEX_TOOL` field, and rejects extra fields or unsupported categories.
- Fast and Deep planners return proposals. The `HttpSystemPort` sends proposals to System; the NestJS System owns the signed-grant checks, allowlist, budget, executor, idempotent receipts, and data access.
- Receipt-based replanning is implemented with one next proposal per iteration. Only successful same-run receipts for signed executors are sent as bounded, untrusted facts; grant metadata is omitted, duplicate calls are suppressed, and the loop is bounded by signed tool budget and Core limits.
- Automatic Memory extraction runs after `response.completed`; System chooses STORE/UPDATE/IGNORE under owner retention and policy. Retrieval remains separately consented. The local source/configuration is present, but this source review is not a fresh model-backed or owner-data Memory acceptance.
- **AI Core implementation is present; qualification is not complete.** Existing composite Gateway evidence is bounded and synthetic. The latest 16:00 D05 attempt stopped before inference because available RAM fell below the 8 GiB preflight. The exact EmbeddingGemma 2 candidate was not accepted by this Ollama runtime; the `embeddinggemma:latest` fallback results are fixture evidence, not a production profile selection.

## System implementation added in this pass

- The local supervisor now has an opt-in lifecycle for the loopback F5 warm process and TTS API, including startup health probes, ownership-aware shutdown, health recovery, internal bearer credentials, and isolated D:-resident temporary paths.
- F5 model weights are loaded lazily on the first synthesis request. Before a cold load, the F5 service requires at least **5 GiB available RAM and 8 GiB free VRAM**; after load it requires at least **3 GiB RAM and 2 GiB VRAM**. The supervisor checks the cold-load floors before starting the Python services. If the runtime or resource checks are unavailable, it leaves Audio degraded/off while starting API and Gateway with Audio disabled.
- Warm-service health now means the CUDA loopback process can accept a request; it separately reports whether model weights are resident. TTS's cold request timeout accommodates lazy load, and the guarded live-smoke script now loads weights through the first synthesis rather than at process start.
- Added regression cases for supervisor ownership/resource fallback and idle CUDA readiness. They were **not run**, per the current ready-first workflow. Audio remains disabled in Production, and this code has not yet been built or runtime-accepted.

## Still open

- Fresh authenticated Owner pairing and Web → relay → PC → SQLite continuity after the current Production Client release.
- One final root/System/Core regression and live qualification after the remaining implementation work is assembled; current D05/M01 is not production acceptance.
- Physical Android install/pairing/screen acceptance (no device was connected in the prior checkpoint).
- Protected current-source R2 archive, independent recovery custody, restore, and reviewed rollback/cutover.
- Live TTS playback/lip-sync/interruption acceptance on a real Client; production Audio stays off until then.
- Real provider credentials/connectors remain deferred to the final implementation segment per the user's earlier direction.

No database rows, secrets, hosted business data, canonical DB selection, or Production Audio policy were changed in this pass.
