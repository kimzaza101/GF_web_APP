# Production Web → PC → SQLite Read-Only E2E — 2026-10-12

## Result

Passed the authenticated production Web read-only path after the Owner reported completing password setup. The already-open production browser session reached `/home`; no password was entered or copied by the agent, and no new sign-in dialog was automated.

The Client runtime returned HTTP 200 with `systemDataBackend=local`, `remoteRelayEnabled=true`, and `publicSignupEnabled=false`. The production Home page completed its health, Events, and Notes reads without relay errors. Events and Notes returned their empty states. No business rows were created, updated, or deleted.

The exercised path is Vercel HTTPS → authenticated encrypted relay job → outbound `GFWebAppRelayWorker` → loopback Nest System API → local SQLite repositories → encrypted response → browser. The System/Gateway scheduled services remained Running; local `/ready` and Gateway `/health` returned `ready`/`ok`.

## Defects found and fixed

- The worker route allowlist did not include the Client's local SQLite API paths `/system-data/v1/profile`, `/tasks`, `/events`, and `/notes`. The Home Events and Notes requests were therefore completed as `worker_rejected`.
- The route validator rejected every percent sign in a request path, including percent-encoded ISO date query values such as `%3A`. It now rejects encoded pathnames while allowing encoded query values.
- The connectivity probe contacted the PC API directly using the private-network URL, which is unreachable from a hosted Web client even when the relay works. In remote-relay mode it now requests the read-only `/health` endpoint through the encrypted relay. The worker allowlist permits only that health path in addition to the named app routes.

## Verification evidence

- Production Vercel deployment `dpl_7P2yw9wgqsrLT3HrCqxLrfTqWGBK` reached `READY` and was aliased to `https://gf-web-app-secretary.vercel.app`.
- Production runtime flags: HTTP 200, local data backend, remote relay enabled, public signup disabled. Public keys and all credentials were excluded from this record.
- The production browser rendered `/home` without the previous offline/API-unreachable banner, `worker_rejected`, or other relay error. Its health, Events, and Notes calls passed; empty Events/Notes states were returned.
- Focused worker relay suite: 8/8 passed. Connectivity probe suite: 6/6 passed.
- Full `npm run ci`: formatting, lint, typecheck, production Client/API builds, 350/350 tests, and local health/readiness smoke passed.
- `GFWebAppRelayWorker` and `GFWebAppLocalSystem` were Running after reload; loopback System `/ready` returned `ready` and Gateway `/health` returned `ok`.
- Latest local diagnostics returned `status=ok`: encrypted storage passed, 3 fresh backup snapshots (newest about 5.1 hours old), 12.7 GB free disk, about 9.5 GiB available RAM, and 13.3 GiB free VRAM. These checks do not prove restore/rollback. TTS remains unreachable and `adb` found no attached Android device.

## Scope and remaining gates

This proves the authenticated production **browser read-only** relay path for the listed routes. It does not prove a fresh password-entry flow, writes through the hosted Web app, access from a separate physical network or Android device, production backup/restore/rollback, Memory, audio, or plugin connectors. The browser session was already authenticated when inspected. No phone was attached for this check.

## Fresh Owner-tab recheck — 2026-10-12 01:50 ICT

After the Owner reported completing password setup, the Owner logged into a new production tab and the app reached `/home`. This tab did not have a paired device session. The Home page showed its System connectivity banner, while Events and Notes each showed `A valid device session is required.` No business data was written. This is a recheck of a fresh tab and does not invalidate the earlier paired-session pass above; it does show that the read-only roundtrip was not reproducible in the newly authenticated tab. The test is paused at the missing pairing step pending explicit approval to create an Owner paired-device session and use a one-time code from the PC.

## Owner-paired read-only rerun — 2026-10-12 02:32 ICT

The Owner explicitly approved pairing this signed-in Production tab. A one-time code generated on the PC was submitted in Production Settings; the page confirmed that this device is paired. The code, owner identifier, and session token are intentionally omitted from this report. The token is held in this tab's memory, so reloading or closing the tab will require pairing again.

After pairing, the Production Client completed fresh Calendar and Notes reads through the relay and displayed their empty states. The first Notes render still showed a stale pre-pair session error; a fresh empty-query search cleared it and returned the empty state. Returning Home showed the empty Events/Notes states without the offline/API connectivity banner. No business tasks, events, or notes were created, updated, or deleted; pairing created only the device-session record.

This initially superseded the 01:50 recheck and passed the authenticated read-only Web → relay → PC → SQLite path. The tab holds its token in memory, so this pass alone did not establish stability across a reload or expiry.

## Owner session recovery and fresh read recheck — 2026-10-12 02:40 ICT

A later check found the tab unpaired. The local PC database still held the prior session, but its 15-minute access token had expired, its refresh token was still valid, and the session had never been refreshed. The UI's session token is memory-only; the exact event that cleared that in-memory state was not observable. I revoked that orphaned session locally, generated a new one-time pairing code, and paired the same signed-in Owner tab again. The code, owner identifier, and tokens are omitted.

The first Calendar and Notes views still showed errors from the earlier unpaired state. After explicitly rerunning the Notes search, changing the Calendar month, and returning to Home, the fresh reads showed empty states: no Notes, no Calendar events, and no upcoming Home events. The errors and connectivity banner were gone. No business rows were created, updated, or deleted. This recheck confirms the read-only production Web → encrypted relay → PC → SQLite path with a fresh paired session.

The 02:32 result is superseded by this fresh-read result. Reload survival and live refresh-token rotation after the 15-minute access-token expiry remain unverified; the current browser session is intentionally memory-only. This also does not prove business writes, another network or physical Android access, offline restart, backup restore/rollback, audio, Memory, or provider connectors.

## Owner tab re-pair and Settings error follow-up — 2026-10-12 03:02 ICT

The Owner approved re-pairing the same signed-in Production tab after its prior in-memory session disappeared. Fresh Notes, Calendar, and Home reads again returned empty states with no relay errors; no business rows were changed. The tab remains open with the paired session. Reload and token-refresh survival are still unverified.

Settings continued to display Profile and Reminders session errors from its initial unpaired load. Source inspection traced this to Profile not being reloaded after pairing and the previous Reminders error not being cleared. The local Client now reloads both views on successful pairing and clears the stale error. This change has passed local CI and is included in the rebuilt Android package, but is not deployed to Production. Production Settings therefore still reflects the prior deployed behavior. No production deployment was made.

## Session status follow-up — 2026-10-12 03:10 ICT

The paired Production tab later returned `A valid device session is required` on fresh Home, Settings, and Calendar reads. A read-only local session inventory still showed one active device row, last refreshed at `2026-10-11T19:52:46.387Z`; its access token expired at `2026-10-11T20:07:46.388Z`, while its refresh token remains valid until `2026-11-10T19:38:40.996Z`. The browser keeps the session token in memory, and the exact state-clearing event was not observable. No new pairing, revocation, or business-data write was performed during this follow-up.

This supersedes the earlier statement that the tab remained paired. The Production read-only relay path passed immediately after explicit pairing, but the current tab no longer has a usable session; reload survival and refresh rotation therefore remain unproven. The local post-pair Settings refresh fix is not in the deployed Production client.

## Local reload-recovery implementation — 2026-10-12 04:28 ICT

The local Client now restores the validated per-tab device session from `sessionStorage` after a Web reload and can use its refresh token to rotate the expired 15-minute access token. This is source/build/test evidence only: the current Production deployment predates the change, the authenticated Owner tab is not available for a fresh pair in this check, and no hosted reload or post-expiry refresh was performed. The current Production error therefore remains unresolved until an approved Web release followed by a fresh pairing/read test. The rebuilt APK hash and regression evidence are recorded in [Client build evidence](client-pwa-android-build-20261012.md).

## Error triage and corrected Client candidate — 2026-10-12 08:06 ICT

`A valid device session is required` is emitted by the PC API guard when the supplied bearer token does not resolve to a current, unexpired paired-device session and Supabase authentication cannot establish the Owner fallback. Source inspection confirms the Client now restores a validated session from that tab's `sessionStorage`, rotates its 15-minute access token with the refresh token, and clears a server-rejected session so Settings can offer re-pairing. The request is not automatically replayed after a rejection. Focused connectivity/session tests passed **13/13**; this does not prove the hosted behavior because Production still serves `main-A3SKVIVO.js`.

The local Client was rebuilt in Vercel mode using the live public Production runtime config. Its relay/HTTPS/PC-local-storage/owner-only policy matches Production; the main bundle's checked privileged-key markers are absent. See [candidate build evidence](vercel-client-session-build-20261012T0806-ict.json). No deployment was made. Hosted persistence, refresh rotation, and a fresh Owner-paired relay read still need verification after an approved release.

## Owner pairing and reload recheck — 2026-10-12 17:03–17:06 ICT

The Owner again explicitly authorized pairing this signed-in Production tab. The authenticated “pair current Owner” flow completed and Settings showed this device paired. A read-only check of the encrypted local database confirmed one bound Owner and two active device sessions; identifiers and tokens are omitted. `GFWebAppLocalSystem` and `GFWebAppRelayWorker` were Running, the System API `/ready` and Node Gateway `/health` were ready, and the relay worker's protected loopback target matched the current System API port.

After a browser reload, Settings still showed this device paired, which is evidence that the tab session restored. The first Home connectivity probe displayed “System API unavailable”; after navigating to Notes, the page showed its empty state without a visible relay/session error. This is mixed evidence: pairing and session restoration passed, but the transient health warning and absent profile row mean a stable post-reload Web → relay → PC read is not marked fully passed in this recheck. No business data was created or changed.

The local `local-auth:pairing-code` helper cannot create a code before an Owner UUID is configured or bound; the intended authenticated Production pairing flow handled initial binding instead. This is a limitation of the local recovery helper, not evidence that the Owner pairing flow failed.

### Reload follow-up — 2026-10-12 17:07 ICT

After allowing the app to finish its connectivity checks, the Production Home and Notes views showed their empty states without a connectivity or device-session banner. Settings still showed the paired session and active-session list after reload. This upgrades the post-reload relay result to a successful read-only UI recheck, while retaining the observed Profile page defect: it displays `Profile was not found.` No profile was fabricated or written during this check.

## Missing-profile first-run hotfix — 2026-10-12 17:13 ICT

The Owner Settings page exposed a first-run gap after protected local-data migration: the local `PATCH /system-data/v1/profile` endpoint only updated existing rows, although `ProfilesRepository.upsert` already supported creating one. The endpoint now uses owner-scoped upsert, and Settings treats only the expected initial `Profile was not found.` response as an empty editable profile (Asia/Bangkok, th-TH) rather than an error. It does not write a profile until the Owner presses Save.

The focused HTTP test now covers first profile save for a new owner and subsequent GET. API build and `scripts/system-data-http.test.mjs` passed (1/1); Client typecheck and production build passed. Production deployment `dpl_ojy8hKqgnhsSzTgTJ8KpWze7Lp5B` reached READY; the PC LocalSystem was restarted to load the API change and both API/Gateway returned ready. The Production Settings page reloaded with the paired session restored and without the missing-profile error. A generic connectivity banner still appeared immediately after reload in this observation; stable health-banner behavior remains an open UX/integration check. No profile data or other business data was written.
