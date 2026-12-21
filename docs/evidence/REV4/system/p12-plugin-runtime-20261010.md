# Rev4 System plugin runtime skeleton evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **local deterministic registry slice implemented; G09/G12 are NOT PASSED**.

## Implemented

- `PluginRegistry` validates strict manifests, input, and output; returns typed errors for missing/disabled plugins; and enforces per-attempt timeout.
- Retries are allowed only for read effects. Write manifests with automatic retries are rejected.
- `builtin.fake-calendar` uses deterministic fixtures, derives owner scope from execution context, and filters half-open time overlap without network access or credentials.
- `builtin.fake-moodle` reads deterministic assignment fixtures, derives owner scope from execution context, and filters by course and half-open due-time range without network access or credentials.
- Registry is registered in Nest with both fake Calendar and fake Moodle fixtures but is not exposed as a client endpoint and is not added to the Node Gateway AI run allow-list. Callers can pass an AbortSignal; cancellation is propagated to the plugin and is not retried.

## Evidence and limits

- `scripts/rev4-p12-plugins.test.mjs`: **6/6 passed** for strict manifest and duplicate checks, Calendar overlap, Moodle owner/course/due-time filtering, unknown/disabled/malformed calls, timeout, caller cancellation/no-retry, and output validation.
- This does not prove any Google Calendar, Moodle, Gmail, or Drive connection; host/secret resolution, external consent, live SSRF controls, confirmation-bound writes, and AI invocation remain unimplemented.
- No production data, credentials, or external requests were used.
