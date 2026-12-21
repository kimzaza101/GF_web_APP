# AI Core Hybrid Intent Routing (2026-10-11)

Status: implemented and locally exercised. This is component-level evidence; it
does not pass D05, P08, G08, or production acceptance.

## Routing

1. Deterministic policy runs first for system controls, unsupported writes,
   unsupported dates/integrations, owner-scope overrides, known simple reads,
   and known conditional/composite reads.
2. For ambiguous text, `IntentRouter` calls the local `qwen3:1.7b` classifier.
   It receives only the user text and a fixed JSON schema with `CHAT`, `TOOL`,
   or `COMPLEX_TOOL`; it receives no tool definitions or arguments.
3. `CHAT` continues to Persona, `TOOL` goes to Fast ToolPlanner, and
   `COMPLEX_TOOL` goes to DeepPlanner. Existing embedding routing remains the
   fallback if the classifier is unavailable or returns an invalid result.
4. Model labels are routing hints only. Tool proposal schemas, signed grant,
   budget, and SystemPort authorization remain authoritative before execution.

## Evidence

- `node scripts/evaluate-hybrid-intent-router.mjs`: Qwen3 1.7B hybrid route
  evaluation scored 20/20 on the checked synthetic cases; 11 ambiguous cases
  used the small model and 9 were handled by deterministic rules/guards. Warm
  small-model classifications took 82–114 ms; the first cold classification
  took about 5.0 seconds in this run.
- The same script exercised live Ollama Router and Fast ToolPlanner through
  CoreRunner against `FakeSystemPort`: one `agenda.today.read` proposal was
  accepted by the fake System executor; the run completed. Persona output and
  business data were synthetic.
- Focused unit suite: 67/67 passed across routing, provider JSON contract,
  CoreRunner dispatch, planner, and supervisor environment forwarding.

## Resource check (2026-10-11 22:25 +07)

- Found that Fast ToolPlanner omitted Ollama's `num_ctx` option. With Ollama's
  model default, the live `qwen3.5:4b` runner had loaded at 131,072 tokens and
  occupied 5.04 GiB VRAM, despite the project AI Core limit being 8,192.
- Fast ToolPlanner now sends the configured context explicitly. After unloading
  that stale runner, the live hybrid evaluation passed again (20/20 plus the
  Router -> Fast Planner -> FakeSystemPort smoke); `ollama ps` reported
  `qwen3.5:4b` at 8,192 context / 3.01 GiB VRAM and `qwen3:1.7b` at 2,048 /
  1.26 GiB. Focused DeepPlanner/provider tests passed 23/23. The managed
  Gateway was restarted from source and its health endpoint returned `ok`.
- At the post-run snapshot, the RTX 5060 Ti reported 16,311 MiB total, 7,407 MiB
  used, and 8,644 MiB free. Host RAM was 31.65 GiB total / 6.21 GiB free. The
  free-RAM value is below the D05 preflight requirement of 8 GiB, so the Persona
  8B + DeepPlanner 9B full-profile / OOM qualification was not run.
- Likely operating mode is sequential model loading with Ollama unloading idle
  models when available VRAM is insufficient; this is not proof that every
  Persona/Planner combination fits concurrently. Ollama documents that model
  concurrency depends on available VRAM and idle models may be unloaded to make
  room for a new model: https://github.com/ollama/ollama/blob/main/docs/faq.mdx

## Limits

- The model score is a small synthetic routing sample, not semantic or
  production qualification. Cold model loading is noticeably slower than warm
  calls.
- The CoreRunner smoke used a fake System executor, not local SQLite, a signed
  live System grant, mobile, or hosted relay.
- The previously qualified D05 composite profile predates addition of the
  Router model and must be rerun before any D05/profile production claim.
- P08/G08 and real-user tool execution remain gated by their current acceptance
  evidence.

## Current integration checkpoint (2026-10-11 23:14 +07)

- The expanded hybrid corpus passes **80/80** (20 smoke and 60 additional
  synthetic cases). The retained [routing artifact](../D05/hybrid-intent-qualification-20261011T155842020Z.json)
  and its SHA-256 sidecar were verified. The additional corpus has been used
  for fixes and is now regression evidence, not an independent human-reviewed
  quality benchmark. Negated reads, conceptual questions, and multi-source
  Memory requests have deterministic guard coverage.
- The full isolated **live Gateway -> signed SystemPort -> local SQLite** run
  passes, including an ambiguous question through Router/FastPlanner, actual
  event receipts, receipt-based conditional planning, injection/no-match
  suppression, composite reads, ten no-tool cases, and explicitly enabled
  automatic Memory STORE -> vector retrieval. The [integration artifact](../P08/ai-core-live-memory-route-20261011T161353236Z.json)
  has SHA-256 `2044a82b9056dcffe829aa1eed12f8c9f01735526687cbdadd0f8f46220ee130`.
- Fixed a real reply-grounding defect: a successful single-event read could
  lose the event title/time in Persona generation. Single events/tasks now
  use the existing bounded receipt formatter. Focused Core/router/planner
  regressions passed **78/78** after that fix.
- The integration run captured 85 resource samples and observed all five
  models (Router, Persona, FastPlanner, DeepPlanner, embedding), with at most
  one model resident. Lowest sampled free host RAM was **7.75 GiB**; lowest
  free GPU memory was **7,652 MiB**; peak GPU usage was **8,659 MiB**. No OOM
  occurred in this run. Normal LLM context was 8K, Router 2K, and the separate
  Memory-extraction use of the 4B model 4K. The sampler now accepts both
  legitimate 4B role profiles; earlier failed artifacts remain preserved.
- This supersedes the earlier fake-System-only integration limit above.
  Data is still disposable/synthetic, and resource peaks are sampled. The run
  does not include live TTS/STT, physical Client playback, online relay/mobile,
  simultaneous model residency, production data recovery, or production
  acceptance. Isolated ports 11435/3101/3102 were closed after cleanup.
- Final `npm run ci` passed formatting, lint, typechecks, production builds,
  **349/349 tests**, and local health/readiness checks. Log:
  `.cache/ci-20261011-2314.log`. The idle managed Gateway was restarted after
  verifying its supervisor ownership; the new process is healthy with the
  current Router/receipt formatter source. Shared Ollama was not restarted.
- Relay-worker setup now defaults to the managed System at
  `http://127.0.0.1:3001`, with a validated loopback-origin override. The old
  hard-coded port 3000 would miss the managed API. PowerShell parser
  validation passed; no worker credentials or hosted deployment were created.

The next structural work is the configured PC relay worker and deployed Web
Client, followed by the complete audio path. Provider connectors remain in
the owner's requested final segment.

## Updated isolated qualification and unresolved Core gaps — 2026-10-11 23:55 +07

- After the earlier 76/80 hybrid result, the final isolated D05 wrapper passed the composite Gateway profile **4/4 at 8192 context** and the current hybrid Router corpus **80/80** in one run. Router was `qwen3:1.7b` at 2048; Planner model checks used 8192. Automatic GPU placement and max one resident model were recorded. The 9B standalone stage was skipped by request, so its independent 9/11 result remains. This is synthetic qualification evidence, not user-reviewed production quality.
- The isolated D05 start baseline was **11.22 GiB free RAM / 13,941 MiB free VRAM**. The earlier integrated live Core/System route had a sampled low of **7.75 GiB RAM / 7,652 MiB VRAM free** and no OOM. This demonstrates that the tested sequential route completed without OOM; it does not show that the 8 GiB RAM reserve stayed intact during the entire integrated run or guarantee every workload.
- The Gateway health response still omits effective role context/model/Memory flags, so its current process settings need a safe readback. The plan targets `embeddinggemma-2:270m` (512 dimensions), while current source/profile remains `embeddinggemma:latest` (768 dimensions); Memory stays disabled in production until the embedding profile/reindex path and M01 privacy/recovery gates are settled.
- Personal profile facts are excluded from automatic Memory until a retention class is approved; exact user-quoted preferences and explicitly owned project facts follow the user-selected retention periods. The plan now says this explicitly.
- The latest `npm run ci` checkpoint passed **350/350 tests** plus formatting, lint, typechecks, production build and local health/readiness checks. D05 overall, C0, P08/G08, Memory production enablement and production recovery/device acceptance remain open.

## Runtime configuration readback — 2026-10-12 00:20 +07

Gateway health now exposes a redacted per-role runtime profile without tokens: Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, Qwen3.5 9B DeepPlanner; normal context 8192, Router 2048, Memory extraction 4096. Vector/automatic Memory and audio are false in the live process. The health/auth test verifies the response does not contain the Gateway token. Focused Gateway unit suite passed 4/4; repository CI passed 350/350.

The embedding gap remains visible and gated: live profile is `embeddinggemma:latest` at 768 dimensions, while the plan target is `embeddinggemma-2:270m` at 512 dimensions. Memory remains disabled until profile migration/reindex and M01/privacy recovery checks are complete.