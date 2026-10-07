# P02 / G02 report

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P02 source implementation prepared; G02 is NOT PASSED because no Supabase development runtime or Android Auth target was available.
- Supabase CLI version: 2.109.0. Created `infra/supabase/migrations/20261007073259_p02_profiles_auth.sql` with `supabase migration new`; it has not been applied or replayed.

## Source completed

- `profiles` table keyed to `auth.users.id`; defaults `Asia/Bangkok` and `th-TH`; safe signup trigger; authenticated-only SELECT and preference-column UPDATE grants; RLS owner policies; server-controlled `updated_at` trigger.
- Local Auth config for the Angular web callback and Android custom scheme `app.gfweb.secretary://auth/callback`; local email confirmation enabled and local password minimum set to 12 characters.
- Angular register/login, callback, forgot/reset password and profile settings routes; persisted Supabase session and token refresh lifecycle; Android `appUrlOpen` handling and Preferences storage adapter.
- NestJS `GET/PATCH /auth/profile`; each request verifies its bearer token with the configured project's Auth `/user` endpoint, then uses a per-request client carrying the same JWT for RLS. The API rejects a missing/malformed token and refuses secret/service-role keys.
- Client runtime config is generated from local `.env` or `.env.example` and ignored by Git. It rejects secret/service-role keys and non-local HTTP URLs. No client/API `.env` file was present; the generated publishable-key field is blank.

## Checks passed

- `npm run ci`: format, lint, client/API typecheck and production builds, 11 unit/contract tests, and API health smoke all passed.
- The tests cover profile schema validation, missing/malformed bearer rejection, a mocked Auth rejection (forged, expired, wrong-issuer/audience), profile updates rejection of empty/invalid fields, and that the per-request profile query carries the same user JWT and publishable API key. They do not validate a real JWT signature or live RLS behavior.
- `npm --workspace @secretary/client run cap:sync:android`: passed; Capacitor found `@capacitor/app@8.1.2` and `@capacitor/preferences@8.0.1`.
- `gradlew.bat assembleDebug --no-daemon`: `BUILD SUCCESSFUL`; merged manifest contains the configured callback scheme and path.
- APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, 4,711,915 bytes; SHA-256 `CA6AC352F37B8AF0E713665B6A87DCBF2ABE764022F447949D63A0DDCEC87D0A`.
- npm cache, temporary files, Android user data and Gradle home were process-scoped to `D:\GF_web_APP\.cache`; the existing `E:\AndroidSDK` was used read-only.

## G02 evidence still required

- Docker API was unavailable at `npipe:////./pipe/dockerDesktopLinuxEngine`; Docker's data location was not confirmed on D:, so the daemon was not started. No hosted project was selected or linked.
- Replay the profile migration, confirm signup/email/reset flows, restore and refresh sessions, logout, and test missing/forged/expired/wrong-issuer/wrong-audience JWTs against live Auth.
- Create User A/B fixtures and prove RLS isolation. Install the APK on a selected emulator/device and smoke-test confirmation callback plus session persistence.
- The current local redirect allowlist is not a hosted project's approved configuration. D11 remains proposed for hosted Auth.
