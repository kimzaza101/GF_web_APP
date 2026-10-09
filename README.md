# AI Personal Secretary

Bootstrap workspace for the hybrid web/mobile secretary described in the [blueprint](AI_Personal_Secretary_Complete_Blueprint.md) and [execution plan](AI_Secretary_Execution_Plan_TH.md).

## Status

P00/G00 through P06/G06 are closed. P03 Tasks and native Android smoke are verified on the local web/API/database path; see [P03 evidence](docs/evidence/P03/report.md). P04 Calendar/Notes passed live database/API checks, production build, and authenticated browser smoke; see [P04 evidence](docs/evidence/P04/report.md). P05 Live2D Loader and P06 CharacterController are closed: G05 PASSED with authenticated web screenshot, WebGL resource lifecycle/re-entry, and Android asset-failure fallback and recovery; see [P05 evidence](docs/evidence/P05/report.md). G06 PASSED with 6-state Android visual matrix and lifecycle tests; see [P06 evidence](docs/evidence/P06/report.md). **G07 PASSED** only for the hosted, synthetic tool-free Supabase queue route with retry, expiry, redelivery, and retention evidence; see [P07 hosted roundtrip](docs/evidence/P07/hosted-roundtrip.md). On 2026-10-10 the user amended D03/D04 to target private-overlay ingress to the NestJS System API on the Home PC (ADR-0009) and selected Node Gateway as the single Core orchestrator (D21). Provider, routing/TLS/firewall, app session/device authorization, runtime integration and external reachability are not selected/configured or verified. This is not a public endpoint; keep model/Core/Gateway/DB/executor ports loopback-only. G07 does not prove Rev4 access. P08/G08 are not started/not passed; P08 remains on hold and R2 remains mandatory before P08.

## Architecture

```mermaid
flowchart LR
  Client[Ionic + Angular + Capacitor] -->|HTTPS| API[NestJS API]
  API -->|User-scoped data / enqueue later| DB[Supabase + Queue]
  NodeRED[Node-RED on home host] -->|Outbound HTTPS poll| DB
  NodeRED -->|Loopback only| Gateway[Home AI Gateway]
  Gateway -->|Loopback only| Ollama[Ollama]
  Client --> Character[Live2D via CharacterController, later phase]
```

The diagram is the current P04/P07 baseline; the Node-RED queue edge records G07 only. Rev4's proposed target is `Client → private overlay → NestJS System on PC`, as recorded in [ADR-0009](docs/adr/0009-private-overlay-ingress.md). No private route or public service is deployed.

Core API health and CRUD must remain independent of AI services. Never expose service-role/secret credentials in the client or expose Ollama `11434`, AI Core/Gateway, DB, or executor ports. The local Node-RED editor binds to `127.0.0.1:1880`; the Node-RED hosted queue worker flow was verified against `gf-web-app` for G07 only. Keep it as recorded historical/current runtime until a separate cutover decision; it is not the Rev4 client request path.

## Requirements

- Node.js `24.18.0` and npm `11.12.1` for the pinned local toolchain.
- Android SDK is present on this workstation at `E:\AndroidSDK`; Java 21 is installed. The generated Android shell and build are reported separately from web/API builds.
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

## Supabase local project

Supabase CLI project root is `infra/`; config and migrations are under `infra/supabase/`. Use `supabase --workdir infra ...`. P01 prepared the CLI config but did not start Docker or link any cloud project. Before starting the local stack, confirm Docker Desktop data is configured on D: and the daemon responds. Never link/deploy to a hosted project unless the user has designated it.

## Android shell

The web output is `apps/client/dist/client/browser`, matching `capacitor.config.ts`. After a successful client build, run `npm --workspace @secretary/client run cap:add:android`; then `npm --workspace @secretary/client run cap:sync:android`. Build from `apps/client/android` with Gradle only after confirming `GRADLE_USER_HOME`, Java home and Android user/cache paths resolve to D:. The debug APK incorporates `usesCleartextTraffic="true"` to permit communication with local API/Supabase ports mapped via `adb reverse tcp:3001 tcp:3001` and `adb reverse tcp:54321 tcp:54321`. User login, viewing the Tasks list, and opening the task creation form were verified on physical device `DNP_NX9`.

## Configuration examples

Component environment templates are in `apps/client/.env.example`, `apps/api/.env.example`, `infra/node-red/.env.example`, and `infra/home-ai-gateway/.env.example`. They contain placeholders only. The client accepts only a publishable/legacy anon key; never put a secret or service-role key in the client `.env`. API/Node-RED/Gateway credentials stay local or server-side; the ignored `infra/node-red/.local-user/worker.env` is still unconfigured.

## Current handoff

See [docs/agent-handoff.md](docs/agent-handoff.md), [decision register](docs/decision-register.md), [risk register](docs/risk-register.md), and [requirements traceability](docs/requirements-traceability.md).
