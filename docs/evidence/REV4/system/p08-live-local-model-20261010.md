# P08 local live-model/SystemPort smoke

- Date: 2026-10-10 (Asia/Bangkok)
- Status: **one isolated local live-model read-only roundtrip passed; G08 remains NOT PASSED**.
- Reproducible command: `npm run test:rev4:p08:live`
- Models used from the existing local Ollama service: `scb10x/llama3.1-typhoon2-8b-instruct` persona and `qwen3.5:4b` planner.

## Scope and result

The smoke starts the real Nest API and Node Gateway under the foreground supervisor, creates a fresh SQLite database under `.cache/test-dbs/`, generates short-lived gateway/SystemPort tokens and an Ed25519 grant key in process memory, pairs a synthetic owner, and creates one synthetic task through the authenticated local API. It then submits a Thai agenda question and waits for the real local Ollama-backed run to finish. No `.local-data` database, production records, Supabase request, remote model, or external connector is used.

The passing run produced a `tool.proposal` for exactly `agenda.today.read` with zero arguments, a successful read-effect receipt containing the synthetic task, and an assistant response that mentioned the fixture title. The task remained `todo`, version 1; event and note table counts remained zero. The script rejects occupied API/Gateway ports before starting, stops only the children it starts, and keeps the generated keys out of logs and arguments.

The script also fixes two deployment-wiring defects found while preparing the live run: the supervisor's API is on `127.0.0.1:3001` while Gateway previously defaulted its SystemPort base to `127.0.0.1:3000`; and the supervisor did not configure the API's `SYSTEM_INTERNAL_TOKEN` or pass the System-owned run-grant key pair. Gateway configuration now consumes `SYSTEM_BASE_URL` and a separate `SYSTEM_INTERNAL_TOKEN`; the supervisor supplies the correct API URL, creates a per-start internal token, and passes grant keys only to the API process.

## Captured artifact

- Isolated database: `.cache/test-dbs/p08-live-1791610735859-21f229f0-125d-4375-a952-6e34f073130f.sqlite`
- SHA-256: `0AB48B25CBA617ED3A4ACCA0161813B314C095EF63544BB4AF60769EB1012977`
- The repeatable command reported `result=PASS`, `receiptStatus=succeeded`, `receiptContainsFixture=true`, `assistantMentionsFixture=true`, `taskVersion=1`, and zero business events/notes.
- After shutdown, API/Gateway ports 3001/3002 were free and only the unrelated Docker Desktop health service remained on port 3000. Ollama stayed running; the three model runners loaded by this smoke were unloaded, returning `ollama ps` to empty.

## Limits

This is one successful local integration sample against the configured defaults, not D05 model qualification or semantic regression evidence. It does not establish repeated output quality, prompt-injection resistance, multi-tenant live isolation, private-overlay/mobile reachability, TTS/audio/lipsync, production-data access, backup/restore/rollback, encryption at rest, grant-key persistence/rotation, or real connector consent. C0 remains **NOT PASSED**, G08 remains **NOT PASSED**, and R2 remains required before production-data use or cutover.

## Composite multi-step live recheck (2026-10-10, 22:55 Asia/Bangkok)

The later isolated run used Ollama 0.40.1 with Vulkan on `127.0.0.1:11435`, the D:-resident isolated model store, `OLLAMA_NOPRUNE=true`, one loaded model at a time, and one parallel request. Preflight recorded 11.26 GiB free host RAM and 14,192 MiB free GPU memory. The role models were Typhoon 8B for persona, Qwen3.5 4B for fast planning, Qwen3.5 9B for deep planning, and EmbeddingGemma for embeddings. Startup logs show `total unused blobs removed: 0`.

The agenda case completed with one zero-argument `agenda.today.read` proposal and a successful read receipt containing its synthetic task. The composite case completed with three zero-argument proposals (`tasks.today.read`, `events.today.read`, `agenda.today.read`) and three matching successful read-only receipts. The receipts contained the synthetic task and event; the task remained `todo`/version 1, the event remained version 1, and there were no notes. Every journal event in both runs carried a timestamp. The assistant answer was not semantically scored by this smoke, and audio publication remained off.

The sanitized result projection and SHA-256/size inventory are in [p08-live-composite-20261010.json](p08-live-composite-20261010.json). The synthetic database/WAL and Ollama logs are retained under `.cache` for local inspection; the isolated API/Gateway ports and Ollama port 11435 were closed after the run. Shared Ollama 11434 was not contacted. This is now one live composite Core-to-System executor sample, not repeated D05 qualification, live vector retrieval, C0/G08 acceptance, private-overlay/mobile proof, or R2 evidence.
