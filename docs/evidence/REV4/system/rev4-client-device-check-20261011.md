# Rev4 Client Device Check — 2026-10-11

## Result

The isolated Android QA build installed and launched on a physical HONOR DNP-NX9. Its initial captures showed the Thai login and primary-device pairing forms; a later synthetic run completed pairing, restored the session after restart, and revoked it through Unpair (details below).

The production Web build, client typecheck, lint, Capacitor Android sync, and the three focused Node test files completed successfully. A fresh-origin browser check also verified the login and pairing layout and that an unauthenticated request for `/home` is redirected to `/login`.

## Device and package isolation

| Item | Observed value |
| --- | --- |
| Device | HONOR DNP-NX9 |
| Android | 16, API 36 |
| Physical display | 1280 × 2800 pixels; 560 dpi |
| Existing package | `app.gfweb.secretary`, UID 10407 |
| QA package | `app.gfweb.secretary.screenqa`, UID 10410 |
| QA activity | `app.gfweb.secretary/app.gfweb.secretary.MainActivity` under the QA application ID: `app.gfweb.secretary.screenqa/app.gfweb.secretary.MainActivity` |

`apps/client/android/app/build.gradle` now accepts the optional Gradle property `clientTestPackage` for the **debug** variant. It validates one application-ID segment before applying `applicationIdSuffix`; normal debug builds without the property and release builds keep their prior IDs. The QA APK was built with `-PclientTestPackage=screenqa`, installed with `adb install -r`, and launched with `adb shell am start -n app.gfweb.secretary.screenqa/app.gfweb.secretary.MainActivity`. `pm path` confirmed that both package APKs remained installed, and `dumpsys activity` showed the QA activity resumed. The original package was not launched, captured, cleared, or inspected beyond package metadata.

## Commands and outcomes

| Command / check | Outcome |
| --- | --- |
| `npm run typecheck:client` | Passed |
| `npm run lint --workspace @secretary/client` | Passed |
| `npm run build:client` | Passed; output at `apps/client/dist/client` |
| `npm run cap:sync:android --workspace @secretary/client` | Passed; 5 plugins synced |
| `node --test scripts/client-runtime-config.test.mjs scripts/system-connectivity.test.mjs scripts/audio-queue-lipsync.test.mjs` | 21/21 passed; Node printed `MODULE_TYPELESS_PACKAGE_JSON` warnings for imported TypeScript modules |
| `apps/client/android/gradlew.bat :app:assembleDebug --no-daemon -PclientTestPackage=screenqa` | `BUILD SUCCESSFUL`; 167 actionable tasks, 29 executed and 138 up-to-date |
| `adb install -r apps/client/android/app/build/outputs/apk/debug/app-debug.apk` | `Success`; package ID verified as `app.gfweb.secretary.screenqa`, version 1.0, target SDK 36 |
| `adb shell dumpsys activity activities` | QA `MainActivity` resumed and focused |
| Filter of `adb logcat -d -t 800` for QA process fatal exception / ANR lines | No matching lines |

The QA build used process-scoped synthetic configuration: API and Supabase endpoints at `127.0.0.1`, a dummy publishable key, local system-data backend, and memory/file/audio features disabled. No request was submitted and no external provider was contacted. The tracked runtime config was regenerated from the existing local environment after the QA build; it is not left with the synthetic override.

Capacitor sync left the pre-existing generated Android Gradle and manifest files byte-identical to their pre-sync snapshots. The temporary loopback-only static Web servers were stopped after inspection; ports 4200 and 4201 had no listening sockets at final check.

## Screenshots and build artifact

| Artifact | Dimensions / size | SHA-256 |
| --- | --- | --- |
| [First screen](rev4-client-honor-screenqa-first-screen-20261011.png) | 1280 × 2800; 222,375 bytes | `2D6B59A079A78E599E1C80E5DCAAFF8FDA55E9EB908C896ABE29B9481E03969A` |
| [Stable screen](rev4-client-honor-screenqa-stable-20261011.png) | 1280 × 2800; 222,461 bytes | `15C33C8E7767AD763C67751C79D01A94B1CD157775C0C4D06CB435E1521B05C0` |
| QA APK (`apps/client/android/app/build/outputs/apk/debug/app-debug.apk`) | 15,982,833 bytes | `1D2E32DBEDE36D13569B2ABFCAC41827C4356B0E682F1E7130B5D26546EBCFBF` |

## Limits

- The initial cold-start capture did not submit sign-in or pairing. The later follow-up below verifies one synthetic local pairing and native session restoration/unpair only; account sign-in, remote API reachability, notifications, background behavior, and production configuration remain unverified.
- The browser check verified the login view and auth redirect on an unused loopback origin. It did not submit sign-in or pairing, and the backend was unavailable, so authenticated browser flows and live data rendering remain unverified.
- Log review was a bounded scan of the latest 800 logcat lines for fatal/ANR markers; it is not a full device-log audit.
- These results establish client builds, isolated Android pairing/session lifecycle, and fresh-origin Web login rendering only. They do not satisfy a broader Rev4 system, connectivity, C0, or P08 gate.

## Synthetic physical-device pairing and session lifecycle — 2026-10-11 15:12 ICT

The QA package completed a local one-time pairing flow on the physical HONOR DNP-NX9 / Android 16 device. The run used a fresh synthetic owner and disposable SQLite database under `.cache/test-dbs`, a loopback-only API on `127.0.0.1:3001`, and a temporary `adb reverse tcp:3001 tcp:3001` mapping. The synthetic QA client config targeted that endpoint. The Android WebView origin was observed as `https://localhost`; the earlier temporary API launch had allowed only `capacitor://localhost`, which caused a browser CORS failure before the request reached the API. The test runner was corrected to allow both Capacitor origins. This was a test-process setting and did not change the app's production CORS configuration.

After re-entering a new six-digit one-time code, the physical client reached `/home`. The synthetic database showed one redeemed pairing and one device session; the access- and refresh-token columns contained 64-character SHA-256 hashes, not plaintext tokens. After force-stopping and reopening the QA app, WebView inspection showed `https://localhost/home`, demonstrating native session restoration through the app's secure-storage path. The existing package `app.gfweb.secretary` (UID 10407) remained installed and untouched; only `app.gfweb.secretary.screenqa` (UID 10410) participated.

The QA app's **Unpair** action then revoked that synthetic server session. The database showed one revoked row and zero active sessions; after a further app restart, the route returned to `/login`. The local API process and the test-created ADB port mappings were stopped/removed. No credentials, production records, or external providers were used. The synthetic database and pairing code were not retained.

The follow-up still does not prove Supabase account sign-in, remote/Tailscale access, production API configuration, notification/background behavior, or an authenticated browser Web flow. The earlier paired-home capture was not retained; pairing, restore, and revoke outcomes are recorded from the live UI route and synthetic database assertions.

## Fresh-origin Web visual and auth-guard check — 2026-10-11 15:22 ICT

The production Web bundle was served as static files on loopback only. On the first browser origin, the app opened `/home` but could not reach its configured loopback API, so no live agenda or note data loaded. Since that result alone did not establish a clean unauthenticated route, the check was repeated on the unused origin `http://127.0.0.1:4201`; opening `/` produced `/login?returnUrl=%2Fhome`, and the rendered page showed the sign-in and one-time device-pairing forms. The desktop layout was visually inspected, and no credentials or pairing code were entered.

The Web bundle's API and Supabase endpoints were confirmed to be loopback URLs without displaying the configured key. Both temporary static servers were stopped, both ports were confirmed closed, and the browser tabs were closed. This verifies the login visual and unauthenticated route guard, not sign-in, pairing, online API data, or production access.
