# API contract (P01–P04)

This document distinguishes implemented source from runtime evidence. P02 profile, P03 task, and P04 event/note endpoints use verified Supabase JWTs and request-scoped clients. P04 live checks cover the local Auth/DB stack and NestJS HTTP path.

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
| GET | `/events?start_at&end_at` | Verified Supabase user JWT; request-scoped client with RLS | Bounded cursor page of events overlapping the half-open range `[start_at, end_at)`; an event without `end_at` is an instant at `start_at` |
| POST | `/events` | Verified Supabase user JWT; request-scoped client with RLS | Create an event for the caller; owner id is server-derived |
| GET | `/events/:id` | Verified Supabase user JWT; request-scoped client with RLS | Own event by id or 404 |
| PATCH | `/events/:id` | Verified Supabase user JWT; request-scoped client with RLS | Update event fields; optional `expected_version` returns 409 on stale edit |
| DELETE | `/events/:id` | Verified Supabase user JWT; request-scoped client with RLS | Delete own event or 404 |
| GET | `/notes?query&limit&cursor` | Verified Supabase user JWT; request-scoped client with RLS | Bounded cursor page, optional case-insensitive substring search across title and content (including Thai) |
| POST | `/notes` | Verified Supabase user JWT; request-scoped client with RLS | Create a note for the caller; owner id is server-derived |
| GET | `/notes/:id` | Verified Supabase user JWT; request-scoped client with RLS | Own note by id or 404 |
| PATCH | `/notes/:id` | Verified Supabase user JWT; request-scoped client with RLS | Update title/content; optional `expected_version` returns 409 on stale edit |
| DELETE | `/notes/:id` | Verified Supabase user JWT; request-scoped client with RLS | Delete own note or 404 |

The profile, tasks, events, and notes controllers verify the caller's Bearer token with that project's Supabase Auth endpoint and create a per-request client carrying the same JWT. Database grants and RLS constrain read/update/delete operations; request bodies cannot select an owner id. Event overlap and note search use security-invoker database functions, so the caller's RLS policies still apply.

The health check reports only NestJS process readiness. It does not call Supabase, Node-RED, n8n, Ollama, or the Home AI Gateway.

## Planned protected routes

| Method | Path | Phase |
|---|---|---|
| GET | `/ai/health` | P07 |
| POST | `/ai/chat` | P08 |

## Baseline rules

- Protected requests use a verified Supabase JWT; `user_id` is derived on the server and never trusted from request bodies or model output.
- DTOs use runtime schemas, reject unknown fields and exclude ownership/audit fields from client writes.
- List routes use bounded cursor pagination. Updates use optimistic concurrency through `expected_version`. Task creates accept an HTTP `Idempotency-Key`; replays with the same payload return the original row and conflicting payloads return 409.
- Event range parameters require offset-aware ISO timestamps and `end_at > start_at`; storage and comparison use instants, while the client renders/enters times in the user's profile timezone. Notes are stored as text/Markdown and rendered as escaped text, not trusted HTML.
- Error shape: `{ error: { code, message, request_id, details? } }`; responses do not include stack traces, tokens or another user's data.
- RLS and database grants are separate controls. New public-schema objects need explicit grants where they should be Data API reachable.

Shared schemas and types are in `packages/contracts/src/index.ts`; future route handlers must preserve those contracts or update this document and traceability together.
