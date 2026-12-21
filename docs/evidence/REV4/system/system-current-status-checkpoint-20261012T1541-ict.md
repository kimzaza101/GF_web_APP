# System and AI Core checkpoint — 2026-10-12 15:41 ICT

This checkpoint records the 15:41 ICT implementation and release recheck. It supersedes the 12:50 checkpoint for local Owner pairing, API Auth target, and Production Client publication. It does not pass C0, P08, G08–G12, R2, D05, or D19.

## Implemented in this checkpoint

- Added a one-time pairing-code endpoint for an authenticated Supabase Owner. The first verified Owner is persistently bound in local SQLite; later Supabase identities and pairing codes for other owners are rejected. Network-issued codes share the bounded source-address rate limit. Existing PC-generated pairing codes remain available.
- Login and Settings can pair through the authenticated Owner account. The code is held in memory for the request and passed through the encrypted relay; it is not displayed or logged. Successful Login now restores the device session first and pairs only when no session exists.
- Local SQLite schema is version 7 and creates `rev4_local_owner_binding` transactionally.
- PC Auth now targets the hosted Production Supabase project so it can verify the Production Owner token relayed from the Client. The project URL and publishable key were read from Vercel environment configuration; no key value was logged.

## Verification

- Local API `/ready` and Node Gateway `/health` returned 200 after restarting `GFWebAppLocalSystem`. The supervisor and relay-worker scheduled tasks are running.
- Local SQLite reports schema version 7 and zero bound owners before the Owner pairing action. No user data was changed.
- Gateway health reports 8192 standard context tokens, 2048 router tokens, 4096 memory-extraction tokens, one concurrent inference, and the configured `embeddinggemma:latest` 512-dimensional profile. This health response is not a fresh D05/M01 acceptance run.
- Formatting, lint, typechecks, and Production Client/API build passed. The latest root CI run passed 394/395 tests; the remaining P08 HTTP test was corrected to send JSON content type and then passed in isolation (1/1). `npm run health:smoke` passed separately after service restart. Do not report the full `npm run ci` command as green.
- Vercel Production deployment `dpl_FNo53791aVgQaRPrDjtr8inoyUJ5` reached `READY` and was aliased to `https://gf-web-app-secretary.vercel.app`. The live page references `main-CSDC2QZM.js`; the bundle contains the pairing flow and session-recovery code. Runtime config, manifest, `ngsw-worker.js`, and `ngsw.json` returned HTTP 200. Runtime config points to `urkhlsfhbxuwsdtshpfb.supabase.co`, enables the relay, disables public signup, and keeps System data local.
- Actual Production Owner pairing and Web → relay → PC → SQLite acceptance remain pending. The user has previously authorized pairing; the Computer Use confirmation policy requires a fresh action-time confirmation before clicking the control that creates a persistent device session.

## Remaining release gates

- C0 and P08/G08–G12 remain open; the Production Owner session has not yet been paired through the newly deployed flow, and reload/refresh/relay continuity has not been retested.
- D05/M01 remain qualification evidence, not production acceptance. The previously selected composite profile passed bounded synthetic cases at 8K; the latest exact embeddinggemma-2:270m attempt failed because the local Ollama runtime does not recognize its architecture. `embeddinggemma:latest` is configured as fallback, but its 19/19 retrieval result is based on synthetic fixtures and is not accepted owner-data evidence.
- R2 independent recovery custody and canonical cutover/rollback remain open. Physical Android install, pairing, and screen-level verification still need a connected device. Real provider connectors and live TTS/playback remain deferred.
- Estimated completion for the System/AI Core implementation is about 70%; verified end-to-end acceptance is about 60%. These are scope estimates, not passed gates.

## Cache cleanup

- The npm content cache was cleaned earlier; npm's `_npx` packages remain.
- Prior inventory found approximately 41.44 GiB under `.cache`, including 16.25 GiB of isolated D05 model artifacts and 12.64 GiB of Android AVD data.
- Automatic policy review rejected the requested bulk cache-folder deletion and also rejected deleting the temporary `.cache/vercel-production.env` file after its required values were copied. The returned reason was `blocked by policy`; no alternate deletion path was used. The temporary file remains ignored by Git and Vercel.
