# System and AI Core checkpoint — 2026-10-12 12:50 ICT

This checkpoint supersedes the 12:32 snapshot for Client session recovery, test counts, and local resource readings. C0/P08/G08/R2 remain **NOT PASSED** until their live platform gates are completed.

## Device session and Web Client

- The PC API returns `A valid device session is required` when neither the supplied paired-device token nor the Owner Supabase fallback authenticates.
- Client now restores the device session from the current browser tab and refreshes a server-rejected access token once before retrying the original request. The guard returns this exact failure before controller execution. Expired/revoked refresh state or a repeated guard rejection clears local pairing; a refresh network failure preserves it.
- Focused session/connectivity regressions pass **12/12**. Full `npm run ci` passes **389/389**, formatting, lint, typechecks, Production Client/API builds, and local `/health`/`/ready` smoke.
- Production-config candidate `main-SBUIMRKM.js` includes the recovery branch, with **52/52** Angular service-worker hashes and **8/8** icons verified. Source runtime configuration was restored to Local after candidate build.
- Production still serves `main-A3SKVIVO.js`, which lacks tab-session restoration; `/manifest.webmanifest`, `/ngsw-worker.js`, and `/ngsw.json` return the HTML app shell. No deployment or Owner pairing occurred. The live acceptance sequence is publication, fresh Owner-tab pairing, same-tab reload, token refresh, and Web→relay→PC verification.
- Detailed release evidence: [candidate recheck JSON](device-session-production-candidate-recheck-20261012T1250-ict.json) and [SHA-256 sidecar](device-session-production-candidate-recheck-20261012T1250-ict.json.sha256).

## System and AI Core

- Local API `/ready` reports `ready`; Node Gateway `/health` reports `ok`.
- Free RAM is **4.82 GiB** and free VRAM **13,404 MiB**. The D05 watcher remains active but has not started inference because the user-selected minimum is **8 GiB free RAM**.
- Node Gateway remains the selected Core orchestrator. Runtime context is 8192/2048/4096 and concurrency is 1. Vector/automatic Memory and Audio remain disabled pending qualification.
- Latest prior bounded Core evidence remains Gateway 4/4 and hybrid Router 80/80 synthetic scenarios; full live D05/M01 is still open. The current check did not invoke model inference.
- Local same-user SQLCipher/DPAPI backup and restore passed earlier today, but independent recovery custody and protected current-source R2 archive/restore remain open. One physical Android device is still required for native install, pairing, and screen-level verification. Live provider account use remains deferred.
