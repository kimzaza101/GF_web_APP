# API contract (P01–P02)

This document distinguishes implemented source from runtime evidence. `GET /health` passed the P01 smoke. P02 profile endpoints are implemented and covered by unit/contract checks, but await a working Supabase Auth/DB runtime for integration evidence.

## Implemented

| Method | Path | Authentication | Response |
|---|---|---|---|
| GET | `/health` | Public process-health check | `{ status: "ok", service: "api", timestamp: ISO-8601 }` |
| GET | `/auth/profile` | Verified Supabase user JWT; request-scoped client with RLS | Own profile only |
| PATCH | `/auth/profile` | Verified Supabase user JWT; request-scoped client with RLS | Validated profile preferences |

The profile controller verifies the caller's Bearer token with that project's Supabase Auth endpoint and creates a per-request client carrying the same JWT. Database grants and RLS constrain the profile read/update; request bodies cannot select an owner id. These endpoints still need local Supabase integration tests.

The health check reports only NestJS process readiness. It does not call Supabase, n8n, Ollama, or the Home AI Gateway.

## Planned protected routes

| Method | Path | Phase |
|---|---|---|
| GET | `/ai/health` | P07 |
| POST | `/ai/chat` | P08 |
| GET/POST/PATCH/DELETE | `/tasks` and `/tasks/:id` | P03 |
| POST | `/tasks/:id/complete` | P03 |
| GET/POST/PATCH/DELETE | `/events` and `/events/:id` | P04 |
| GET/POST/PATCH/DELETE | `/notes` and `/notes/:id` | P04 |

## Baseline rules

- Protected requests use a verified Supabase JWT; `user_id` is derived on the server and never trusted from request bodies or model output.
- DTOs use runtime schemas, reject unknown fields and exclude ownership/audit fields from client writes.
- List routes use bounded cursor pagination. Updates use optimistic concurrency. Writes accept idempotency keys.
- Error shape: `{ error: { code, message, request_id, details? } }`; responses do not include stack traces, tokens or another user's data.
- RLS and database grants are separate controls. New public-schema objects need explicit grants where they should be Data API reachable.

Shared schemas and types are in `packages/contracts/src/index.ts`; future route handlers must preserve those contracts or update this document and traceability together.
