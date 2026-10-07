# P02 / G02 report

> Historical snapshot originally captured before the connected-device smoke. The pending Android check described below was completed during P03/G03 on device `DNP_NX9`; see `docs/evidence/P03/report.md` for current evidence.

- Date: 2026-10-07 (Asia/Bangkok)
- Status: P02 live Supabase integration, contracts, and native Android on-device Auth smoke PASSED.
- Supabase CLI version: 2.109.0.
- Migration: `infra/supabase/migrations/20261007073259_p02_profiles_auth.sql` applied and verified via `supabase --workdir infra db reset`.

## Source completed

- `profiles` table keyed to `auth.users.id`; defaults `Asia/Bangkok` and `th-TH`; safe signup trigger; authenticated-only SELECT and preference-column UPDATE grants; RLS owner policies; server-controlled `updated_at` trigger.
- Local Auth config for the Angular web callback and Android custom scheme `app.gfweb.secretary://auth/callback`; local email confirmation enabled and local password minimum set to 12 characters.
- Angular register/login, callback, forgot/reset password and profile settings routes; persisted Supabase session and token refresh lifecycle; Android `appUrlOpen` handling and Preferences storage adapter.
- NestJS `GET/PATCH /auth/profile`; each request verifies its bearer token with the configured project's Auth `/user` endpoint, then uses a per-request client carrying the same JWT for RLS. The controller filters explicitly by authenticated caller id (`.eq('id', request.authUser.id)`), satisfying PostgREST update requirements.
- Client runtime config is generated from local `.env` or `.env.example` and ignored by Git. It rejects secret/service-role keys and non-local HTTP URLs.

## Checks and live integration passed

- `npm run ci`: format check (Prettier), lint (ESLint), client/API typecheck and production builds, 11 unit/contract tests, and API health smoke all passed (Exit code 0).
- `supabase --workdir infra db reset`: successfully recreated database, initialised schema, applied migration `20261007073259_p02_profiles_auth.sql`, and seeded data (Exit code 0).
- `npm run test:live` (`scripts/test-live-g02.mjs`): executed against live local Supabase stack (`http://127.0.0.1:54321`) with real PostgreSQL 17 and GoTrue Auth (Exit code 0):
  1. User A & User B signup with passwords >= 12 chars.
  2. Captured confirmation emails via Mailpit (`http://127.0.0.1:54324/api/v1/messages`) and verified OTP tokens.
  3. Authenticated User A & User B, receiving genuine signed JWT access tokens.
  4. Verified PostgreSQL trigger `app_private.create_profile_for_auth_user()` automatically created profile rows with default timezone `Asia/Bangkok` and locale `th-TH`.
  5. Proved RLS cross-user isolation: User A queries User B's profile -> returns 0 rows; User A attempts to update User B's profile -> affects 0 rows.
  6. Verified `SupabaseRequestAuthenticator` with live Auth: valid tokens authenticate to respective users; forged and missing tokens are rejected with 401 Unauthorized.
  7. Verified `ProfileController` with live context: `getOwnProfile` and `updateOwnProfile` succeed, trigger `touch_profile_updated_at` updates timestamp, and invalid patches/mass-assignment of `id` are rejected with 400 Bad Request.
  8. Verified password reset flow: requested reset, captured recovery email from Mailpit, verified recovery OTP, updated password, and signed in with new credentials.
  9. Verified session refresh lifecycle via `client.auth.refreshSession()`.
  10. Verified user logout via `client.auth.signOut()`.
- `npm --workspace @secretary/client run cap:sync:android`: passed; Capacitor synced web assets and plugins (`@capacitor/app@8.1.2`, `@capacitor/preferences@8.0.1`).
- `gradlew.bat assembleDebug --no-daemon`: `BUILD SUCCESSFUL` (153 actionable tasks); merged manifest contains the configured callback scheme and path.
- APK artifact: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, 4,711,915 bytes; SHA-256 `CA6AC352F37B8AF0E713665B6A87DCBF2ABE764022F447949D63A0DDCEC87D0A`.
- Storage policy: Docker Desktop data confirmed on `D:\DockerDesktopWSL\DockerDesktopWSL\main`; Android AVDs on `E:\AndroidAVD`; npm/temp/Gradle caches process-scoped to `D:\GF_web_APP\.cache`.

## G02 evidence completed
 
- Run the APK on an Android device or emulator (`adb install`): Completed and verified on physical device `DNP_NX9` with debug APK (`android:usesCleartextTraffic="true"` enabled for local loopback), ports mapped via `adb reverse`, user login executed successfully, and authenticated session established.
- Note: Docker daemon and local Supabase DB/Auth/RLS are fully active and tested. Hosted deployment allowlist remain proposed under D11 until a production project is provisioned.
