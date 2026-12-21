# System candidate checkpoint — 12 Oct 2026, 11:48 ICT

## Verified locally

- `npm run ci` passed, including 386/386 tests, format, lint, typecheck, production builds, and health smoke.
- The focused device-session and connectivity regressions passed 15/15. They cover session restoration after reload, expiry/invalid-session recovery, preservation on unrelated authorization errors, and owner-scoped revocation.
- API health and readiness passed; the local SQLite database reports ready.
- Node Gateway health is OK and idle. Standard model context is 8K.
- System diagnostics report storage OK, four fresh backups, and about 8.9 GiB free disk space.
- The production-config Client candidate is `main-7B3KQ2TV.js`, SHA-256 `D8D1B8FA4B041B09D8B8A8B342B7596A67C724D0C1C698EB57CE0BAA1AAA9`. It adds a Web `sessionStorage` restore branch; PWA manifest, service worker, and `ngsw.json` are present in the build.
- The Android debug candidate built successfully at `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, SHA-256 `9B9ACFA9C693B72C5AAD53EAC5769E17BB69F39C9C7DC03DC734F9B2B7974A9D`. It embeds the Production relay configuration and updated Client bundle.
- The source runtime config was restored to Local after both candidate builds.
- The repository worktree is dirty with ongoing project changes, so these hashes identify this local candidate and are not tied to a clean commit.

## Production and hardware limits

- Production still serves `main-A3SKVIVO.js` (SHA-256 `9A1961CB88CF49AB9F026441C580BF8BBCABE28040BDB1462F03C166E41F2120`). It has the generic session key and pairing text, but no browser session restore branch. The candidate includes that missing Web restore path. The earlier 11:31 snapshot treated generic strings as unique markers; this checkpoint corrects that finding.
- Production `manifest.webmanifest`, `ngsw-worker.js`, and `ngsw.json` requests return HTML fallback with HTTP 200, so the current deployment does not serve those PWA assets.
- No Production deployment was performed. After publishing, the Owner tab must pair again, then verify session persistence, token refresh, and relay reads.
- Android build succeeded, but `adb devices` is empty; install, login, and screen-level behavior remain unverified.
- Available RAM is about 5.17 GiB, below the 8 GiB D05 preflight. VRAM free is 13,425 MiB. No inference was started.
- API/SQLite and Gateway are responding; TTS is unreachable. The private overlay reports online.

## Remaining gates

- D05 live inference/model qualification, exact embedding profile, and Memory activation.
- Production publish and live Owner device-session recovery.
- PWA route verification after publish and physical Android install/use.
- Canonical R2 cutover and independent restore custody.
- TTS/audio live playback; live provider connections remain deferred.
- Memory/vector systems remain disabled pending their privacy, recovery, and qualification gates.

Machine-readable evidence: `client-system-candidate-20261012T1148-ict.json`.
