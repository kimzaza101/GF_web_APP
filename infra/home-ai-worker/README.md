# Home AI Queue Worker

## Rev4 encrypted PC relay worker

`src/relay-worker.mjs` is the selected Rev4 PC-pull worker. It signs in as a dedicated Supabase Auth user, claims only `ai_relay_*` relay jobs, decrypts HPKE envelopes in memory, calls an allowlisted System HTTP route on `127.0.0.1:3001` (the managed System default), encrypts the bounded response to the requesting Client key, and completes the lease. The relay payload cannot choose a host, port, or internal System endpoint. It does not receive a Supabase service-role/secret key.

On Windows, create protected settings for the currently signed-in user with:

~~~powershell
npm run worker:relay:setup
~~~

The setup prompts for the hosted Supabase URL, publishable key, and a dedicated worker Auth account. It creates a PC HPKE keypair, stores the full worker configuration under current-user DPAPI protection and a restrictive Windows ACL in `infra/home-ai-worker.local-user/`, and writes `relay-pc-public.json` beside it. Only that file's device ID, key ID, and public key belong in the Vercel variables `PC_RELAY_DEVICE_ID`, `PC_RELAY_KEY_ID`, and `PC_RELAY_PUBLIC_KEY`; never upload or copy `relay-worker.dpapi` or the private key. The worker Auth user's protected `app_metadata.ai_queue_worker` claim must be boolean `true`.

For a separately launched development System on another port, pass `-SystemBaseUrl http://127.0.0.1:<port>` to `scripts/initialize-relay-worker.ps1`. Setup accepts only the loopback HTTP origin.

After the hosted relay migration and the Vercel server/client environment have been reviewed and configured, start the PC worker with:

~~~powershell
npm run worker:relay
~~~

The DPAPI file is tied to the Windows account that created it; run the worker as that same account. The worker polls over outbound HTTPS only. It uses at-least-once queue delivery, so System write routes must keep their own idempotency protections. Native Client private keys use the OS-backed Capacitor Secure Storage plugin; browser/PWA keys are tab-memory only, so closing that tab loses pending response decryption state. Client request/response plaintext and authorization values are never logged.

The selected relay worker keeps its existing sanitized event on stdout and also writes a local daily JSONL outcome file under `D:\GF_web_APP\.cache\relay-outcomes`. Persisted records contain the outcome timestamp/status, bounded error and System HTTP codes, and a SHA-256 request fingerprint instead of the raw request ID; prompts, response bodies, Owner/device IDs, and credentials are excluded. Records older than 30 days are pruned. A local log write failure emits a fixed error code and does not change a completed relay result. The Windows scheduled worker must be restarted after this source change before its running process loads the logger; a candidate build or fixture pass does not prove live log capture.

The implementation has local HPKE/dispatch tests only. No hosted migration, worker Auth user, DPAPI configuration, Vercel environment, deployment, or cross-network relay has been accepted or verified yet.

## Earlier P07 queue worker

The remaining `src/worker.mjs` implementation below documents an earlier P07 worker for the smoke envelope. The selected G07 runtime is Node-RED; this P07 code remains reference/test code. See ADR-0006.

## Security boundary

- The worker authenticates as a dedicated Supabase Auth user whose protected app_metadata contains ai_queue_worker: true.
- The worker receives only the three ai_queue_worker_* RPC permissions. The database checks the claim again inside each RPC.
- Keep the Supabase service-role/secret key on a trusted cloud API only. Never configure it in the host worker or client.
- GATEWAY_URL is fixed to http://127.0.0.1:3002; the worker rejects remote gateway URLs and never reads a URL from a queue message.
- Existing stdout events retain their request IDs for the current runtime event shape. Persisted Rev4 relay outcome files replace those IDs with SHA-256 fingerprints; neither surface includes prompts, model output, authorization headers, or credentials.

Create the worker Auth user through the trusted Supabase admin surface, set app_metadata.ai_queue_worker to boolean true, and provision its password through a secure environment or secret store. Do not put the claim in user_metadata, which users can change.

## Local run

Apply migrations with the local Supabase CLI, start the Home AI Gateway and Ollama, copy .env.example to an ignored .env, and fill the local Supabase URL/publishable key, worker login, and gateway token in that local file. Start the worker from the repository root:

~~~powershell
node --env-file-if-exists=infra/home-ai-worker/.env infra/home-ai-worker/src/worker.mjs
~~~

No npm dependencies are required. npm test --prefix infra/home-ai-worker runs the worker unit tests.

## Queue contract (P07 smoke envelope)

Cloud API code calls public.ai_queue_enqueue_job with its service-role credential after it verifies the user and derives the request ID. Each request message is version 1 and bounded to 32 KiB:

~~~json
{
  "version": 1,
  "request_id": "7ee1f2c6-b9fc-4bf6-9a62-77a9a68b1a01",
  "gateway_request": {
    "message": "synthetic smoke request"
  }
}
~~~

The worker always calls POST /v1/assistant/chat; queue content cannot select a URL, route, or model. Results are sent to assistant_ai_results and contain the same request ID. If the worker crashes after publishing a result but before acknowledging the request, the queue may redeliver it; duplicate-result protection is not implemented yet. Finite expiry and retention are also not implemented yet and must be specified before G07 passes. P08 will own the persisted run/result lifecycle before user chat is connected.

This worker's migration and local tests prove its own queue permissions and behavior; they are not the selected runtime. Node-RED is the active host-side consumer. G07 has since passed through that Node-RED flow for the hosted synthetic, tool-free queue route; see `docs/evidence/P07/hosted-roundtrip.md`. This reference worker was not used for that hosted evidence.
