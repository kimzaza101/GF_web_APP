# API contract (P01–P03)

This document distinguishes implemented source from runtime evidence. P02 profile and P03 task endpoints are backed by the local Supabase Auth/DB stack and covered by live integration checks.

## Implemented

| Method | Path | Authentication | Response |
|---|---|---|---|
| GET | `/health` | Public process-health check | `{ status: "ok", service: "api", timestamp: ISO-8601 }` |
| GET | `/auth/profile` | Verified Supabase user JWT; request-scoped client with RLS | Own profile only |
| PATCH | `/auth/profile` | Verified Supabase user JWT; request-scoped client with RLS | Validated profile preferences |
| GET | `/tasks` | Verified Supabase user JWT; request-scoped client with RLS | `{ items, next_cursor }`; bounded cursor list with optional `status`, `priority`, `limit` (1–100), and `cursor` |
| POST | `/tasks` | Verified Supabase user JWT; request-scoped client with RLS | Create new task for caller (`user_id` server-derived); accepts `Idempotency-Key` |
| GET | `/tasks/:id` | Verified Supabase user JWT; request-scoped client with RLS | Task details by id or 404 |
| PATCH | `/tasks/:id` | Verified Supabase user JWT; request-scoped client with RLS | Update task fields (validates mutual exclusion); optional `expected_version` returns 409 on stale edit |
| DELETE | `/tasks/:id` | Verified Supabase user JWT; request-scoped client with RLS | Delete task or 404 |
| POST | `/tasks/:id/complete` | Verified Supabase user JWT; request-scoped client with RLS | Mark task done, sets `completed_at` |

The profile and tasks controllers verify the caller's Bearer token with that project's Supabase Auth endpoint and create a per-request client carrying the same JWT. Database grants and RLS constrain read/update/delete operations; request bodies cannot select an owner id.

The health check reports only NestJS process readiness. It does not call Supabase, n8n, Ollama, or the Home AI Gateway.

## Planned protected routes

| Method | Path | Phase |
|---|---|---|
| GET | `/ai/health` | P07 |
| POST | `/ai/chat` | P08 |
| GET/POST/PATCH/DELETE | `/events` and `/events/:id` | P04 |
| GET/POST/PATCH/DELETE | `/notes` and `/notes/:id` | P04 |

## Baseline rules

- Protected requests use a verified Supabase JWT; `user_id` is derived on the server and never trusted from request bodies or model output.
- DTOs use runtime schemas, reject unknown fields and exclude ownership/audit fields from client writes.
- List routes use bounded cursor pagination. Updates use optimistic concurrency through `expected_version`. Task creates accept an HTTP `Idempotency-Key`; replays with the same payload return the original row and conflicting payloads return 409.
- Error shape: `{ error: { code, message, request_id, details? } }`; responses do not include stack traces, tokens or another user's data.
- RLS and database grants are separate controls. New public-schema objects need explicit grants where they should be Data API reachable.

Shared schemas and types are in `packages/contracts/src/index.ts`; future route handlers must preserve those contracts or update this document and traceability together.
