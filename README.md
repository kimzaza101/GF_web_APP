# AI Personal Secretary

ARIA × Sparks is a personal AI secretary for Web/PWA and Android, with PC-local data, guarded AI tools, calendar integration, Thai TTS and Live2D. Start with the [master plan](AI_Secretary_Master_Plan_Latest_TH.md) and [current architecture](docs/project-overview.md).

## Status

Documentation/source review: **2 November 2026 (Asia/Bangkok)**. The [master plan](AI_Secretary_Master_Plan_Latest_TH.md), **Revision 2.83**, is the authority for scope and acceptance. The latest functional evidence is dated **25 October 2026**; it is not a fresh runtime check. The [review record](docs/audits/documentation-refresh-2026-11-02-th.md) separates source, historical tests and today's observations.

- SQLCipher SQLite source schema **10**; local business data remains canonical on the PC. AI business writes support seven per-item confirmed operations with five-minute expiry and no AI delete.
- Calendar supports categories, bounded Chat range queries, native timed-event mappings and a read-only phone all-day mirror for PC. All-day holidays remain observations; they are not imported as canonical events. Phone refresh requires the app open and online.
- Files support bounded relay downloads with chunk/hash verification and Android save. Document retrieval uses lexical FTS5; vector Memory is separate.
- Desktop and mobile share the ARIA identity. The last evidenced public web bundle is `main-4PTBOP3T.js`; Android is `main-WKYBZKUK.js`. They differ after the desktop-only update; no new deployment/install was checked today.
- Last recorded full CI: **783 passed** (PC calendar); later desktop checks: **133 focused tests**, **29 layouts / 15 groups**. TTS repair: **48 TTS / 20 Node / 7 real paired HTTP/provider checks**. These are separate dated results, not today's CI.
- F5/Vocos assets were restored on 25 October and real non-silent synthesis passed. Fresh audible PC/phone playback after that repair remains unverified.

**Runtime observation today:** GET probes to local API `/health` and `/ready` on port 3001, Gateway `/health` on 3002 and TTS `/health` on 8090 all returned `ECONNREFUSED`. This does not establish the cause or the state of public hosting. No services were started or restarted during this documentation review.

Owner accepted and closed the E160 personal-use round. E159's false mouth PASS remains retracted. Recovery W04, STT and real provider accounts are excluded from required scope; broader resilience/reconnect and timing/performance work remains deferred. Do not reopen these as mandatory tasks based on older plans.

## Architecture

### Voice Studio — local companion tool (2 November 2026)

Open [Voice Studio](http://127.0.0.1:8095) to save your own/authorized voice reference, generate a preview, listen and apply it to ARIA's next `secretary_main` synthesis requests. The original voice can be restored. [Setup and scope](tools/voice-studio/README.md), [verification and limitations](tools/voice-studio/VERIFICATION.md). This is a separate local app; no Owner voice was activated during implementation.

```mermaid
flowchart LR
  Client[Angular / Ionic / Capacitor] --> Auth[Supabase Auth]
  Client -->|HTTPS ciphertext| Relay[Vercel relay handlers]
  Relay --> Queue[Supabase encrypted relay jobs]
  Worker[PC outbound worker] -->|claim / complete| Queue
  Worker -->|loopback| System[NestJS System]
  System --> DB[(PC SQLCipher SQLite v10)]
  System --> Gateway[Node Gateway]
  Gateway -->|signed SystemPort tools| System
  Gateway --> Ollama[Loopback Ollama]
  Gateway --> TTS[FastAPI TTS / F5]
  Client --> Character[AudioQueue / LipSync / Live2D]
```

[ADR-0010](docs/adr/0010-vercel-supabase-pc-relay.md) defines the app route. Node Gateway is the only Core orchestrator; System owns authorization, canonical storage, tool execution and receipts. Legacy Supabase CRUD/controllers and P07 Node-RED queue artifacts remain in the repo; configuration chooses the business backend and does not imply automatic dual writes. Tailscale is operator connectivity, not the selected app ingress. Model, database and executor ports remain private.

## Requirements

- Node.js `24.18.0` and npm `11.12.1` for the pinned local toolchain.
- Android SDK is present on this workstation at `E:\AndroidSDK`; Java 21 is installed. Android builds and physical-device verification are reported separately from web/API builds; release evidence uses the existing signer.
- Docker-compatible runtime is required to start the local Supabase stack. At the 2026-10-09 readiness refresh the Docker daemon was unreachable and `127.0.0.1:54321` was closed; do not claim local Supabase live tests are currently available. See `docs/environment-inventory.md` and `docs/evidence/P08/preflight.md`.

## Keep files and caches off C:

Use this PowerShell setup before installing/building. These environment values apply only to the current PowerShell process and point caches, temporary files and Java user data to D:. The existing Android SDK on E: is read without installing or modifying it.

```powershell
Set-Location 'D:\GF_web_APP'
$workspace = 'D:\GF_web_APP'
$cacheRoot = Join-Path $workspace '.cache'
New-Item -ItemType Directory -Force -Path `
  (Join-Path $cacheRoot 'tmp'), `
  (Join-Path $cacheRoot 'npm'), `
  (Join-Path $cacheRoot 'appdata'), `
  (Join-Path $cacheRoot 'localappdata'), `
  (Join-Path $cacheRoot 'android-user'), `
  (Join-Path $cacheRoot 'gradle'), `
  (Join-Path $workspace '.local-user') | Out-Null
$env:TEMP = Join-Path $cacheRoot 'tmp'
$env:TMP = $env:TEMP
$env:APPDATA = Join-Path $cacheRoot 'appdata'
$env:LOCALAPPDATA = Join-Path $cacheRoot 'localappdata'
$env:npm_config_cache = Join-Path $cacheRoot 'npm'
$env:npm_config_userconfig = Join-Path $cacheRoot 'npmrc'
$env:ANDROID_HOME = 'E:\AndroidSDK'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_USER_HOME = Join-Path $cacheRoot 'android-user'
$env:GRADLE_USER_HOME = Join-Path $cacheRoot 'gradle'
$env:JAVA_TOOL_OPTIONS = "-Duser.home=$workspace\.local-user -Djava.io.tmpdir=$cacheRoot\tmp"
$env:NG_CLI_ANALYTICS = 'false'
```

Do not install tools globally or change persistent/user environment settings. If a command cannot redirect its writes from C:, do not run it; record the affected gate instead.

## Install and verify

```powershell
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run health:smoke
```

The client start/build scripts generate an ignored runtime config from `apps/client/.env` (falling back to `.env.example`). Copy the component examples to local `.env` files, set the same Supabase URL and publishable key in the client and API files, then use `npm --workspace @secretary/client start`. The local redirect allowlist is in `infra/supabase/config.toml`; a hosted project must be explicitly selected and configured separately. The Nest API defaults to loopback `127.0.0.1:3001`; `GET /health` reports only process health.

## Legacy Supabase local project

Supabase CLI project root is `infra/`; config and migrations are under `infra/supabase/`. Use `supabase --workdir infra ...`. P01 prepared the CLI config but did not start Docker or link any cloud project. Before starting the local stack, confirm Docker Desktop data is configured on D: and the daemon responds. Never link/deploy to a hosted project unless the user has designated it.

## Android builds and historical debug smoke

The web output is `apps/client/dist/client/browser`, matching `capacitor.config.ts`. After a successful client build, run `npm --workspace @secretary/client run cap:add:android`; then `npm --workspace @secretary/client run cap:sync:android`. Build from `apps/client/android` with Gradle only after confirming `GRADLE_USER_HOME`, Java home and Android user/cache paths resolve to D:. The historical debug APK incorporates `usesCleartextTraffic="true"` to permit communication with local API/Supabase ports mapped via `adb reverse tcp:3001 tcp:3001` and `adb reverse tcp:54321 tcp:54321`. User login, viewing the Tasks list, and opening the task creation form were verified on physical device `DNP_NX9`.

## Configuration examples

Component environment templates are in `apps/client/.env.example`, `apps/api/.env.example`, `infra/node-red/.env.example`, and `infra/home-ai-gateway/.env.example`. They contain placeholders only. The client accepts only a publishable/legacy anon key; never put a secret or service-role key in the client `.env`. API/Node-RED/Gateway credentials stay local or server-side; the ignored `infra/node-red/.local-user/worker.env` is still unconfigured.

## Current handoff

See [docs/agent-handoff.md](docs/agent-handoff.md), [decision register](docs/decision-register.md), [risk register](docs/risk-register.md), and [requirements traceability](docs/requirements-traceability.md).

The current execution status and Owner scope are tracked in the [master plan](AI_Secretary_Master_Plan_Latest_TH.md), Revision 2.83. Older blueprint, execution plans and dated evidence are historical references when they conflict with it. See the [documentation review](docs/audits/documentation-refresh-2026-11-02-th.md) for the source anchors and verification limits.
