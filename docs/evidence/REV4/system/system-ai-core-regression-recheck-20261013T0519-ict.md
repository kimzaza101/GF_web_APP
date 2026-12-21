# System and AI Core regression recheck — 2026-10-13 05:19 ICT

## What passed in this check

- Root CI passed: format, lint, client/API/contracts typechecks, production builds, **421/421 tests**, and the SQLite health/readiness smoke.
- The separate safe TTS suite passed **41/41**. It tests mocked/fake engine paths; its single Starlette/httpx deprecation warning is non-fatal.
- System diagnostics are healthy: API and Node Gateway respond, the private overlay is online, the Relay Worker task is Running, encrypted SQLite and eight fresh encrypted backups are healthy, local-data ACL verification covers **44 objects**, and secrets ACL verification covers **3 files**. D: has **9,747,992,576 bytes free**, above its **5,368,709,120-byte** floor.
- Production /login returns HTTP 200 and references main-O7FQKGJK.js. Supabase Auth health returns HTTP 200 with the public Client key. Runtime configuration keeps signup disabled and the relay enabled.
- The live Node Gateway reports Ollama 0.40.1 connected, zero active inferences, and a maximum concurrency of one. Its selected roles are Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, and Qwen3.5 9B DeepPlanner, at 8192/2048/4096 context budgets. The configured vector-memory profile is pinned to embeddinggemma:latest, 512 dimensions; vector search and automatic capture flags are enabled. Audio is disabled.
- Four current P08/D05 JSON artifacts were rehashed, and each supplied SHA-256 sidecar matched.
- git diff --check passes with zero whitespace errors.

## AI Core evidence and limits

The current source and synthetic integration suite pass. Existing live evidence remains: the composite Gateway profile 4/4 and hybrid Router 80/80 passed bounded qualification; the standalone Qwen3.5 9B result is **9/11**. The complete 8K P08 route passed against synthetic SQLite with receipt-based replanning and synthetic vector Memory; its 94-sample trace had a maximum of one resident model, minimum free RAM 10.38 GiB, minimum free VRAM 7,435 MiB, and no OOM. Those results do not select a production model or close D05/M01. The exact EmbeddingGemma 2 candidate remains below the current synthetic retrieval targets.

Current free RAM is **5,523,075,072 bytes (5.15 GiB)**, below the 8–10 GiB inference guard. I did not start a model or bypass the guard. The existing live P08 artifact provides model-runtime evidence, but no new live inference was done in this check.

## System gates that remain open

- Fresh Owner login, device pairing, authenticated relay, and a local SQLite read in one current session. ADB currently lists only emulator-5554; the phone is not visible. The emulator login form is blank and no credentials were entered.
- Physical-phone APK install, signed release, real network-switch/offline-restart acceptance, and live audio playback/interruption/lip sync.
- Current-source R2 recovery, independent recovery-key custody, rollback, reconciliation, and cutover review.
- D05/M01 production model/embedding qualification; Owner-reviewed Memory retrieval, privacy, deletion, and restore behavior; final C0/P08/G08–G12 acceptance.
- Live provider credentials/OAuth acceptance remains deferred to the final segment per the user's direction.

No credentials, access tokens, hosted business rows, or Memory contents were read. This is a current code/service regression checkpoint, not final System or production acceptance. Machine-readable results and hash: system-ai-core-regression-recheck-20261013T0519-ict.json and its .sha256 sidecar.
