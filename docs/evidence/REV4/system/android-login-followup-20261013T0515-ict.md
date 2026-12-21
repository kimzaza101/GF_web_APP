# Android login follow-up — 2026-10-13 05:15 ICT

## Current checks

- Production /login returns HTTP 200 and references the current main-O7FQKGJK.js bundle.
- The public Production runtime config points to the expected Supabase project, includes its public Client key (value not recorded), enables the relay, and keeps public signup disabled. Supabase Auth health returns HTTP 200 when called with that public key.
- Local API /health returns HTTP 200. npm run system:services at 05:14 ICT reports API and Node Gateway responding, private overlay online, and TTS unreachable while Audio remains disabled.
- The scheduled GFWebAppRelayWorker task reports Running.
- ADB lists only emulator-5554; Windows does not enumerate a physical Android/ADB/MTP device. The latest emulator screenshot shows the login form with blank credentials and no error. No sign-in or pairing attempt was made.
- Production-config debug APK candidate: .cache/mobile-check/app-debug-prod-signed.apk, SHA-256 7960C587C4257A4793CB8E8F23B02A798BCC07EBF7B3A9A6FC0F7E750D0D4CB. It is installed on the emulator; physical-phone installation is not confirmed.

## Finding and remaining evidence

These checks do not identify why the reported phone login failed. Supabase availability and application routing are healthy, but there is no fresh Auth request attributable to the attempt and no phone error screen to distinguish rejected credentials from post-auth device pairing/relay failure. The Owner should provide only the visible error text or a screenshot with personal information cropped out; never send a password or token. To inspect the phone directly, enable USB debugging and authorize this PC until adb devices -l lists the handset.
