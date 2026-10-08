# Local Node-RED queue consumer

Node-RED `5.0.7` is installed project-locally on D:. It replaces n8n as the chosen local workflow runtime for this setup. The supplied P07 flow polls the Supabase Queue over outbound HTTPS and calls only the loopback Home AI Gateway at `127.0.0.1:3002`.

## Local runtime and editor

Run from the repository root:

```powershell
powershell -ExecutionPolicy Bypass -File infra/node-red/start-local.ps1
```

The launcher binds the editor to `127.0.0.1:1880`, enables editor authentication, disables telemetry/diagnostics, and keeps user data, encrypted credentials, logs, npm cache, and temp files on D:. On first start it creates an admin password and credential-encryption secret under the ignored `infra/node-red/.local-user/admin.env`. Read that file locally to sign in. Runtime flow state is stored in the same ignored directory. The launcher waits up to 90 seconds for first boot and creates `.local-user/worker.env` from the placeholder template.

To configure the queue flow after creating a hosted Supabase project, fill in `infra/node-red/.local-user/worker.env` with the Supabase URL, publishable key, dedicated queue-worker login, and gateway token. The database must set `app_metadata.ai_queue_worker` to boolean `true` for that worker identity. The machine must be able to make outbound HTTPS requests to Supabase. Restart Node-RED after changing this file with `powershell -ExecutionPolicy Bypass -File infra/node-red/stop-local.ps1`, then run `start-local.ps1` again.

Do not put a Supabase service-role/secret key in `worker.env`, the Node-RED flow, or the client. The server-side API is the only component that should hold it. Node-RED logs and Debug output contain only event/status/request IDs, not prompt or response bodies.

## Flow limits and G07 status

`flows/p07-supabase-queue-worker.json` uses only core Node-RED nodes. It authenticates a dedicated worker, reads at most one message per poll, calls the fixed loopback Gateway URL, publishes a bounded result, then acknowledges the request. Queue visibility timeout is 180 seconds; Gateway timeout is 90 seconds; transient failures are left for queue redelivery up to three reads. Run `powershell -ExecutionPolicy Bypass -File infra/node-red/stop-local.ps1` to stop this project-local runtime.

This flow is a local integration path. It does not make G07 passed. The project currently has no hosted Supabase/API credentials; finite queue expiry/retention and duplicate-result protection are also not implemented. The user directed that G07 be closed, so its record is **CLOSED BY USER — NOT PASSED**. No cloud roundtrip evidence is claimed. P08/G08 remain on hold/not passed.

n8n remains installed as an optional fallback; it is not started by this launcher.
