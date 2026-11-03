# M5 / A3 — System API and private AI Gateway container

This package runs both services from the `migration/cloud` M5/M6 baseline.
The API listens on `0.0.0.0:$PORT` behind the host's HTTPS proxy. The Gateway
listens only on `127.0.0.1:3002` inside the same container. Work is isolated on
branch `codex/m7-m8-container-actions` in `D:/GF_web_APP/.worktrees/codex-m7`.

## Build and process lifecycle

Run from the repository root containing `package-lock.json`:

```sh
docker build --file apps/api/Dockerfile --tag aria-system-api:m7 .
docker build --check --file apps/api/Dockerfile .
```

The image uses `node:24.18.0-bookworm-slim`, npm 11.12.1, `USER node`,
`ca-certificates` and Poppler's `/usr/bin/pdftotext` (text PDFs, no OCR).
Build stages compile API, contracts and behavior planner from locked workspace
dependencies. The Gateway's static behavior-adapter import needs the compiled
behavior planner. Runtime includes `ajv`, `@secretary/contracts`, and the
lockfile-installed `ajv-formats` package copied explicitly from the build stage
because the root manifest currently classifies it as a dev dependency.
Gateway source and its package manifest are copied without editing them.

`apps/api/Dockerfile.dockerignore` allows only manifests and the source needed
for this image. Local env files, databases, credentials, Client assets, model
files and local caches are excluded. Build context is the repository root,
rather than `apps/api`. See [Docker build contexts and Dockerfile-specific ignore
files](https://docs.docker.com/build/concepts/context/).
Builds require network access to image/npm/Debian registries, with no production
credentials. API/contract/behavior builds invoke TypeScript directly; the
non-Windows repository-boundary behavior in `scripts/assert-build-path.mjs` stays
unchanged.

The image starts `node infra/system-api/start.mjs`, which launches:

- `node apps/api/dist/main.js` with API `HOST=0.0.0.0`, the platform `PORT`,
  `SYSTEM_ALLOW_PUBLIC_BIND=true` and `AI_GATEWAY_URL=http://127.0.0.1:3002`.
- `node infra/home-ai-gateway/src/server.mjs` with forced `HOST=127.0.0.1`,
  `PORT=3002`, `GATEWAY_PORT=3002` and
  `SYSTEM_BASE_URL=http://127.0.0.1:<API_PORT>`.

These child-specific overrides are essential: Gateway configuration reads `PORT`
before `GATEWAY_PORT`, inherits `HOST` otherwise, and defaults System to port 3000. The launcher rejects an API port of 3002 and invalid ports. It requires
matching Gateway tokens and a separate internal token, all at least 32 bytes.
Both children's stdout/stderr go to stdout with `[api]` / `[gateway]` prefixes.
An unexpected exit of either child, including exit code 0, stops its sibling and
exits with code 1 so the platform can restart the container. SIGTERM/SIGINT are
forwarded to both children. Shutdown has a ten-second grace period before
SIGKILL and failure exit. Use a platform stop grace of at least fifteen seconds
and `--init` for local Docker runs.

The launcher removes System grant-key, database, Storage-secret and maintenance
credentials from the Gateway child's environment. It removes the Cloudflare
provider API key from the API child's environment. The smoke checks those child
environments without printing their secret values.

## Runtime environment

Copy [runtime.env.example](../../infra/system-api/runtime.env.example) to the
ignored `.cache/system-api.env` for a staging trial, or enter its values in the
host's runtime secret store. Replace all example URLs, model IDs and
`REPLACE_...` values. No real secret belongs in build arguments, the image,
Git, logs, or Client config.

| API setting                                                       | Value and purpose                                                                                                                                                         |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                        | `production`; validates grant keys at API startup.                                                                                                                        |
| `SYSTEM_ALLOW_PUBLIC_BIND`, `HOST`                                | API uses `true` and `0.0.0.0`; launcher forces them for this hosted image.                                                                                                |
| `PORT`                                                            | Platform-injected integer, default `3001`, excluding `3002`. `EXPOSE 3001` is metadata, not a port override.                                                              |
| `SYSTEM_DATA_BACKEND`                                             | `local`. The cloud Client calls owner-session System routes backed by Postgres. `supabase` enables the legacy Supabase-client routes and is not the selected Client path. |
| `DATABASE_URL`                                                    | Server-only Postgres string for the migrated System DB.                                                                                                                   |
| `DATABASE_POOL_MAX`                                               | API pool size, example/default `5`; budget against DB connection limits.                                                                                                  |
| `SUPABASE_URL`                                                    | Project HTTPS URL for Auth and optional Storage.                                                                                                                          |
| `SUPABASE_PUBLISHABLE_KEY`                                        | Publishable key for verifying user tokens. The authenticator rejects secret/service-role keys here.                                                                       |
| `OWNER_USER_ID`                                                   | Owner's Supabase Auth user UUID. System routes verify the user and the active `auth.sessions` row.                                                                        |
| `ALLOWED_ORIGINS`                                                 | Exact comma-separated Client Vercel origin, `https://localhost` and `capacitor://localhost`. No URL path or trailing slash; add dev origins explicitly when needed.       |
| `REV4_GRANT_KEY_ID`                                               | Active Ed25519 grant signing key ID.                                                                                                                                      |
| `REV4_GRANT_PRIVATE_KEY_PEM_B64`, `REV4_GRANT_PUBLIC_KEY_PEM_B64` | Matching base64 PEM keypair as runtime secrets. Missing/invalid keys prevent Linux API startup.                                                                           |
| `REV4_GRANT_PUBLIC_KEYRING_JSON`                                  | Optional JSON records for previous public keys during rotation; retain expiry fields.                                                                                     |
| `MAINTENANCE_TOKEN`                                               | Independent random token, at least 32 UTF-8 bytes; authorizes scheduled cleanup.                                                                                          |
| `LOCAL_DOCUMENT_PDFTOTEXT_PATH`                                   | Image default `/usr/bin/pdftotext`.                                                                                                                                       |

| Shared / Gateway setting                                  | Value and purpose                                                                                                                   |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `AI_GATEWAY_TOKEN`, `GATEWAY_TOKEN`                       | Set to the **same** random token of at least 32 bytes. API sends it; Gateway verifies it. Launcher rejects a mismatch.              |
| `SYSTEM_INTERNAL_TOKEN`                                   | Separate random token, at least 32 bytes. Both children inherit the same value; Gateway uses it for System internal routes.         |
| `AI_GATEWAY_URL`                                          | API loopback URL `http://127.0.0.1:3002`; forced by launcher.                                                                       |
| `GATEWAY_PORT`, Gateway `HOST`/`PORT`                     | Derived by launcher: `3002` / `127.0.0.1` / `3002`. Do not expose this listener.                                                    |
| `SYSTEM_BASE_URL`                                         | Derived for Gateway: `http://127.0.0.1:<API_PORT>`.                                                                                 |
| `AI_PROVIDER`                                             | `openai_compat`, the M1 remote-provider implementation.                                                                             |
| `AI_API_BASE_URL`                                         | `https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/ai/v1`.                                                                 |
| `AI_API_KEY`                                              | Server-only Cloudflare Workers AI API token authorized for the selected account.                                                    |
| `AI_ROUTER_MODEL`, `AI_PLANNER_MODEL`, `AI_PERSONA_MODEL` | Required model IDs supported/enabled by the account. The example file lists the Workers AI models chosen on 2026-11-03.             |
| `AI_DEEP_MODEL`                                           | Deep-planner model ID; Gateway falls back to planner model if unset.                                                                |
| `AI_EMBEDDING_MODEL`                                      | Embedding model ID; no vector-memory request is made while vector memory is off.                                                    |
| `AI_VECTOR_MEMORY_ENABLED`, `AI_AUTOMATIC_MEMORY_ENABLED` | Both `false` for this slice.                                                                                                        |
| `AI_CORE_CONTEXT_LIMIT`                                   | Gateway context setting, example/default `8192`.                                                                                    |
| `MAX_TOKENS`                                              | Gateway generation limit, example/default `1024`.                                                                                   |
| `MAX_CONCURRENT_REQUESTS`                                 | Gateway request concurrency, example/default `1`.                                                                                   |
| `MAX_BODY_BYTES`                                          | Gateway body limit, example/default `262144`.                                                                                       |
| `REQUEST_TIMEOUT_MS`                                      | Gateway timeout, example/default `300000`.                                                                                          |
| `AI_REASONING_EFFORT`                                     | Optional; leave empty unless the chosen provider/model supports it.                                                                 |
| `AI_DISABLE_THINKING`                                     | `true` for the Workers AI Gemma 4 / GLM 4.7 models; sends `chat_template_kwargs.enable_thinking=false` when no reasoning is wanted. |

The Workers AI base URL is the prefix for its OpenAI-compatible chat and
embedding endpoints: [Cloudflare compatibility documentation](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/).
Model availability and credentials need separate staging verification. No
Cloudflare API call or billable inference is needed by the container smoke test.

Optional features remain disabled in the example:

| Setting                                                                                  | Enablement dependency                                                                                             |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `LOCAL_FILE_STORAGE_ENABLED`                                                             | `false` until server-side `SUPABASE_SECRET_KEY` and the private `local-files` Storage bucket are configured.      |
| `LOCAL_DOCUMENT_RAG_ENABLED`                                                             | `false` until file storage/document indexing are configured; extractor path is listed above.                      |
| `SUPABASE_SECRET_KEY`                                                                    | Empty while file storage is disabled; server-only secret when enabled.                                            |
| `LOCAL_MEMORY_ENABLED`, `LOCAL_VECTOR_MEMORY_ENABLED`, `LOCAL_MEMORY_AUTO_STORE_ENABLED` | `false`; future vector enablement needs the exact calibrated embedding profile/dimensions, not only a model name. |
| `LOCAL_AUDIO_ENABLED`                                                                    | `false`; enabling requires matching TTS configuration in both services.                                           |
| `SYSTEM_READONLY_PLUGINS_ENABLED`                                                        | `false` until the owner and specific provider credentials are configured.                                         |

Generate the hosted grant pair **once** on a trusted local checkout:

```sh
npm run build:contracts
npm run local:grant-key -- env
```

This prints a private key; transfer its three assignments directly to the runtime
secret store and preserve the pair across redeployments. Linux uses environment
keys rather than the Windows DPAPI store. Rotation is separate. Generate each
independent random token with:

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex') + '\n')"
```

Use one generated value for the two Gateway token names, another for
`SYSTEM_INTERNAL_TOKEN`, and another for `MAINTENANCE_TOKEN`.

## Database prerequisites

The image does not apply migrations. Before starting, the staging/production DB
must have the existing business migrations and
`20261102090000_m2_cloud_data_model.sql`. The server role must access the
server-owned System tables and `auth.sessions`. An Auth JWT or publishable API
key is not a Postgres password.

Copy the exact connection string from Supabase Dashboard **Connect**. Direct
connections suit persistent containers with IPv6. Use **Session pooler** on an
IPv4-only host, retaining the dashboard's exact host, username and port.
Percent-encode the DB password. Enable hosted DB TLS (`sslmode=require` minimum);
for certificate verification mount the project CA and use `sslmode=verify-full`
and `sslrootcert` pointing to it. See [Supabase connection and SSL
documentation](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Staging and hosting

After filling the ignored runtime file with staging values:

```sh
docker run --detach --name aria-system-api-m7 --init --env-file .cache/system-api.env --publish 127.0.0.1:3301:3001 aria-system-api:m7
docker logs --tail 80 aria-system-api-m7
curl --fail-with-body http://127.0.0.1:3301/health
curl --fail-with-body http://127.0.0.1:3301/ready
```

Use `curl.exe` in Windows PowerShell. Host port 3301 avoids the local API's usual
port 3001. If the runtime file changes container `PORT`, change the right-hand
side of the port mapping too. On Docker Desktop a DB on the host PC uses
`host.docker.internal` rather than `127.0.0.1` from inside the container.
The two app processes call each other over container loopback. Publish the API
port only; never publish 3002 in production.

Configure a container host with root build context, `apps/api/Dockerfile`, its
default launch command, HTTPS ingress and the runtime settings above. Keep the
platform-injected `PORT`. Docker liveness probes API `/health`; the launcher exits
when Gateway dies. A deployment probe on `/ready` checks `SELECT 1` against
Postgres. Allow startup/wake time. These probes do not qualify schema completeness,
Auth, Cloudflare inference, Storage or device playback.

Use one instance. Live runs and audio caches are process-local; startup runs
retention and interrupted-run recovery in the shared DB. Drain active runs and
stop the previous container before replacing it. Avoid overlapping rolling
deployments or autoscaling until run ownership and recovery support that.
Set the Client API URL to the host's HTTPS origin using the existing Client
runtime configuration process. Test owner sign-in, an authenticated System route,
a complete AI run and any enabled optional feature against staging.

Clean up this trial only with `docker stop aria-system-api-m7` followed by
`docker rm aria-system-api-m7`. For rollback, stop the replacement, then start the
previous image with its matching keys/runtime configuration. Image rollback
does not reverse database migrations.

## Scheduled retention

Schedule **POST** `https://YOUR_SYSTEM_API/internal/maintenance` with header
`Authorization: Bearer <MAINTENANCE_TOKEN>` from the scheduler's secret store.
An every-five-minute schedule keeps staged-upload expiry prompt; the same
endpoint applies existing memory and terminal-run retention rules.
Avoid overlapping scheduled requests and alert on errors. In-process startup,
daily and five-minute timers remain; they pause with a sleeping host, so use an
external scheduler as the reliable trigger.

For a one-off PowerShell check with the URL and token already in the shell:

```powershell
Invoke-RestMethod -Method Post -Uri "$env:SYSTEM_API_URL/internal/maintenance" -Headers @{ Authorization = "Bearer $env:MAINTENANCE_TOKEN" }
```

Expect `200` with JSON counts `memory`, `runArtifacts`, `fileUploads` for the exact
token; `401` for absent/wrong authorization when enabled; `404` when the configured
token is missing or shorter than 32 bytes. Keep this token separate from owner
JWTs and the two service tokens.

## Reproducible local verification

```sh
node scripts/system-api-container-smoke.mjs
```

The optional first argument selects the API image, default `aria-system-api:m7`.
The optional second argument selects the pinned test DB image, default
`public.ecr.aws/supabase/postgres:17.11.0.003`. The test creates a random private
network and temporary Postgres/API containers, then removes only its own
containers, volumes and network. It does not read existing `DATABASE_URL` or local
env files. Minimal Auth/Storage catalogs allow the real business/M2 migrations to
load; they are test stand-ins, not a complete Supabase stack.

Checks cover non-root UID 1000, Poppler, missing grant keys, mismatched service
tokens, platform-port override, API health/DB readiness, CORS, unauthenticated
owner rejection, disabled legacy routes, maintenance authorization/counts and
short-token hiding, the Docker health command, Gateway reachability only from
inside the container, child-exit failure handling and signal forwarding.
The negative network test deliberately maps 3002 and also probes from a peer
container, proving loopback binding protects it even when a mapping exists.

RSS is collected from Linux `/proc/<pid>/status` after startup/DB readiness and
after one API health request plus one authenticated Gateway
`POST /v1/router/intent` with an empty message. That pure-router request is a
no-op with no external model call. The collector is excluded; API, Gateway and
launcher RSS are included in the reported sum. The target is at most 512 MiB;
the smoke reports and fails if the sum exceeds it. This is an idle/no-op
measurement, not an inference/load or sustained-memory qualification.

## Recorded validation — 2026-11-03 (Asia/Bangkok)

The final image `aria-system-api:m7` built successfully on Docker Desktop Linux
amd64, with image config ID
`sha256:bed258720b334887af8e20cce08e9b344b168a7ab59e901de889ff2353f37da0`.
Docker build checks returned no warnings. The complete container smoke passed,
including both child-exit paths and clean SIGTERM handling; JavaScript lint and
format checks passed. Test containers/volumes/network were removed afterwards.

| Snapshot                                           | API RSS (MiB) | Gateway RSS (MiB) | Launcher RSS (MiB) | Init RSS (MiB) | Total (MiB) |
| -------------------------------------------------- | ------------: | ----------------: | -----------------: | -------------: | ----------: |
| After startup and DB readiness                     |        137.16 |             87.26 |              50.36 |           0.63 |      275.41 |
| After one API health + authenticated Gateway no-op |        137.29 |             88.26 |              50.36 |           0.63 |      276.53 |

Both totals are below 512 MiB. The test uses synthetic credentials, a disposable
Postgres database and a non-routable remote-model URL. No real Auth session,
Cloudflare inference, optional feature or load test is claimed by these numbers.
Summed process RSS can count shared pages more than once and is distinct from
Docker's cgroup memory/cache accounting.

## Follow-ups owned by the coordinating session

- Gateway `GET /health` and `GET /v1/models` still use `OllamaClient` even when
  `AI_PROVIDER=openai_compat`. Without Ollama the Gateway health route reports
  `503` despite the remote provider being configured. This package leaves that
  source untouched and uses child-process survival plus API liveness instead.
  A provider-aware Gateway health/catalog implementation is a separate source
  change. The current API `/ready` does not qualify the remote provider.
- Promote Gateway runtime imports to declared production dependencies in its
  owning manifest when reorganizing workspaces. The container already supplies
  its locked `ajv`/`ajv-formats`/contracts and compiled behavior planner.
- Real owner authentication, Cloudflare inference/model compatibility, optional
  features, provider secrets and a production scheduler remain staging/deployment
  acceptance. No push, deployment or live database change is part of this work.
