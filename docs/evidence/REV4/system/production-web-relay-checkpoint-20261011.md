# Production Web and PC Relay Checkpoint — 2026-10-11

## Verified

- Vercel production deployment `dpl_CMe8JCkVwePnupWRn5CwK9cTkxxZ` is `READY` at <https://gf-web-app-secretary.vercel.app>. The remote Angular production build completed successfully.
- The production root returns HTTP 200. Security response headers include `nosniff`, `DENY`, strict-origin referrer policy, and a permissions policy that disables camera, geolocation, and microphone.
- `/assets/runtime-config.json` returns HTTP 200 with `Cache-Control: no-store`. Runtime flags are: SQLite/local PC data backend, remote encrypted relay enabled, public signup disabled, and remote memory, file storage, and audio disabled. Only sanitized flag values were recorded; public client keys were not copied into evidence.
- An unauthenticated request to `/api/relay/pc-key` returns HTTP 401.
- The hosted Supabase Auth policy has email sign-in enabled and public signup disabled. The encrypted relay service identity can sign in with the locally DPAPI-protected configuration.
- Supabase reports all 10 local migrations applied, through `20261011170000_ai_relay_worker_claim_scope`.
- The dedicated `ai_relay_worker` claim is accepted by the hosted policy (`ai_relay_is_worker()` returns true). Before the forward migration, the worker RPC returned HTTP 403 because the initial migration checked the retired `ai_queue_worker` claim.
- The PC worker is currently running and polling the hosted relay. After the claim fix, it has emitted no polling errors. Local System health at `127.0.0.1:3001/health` returns `ok`; the Node Gateway is listening on loopback port 3002.
- The focused relay regression suite passed 10/10. JavaScript syntax checks passed for the Vercel build-path scripts and diff whitespace checks passed.
- The final Vercel upload candidate contained 538 files (18,288,570 bytes). No nonzero local data, DPAPI, SQLite, encrypted dump, local `.env`, Git, Gradle, or pytest-cache files were included; the safe `.env.example` template remains. Cubism sample assets were excluded.

## Still open

- There is no confirmed owner login in Supabase Auth. Public signup remains disabled, so an owner must be provisioned before testing the app's real login flow.
- No authenticated browser request has yet completed the full Client → Vercel relay → PC worker → local System → encrypted response path. The web page is deployed and the worker is polling, but that user-level round trip is not yet proven.
- No phone is attached for Android/iOS native UI and device-session verification. Physical audio and the read-only Google Calendar/Moodle/Gmail/Drive connectors remain deferred.
- The relay worker now has a current-user logon task (`GFWebAppRelayWorker`) using DPAPI-protected settings; `npm run worker:relay:task -- -Mode status` checks it.

## Deployment configuration

Vercel deployment protection is configured to require Vercel SSO on generated deployment domains except custom domains. The production custom domain was checked directly and returned HTTP 200, so app access is gated by the app's Supabase login rather than a Vercel login prompt.

The first production build failed because local Live2D/client scripts required every path to be on `D:`. Build-path validation now preserves the D: requirement on this PC and confines Vercel build writes to the project root. The succeeding Vercel build generated the client bundle in 26 seconds.

The relay claim correction is a forward-only SQL migration. The earlier migration remains unchanged for history; the new migration gives the relay worker a dedicated claim separate from the P07 queue worker.

## Owner provisioning and latest system verification — 2026-10-11 23:55 ICT

- Hosted Auth initially had no Owner account. An Owner identity is now provisioned; the production Auth recovery endpoint accepted a password-setup request with redirect to `/auth/callback` (HTTP 200). This confirms request acceptance only, not inbox delivery or successful Owner login. Public signup remains disabled and email login remains enabled.
- Local API and Node Gateway health return `ok`; the production web root returns HTTP 200; unauthenticated relay key access remains HTTP 401. The dedicated PC worker is active under the current-user scheduled task; its config is DPAPI-protected, the task is configured for at-logon/restart-on-failure, and its identity passed the hosted worker-claim check.
- Latest isolated D05 wrapper passed the composite 8K Gateway scenarios (4/4) and hybrid router corpus (80/80 synthetic cases) in the same run, with at most one model resident and clean isolated-port shutdown. Exact artifacts and hashes are in `../D05/report.md`.
- Owner password setup and an authenticated production browser → relay → PC → SQLite round trip remain pending until the setup email is opened and the Owner chooses a password. No Android device is currently attached. Audio, production Memory, provider connectors, backup/restore and deletion acceptance remain open.

## Current System readiness — 2026-10-12 00:20 ICT

> Historical snapshot. Its pending Owner password and authenticated Web round-trip items were superseded by the successful read-only production check in [the 2026-10-12 E2E evidence](production-web-relay-e2e-20261012.md).

- Local API and Gateway are healthy. Gateway `/health` now reports the process profile: Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B Fast Planner, Qwen3.5 9B DeepPlanner; standard context 8192, Router 2048, Memory extraction 4096. Vector/automatic Memory and audio are disabled.
- Production Web login renders. Visiting `/register` redirects to `/login?signupDisabled=true` and shows the owner-only signup notice. Production runtime reports signup disabled and relay enabled; unauthenticated PC-key access returns 401.
- Supabase Owner identity is provisioned; Auth accepted the recovery email request with the production callback. Inbox delivery and successful password setup/login are not confirmed yet.
- `GFWebAppRelayWorker` is installed for current-user logon and is Running; one worker process is present. The existing Local System supervisor task is Running. Both tasks use limited interactive user context; worker credentials remain DPAPI-protected.
- Latest isolated D05 evidence passes composite 8K profile 4/4 and synthetic hybrid routing 80/80, one loaded model maximum. Standalone 9B remains 9/11; no production model is selected.
- Latest repository `npm run ci` passes **350/350**. The focused Gateway health/auth unit suite passes **4/4**. The broader Gateway package command reported live G07/G08 checks as passed but did not exit after its remaining output; it was stopped, so no full-package pass is claimed.
- Remaining hands-on gates: owner must open the setup email and choose a password; then run authenticated Web → encrypted relay → PC → SQLite round trip. No Android device is attached. EmbeddingGemma profile alignment/reindex, production Memory/audio, backup/restore/deletion, and deferred provider connectors remain open.

## Storage, backup, and service health — 2026-10-12 00:22 ICT

- `npm run system:diagnostics` returned `status=ok`: encrypted local storage passed, backups are fresh (3 snapshots, newest about 4.7 hours old), local DB is 327,680 bytes, WAL 37,112 bytes, and free disk is 12.7 GB against a 5 GB minimum.
- `GFWebAppLocalDatabaseBackup` is Ready, last result 0, next run 03:00 ICT. `npm run system:services` reports API/Gateway responding and Tailscale online; TTS remains unreachable.
- The current resource sample showed about 10.3 GiB available host RAM and 13,684 MiB free VRAM. This is a point-in-time reading; the AI Core integration run previously dipped to 7.75 GiB free RAM without OOM.
