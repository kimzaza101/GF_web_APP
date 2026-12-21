# P08 local business-data client adapter evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **Profile/Tasks/Events/Notes adapters support both Supabase and local System API; the current runtime default is local. R2, production cutover, and G08 are NOT PASSED.**

## Implemented

- `ApiClientService.requestBusinessData` selects the existing Supabase route or authenticated `/system-data/v1` route using `systemDataBackend`. Local requests prefer a paired-device access token and use the existing authenticated fallback when no device session is paired.
- Profile, Tasks, Events, and Notes API services now route CRUD and list requests through that adapter. Shared contract response parsing remains in place.
- Local edits include optimistic `expected_version`; a service reads the current owner-scoped record if the edited record is not in its client cache. Task completion uses the versioned PATCH route locally and preserves the existing Supabase completion endpoint otherwise.
- Task list requests now forward limit and cursor parameters as well as filters.
- Runtime config generation accepts `SYSTEM_DATA_BACKEND=supabase|local` and rejects unknown values. Following the user's 2026-10-11 decision to keep the PC SQLite as the canonical business-data store, the default/example/generated runtime route is now `local`; Supabase remains the Auth/relay provider. This client setting does not make the existing plaintext SQLite file safe to use.

## Verification

- `npm run typecheck`: passed (contracts, behavior planner, Angular client, Nest API).
- `npm run build`: passed (production Angular client and Nest API).
- `scripts/client-runtime-config.test.mjs`: **3/3 passed** for valid Supabase/local selection, route selection, absent/unknown selection, malformed config, and empty required fields.
- At this evidence capture, `npm test` passed **145/145** (including the 3 runtime-config and route-selection tests), and `npm run test:rev4:system` passed **50/50**. Later test counts are recorded in [P12 service diagnostics evidence](p12-service-diagnostics-20261010.md).
- `npm run cap:sync:android --workspace @secretary/client` and `:app:assembleDebug` passed after syncing the current production bundle. The APK is `apps/client/android/app/build/outputs/apk/debug/app-debug.apk` (16,409,238 bytes); it was not installed or exercised on a physical device.
- Targeted ESLint for `main.ts`, runtime config validation, ApiClientService, the four business-data API services, runtime config generator, and its tests: passed.
- These tests use isolated fixtures; they do not verify browser visuals, a physical device, private-overlay reachability, or production data.

## Gate and limits

- Historical 2026-10-10 checkpoint: Supabase was canonical and the runtime switch was not enabled. On 2026-10-11 the user selected PC SQLite as canonical, with Vercel + Supabase Auth/relay and outbound PC polling; the runtime default is now local. This does not pass R2 or authorize importing/cutting over production rows.
- No production rows were read, migrated, dual-written, or changed by this adapter work. This evidence does not accept ADR-0008 or pass R2/G08.
