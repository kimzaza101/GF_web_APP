# Android login triage on emulator — 2026-10-13 04:59 ICT

## Result

The current Production-config Android build installs and opens on the Android 16 `Medium_Phone` emulator. The login and device-pairing forms render, and focusing the email field opens the Android keyboard. No text was entered, and no authenticated login or pairing was attempted.

## Build and install evidence

- Capacitor sync succeeded on retry after a transient Windows file-open error on the generated Gradle file.
- `:app:assembleDebug` passed. The APK was signed with the existing project debug keystore; its signer SHA-256 (`a11c340f4b3faab1d00a5a813b7e519fbcfa2ca2448abaf1c201e1a65c227a51`) matches the previously installed app. `adb install -r` succeeded without clearing app data.
- Candidate: `.cache/mobile-check/app-debug-prod-signed.apk`, 17,091,338 bytes, SHA-256 `7960c587c4257a4793cb8ce8f23b02a798bcc07ebf7b3a9a6fc0f7e750d0d4cb`.
- Package is `app.gfweb.secretary`, target SDK 36. It contains the current `main-O7FQKGJK.js` bundle and Production runtime settings: Vercel/Supabase relay enabled, local PC data, signup disabled, Audio disabled.
- The app is foregrounded on `/login`; no Android app crash was observed. The visible page offers sign-in and device pairing.

## Service and device checks

- Supabase Auth health returned HTTP 200 with the app's configured public key.
- Vercel `/api/relay/pc-key` and `/api/relay/jobs` returned HTTP 401 `authentication_required` without a bearer token. This confirms the routes are present and deny unauthenticated access; it does not prove an authenticated relay round trip.
- Local API `/health` and `/ready` returned HTTP 200.
- ADB sees only `emulator-5554`. Windows Plug and Play shows only the virtual spacedesk Android Control entry, not a physical Android/ADB device.
- Available RAM is 5.41 GiB and free VRAM is 13,007 MiB. No new model inference was run because available RAM is below the Gateway start guard.

## Interpretation and open check

`A valid device session is required` is returned by the local API when a request lacks a valid paired-device session; it is distinct from Supabase password rejection. The Client now surfaces a separate signed-in-but-not-paired state and the pairing error. The current emulator is at the login screen, and no credentials were entered, so the reported phone login failure is not yet attributable to Auth or pairing. ADB cannot currently inspect the physical phone. The Owner should report only the visible error text after a private attempt; no password or token is needed.

No Production deployment or business-data mutation was performed.
