# Rev4 System and AI Core checkpoint — 2026-10-11 18:45 ICT

## Result

The selected local architecture is implemented far enough for a full synthetic P08 live run, and current repository CI passes. The connected online product and release gates remain incomplete. No hosted database migration or Vercel deployment was performed in this checkpoint.

The owner-selected retention rules are now the implementation policy:

- Personal preferences remain until the owner deletes them.
- Project facts expire after 180 days.
- Conversation text remains until the owner deletes the conversation.
- Run events and tool receipts are purged after 30 days for terminal runs. Active runs are retained.
- Automatic profile facts remain disabled until their retention duration is selected. Memory remains opt-in/default-off.

## Current verification

- `npm run ci` passed format, lint, contracts/behavior/Client/API typechecks, production Client/API builds, **338/338 tests**, and the `/health` + `/ready` smoke.
- After CI, the isolated P08 live test passed again against current code with the selected composite Gateway profile and synthetic SQLite data. It exercised the signed agenda read, receipt-based task-to-event replanning, no-match injection suppression, composite read-only receipts, refusal/safety routes, Thai no-tool fixtures **10/10**, and opt-in synthetic automatic Memory STORE followed by vector search/retrieval.
- The P08 artifact SHA-256 matches its sidecar: [ai-core-live-memory-route-20261011T114432013Z.json](../../P08/ai-core-live-memory-route-20261011T114432013Z.json), `772dc63a7081d1be58371892c0fe3fc551ffe3de86e4698b6f043041e5c46514`.
- The live P08 run used isolated ports 3101/3102 and Ollama 11435. Those temporary listeners closed afterward. The pre-existing 3001/3002 services remained listening; the shared Ollama listener on 11434 was unchanged and not contacted by the isolated qualification server.
- `npm run system:diagnostics`: local SQLite storage **ok**, two backups **fresh**, approximately 9.1 GiB available RAM, 12,413 MiB free VRAM, and 16.8 GiB free on D:. CPU utilization was 100% in this single sample.
- `npm run system:services`: API and Node Gateway **responding**, private overlay **online**, TTS **unreachable**.
- `adb devices -l`: no device currently attached. Earlier synthetic pairing/UI evidence does not establish a current external-network phone session.
- `git diff --check` passed. The initial CI attempt had been blocked by a missing Windows SQLite prebuild in the local dependency directory; restoring the exact 13.0.3 prebuild from the D:-resident staging install restored SQLite 3.53.4, and the complete CI rerun then passed.

## Hosted state and blockers

- Vercel CLI 63.1.2 can access the linked `gf-web-app-secretary` project. The project has **no environment variables and no deployments**. The repository build command now builds contracts and behavior packages before the Angular Client; a direct clean Client build and repository production build pass. The local Vercel CLI build itself still exits with Windows `spawn cmd.exe ENOENT` under Node 24.18.0.
- The linked Supabase project has source migrations `20261011111511_harden_p07_worker_rpc_exposure` and `20261011163000_ai_relay_encrypted_jobs` pending remotely. Their local structural/security verification used a transaction and rolled back; no hosted apply occurred. The earlier hosted Security Advisor snapshot also showed worker-RPC exposure warnings and disabled leaked-password protection; confirm and clear those settings before production.
- A public/remote Tailscale Serve route is not configured even though the private overlay reports online.
- No authenticated external HTTPS → relay → outbound PC worker → local System → encrypted Client result has been demonstrated.
- The protected R2 Supabase export/import, production-shaped encrypted restore/rollback, separate recovery proof, D: encryption custody, and real production-data reconciliation are incomplete. Do not apply the pending hosted migrations before the protected export/recovery gate.
- Real Calendar/Moodle/Gmail/Drive connectors remain intentionally deferred to the final segment; current plugin coverage is local/fake-adapter evidence.
- TTS is not responding in the current service snapshot. Audible Client playback, interruption, lip sync, and current physical-device behavior are not verified.

## Gate status

The current results are local implementation and qualification evidence only. They do not accept C0, D05, P08, G08–G12, or R2, and they do not select a production model or enable production Memory. See the [AI Core conformance evidence](../../P08/ai-core-conformance-20261011.md), [Vercel/Supabase relay checkpoint](vercel-supabase-relay-implementation-20261011.md), and [R2 gate register](../../R2/gate-status-20261009.md).

## Latest source audit and live blocker check — 2026-10-11 19:14 ICT

- Fixed the Rev4 Gateway concurrency hole: streaming runs now count against the shared inference limit, duplicate active run IDs are rejected, and cancellation keeps the run ID reserved until CoreRunner settles. Focused Gateway route tests pass **2/2**. Root `npm run ci` passes again after recovery: **338/338 tests**, format, lint, typechecks, production Client/API builds, and health/readiness smoke.
- A local Vercel production build was attempted without deploying. Vercel's `npm ci` stopped with Windows `EPERM` while unlinking a native SQLite file held by a live process. The failed install partially removed root dependency entries. The exact SQLite package was restored from npm using the lockfile SHA-512; the remaining dependencies/native bindings/workspace links were restored from the D: staging tree with matching root manifests. Client build, SQLite 3.53.4 open, Gateway tests, and the final full root CI now pass. No live service was stopped.
- Current read-only diagnostics at 19:13 ICT: local SQLite `ok`; **2 fresh backups**; API/Gateway responding; private overlay online; TTS unreachable; **9.48 GiB** available RAM, **13,716 MiB** free GPU VRAM, and **16.77 GiB** free on D:. `tailscale serve status` says **No serve config**; Android SDK `adb devices -l` lists no attached device.
- Vercel CLI 63.1.2 is authenticated as `kimhans-8693` and resolves the linked project, but `vercel ls` returns no deployments and `vercel env ls` finds no environment variables. No deploy or hosted configuration write was made. The latest CLI build stopped during `npm ci`; the prior `cmd.exe` failure has not been re-evaluated past that install stage.
- A fresh read-only `supabase migration list --linked` confirms `20261011111511_harden_p07_worker_rpc_exposure` and `20261011163000_ai_relay_encrypted_jobs` are still pending. Do not apply either before protected R2 export/recovery. Local backups are fresh, but they do not constitute the required hosted-business export/import/restore/rollback evidence. The protected export process PID 29728 is still alive at `waiting-for-db-password`; the output directory is empty and no hosted rows have been dumped. Its original interactive session is not the current visible app terminal, and its session handle is unavailable here, so no duplicate export was started.

The isolated P08 artifact at 18:44 predates only the new concurrency reservation fix; the focused route tests and full CI cover that change without another model inference run. C0/P08/D05/G08–G12/R2 remain **NOT PASSED**. External Vercel configuration/deploy, hosted Supabase migration and relay roundtrip, protected R2 recovery, private-overlay service route, current phone session, and live TTS/playback remain open.
