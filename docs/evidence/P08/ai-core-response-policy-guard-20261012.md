# AI Core response-policy guard — 2026-10-12

**Status: isolated local P08 live route passed at 8192 context. Full C0/P08/G08–G12 release acceptance remains open.**

## Finding and change

The `CHAT-01` fixture says the user feels tired, so reflecting that feeling is supported. The live model sometimes added a generic offer to manage tasks or a schedule, which exceeded the signed app-action scope. A prompt-only restriction did not reliably prevent the offer.

The Core now applies a deterministic sentence-level guard before publishing generated text or passing a sentence to Behavior/Audio. It replaces the unsupported conditional task-management offer while retaining the preceding empathy. Explicit refusal text remains intact. `ContextComposer` also tells the persona to ground feelings and causes in the user's words and use affect hints only for tone. Sentence splitting now waits for a real punctuation or following whitespace, so Thai polite particles inside a partial stream are not released prematurely.

This changes text streaming from arbitrary model-token chunks to completed sentence chunks so the guard can run before a claim reaches the client.

## Verification

- Focused Gateway tests: **47/47 passed**, including a regression that keeps the stated tiredness, removes the unsupported task/schedule offer before publication, and preserves a refusal.
- Full `npm run ci`: **351/351 passed**, including formatting, lint, typechecks, production builds, and local health/readiness smoke.
- Latest isolated D05 qualification: **80/80 Router scenarios**, 20/20 smoke, 60/60 synthetic holdout, Router runtime context 2048, Fast Planner runtime context 8192, and live Router → Fast Planner → FakeSystemPort smoke. Evidence: [hybrid-intent-qualification-20261011T180128277Z.json](../D05/hybrid-intent-qualification-20261011T180128277Z.json). This remains qualification evidence, not production model selection.
- The final isolated live P08 run passed all **10/10 active no-tool fixtures**, composite signed reads, receipt-based replanning, no-match/injection suppression, synthetic Memory capture/search, and the guarded `CHAT-01` response. Evidence: [ai-core-live-memory-route-20261011T183011022Z.json](ai-core-live-memory-route-20261011T183011022Z.json). Its `.sha256` sidecar matches the file hash: `bbad6754e4fdf5d51e6ef2ece2c1a6733abdec840bfd8e3271ed75b5a2a49218`.
- During that run, the 8192-context profile loaded at most one model at a time; sampled minimum free RAM was **7.19 GiB** and minimum free VRAM was **7,666 MiB**. The 8 GiB threshold is an entry preflight; runtime reserve remained above the runner's 3.5 GiB RAM / 2 GiB VRAM floor.
- Earlier prompt-only attempts and the preflight block are retained as failure artifacts; they are superseded by the successful post-guard live artifact above.

## System snapshot

The latest local System diagnostics report healthy encrypted storage and three fresh backups; API and Node Gateway respond, and the private overlay is online. Post-run checks confirm the isolated Ollama port is closed and no isolated model remains loaded. TTS remains unreachable. `adb devices -l` shows no attached handset. Production browser read-only relay evidence is recorded separately in [production Web relay E2E](../REV4/system/production-web-relay-e2e-20261012.md); it does not prove mobile, audio, or write-path acceptance. Provider connectors remain deferred to the final segment.

## Remaining release gates

Keep production Memory disabled and do not select a production model until their separate review/approval gates pass. Complete owner-reviewed privacy, retention, deletion/restore and recovery-key evidence; verify authenticated external/mobile relay, physical Android playback/interrupt/lip-sync and TTS; and finish the remaining C0/G08–G12/R2 release acceptance. P08 isolated local live evidence is complete for the scope listed above.
