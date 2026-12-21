# Rev4 P12 local service supervisor evidence

- Checked: 2026-10-10 (Asia/Bangkok)
- Status: **Foreground supervisor implemented and verified locally; G12 remains NOT PASSED.**

## Scope and safety

- `npm run system:supervise -- check` performs GET-only health probes to `127.0.0.1:3001/health`, `:3001/ready`, and `127.0.0.1:3002/health`.
- `npm run system:supervise -- start` supervises only the Nest System API and the Node Gateway. It reuses recognized existing services, refuses unknown listeners, and starts absent services only after a loopback-port availability check.
- It fixes both child listeners to loopback, requires an explicit absolute database path on the workspace volume and a minimum 32-character Gateway token, passes the database/token through environment variables rather than argv, and gives each child a narrow environment allowlist. It does not inherit Supabase credentials or manage Ollama, TTS, Tailscale, or unrelated processes.
- The foreground watchdog checks every 10 seconds, tolerates degraded Gateway health when Ollama is unavailable, restarts owned children after exit or three consecutive failed health checks, and caps restarts at three with backoff. Shutdown signals stop only children started by this supervisor.
- This is a foreground runner, not a Windows service or automatic-start installation. It does not provide PC sleep/resume recovery or persistent log retention.

## Verification

- `scripts/local-system-supervisor.test.mjs`: **11/11 passed**, covering protected `.env` loading, configuration, loopback-only probes, streamed response-size cancellation, active/free port checks, reuse of external services, refusal of unknown listeners, isolated child environments, owned-process shutdown, exit restart, and repeated-health-failure restart.
- Live foreground run: both ports were free before start. The supervisor started the actual API against a new `.cache/test-dbs/` database and the actual Node Gateway with a random run-only token. API `/ready` and Gateway `/health` reached `ready`; no model inference, business API request, TTS synthesis, or overlay traffic was initiated. Ctrl+C produced `stopped` lifecycle records for both owned children; afterward both ports were free and API/Gateway diagnostics returned to `unreachable`.
- Latest suites: `npm test` **167/167 passed**; `npm run test:rev4:system` **72/72 passed**. `npm run typecheck`, production `npm run build`, Gateway pipeline unit tests **11/11**, and isolated `npm run health:smoke` passed.
- Capacitor Android sync and `:app:assembleDebug` passed with `E:\AndroidSDK` read-only and Gradle cache/temp on D:. APK SHA-256: `61BBF76BE7996B27737841FBCEC66A60956DF63DDA4410AD8FD88D004DEB6C09`.
- Targeted ESLint and Prettier checks pass for the supervisor files. Repository-wide lint still has eight errors in two AI Core test scripts, and repository-wide Prettier check still flags 11 unmodified files; `npm run ci` stops at that formatting gate.

## Current limits

The latest post-shutdown snapshot reports API/Gateway unreachable, TTS health responding, and private overlay `no-state`. Storage diagnostics report backup policy unconfigured. No OS-installed persistent service, private-overlay/mobile route, external device, live model inference, production data, backup restore/rollback, or sleep/restart recovery was tested. G08–G12 and R2 remain open.

## Repository CI follow-up (2026-10-10)

The prior note about failing global lint/format checks is superseded by the current `npm run ci` result: **passed**, including formatting, lint, typecheck, production build, root tests (**170/170**), and isolated health smoke. This is code-quality evidence only and does not pass G12 or R2.

## Supervisor environment and startup readiness recheck (2026-10-10)

The `system:supervise` npm entrypoint now loads `apps/api/.env` with Node's `--env-file-if-exists` before starting the supervisor; the env template documents the absolute database path and high-entropy Gateway token keys. The `system:supervise-task` command exposes the preflight and per-user auto-start installer. A regression test protects both npm command mappings. The latest `npm run ci` passes formatting, lint, typecheck, production builds, **191/191** root tests, and health smoke. `npm run test:rev4:system` exits successfully; the supervisor suite passes **11/11**.

`npm run system:supervise-task -- preflight|install|status|uninstall` now provides a per-user, at-logon Task Scheduler path. Install requires the imported encrypted DB and DPAPI key beneath ACL-protected `.local-data`, verifies the secret/data ACLs and production builds, rejects the legacy plaintext DB, and refuses to replace an unrelated same-name task. Its command line contains no secret values and uses an interactive current-user principal for DPAPI access.

The safe `system:supervise -- check` command reports API and Node Gateway as `unreachable` and exits nonzero, as expected for the stopped services. Read-only task status reports no `GFWebAppLocalSystem` task; preflight exits at the missing `SYSTEM_SUPERVISOR_DB_PATH`. Key-presence checks inspected only the names in `apps/api/.env`; no secret values were displayed. No task was installed because the encrypted R2 target/key and required runtime settings are not provisioned. Startup, log persistence, sleep/resume recovery and production R2 restoration therefore remain unverified; no existing database rows were queried.

The host recheck at `2026-10-10T08:24:30Z` reports API/Gateway unreachable, TTS responding, overlay `no-state`, no attached ADB device, and backup policy unconfigured. Metadata-only storage diagnostics report the existing local DB/WAL/SHM sizes and 25,346,699,264 bytes free on D:. BitLocker status again returned access denied to the non-elevated process. The database contents were not opened or queried.

## Bounded lifecycle logging follow-up (2026-10-11)

- The foreground supervisor now writes a separate `supervisor-lifecycle.jsonl` log under the ACL-protected D: `.local-data/logs` directory. Startup verifies the recursive local-data ACL before and after creating the log directory. The current file is limited to 256 KiB with two rotated files retained.
- The persisted schema is restricted to `at`, `event`, `service`, `state`, and optional bounded `attempt`. The logger accepts only known event/service/state values, writes no request, conversation, user, credential, path, or child stdout/stderr fields, and rejects unknown strings.
- `scripts/local-system-supervisor.test.mjs` now passes **12/12**. Its logger test writes and rotates records in a disposable D: test directory, then checks record keys, max file size, retention count and rejection of an attempted prompt-like state. The existing `.local-data` ACL verifier separately passes with three principals.
- Fresh `npm run ci` passes format, lint, typechecks, production builds, **279/279** tests and isolated health/readiness smoke. This includes the logger regression but does not constitute a live supervised-service run.
- At this snapshot, no updated foreground service had been started. The later transient lifecycle recheck below supersedes that sentence; production encrypted database/runtime settings remain unconfigured. Sleep/resume behavior, task installation, production restore and G12 remain open.

## Transient service lifecycle log verification (2026-10-11 07:42 ICT)

- Started the actual Nest API and Node Gateway through `npm run system:supervise -- start` using a new disposable DB path under `.cache/test-dbs`; the supervisor reported both loopback services `ready`. No business API request was sent.
- Stopped the second run gracefully through a PTY Ctrl+C. The persistent D: log recorded `started` for both services, followed by `stopping` and `stopped` for both owned children. It contains only the whitelisted `at`, `event`, `service`, and `state` fields. The earlier non-PTY interruption wrote two `started` rows without corresponding stop rows; the later complete run is also recorded and the append-only history was retained.
- After shutdown, ports 3001/3002 had no listeners and `npm run system:supervise -- check` reported API/Gateway `unreachable`. `npm run system:data-acl` passed recursively with **11 objects** and the expected three principals.
- Startup health checks only touched the local API/Gateway health endpoints. No model inference, Tailscale Serve, production database, or external plugin connector request was made. The Gateway process displayed its configured upstream/model at startup, but no request was sent to the shared Ollama listener.
- This verifies one transient local start/stop and persistent log write. It does not verify Task Scheduler installation, automatic logon, PC sleep/resume recovery, encrypted production DB startup, restore/rollback, or G12. The latest full CI remains **279/279** from the preceding source verification; this recheck changed no source code.
