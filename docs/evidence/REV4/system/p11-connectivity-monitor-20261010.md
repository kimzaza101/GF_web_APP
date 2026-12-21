# Rev4 P11 client connectivity monitor evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **offline/API-health probe implemented and fixture-tested; physical network recovery and G11 remain NOT PASSED**.

## Implemented

- The client connectivity probe distinguishes browser/native network offline from an unreachable or unhealthy System API.
- Offline state is checked before making a request. API health uses an unauthenticated, cache-disabled `GET /health` request with a five-second abort timeout.
- Health responses are validated with the shared `ApiHealthResponseSchema`; invalid JSON, invalid contract data, non-2xx responses, fetch errors, and timeout aborts map to `api-unreachable`.
- The network state is sampled again after the response/failure so a link loss during an in-flight request is reported as `offline`.
- Every settled probe records `checkedAt`, including fetch and timeout failures. The Angular service deduplicates concurrent checks and updates its signals from the probe result.
- Tabs check at launch, after browser online/offline and visibility changes, and once per minute while visible. The UI distinguishes device offline from API unreachable; it explicitly states that failed requests are not queued locally.

## Verification

- `scripts/system-connectivity.test.mjs`: **6/6 passed**. Fixtures cover offline-without-fetch, valid health, non-2xx/invalid health, fetch failure with timestamp/timer cleanup, network loss in flight, and timeout abort.
- `npm test`: **153/153 passed**.
- `npm run test:rev4:system`: **58/58 passed**.
- `npm run typecheck` and production `npm run build` passed after the client change.
- Capacitor Android sync and `:app:assembleDebug` passed with SDK `E:\AndroidSDK` read-only and Gradle cache/temp on D:.
- Targeted ESLint and Prettier passed for the changed connectivity source and test.

## Limits

- Tests use controlled fetch/network fixtures. They do not prove Tailscale connectivity, cellular access, physical mobile behavior, recovery after PC sleep, or request replay; offline writes are not queued. G11 and the private-ingress/mobile portion of G08 remain NOT PASSED.
