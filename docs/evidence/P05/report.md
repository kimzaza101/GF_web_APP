# P05 / G05 progress report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P05 implementation is present; G05 remains **BLOCKED pending final app and Android evidence**. P06 has not started.
- Entry gate: G04 is passed; see `docs/evidence/P04/report.md`.
- Branch: `codex/p05-live2d-loader`.
- SDK location: `D:\GF_web_APP\CubismSdkForWeb-5-r.5` (Cubism Web SDK 5-r.5, supplied on D:).

## Delivered

- Authenticated `/debug/live2d` Angular page linked from Profile Settings. It loads Core before the dynamically imported Framework, runs the manifest preflight, renders the model, and exposes motion/expression selection and runtime diagnostics.
- Lifecycle handling is implemented for resize/visibility, WebGL context loss/restoration, and view cleanup. An epoch guard now prevents a delayed Core/Framework/manifest load from creating a renderer after navigation away. A neutral fallback is present for renderer/load failure. These paths still need app-route verification.
- SDK Framework/sample TypeScript and license files are vendored under `third_party/live2d/cubism-web-sdk-r5/`. Build preparation copies the user-supplied Core, model assets, and WebGL shaders into ignored `apps/client/src/assets/live2d/` on D:; generated/proprietary runtime files are not tracked.
- Current asset preflight confirms 12 expressions and **9 distinct motion files/groups**. The three-motion minimum is met. The manifest has two textures and physics. LipSync parameter IDs are empty; lip sync is not claimed.

## Verification evidence

| Check | Result | What it proves |
|---|---|---|
| `npm run check:live2d:assets` | PASS | Referenced assets exist with exact casing, non-zero sizes, and valid PNG signatures. |
| Browser SDK/model harness | PASS for direct runtime smoke | Actual Core and model rendered on a 682×739 WebGL canvas; model exposed 341 parameters, 9 motion groups, 12 expressions, and loaded physics. Sleep and HappyBounce motions plus `03_angry` expression were selected and visually inspected. This was a temporary standalone harness, not the authenticated application route; harness files were removed and are not in the APK. |
| `npm run ci` | PASS | Format, lint, typecheck, client/API production builds, 64 tests, and API health smoke. |
| `npm run cap:sync:android --workspace @secretary/client` | PASS | Capacitor Android project synced from the current client build. |
| Gradle `assembleDebug --no-daemon` | PASS | Debug APK assembled using D: for project outputs/caches/temp and the existing Android SDK on E:. |
| APK asset inspection | PASS | APK contains Cubism Core, the Live2D model manifest/assets, and WebGL shader. APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`; 15,855,274 bytes; SHA-256 `5FA37AE23D0032E1055A9F567D4DF33FBEC341352EEA03F9C1CFD8FF6D8D2CD0`. |
| Android emulator install/launch | PASS (startup only) | Installed APK on `emulator-5554`, launched `app.gfweb.secretary/.MainActivity`, and visually confirmed the Thai sign-in page in Android WebView. No fatal crash was found. Screenshot: `docs/evidence/P05/android-startup.png`. The authenticated Live2D route was not opened. |
| Authenticated application route | NOT RUN | The local app redirects `/debug/live2d` to login. The agent did not enter credentials or automate sign-in. |

No screenshot/video file was saved for the temporary standalone runtime harness. The Android sign-in page screenshot is saved, but there is still no screenshot from the authenticated Live2D application route.

## Remaining G05 acceptance work

1. Sign in to the local application in the open browser, visit `/debug/live2d`, and verify its actual route, rendered model, asset-failure fallback, motion/expression controls, visibility/context lifecycle, and cleanup on navigation away.
2. Authenticate in Android and open `/debug/live2d` in WebView; verify model rendering, failure fallback, and route cleanup, then save visual evidence. Emulator install/launch and sign-in-page rendering already pass; a physical device can be used instead if preferred.
3. Review the model and SDK terms for the intended release target before publishing or redistributing those assets. Local SDK installation does not establish public-release rights.

The user temporarily authorized emulator runtime files on C: for this smoke. The emulator was stopped after use; its exact C: runtime directory is empty, no emulator is running, and there were no persistent C: configuration changes. `E:\AndroidAVD\Medium_Phone.avd` retains its original baseline files. A physical device or an authenticated emulator session is still needed for the Live2D WebView route.

G05 is not passed until the application route/failure/lifecycle checks and Android WebView smoke have evidence. Do not begin P06 before G05 passes (and retain the release-rights review as a release gate).
