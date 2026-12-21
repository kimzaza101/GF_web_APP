# P08 resource preflight reconciliation — 2026-10-13 07:20 ICT

The current P08 runner now requires **10 GiB** free host RAM both before Router evaluation and after unloading the evaluator's models; the DeepPlanner's own **10 GiB** model-start guard and **4 GiB VRAM** floor are unchanged. This aligns the runner with the last successful full 8K route, which started at **10.45 GiB** and completed with at most one model resident. The earlier 11 GiB wrapper margin exceeded that measured successful setup without changing the underlying model guard.

The latest intervening P08 run failed `MODEL_UNAVAILABLE` while `qwen3.5:4b` remained resident on isolated Ollama after Router evaluation. The runner now checks that its own process owns port 11435, unloads only known isolated tags, waits for an empty model inventory, and rechecks RAM/VRAM. That cause assessment remains a hypothesis until a new full live pass.

The updated script parses successfully and the related resource-guard, preflight, and cancellation harness tests pass **20/20**. At 07:20 ICT the host has **7.83 GiB RAM** and **12,951 MiB free VRAM**; shared Ollama is empty and isolated ports/PID record are absent. No model was started below the 10 GiB preflight. See the [machine-readable checkpoint](system-ai-core-p08-preflight-20261013T0720-ict.json) and SHA-256 sidecar.

The current Node Gateway `/health` also reports `ok`, Ollama connected, no active inference, one-model concurrency, Persona/Router/Fast Planner/DeepPlanner configured, 8K standard context, 2K Router, 4K Memory extraction, vector Memory and automatic capture enabled with a 512D embedding profile, and Audio disabled. This confirms the current profile/configuration only; no inference ran in this check.
