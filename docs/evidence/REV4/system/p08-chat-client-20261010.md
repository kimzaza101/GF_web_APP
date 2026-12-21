# Rev4 P08 chat client integration evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **client source/type/build integration implemented; G08 is NOT PASSED**.

## Implemented slice

- Chat client now validates conversation, persisted message, run-submit, cancel, and R4-IPC event responses with shared strict Zod contracts.
- Fixed the client/server history mismatch: System returns message `content`; the client now renders `content` and its camel-cased timestamps.
- SSE handling validates the full event contract, matching run ID and consecutive sequence, and resumes with `Last-Event-ID` after a bounded exponential reconnect loop.
- Chat supports choosing a saved conversation and requesting cancellation through the owner-scoped System API.
- API/stream errors are visible in the page instead of silently creating another conversation or only writing to the developer console.
- Settings now supports one-time device pairing, access-token refresh rotation, and unpair/revoke. Chat and reminders prefer the paired System session and fall back to the existing Supabase session only when no device session is paired.
- Native device-session and Supabase Auth tokens use one namespaced Capacitor secure-storage adapter. The adapter migrates existing native Supabase Auth values from Preferences after securely writing them. The browser never calls the secure-storage plugin for the device session; its paired session remains in memory for the current tab only.
- Login accepts a one-time pairing code, and the route guards accept a valid paired device session for the protected app shell. This enables access to the local Chat/Reminder slices without first signing into Supabase.
- Follow-up: an authenticated owner can list up to 100 active device sessions and revoke another session from Settings. Session listings contain identifiers and activity timestamps only; access/refresh tokens are not returned. Revoke is owner-scoped and the integration test confirms the revoked access token is rejected.
- Follow-up: the PC operator can list redacted sessions and revoke one owner-scoped session with `scripts/manage-local-device-sessions.mjs`; revocation requires an explicit `--confirm` after reviewing the dry run.

## Verification run

- `npm run typecheck`: passed for contracts, behavior planner, Angular client, and Nest API.
- Production `npm run build`: passed for the Angular client and Nest API.
- `npm run test:rev4:system`: **42/42 passed** at this evidence capture; P08 coverage includes redacted session listing, owner isolation, other-device revocation, actual Node Gateway/System HTTP tool execution, and invalidation of the revoked token. The suite also includes local recovery and P12 readiness/storage/backup-freshness diagnostics tests. The later verification count is recorded in [P12 service diagnostics](p12-service-diagnostics-20261010.md).
- `npm test`: **134/134 passed** at this evidence capture; this full-suite count includes P08 device-session revocation, local recovery, and synthetic Gateway/System HTTP integration checks. The later verification count is recorded in [P12 service diagnostics](p12-service-diagnostics-20261010.md).
- Targeted ESLint and Prettier checks for the changed P08/P10 source and tests passed.
- Capacitor Android sync passed with the existing SDK at `E:\AndroidSDK` used read-only and Gradle user home under the D: workspace.
- Android `:app:assembleDebug --no-daemon` passed with the same SDK/cache locations; this proves Android plugin compilation/package assembly, not device execution.
- `npm audit --omit=dev --json`: zero production dependency vulnerabilities.

## Limits

- No authenticated browser visual smoke or physical Android interaction was performed after these client changes. Secure-storage runtime behavior and Preferences migration have not been exercised on a physical device.
- Remote revocation requires a currently authenticated paired device and reachable private API. If all paired devices are lost, a trusted PC operator can use the local CLI while the PC/database are available; it does not recover from PC loss, disk failure, a locked Windows profile, or an unavailable overlay for remote devices. See [local recovery evidence](p08-local-device-recovery-20261010.md).
- Profile, Tasks, Calendar, and Notes still use their existing Supabase APIs/Auth. A paired-only route guard does not mean these CRUD paths have been cut over to local SQLite; R2 remains mandatory before changing their canonical store.
- Actual Node Gateway/CoreRunner → System HTTP → signed local SQLite agenda execution now has synthetic fake-model evidence; it does not prove live model behavior, Gateway agenda date/event presentation alignment, overlay reachability, production data migration, or G08 end-to-end acceptance. See [Gateway/System HTTP integration evidence](p08-local-gateway-system-http-20261010.md).
