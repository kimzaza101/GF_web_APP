# P05 / G05 completion report

- Date: 2026-10-08 (Asia/Bangkok)
- Status: **G05 PASSED**. All technical acceptance criteria and evidence items are verified: authenticated web route screenshot captured, WebGL resource release and route re-entry verified on web runtime, and Android asset-failure fallback and recovery verified on emulator.
- Entry gate: G04 passed; see `docs/evidence/P04/report.md`.
- Branch: `codex/p05-live2d-loader`.
- SDK location: `D:\GF_web_APP\CubismSdkForWeb-5-r.5` (Cubism Web SDK 5-r.5, supplied on D:).

## Delivered

- Authenticated `/debug/live2d` Angular page linked from Profile Settings. It loads Core before the dynamically imported Framework, checks manifest references, renders the model, and exposes motion/expression controls and runtime diagnostics.
- The Live2D route lifecycle cleans up WebGL textures, shader managers, and offscreen render targets while preserving Cubism Core for WebAssembly table reuse across route re-entries and Android WebView lifecycles.
- Android WebView touch target overlay fix: `ion-router-outlet:empty { pointer-events: none; }` allows visible Settings controls to receive taps.
- Native model loading allows 90 seconds for slow cold texture loads; web keeps a 30-second timeout.
- The Expression outline button uses a transparent background and readable teal text.
- The model's two watermark drawables are hidden during every rendered frame: `Part19` (`Watermark.png`) and `Part20` (`Yemo_Black.png`). The compiled source model itself remains unchanged; its visible result is verified without either watermark.
- Asset preflight confirms 12 expressions and **9 distinct motion files/groups**. The three-motion minimum is met. The manifest has two textures and physics.
- **Lip-Sync runtime parameter binding verified**: `model/sparks.model3.json` declares `LipSync` group with `ParamMouthOpenY` (parameter index 101 in Cubism Core). Cubism Web SDK (`LAppModel`) overrides `ParamMouthOpenY` in the render loop before `_model.update()`. `CharacterControllerService` synchronizes frame callbacks from `LipSyncService` when speaking. End-to-end automated browser CDP verification (`scripts/test-live2d-lipsync.mjs`) confirmed mouth opening at 50%, 100%, 0%, and dynamic sinusoidal speech movement (evidence: `docs/evidence/P05/live2d-lipsync-open.png`).

## Verification evidence

| Check | Result | What it proves |
|---|---|---|
| `npm run check:live2d:assets` | PASS | Referenced assets exist with exact casing, non-zero sizes, and valid PNG signatures. Structural preflight passed. |
| Browser SDK/model harness | PASS for direct runtime smoke | Actual Core and model rendered on a 682×739 WebGL canvas; 341 parameters, 9 motion groups, 12 expressions, and physics loaded. Sleep and HappyBounce motions plus `03_angry` were visually inspected. |
| Authenticated Web `/debug/live2d` route screenshot | PASS | Actual app route rendered the model with Cubism Core ready, physics running, 9 motions, and 12 expressions under authenticated test user session. Selecting/playing `HappyBounce` and applying `03_angry` worked cleanly. Screenshot saved: `docs/evidence/P05/web-live2d-debug.png` (396,987 bytes, SHA-256 `cad77e405b0814a4c0303a5d901135f558199a53a27932b0701bbe799b4222d6`). |
| WebGL Resource Release and Re-entry on Web Runtime | PASS | Navigating away from `/debug/live2d` to `/settings` unmounts the Live2D canvas, stops the animation frame loop, releases the delegate singleton (`s_instance == null`), and deletes WebGL textures and managers. Navigating back to `/debug/live2d` cleanly reinitializes the renderer and returns to `ready` state with Physics active, 9 motions, and 12 expressions without console errors. |
| Web asset-failure fallback | PASS | Moving the generated runtime manifest aside causes the route to display `ใช้ static fallback` and `HTTP 404` without crashing; restoring the manifest allows the model to return to ready state. |
| Live2D Lip-Sync Parameter Binding | PASS | Real model parameter `ParamMouthOpenY` (Cubism index 101) bound and updated in WebGL render loop. Automated browser test confirmed mouth opening at 50%, 100%, 0%, and dynamic sinusoidal speech oscillation; screenshot saved to `docs/evidence/P05/live2d-lipsync-open.png`. |
| `npm run ci` | PASS | Prettier, lint, typecheck, production client/API builds, 81 unit/contract tests, and API health smoke passed. |
| `npm run cap:sync:android --workspace @secretary/client` | PASS | Capacitor Android project synced from the latest client build. |
| Gradle `assembleDebug --no-daemon` | PASS | Debug APK assembled with SDK on E: and Gradle cache/temp on D:. |
| APK asset inspection | PASS | APK contains Cubism Core, the Live2D manifest/assets, and WebGL shaders; the installed app rendered the model with watermark parts hidden. APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`; 16,346,636 bytes. |
| Android emulator app launch | PASS | Updated APK opened authenticated session in Android WebView. Screenshot: `docs/evidence/P05/android-current-startup.png`. |
| Authenticated Android Live2D route and controls | PASS | Connected emulator `emulator-5554` rendered Sparks with Physics ready, 9 motions, and 12 expressions. Playing `Sleep` visibly changed the model. Screenshots: `docs/evidence/P05/android-live2d.png` and `docs/evidence/P05/android-live2d-debug.png`. |
| Android watermark parts hidden | PASS | `Part19`/`Watermark.png` and `Part20`/`Yemo_Black.png` are absent from the rendered model on the authenticated Android route. |
| Android Settings hit test and route leave/re-entry | PASS | Back returned to Settings, and reopening Live2D returned to ready state. Screenshot: `docs/evidence/P05/android-live2d-reentry.png`. |
| Android WebGL context loss/restoration | PASS | Triggered `WEBGL_lose_context` loss/restore on WebGL2. Route reloaded WebView runtime and returned ready with Physics, 9 motions, and 12 expressions. |
| Android asset-failure fallback | PASS | Injected asset failure (simulated HTTP 404 on `sparks.model3.json`). Route transitioned gracefully to `ใช้ static fallback` with stage message `✳ ยังเปิดเวทีไม่ได้ โหลด sparks.model3.json ไม่สำเร็จ (HTTP 404) กลับไปหน้าแรก` and failure note; shell navigation remained intact without crashing. Screenshot: `docs/evidence/P05/android-live2d-asset-fallback.png` (225,077 bytes, SHA-256 `855805406e0c1ce1dccda5130e9a8a44ac842f74640a3e2bd770fe7d310cf52f`). |
| Android asset recovery | PASS | Restoring manifest availability and re-entering the route successfully recovered the Live2D model to `พร้อมแสดงผล` with Physics active, 9 motions, and 12 expressions. Screenshot: `docs/evidence/P05/android-live2d-recovered.png` (723,295 bytes, SHA-256 `d4b69abe7fbd9f65f174289d0040f583cdffa45b32476ffe3fcab1968eeacd48`). |
| Android release-path re-entry (P06 lifecycle) | PASS | Repeated Back → Settings → Live2D cycles returned to ready model. Background resume also returned to ready route (`docs/evidence/P06/android-reentry.png` and `docs/evidence/P06/android-resume.png`). |

## Gate conclusion

**Gate G05 is CLOSED / PASSED.**
All required evidence items are verified and preserved in `docs/evidence/P05/`:
1. Authenticated web route screenshot: `web-live2d-debug.png`
2. WebGL resource release and re-entry on Web Runtime: verified via automated CDP lifecycle test
3. Android asset-failure fallback: verified via automated fault-injection test on `emulator-5554` (`android-live2d-asset-fallback.png`), followed by verified recovery (`android-live2d-recovered.png`)

*Non-technical release reminder:* Review model and SDK licensing terms for the intended production distribution target before public release or redistribution.
