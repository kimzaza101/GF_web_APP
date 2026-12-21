# Rev4 P12 local service diagnostics evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **loopback service health plus redacted Tailscale state diagnostics implemented and fixture-tested; foreground API/Gateway supervision is separately verified; G12 remains NOT PASSED**.

## Verification

- `scripts/local-service-diagnostics.test.mjs`: **6/6 passed**. Fixtures cover successful, unreachable/degraded, rejected remote/path-bearing, oversized health responses, Tailscale state mapping, CLI failures, shell-free invocation, and peer-identifier redaction. Output is redacted and bounded.
- Current suites: `npm test` **167/167 passed** and `npm run test:rev4:system` **72/72 passed**; supervisor evidence is in [P12 service supervisor evidence](p12-service-supervisor-20261010.md).
- `node --test infra/home-ai-gateway/test/pipeline-unit.test.mjs`: **11/11 passed** without starting a model provider.
- System API bind-host regression: omitted `HOST` resolves to `127.0.0.1`; `0.0.0.0`, `::`, a LAN address, and a public hostname are rejected. The corrected health smoke removed inherited `HOST` and successfully reached `/health` and `/ready` over loopback.
- `npm run typecheck`, `npm run build` (with temp redirected to D:), `npm run health:smoke`, targeted ESLint/Prettier, and `git diff --check` passed. After syncing the current production bundle with `cap sync android`, Android `:app:assembleDebug` also succeeded with the SDK read-only at `E:\AndroidSDK` and Gradle cache/temp on D:.

## Current local observations

- `npm run system:services` exited 1 and reported the API and Node Gateway as unreachable, TTS `/health` as responding, and private overlay state as `no-state`. TTS health is endpoint liveness only; no synthesis was attempted. The diagnostic probes service health on loopback and reads only the filtered state from `tailscale status --json`; it emits no host, address, or peer identifiers and does not create or route overlay traffic.
- The current Tailscale backend state is `NoState`; no active overlay route is available to validate.
- `npm run system:diagnostics` exited 1 with storage above its configured free-space minimum and backup freshness policy unconfigured. It reports only database/WAL/SHM sizes and volume free space; it does not read database contents or validate a backup.
- The corrected `npm run health:smoke` passed using a unique isolated local SQLite test database; `.local-data` file metadata was unchanged across that run. The smoke starts a temporary API instance and stops it after the check. A prior 09:39 invocation opened the default `.local-data` database because the script then omitted `LOCAL_DB_PATH`; see the [isolation correction](p12-api-readiness-20261010.md#smoke-test-isolation-correction-2026-10-10).
- Repository-wide `npm run lint` still reports 8 errors in two AI Core test scripts; `npm run format:check` reports 11 unmodified files. Targeted lint/format checks pass for the supervisor.

## Limits

The [foreground service supervisor](p12-service-supervisor-20261010.md) was tested separately. No OS-installed persistent service, model inference, private-overlay route, external/mobile access, TTS synthesis, backup restore, or production data use was tested. These diagnostics are local operational visibility only; G08–G12 and R2 remain open.

## Repository CI follow-up (2026-10-10)

The previous repository-wide lint/format failure is resolved. `npm run ci` now passes format, lint, typecheck, production build, all **170/170** tests, and isolated health smoke. The cleanup was limited to Prettier formatting plus unused imports/parameter and a `const` lint correction in two AI Core test scripts. No gate state changed; this result does not establish device, overlay, backup, or production operations evidence.
