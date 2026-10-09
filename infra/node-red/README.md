# Local Node-RED queue consumer

Node-RED `5.0.7` is installed project-locally on D:. It replaces n8n as the chosen local workflow runtime for this setup. The supplied P07 flow polls the Supabase Queue over outbound HTTPS and calls the loopback Home AI Gateway at `127.0.0.1:3002`. Its run finalizer defaults to the local API at `127.0.0.1:3003`; `API_FINALIZER_URL` can point to a deployed API only over HTTPS and only at `/internal/ai-runs/finalize`.

## Local runtime and editor

Run from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File infra/node-red/start-local.ps1
```

The launcher binds the editor to `127.0.0.1:1880`, enables editor authentication, disables telemetry/diagnostics, and keeps user data, encrypted credentials, logs, npm cache, and temp files on D:. On first start it creates an admin password and credential-encryption secret under the ignored `infra/node-red/.local-user/admin.env`. Read that file locally to sign in. Runtime flow state is stored in the same ignored directory. The launcher waits up to 90 seconds for first boot and creates `.local-user/worker.env` from the placeholder template.

The hosted G07 setup is configured in the ignored `infra/node-red/.local-user/worker.env` with the Supabase URL, publishable key, dedicated queue-worker login, and Gateway token. The database must set `app_metadata.ai_queue_worker` to boolean `true` for that worker identity. The machine must be able to make outbound HTTPS requests to Supabase. Restart Node-RED after changing this file with `powershell -ExecutionPolicy Bypass -File infra/node-red/stop-local.ps1`, then run `start-local.ps1` again.

Do not put a Supabase service-role/secret key in `worker.env`, the Node-RED flow, or the client. The server-side API is the only component that should hold it. Node-RED logs contain sanitized event/status, run/request IDs, stage latency, attempt count, terminal code, and duplicate-finalize status; they omit prompts, results, capabilities, and authorization headers.

## Flow limits and G07 status

`flows/p07-supabase-queue-worker.json` uses only core Node-RED nodes. It authenticates a dedicated worker, reads at most one message per poll with a 60-second initial visibility, renews the lease every 30 seconds to at most 180 seconds, calls the configured loopback Gateway URL, posts the result to NestJS `POST /internal/ai-runs/finalize`, and acknowledges only after the durable receipt response. For a remote finalizer, configure `API_FINALIZER_URL` with HTTPS and the exact finalizer path; no bearer capability is logged. The Gateway timeout is 300 seconds; transient failures are left for queue redelivery up to three reads. `P07_QUEUE_VISIBILITY_SECONDS` can shorten the visibility to 30 seconds for controlled tests; `P07_FAULT_SKIP_ACK_ONCE` is a one-shot ack-loss test hook and must remain false in normal operation. Run `powershell -ExecutionPolicy Bypass -File infra/node-red/stop-local.ps1` to stop this project-local runtime.

**G07 PASSED** for the synthetic, tool-free hosted queue slice. The hosted enqueue → worker → loopback Gateway → NestJS receipt/status roundtrip plus expiry, retry exhaustion, redelivery deduplication, and accelerated retention checks are documented in `docs/evidence/P07/hosted-roundtrip.md`. The G07 NestJS API ran on loopback `127.0.0.1:3003`; this is not public/cloud API deployment or Android reachability evidence. P08 remains on hold and G08 is not passed.

n8n remains installed as an optional fallback; it is not started by this launcher.
