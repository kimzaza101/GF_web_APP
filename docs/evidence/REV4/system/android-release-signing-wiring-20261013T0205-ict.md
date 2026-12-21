# Android release signing wiring — 2026-10-13 02:05 ICT

- Added optional release signing inputs to `apps/client/android/app/build.gradle`: `ANDROID_RELEASE_STORE_FILE`, `ANDROID_RELEASE_STORE_PASSWORD`, `ANDROID_RELEASE_KEY_ALIAS`, and `ANDROID_RELEASE_KEY_PASSWORD`. No credential values or keystore are committed.
- Verified `assembleRelease` still succeeds unsigned when no signing variables are configured. Verified aggregate `assemble` fails when only one synthetic signing value is present, and Gradle's generic error does not echo that value.
- No release key was generated or configured. The artifact remains `app-release-unsigned.apk` (SHA-256 `AAC6E08041876657A07AA2BF0711936E8C3C1A4609C66571113BAC6463540382`). A signed release still needs the owner's choice of local sideload key versus an existing/Play signing key.

## Fresh System check — 2026-10-13 02:05 ICT

API/Gateway/private overlay remain healthy, storage/backups are `ok` with 7 fresh backups, and ADB still lists no device. Available RAM is 8,201,322,496 bytes (7.64 GiB), VRAM free is 13,235 MiB, and D: has 9,977,540,608 bytes free. TTS remains unreachable while Audio is disabled.
