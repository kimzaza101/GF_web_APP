# P08 Android native startup evidence — 2026-10-11

- Classification: **EMULATOR ONLY**; not physical-device acceptance.
- Emulator: existing Android 37.1 Google Play x86_64 `Medium_Phone` AVD, 2,048 MiB guest RAM. Launched using `-read-only -no-snapshot`; app data was cleared in that ephemeral run. The emulator was shut down afterward and `adb devices` returned empty.
- APK: `app.gfweb.secretary`, debug build, **16,511,872 bytes**, SHA-256 `EE00DA9B063E8A39E2A7D67BF4BECC00CEE45D8019DA952130FF1ABB9D706C73`.
- Build evidence: `npm run ci` passed with **282/282 tests**, formatting, lint, typechecks, production client/API builds, and health/readiness smoke. Full `npm audit` reported **0 vulnerabilities**. Capacitor sync registered `@capacitor/splash-screen@8.0.2`; Gradle `:app:assembleDebug` succeeded with SDK `E:\AndroidSDK` read-only and Gradle cache/temp on D:.
- Change under test: `launchAutoHide: false`; the app hides native splash only after Angular bootstrap. If bootstrap fails, the static Thai error is presented before attempting to hide the splash. The startup-loading card remains as the Web/PWA fallback.
- Result: after install and `pm clear`, launcher start remained alive (app PID observed). A screenshot at **2 seconds** shows the native Capacitor splash; captures at **7 seconds** and **19 seconds** show the Thai login and primary-device pairing UI. The former blank WebView at around six seconds did not appear in these sampled captures. Logcat had no app `FATAL EXCEPTION` or splash-hide failure; Chromium emitted a tile-memory warning while still rendering the UI.
- Scope boundary: no pairing form submission, authenticated API request, secure-storage persistence, Tailnet access, physical device, or backend service was tested. No production data was used. This does not pass C0/P08/G08–G12/R2.
- Startup splash image SHA-256: `2AFCE3CF9EB4DDD82638923811096A7F43349DA94F1FBB98D434955F0DDE6119`.
- UI-at-7s image SHA-256: `F2B40DEA65AF9A90F758F3621EADD0ECAD73133249A40BF970C98F0685781782`.
- UI-at-19s image SHA-256: `B5D0CE1F11999B996654D40852A3F7EF0E861681E2CC582D41C16023F57F2D46`.

![Native splash at two seconds](p08-android-emulator-native-splash-20261011.png)

![Login and device pairing UI at seven seconds](p08-android-emulator-bootstrap-wait-20261011.png)

![Login and device pairing UI at nineteen seconds](p08-android-emulator-login-loaded-20261011.png)
