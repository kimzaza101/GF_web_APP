# Client PWA and Android debug build — 2026-10-12

## Implemented and verified

- Added Angular service-worker support and a Web App Manifest for the production Client build. The Angular `public/` directory is now copied into the build output.
- Added `assets/runtime-config.json` to the prefetched app shell because Client bootstrap must read this file before Angular starts. The service-worker configuration has no API `dataGroups`; it does not cache relay responses, authentication, conversations, or private business data.
- The production build emits `manifest.webmanifest`, `ngsw.json`, and `ngsw-worker.js`. A temporary localhost production serve returned HTTP 200 for these files and `assets/runtime-config.json`. The app rendered its Thai Login and pairing screen with no browser console errors. The browser inspection bridge does not expose `navigator.serviceWorker`, so active registration and offline restart were not directly observed.
- Root `npm run ci` passed format check, lint, typechecks, production Client/API builds, **351/351 tests**, and health/readiness smoke.
- Capacitor Android sync passed with five plugins. Gradle `assembleDebug --no-daemon` passed with Android SDK on `E:\AndroidSDK` and Gradle cache on D:.
- APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, **16,072,399 bytes**, SHA-256 `F81EE926B3FD2A08AC825CCF7DE5151A17E1E28816F83094350AA4FC9EE91B8A`; package `app.gfweb.secretary`, version `1.0`, target SDK 36.
- `adb devices -l` returned no connected devices. The APK has not been installed or launched on a phone in this check.

## Current production recheck

The Owner completed login in the production browser. The authenticated page reached `/home`, but this fresh tab had no paired device session: the Home connection banner appeared, and Events/Notes displayed `A valid device session is required.` No business data was written. A previous read-only production relay pass remains documented in [the earlier E2E report](production-web-relay-e2e-20261012.md); this fresh tab cannot repeat it until the user approves creating a paired-device session and the PC issues a one-time pairing code.

Current local service diagnostics report the API and Node Gateway responding, private overlay online, and TTS unreachable. These local checks do not prove PWA offline behavior, a physical Android session, audio playback, or the full production relay path for this new tab.

## Remaining client gates

- Install and offline restart through a browser with service-worker inspection.
- Install and exercise the APK on the physical Android device, including secure storage and pairing.
- Verify session recovery across an intentional tab reload and access-token refresh expiry.
- Publish the reviewed local Client changes to Production after release approval.

## Production-config Android verification — 2026-10-12 03:43 ICT

- Rebuilt the Client from the live public Production runtime config, then synced Capacitor and assembled the Android debug APK. The embedded config was checked from the APK archive: Vercel API and Supabase Production hosts, PC-local business data, encrypted relay enabled, public signup disabled. The publishable key was not printed. The local source runtime config was restored after the build.
- APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,634,414 bytes**, SHA-256 `678A6A8C13D80BBF29275BDF1F73E96B26AFACCBBFC46B0E0E8F98161091213E`.
- Installed into a clean Android 16 emulator sandbox, launched, and visually inspected the Production-config login and device-pairing screen; see [emulator screenshot](client-android-login-pairing-20261012.png). No credentials or pairing code were entered. The emulator was shut down after capture. No physical phone was attached.
- The source change for the reported missing-device-session error maps the API response to Thai pairing guidance and routes an authenticated unpaired Client to Settings. Focused regression tests pass **7/7** and root `npm run ci` passes **352/352** tests with formatting, lint, typechecks, builds, and health/readiness smoke.
- This verifies build and emulator launch only. The source fix remains local; Production Web was not redeployed. Production pairing/relay after the fix, browser session recovery across reload/refresh, physical-device secure storage, and offline PWA restart remain open.

## Owner pairing and product icons — 2026-10-12 02:32 ICT

- The Owner approved pairing the signed-in Production tab. The first pass returned empty Calendar and Notes states, but a later check found the memory-only device token missing while its PC session row remained active. A replacement session was paired; fresh Notes, Calendar, and Home reads then returned empty states without relay errors. No business rows were written. Reload persistence and live refresh-token rotation remain unverified. See the [paired production relay evidence](production-web-relay-e2e-20261012.md).
- Replaced the generic Angular PWA icon with a branded portrait made from the Live2D character asset already bundled in the Client. The same mark now serves as the PWA install icon, browser favicon, Apple touch icon, and Android launcher icon. The repeatable source generator is [generate-client-icons.ps1](../../../../scripts/generate-client-icons.ps1).
- PWA PNGs at 72–512px, the 180px Apple icon, and Android density/adaptive assets were regenerated. Manifest paths exist at their declared sizes. `aapt dump badging` resolves the APK launcher to the adaptive icon resource.
- `npm run ci` passes formatting, lint, typechecks, production Client/API builds, health/readiness smoke, and **352/352 tests**. `npm run test:tts` passes **49/49** service tests; these are fixtures and do not prove live speech.
- Capacitor Android sync and Gradle `assembleDebug --no-daemon` pass. APK: 17,075,406 bytes, SHA-256 `6ACF6B87CC30EF0BC9E02FBC6EB5A435B1B17887748EFE569EEFBAA734C5605E`; package `app.gfweb.secretary`, target SDK 36.
- Latest local diagnostics: API and Node Gateway responding, private overlay online, database storage and three backups fresh. Available RAM was **6.96 GiB**, free VRAM **13,687 MiB**, and free D: space **12.67 GB**. The TTS API and F5 warm service remain unreachable; no Android device is attached.

Active service-worker control/offline reload is still not directly observed. The local browser check reached the sign-in/pairing UI, but its read-only evaluation surface does not expose `navigator`; the earlier static asset responses remain the only direct offline-related evidence. Physical Android install/launch, real speech/lip sync, protected restore/rollback, and Production deployment remain open.

The latest System diagnostics at 2026-10-12 02:42 ICT report API and Node Gateway responding, private overlay online, encrypted storage healthy, three fresh backups, **7.37 GiB available RAM**, **13,516 MiB free VRAM**, and **12.18 GB free D:**. TTS was unreachable before the isolated live smoke attempt started. D05's 8 GiB free-RAM reserve was not met.

## Fresh read-only Android emulator launch — 2026-10-12 04:40 ICT

- Booted the existing `Medium_Phone_2` AVD in emulator read-only mode; emulator temp/user state was directed to D:. Installed and launched package `app.gfweb.secretary` from the current Production-config APK (`17,634,862` bytes; SHA-256 `EF459FDC7512946BA1D29DED9D8A69F105D0876E018ED69EAA38ADADC99AD86E`). Android reported `app.gfweb.secretary/.MainActivity` as the resumed activity.
- Visually verified the Thai Login and device-pairing UI in [the emulator capture](client-android-emulator-login-session-20261012.png). The filtered logcat window contained no Android fatal exception or Chromium/network error. No credentials or pairing code were entered. The emulator reported no connected network, so this does not verify sign-in, pairing, API/relay access, or device-session recovery.
- This closes only install/launch and first-screen evidence for an emulator. It does not establish physical-phone behavior, secure-storage persistence across reinstall, or production Web reload/refresh behavior. No production deployment or hosted write occurred; the current Production Web bundle still predates the local session-recovery fix.

## Fresh Production asset check — 2026-10-12 04:42 ICT

A read-only HTTPS request returned HTTP 200 and still referenced `main-A3SKVIVO.js`. That published bundle does not contain the new per-tab `sessionStorage` Login copy; the current local Production-config build `main-NSNYOQOL.js` does. The browser session-recovery correction remains source-only until an approved deployment. No credentials, pairing code, or hosted write were used.

## Follow-up: paired-session guidance and rebuilt APK — 2026-10-12 01:59 ICT

- The fresh-tab recheck exposed an unclear Client error: an unpaired Owner tab showed a generic API connection banner and raw English session errors. Client now classifies the exact `A valid device session is required` response as `pairing-required`, guides the Owner to Settings, and translates the same local-data error to Thai.
- The connectivity regression suite passes **7/7**. The subsequent full `npm run ci` passes **352/352 tests**, format, lint, typechecks, production builds, and health/readiness smoke.
- Capacitor sync and Gradle `assembleDebug --no-daemon` pass again with the guidance included. Final APK: **16,631,311 bytes**, SHA-256 `2D2925C419878CC68F951930B7ED6CEE0357046ED496C30AA2ACCA69FA38CEAB`, package `app.gfweb.secretary`, version `1.0`, target SDK 36. ADB still reports zero connected devices.
- This correction improves the local Client response. The deployed production page still needs a new deployment before it reflects the copy change; deployment was not made in this check.

## Production-config Android package — 2026-10-12 02:02 ICT

- Read the public Production runtime config over HTTPS and reused it as build-time Client config without printing the publishable key. It reports `systemDataBackend=local`, remote relay enabled, public signup disabled, and the Production Vercel/Supabase hosts.
- Rebuilt and inspected the APK archive to confirm those flags and hosts are embedded in `assets/public/assets/runtime-config.json`.
- Final APK: **16,631,311 bytes**, SHA-256 `3E4BF007E1004EB271D5A92DE2B4B75EBF37A3D040E2BC66DE56C78A425AEAA5`; package `app.gfweb.secretary`, target SDK 36.
- `assembleDebug` passed. ADB still has zero connected devices, so physical install/launch and real-device sign-in/networking are not verified. The APK uses the current Production frontend; the latest pairing-guidance source change remains local until a Vercel deployment is approved.

## Fresh Owner re-pair and production-config Android rebuild — 2026-10-12 03:02 ICT

- Repaired the signed-in Owner Production tab after the prior memory-only access token had disappeared. Fresh Notes, Calendar, and Home reads returned empty states without relay errors; no business rows were written. The paired tab remains open because reload survival and access-token refresh are not yet qualified.
- The fresh Settings view exposed stale Profile and Reminders errors left over from the initial unpaired load. Local Client code now reloads both after pairing and clears the prior reminder error. Root `npm run ci` passed after this change; the fix is local and has not been deployed.
- Rebuilt the Android debug package from the current Client code with the public Production runtime configuration. The APK archive contains the Production Vercel/Supabase hosts, `systemDataBackend=local`, remote relay enabled, and signup disabled. The source runtime config was restored to local development values after Capacitor sync; the embedded Android and browser build assets retain the Production settings. No publishable key was printed.
- `assembleDebug --no-daemon` passed with `ANDROID_HOME=E:\AndroidSDK`. APK: **17,634,338 bytes**, SHA-256 `D7AFE291786870C5E3EDE6F65F0934A7ECF7FF42E7CF52907666D8D31A55FB17`; package `app.gfweb.secretary`, version `1.0`, target SDK 36. `apksigner verify` passed with APK Signature Scheme v2. `adb devices -l` still reports no attached phone, so installation, secure-storage behavior, and native relay use remain unverified.
- The same current Client production frontend remains at the existing Vercel deployment. Publishing these local UI changes requires release approval; no deployment was made.

## Rejected-session recovery follow-up — 2026-10-12 04:15 ICT

- Client now clears local pairing state after an exact System `401/403 A valid device session is required` response. This lets the Settings view offer pairing again when a browser still held an apparently paired but server-rejected token. No request is replayed, so a write is not duplicated; unrelated authorization failures do not clear the session.
- Focused connectivity/session regressions pass **9/9**; root `npm run ci` passes **354/354** plus format, lint, typechecks, production builds, and health/readiness smoke.
- A read-only recheck of the open Production Calendar still displays `A valid device session is required.` That deployment predates the local fix. No production deployment, new pairing, or business-data write occurred during this check. The same-origin browser session remains memory-only, so fresh/reloaded tabs still require pairing.
- Production relay read-after-pair, web session refresh/reload behavior, physical Android, and offline PWA behavior remain unverified.

## Production-config APK after rejected-session recovery — 2026-10-12 04:15 ICT

- Rebuilt the Client using the public Production runtime config fetched over HTTPS; the publishable key was not printed. Capacitor sync and Gradle `:app:assembleDebug --no-daemon` passed.
- APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,634,472 bytes**, SHA-256 `596A38731C78DBA0EA037E8F32542026B40675F7FE8DB6AE4C0A2276A83CCBB6`; package `app.gfweb.secretary`. `apksigner verify` confirms APK Signature Scheme v2.
- APK archive inspection confirms the Production Vercel/Supabase hosts, local PC data backend, encrypted relay enabled, public signup disabled, and Memory/Audio disabled. The source runtime config was restored to local API values (`127.0.0.1`, relay off) after the build.
- No phone or emulator was attached for a post-build install/launch; the earlier emulator screenshot predates this APK. Physical secure-storage, sign-in, pairing, and relay use remain unverified.

## Browser session reload recovery — 2026-10-12 04:28 ICT

- The session failure was traced to browser storage lifecycle: the PC still had a valid refresh session, but a page reload discarded the tab's in-memory refresh token. The Client now stores the validated device session in that tab's `sessionStorage`; reload restores it, and the existing `getAccessToken()` path rotates an expired access token. Expired refresh sessions, malformed session data, unpair, and an exact server rejection clear the tab entry. Native storage remains Keychain/Keystore-backed. Browser tokens remain readable to same-origin JavaScript and are scoped to the tab; they are not written to `localStorage`.
- New tab-storage and existing connectivity/session regressions pass **13/13**. Root `npm run ci` passes **358/358 tests**, formatting, lint, all typechecks, Client/API production builds, and health/readiness smoke.
- Rebuilt the Production-config Client and Android debug package from the public runtime configuration. APK archive checks confirm Production Vercel/Supabase hosts, local PC data, relay enabled, signup disabled, Memory/Audio disabled, and the updated session code. APK: **17,634,905 bytes**, SHA-256 `6B40D314C48FB060ECEBBDD7F74DC0B12B3A1F07FDB2AE86131BEB90A264295A`; package `app.gfweb.secretary`; APK Signature Scheme v2 verifies. Gradle temporary files/cache were directed to D: and `E:\AndroidSDK` was used as the SDK. The source runtime config was restored to local values.
- The Production Web deployment still predates this fix. It has not been deployed, and the new reload/refresh behavior has not been verified against the hosted relay. A new Production pairing and post-reload read are required after release; testing refresh rotation also requires the access-token lifetime to elapse. No physical phone/emulator was attached for this build.
- Offline service-worker restart, live hosted reload/refresh, physical Android pairing, protected current-source R2 restore/rollback, audio playback/lip sync, and release approval remain open.

## Final Production-config UI/APK recheck — 2026-10-12 04:35 ICT

- Corrected the Login-page pairing copy after local browser inspection showed it still described memory-only storage; the latest Login and Settings screens now both explain per-tab `sessionStorage` and reload support. The local Production-config Web build rendered the updated Thai pairing guidance. No credentials or pairing code were entered.
- A fresh read-only Production fetch still serves `main-A3SKVIVO.js`, whose Login copy says the session is memory-only; the new per-tab wording is absent. Public runtime flags still report local PC data, relay enabled, and signup disabled. This confirms the session recovery source fix has not been published.
- After this copy fix, root `npm run ci` again passed **358/358 tests**, formatting, lint, typechecks, Production Client/API builds, and health/readiness smoke. Latest local System checks report API and Node Gateway responding, private overlay online, storage/backups healthy (4 fresh backups), D: ACL on 27 objects, secret ACL on 3 files, and relay worker task Running. TTS remains unreachable while Audio is disabled.
- Rebuilt the Production-config Android APK after the final copy fix. APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,634,862 bytes**, SHA-256 `EF459FDC7512946BA1D29DED9D8A69F105D0876E018ED69EAA38ADADC99AD86E`; signature and v2 verification pass. Archive inspection confirms Production hosts, local PC data, encrypted relay on, signup off, Memory/Audio off, and both reload fix and updated Thai Login copy. Source runtime config was restored to local values. SDK/cache/temp placement remained `E:\AndroidSDK` / D:.
- `adb devices -l` still shows no attached phone. The Production Web fix has not been deployed; the authorized Owner browser tab was not present in the current browser inventory, so hosted pairing/reload/refresh cannot be claimed. Offline service-worker restart, physical Android, protected current-source R2 recovery/rollback, audio, and release approval remain open.

## Production-config APK refreshed from current Client source — 2026-10-12 05:45 ICT

- Root CI's Client prebuild had generated Local runtime values, so that initial APK was Local-configured. Re-fetched only the public Production `assets/runtime-config.json` (HTTP 200), rebuilt the Client and Capacitor assets with those public values, and restored `apps/client/src/assets/runtime-config.json` to Local after the build.
- APK archive inspection confirms API host `gf-web-app-secretary.vercel.app`, Supabase host `urkhlsfhbxuwsdtshpfb.supabase.co`, `systemDataBackend=local`, remote relay enabled, signup disabled, and Memory/file storage/document RAG/Audio disabled. The publishable key was not printed or recorded.
- Current APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,636,738 bytes**, SHA-256 `AD8BF8C686DCC93A358A71FC49AE99704AD3219A5F60AE1D7AE87AC2838FFB7E`; APK Signature Scheme v2 verifies. Capacitor sync and offline Gradle `assembleDebug` succeeded using `E:\AndroidSDK` read-only and a D: Gradle cache. This is a build/signature/config verification, not a physical-phone install or live pairing test.

## Production session-recovery asset recheck — 2026-10-12 05:45 ICT

- Read-only GET returned HTTP 200 and the Production page references `main-A3SKVIVO.js` (SHA-256 `9A1961CB88CF49AB9F026441C580BF8BBCABE28040BDB1462F03C166E41F2120`). The current local Production-config Client is `main-UPYNMBSG.js`; its tab-session validation/restore implementation is present, while the deployed bundle lacks the current validator marker and the refreshed Thai reload guidance.
- The Production runtime config still reports local-PC data backend, encrypted relay on, signup off, and Memory/Audio/file storage off; the new optional document-RAG setting is absent from that old config. No hosted mutation or deployment was made.
- Therefore the source fix remains ready locally, but Production must receive a reviewed deployment and then a fresh Owner pairing before the error can be rechecked on the live relay. Current Client behavior is covered by the tab-storage/connectivity suite; no live post-deploy session proof exists.

## Session recovery and current Production bundle verification — 2026-10-12 05:59 ICT

- A fresh read-only Production GET again returned HTTP 200 with `main-A3SKVIVO.js`, SHA-256 `9A1961CB88CF49AB9F026441C580BF8BBCABE28040BDB1462F03C166E41F2120`. Production still serves the pre-recovery Client, so the live session error is not cleared yet.
- The current source Client now has a Production-config build at `main-UPYNMBSG.js` (1,957,625 bytes, SHA-256 `112677555FB80CF8776CB91B0DE92F177C7A7A2E225535E890E340210AAE0CD8`). Bundle inspection confirms `sessionStorage` restore and Thai pairing guidance. Its runtime flags match the current owner-only relay policy: relay on; Memory, file storage, document RAG, Audio, and public signup off. The source runtime config was restored to Local values after the build.
- Focused device-storage/connectivity tests pass **13/13**. Root `npm run ci` passes formatting, lint, typechecks, Production Client/API builds, health/readiness smoke, and **364/364 tests**.
- The synthetic P08 Gateway→Nest System E2E now indexes a fixture file, retrieves it through the signed SystemPort route, verifies the excerpt is marked as untrusted context, and checks filename/chunk citation in the streamed response. The focused E2E passes **1/1** and is included in the full CI run above.
- Fixed `scripts/write-client-config.mjs` so `SYSTEM_DOCUMENT_RAG_ENABLED` reaches the generated Client config when explicitly set; Vercel builds default this optional flag to `false` when unset. The isolated generator regression passes default-off, explicit-on, and invalid-value cases.
- Fresh local diagnostics: API and Node Gateway responding, private overlay online, encrypted storage and four backups healthy, **8.83 GiB available RAM / 13,387 MiB free VRAM**. TTS is unreachable while Audio is disabled. `E:\AndroidSDK\platform-tools\adb.exe devices -l` reports no attached Android device.
- No Production deployment or hosted write occurred. After an approved Web release, pair the Owner tab again and verify a local read, page reload, and access-token refresh against the relay; expiry testing requires waiting through the 15-minute access-token lifetime.

## Physical device attachment recheck — 2026-10-12 06:06 ICT

The current host check returns an empty adb devices -l list. Windows shows generic USB composite devices but no Android/ADB interface. The APK's emulator launch evidence therefore remains the newest native UI evidence; no physical phone pairing, hosted relay, reload recovery, or device audio test is claimed.
## Offline PWA browser-restart check — 2026-10-12 06:15 ICT

On the local Production-config Client build, Edge 155 installed and activated the service worker and cached 30 app assets, including index.html, main-UPYNMBSG.js, polyfills-HCVZEMXE.js, and styles-JOFBVNGP.css. I closed the browser process, stopped the local static server, launched a fresh browser process using the same isolated profile, disabled networking before opening the origin, and verified the cached Login/app shell rendered with the active service worker and navigator.onLine=false.

Machine-readable evidence: [PWA offline restart artifact](pwa-offline-restart-20261012T0615.json), SHA-256 791fb495db69131dcb55cc1073199b2e454f44042c03e35b4012dc7fe63c1089. It identifies the tested Client bundle hash. This verifies the unauthenticated local Web app shell only; it does not verify offline-authenticated content, queued writes/sync, physical Android WebView, or the currently deployed Production site.

## Refreshed Production-config Android candidate — 2026-10-12 08:24 ICT

After the full root CI, the Client was rebuilt in Vercel mode from the live public Production runtime settings, then Capacitor-synced into Android and built with `:app:assembleDebug`. APK package verification reports `app.gfweb.secretary`; `apksigner` verification passes. The APK contains the current relay/HTTPS/PC-local-storage/owner-only runtime config, and its JS contains session storage, refresh-token fields, and pairing-required recovery markers. The checked privileged credential markers are absent.

APK: [app-debug.apk](../../../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,034,395 bytes**, SHA-256 `ffe4a37d87320120e1c3a7a0dc4d859165eaf8253125148ac760f96ac2169c05`. Full sanitized evidence is [here](android-production-candidate-20261012T0824-ict.json). `adb devices -l` remains empty, so no physical install/launch is claimed. The hosted site still serves `main-A3SKVIVO.js`; this candidate has not been deployed.

## Device-session recovery Client candidate — 2026-10-12 11:31 ICT

- A read-only Production GET returned HTTP 200 and still references `main-A3SKVIVO.js` (SHA-256 `9A1961CB88CF49AB9F026441C580BF8BBCABE28040BDB1462F03C166E41F2120`). Bundle inspection confirms it lacks the `rev4-device-session` tab store key and Thai pairing-recovery guidance.
- Built the current Client source in production mode using the public Production runtime settings. The generated bundle is `main-7B3KQ2TV.js`, 1,959,580 bytes, SHA-256 `D8D1B8FA4B041B09D8B8A8B342B7596A67C724D0C1C40C698EB57CE0BAA1AAA9`. Inspection confirms the tab session key and pairing guidance. The runtime config is PC-local data, relay enabled, owner-only signup; Memory, file storage, document RAG, and Audio are disabled.
- The Client build passed. The focused session/connectivity suite remains 13/13 passed and the latest root CI remains 386/386 passed. `apps/client/src/assets/runtime-config.json` was restored to Local values after the build.
- No Production deployment or hosted write was made. The live error remains until this Client is published; after publication, the Owner tab must pair again and verify read, reload, and token refresh through the relay.
- Sanitized machine-readable details: [session recovery candidate](session-recovery-production-client-20261012T1131-ict.json).
