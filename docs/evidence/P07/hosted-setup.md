# P07 hosted Supabase target and credentials

- Date: 2026-10-08 (Asia/Bangkok)
- Project: `gf-web-app`
- Project ref: `urkhlsfhbxuwsdtshpfb`
- Organization: `kimzaza101's Org` (`kiezdwnkubqxoqfnlmiu`)
- Region / plan: `ap-southeast-1` / Free ($0/month), no paid add-ons, as explicitly authorized by the user
- Hosted project creation returned `ACTIVE_HEALTHY`.
- The `infra/supabase` CLI workdir is linked to this project.

## Hosted schema

- Applied the six repository migrations through `supabase db push --linked --yes --workdir infra`, including the P07 queue and run lifecycle migrations.
- A linked SQL query verified six migration records, `pgmq 1.5.1`, `pg_cron 1.6.4`, and one `assistant-ai-run-cleanup` cron job.
- The push command printed a post-apply pg-delta catalog-cache warning because its temporary CA file was missing. The direct linked database query verified that the migrations and cron job were present afterward.
- Linked advisors returned no error-level findings. Warnings remain for the three claim-checked worker `SECURITY DEFINER` RPCs and disabled leaked-password protection; see [hosted roundtrip evidence](hosted-roundtrip.md).

## Worker identity and local credential handling

- Created Auth identity `ai-worker@gf-web-app.example.com` with protected `app_metadata.ai_queue_worker=true`.
- `infra/node-red/start-local.ps1` imports the worker environment from the ignored local file. The active file contains the hosted URL and publishable key, worker credentials, and the loopback Gateway token. It contains no Supabase secret/service-role key.
- The trusted local NestJS API reads the Supabase secret key and the independent HMAC run-token secret from `apps/api/.local-user/api.env`. The file is ignored by Git and its ACL is restricted to the current Windows account and SYSTEM.
- `infra/home-ai-gateway/.local-user/gateway.env` contains only the loopback Gateway token and local model/runtime settings. Credential values are not recorded in this evidence.
- The project environment, worker environment, and API environment are ignored by Git. The worker never receives the Supabase secret key or the user's access/refresh token.

## Result path and gate

- G07 uses one result path: the worker posts the signed run capability and bounded result to NestJS `POST /internal/ai-runs/finalize`. NestJS commits the run receipt in the hosted database before the worker acknowledges the request queue message.
- No worker publishes to `assistant_ai_results`; its old queue and read/publish RPCs are inactive. The migration removed the old result RPCs and generic enqueue RPC.
- Hosted queue-to-Gateway roundtrip, idempotency, expiry, retry exhaustion, redelivery-after-finalize, user-visible failure, and accelerated retention tests passed. Detailed run IDs and evidence are in [hosted roundtrip evidence](hosted-roundtrip.md).
- G07 is **PASSED for the synthetic, tool-free hosted queue slice**. The NestJS API used for the test is bound to `127.0.0.1:3003`; this does not prove a public/cloud API deployment or Android reachability. P08 remains on hold.
