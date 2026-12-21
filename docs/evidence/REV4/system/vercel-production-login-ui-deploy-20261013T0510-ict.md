# Production Client login clarification deployment — 2026-10-13 05:10 ICT

## Deployment

- Vercel deployment `dpl_8LYjLgjbrdVbooHiUEpgDzRgfow3` reached `READY` and was aliased to `https://gf-web-app-secretary.vercel.app`.
- Vercel's remote build installed 536 packages, reported 0 npm vulnerabilities, and completed the configured contracts, behavior, and Angular Client production build.
- Production now serves `main-O7FQKGJK.js`. Its downloaded SHA-256 `2723f38bf781f9e984a4e2eeb8a8da1f232a3bf34fe75d9fd9f15d5abd450d4a` matches the local production Client bundle byte-for-byte.
- Live runtime config reports the expected Supabase host, local PC data backend, remote relay enabled, public signup disabled, and Audio disabled.

## Read-only post-deploy checks

- Supabase Auth health returned HTTP 200. Auth settings report Email provider enabled and public signup disabled.
- The unauthenticated Production `/api/relay/pc-key` request returned HTTP 401 `authentication_required`, as expected.
- Aggregate Auth logs for the four hours before this check showed password-token grants returning HTTP 200 at 01:51 and 03:49 ICT, plus successful refreshes. The rows were grouped by minute, grant type, and status; no email, user ID, IP, credentials, or tokens were queried. There was no password-token request after 03:49 ICT in that window, so the latest reported mobile attempt cannot yet be tied to Supabase Auth.

## Limits

This publishes the Web/PWA Client and its login-versus-pairing clarification. It does not perform an Owner sign-in, pair a new device, or prove an authenticated relay-to-SQLite read. The latest Production-config debug APK is installed on the Android 16 emulator, but ADB still sees no physical phone. No password, business data, or Supabase database row was read or changed.
