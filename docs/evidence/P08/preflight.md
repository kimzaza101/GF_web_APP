# P08 pre-start readiness review

- Checked: 2026-10-09 (Asia/Bangkok)
- Review status: design packet completed; initial D05 GPU measurement matrix completed, but no candidate passed and a reproducible rerun is underway because the raw checkpoint disappeared. Saved prior test evidence reports 81/81 root tests and 15/15 live Gateway checks; those checks do not pass G08.
- P08 implementation: **NOT STARTED**
- G08: **NOT PASSED**
- ADR-0007: **PROPOSED; not accepted**
- This review is design and environment inspection only. It adds no P08 runtime or acceptance evidence.

## Work split

1. Primary agent: reconcile ADR-0007 with the verified G07 HMAC/finalize path; specify conversation, run, retention, tenant, Gateway, and `get_today_agenda` boundaries.
2. D05 agent: completed an initial four-model Thai intent/tool-call measurement on isolated Ollama 0.40.1/Vulkan and is rerunning it to preserve the raw output; no candidate passed the active structural fixtures and no model is selected. See `docs/evidence/D05/report.md`. The P08 tool allow-list remained exactly `["get_today_agenda"]`.

## Design packet completed by primary agent

- Reconciled the ADR proposal with the G07 implementation: API-only HMAC-SHA-256, no user JWT in the queue, the 600-second fixed deadline, 60-second failure-finalization grace, and a single NestJS result path. P07 retains its existing finalize-only token audience; the proposed P08 audience is `assistant-ai-run`.
- Defined a private single-owner, local-Web first slice; one API replica and one queue consumer; an explicit configured owner; no multi-user, Android, remote, or public deployment until tenant isolation and reachable HTTPS are proven.
- Defined persisted conversation/message ownership, user-scoped idempotency, one active run per conversation, bounded history, cancellation on conversation deletion, and HTTP status polling for P08.
- Defined a server-only tool path: the queue carries identifiers and a capability but no prompt/history; the worker retrieves context and the exact schema from NestJS; NestJS validates and executes the one read tool; the finalizer re-loads the server-side receipt before saving one assistant message.
- Fixed the read-only agenda proposal to `todo`/`doing` tasks and overlapping events for the enqueue-time local date, no descriptions/notes/locations, stable ordering, 100-row per-collection limits, and a 16 KiB response bound.
- Proposed content retention: messages until owner/account deletion, run result bodies for 24 hours, terminal run receipts for seven days, and content-free audit metadata for 30 days.
- Defined the Gateway integration to use explicit planner/persona stages and a validated response profile. P08 must not use the broad `/v1/assistant/chat` route.
- Set an 8,192-token model context with at most 1,024 output tokens; each complete planner/persona prompt must stay within a 7,168-token input budget. Count the selected model's actual tokenizer input, trim oldest prior history first, then deterministically reduce the agenda receipt if needed; never rely on silent runtime truncation.

The proposals are in `../../adr/0007-ai-run-execution-contract.md`, `../../contracts/p08-read-only-tool-contract.md`, and `../../contracts/home-ai-gateway-api.md`. D12/D13 remain proposed for user acceptance. The initial D05 GPU measurements are documented in `docs/evidence/D05/report.md`; the no-candidate result, missing raw checkpoint, absent host-process RAM attribution, and follow-up rerun mean model profile and `keep_alive` remain unselected.

## Current hosted environment checks

- Supabase project `gf-web-app` is currently `ACTIVE_HEALTHY`, PostgreSQL 17.11, in `ap-southeast-1`.
- Hosted migrations currently end at P07 (`20261008082913_p07_run_lifecycle`). No P08 conversation/message/tool-ledger tables exist. Public core tables have RLS enabled; the current public business tables and run table report zero rows, while the dead-letter table contains one synthetic record.
- G07 hosted evidence remains limited to a synthetic, tool-free request/result path. It does not establish G08 or P08 readiness.
- Security advisors report three worker queue `SECURITY DEFINER` RPCs executable by the `authenticated` role. Each function checks the protected `app_metadata.ai_queue_worker` claim; the recorded G07 ordinary-user/worker authorization check rejected the ordinary user. Keep this explicit in P08 isolation evidence and revisit before multi-tenant use.
- `assistant_ai_dead_letters` has RLS enabled and no user policy; it is granted only to `service_role`, so it is not user-readable. Its `user_id` foreign key lacks a covering index; add one in a future migration if the table remains in use.
- Leaked-password protection is disabled. The organization is on Supabase Free, and current Supabase documentation says leaked-password protection is available on Pro and above. No plan or Auth setting was changed.
- The Free plan does not provide downloadable database backups. Before applying P08 DDL or storing user chat, make a D:-resident off-site export and validate a restore path. Free projects may also be paused after low activity; do not treat the hosted project as an always-on public endpoint.
- Existing unused task indexes are reported while the hosted tables are empty. Do not drop them before representative workload evidence exists.

## Entry gate that remains

P08 stays on hold until all of these are true:

1. D05 produces a retained, reproducible run artifact; at least one candidate passes the active structural fixtures (including a native `get_today_agenda({})` call and non-empty safe no-call responses); semantic criteria are reviewed; host-process RAM is measured; and the selected model/runtime fits the context and VRAM limits. The first GPU matrix is complete but **does not satisfy this gate**: no candidate passed, and its raw checkpoint disappeared. The isolated rerun is in progress; see `docs/evidence/D05/report.md`.
2. The user accepts or amends ADR-0007 and the P08 tool/Gateway contracts, including the single-owner, retention, deletion, and local-Web limits.
3. The user explicitly releases the P08 hold.
4. The configured owner identity and D:-resident pre-migration backup/restore procedure are ready.

Until then, do not create P08 migrations, APIs, queue behavior, or UI. Preserve the existing uncommitted workspace changes; no files were staged or committed during this review.
