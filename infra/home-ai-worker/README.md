# Home AI Queue Worker

This earlier P07 worker implementation documents the host-pull route that replaces the inbound cloud-to-home tunnel described by older plan text. It polls Supabase Queues over outbound HTTPS, calls only the loopback Home AI Gateway, publishes a result message, then acknowledges the request. Node-RED is now the selected runtime; this package remains reference/test code. See ADR-0006.

## Security boundary

- The worker authenticates as a dedicated Supabase Auth user whose protected app_metadata contains ai_queue_worker: true.
- The worker receives only the three ai_queue_worker_* RPC permissions. The database checks the claim again inside each RPC.
- Keep the Supabase service-role/secret key on a trusted cloud API only. Never configure it in the host worker or client.
- GATEWAY_URL is fixed to http://127.0.0.1:3002; the worker rejects remote gateway URLs and never reads a URL from a queue message.
- Logs contain event names, request IDs, and queue message IDs only. They do not include prompts, model output, authorization headers, or credentials.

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

The migration and local tests prove local queue permissions and worker behavior only. Node-RED is now the selected host-side runtime; this Node worker is retained as reference/test code. G07 was closed at the user's direction as **CLOSED BY USER — NOT PASSED**. Hosted enqueue → host poll → loopback inference → cloud result/status, expiry/retention, and duplicate-safety evidence remain absent.
