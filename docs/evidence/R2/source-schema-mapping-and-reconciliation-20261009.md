# R2 source schema mapping and live reconciliation

- Checked: 2026-10-09 (Asia/Bangkok)
- Scope: read-only hosted schema/count inspection plus source-migration review
- Result: **SCHEMA MATCHED; no rows exported or migrated; cutover gate remains open**
- Project: `gf-web-app` (`urkhlsfhbxuwsdtshpfb`), `ACTIVE_HEALTHY`, PostgreSQL 17.11, `ap-southeast-1`
- Hosted migration history ends at `20261008082913_p07_run_lifecycle`.

> **Network-direction amendment (2026-10-10):** This 2026-10-09 review predates the user's D03/D04 amendment. Its outbound-only Home-worker wording is historical. R2's mobile CRUD/reachability acceptance must follow the private-overlay-to-NestJS-System target in [ADR-0009](../../adr/0009-private-overlay-ingress.md); no provider, route, or external proof is established by this evidence.

## Live checks

Read-only queries found zero rows in `profiles`, `tasks`, `events`, and `notes`. Live column names, PostgreSQL types, nullability, and defaults matched the repository migrations P02–P04. Constraint, index, RLS-policy, and trigger inventories also matched those source migrations for the inspected tables. RLS is enabled on all four tables; policy counts are 2 for `profiles` and 4 for each of `tasks`, `events`, and `notes`.

This is a metadata comparison only. No row export, schema dump, or database mutation was performed. Because the tables are empty, this snapshot cannot exercise production-content migration or representative-row reconciliation.

## Frozen mapping proposal for review

| Hosted field(s) | Local target | Mapping rule |
|---|---|---|
| `auth.users.id` | Local `owner_id`; retain Supabase Auth as identity authority | Copy only the UUID reference. Never migrate password hashes, sessions, access tokens, or refresh tokens. Derive the owner from the verified JWT on the control plane. |
| `profiles.id`, `display_name`, `avatar_url`, `timezone`, `locale`, timestamps | Local profile keyed by the same UUID | Preserve nullable text and timestamps. Keep `Asia/Bangkok` / `th-TH` defaults. Verify any referenced Storage object separately before migration; the live profile table is currently empty. |
| `tasks.id`, `user_id`, title, description, status, priority, `due_date`, `due_at`, `completed_at`, `version`, timestamps | Local Tasks with stable UUID and `owner_id = user_id` | Preserve date-only `due_date` as a date and `due_at`/`completed_at` as UTC instants. Keep them mutually exclusive. Preserve the status/completion invariant and version value; subsequent local updates increment version once. |
| `tasks.idempotency_key`, `idempotency_hash` | Same local task fields and unique index | Preserve both fields together, their validation, and uniqueness by owner for non-null keys. Do not discard retry metadata during cutover. |
| `events.id`, `user_id`, title, description, `start_at`, `end_at`, location, `version`, timestamps | Local Events with stable UUID and `owner_id = user_id` | Preserve timestamps as UTC instants, nullable `end_at`, and the `end_at > start_at` invariant. The source has no recurrence or all-day columns; do not invent them. |
| `notes.id`, `user_id`, title, content, `version`, timestamps | Local Notes with stable UUID and `owner_id = user_id` | Preserve content as text/Markdown, nullable title, exact version and timestamps. Keep safe text rendering and validate Thai search behavior before cutover. |

Import must preserve every source check, stable ID, owner UUID, version, timestamp, and nullable/date-time distinction. Owner validation moves from Supabase RLS to the verified-JWT single-owner API and local executor. Use Unicode code-point length behavior compatible with PostgreSQL `char_length` for text constraints. No recurrence, all-day, Auth credential, or hosted transcript data is in scope.

## Source constraints and indexes to preserve

- **Profiles:** Auth UUID foreign key with cascade; display name length 1–80 when present; timezone length 1–64; locale length 2–35.
- **Tasks:** title 1–200 after trim; description at most 5,000; status `todo|doing|done`; priority `low|medium|high`; only one of `due_date`/`due_at`; completion timestamp iff status is `done`; positive version; key length 1–255; lowercase SHA-256 hash format; key/hash paired nullability; partial unique `(user_id, idempotency_key)`; preserve owner/status/date/time/created-time indexes.
- **Events:** title 1–200 after trim; description at most 5,000; location at most 500; nullable end later than start; positive version; preserve `(user_id, start_at, id)` ordering index.
- **Notes:** nullable title at most 200 after trim; non-empty content at most 20,000 after trim; positive version; preserve `(user_id, updated_at DESC, id DESC)` index.
- Preserve the source row-version and created/updated timestamp trigger semantics in the local write path; a schema-only import is not enough to establish these behaviors.

The mapping table in `../../adr/0008-pc-first-data-and-memory.md` was corrected to include task idempotency metadata after this live schema review.

## Still required before R2 can pass

1. Export the live data under a write freeze using a D:-resident dump tool and protected database credential; encrypt it and record the ciphertext hash. Re-query counts immediately before export.
2. Import the real export idempotently into the production-shaped encrypted local schema. Reconcile counts, IDs, owner IDs, constraints, timestamps/date behavior, task idempotency, event overlap, Thai search, and representative content.
3. Back up and restore that real schema/data with a separately protected recovery copy; verify D: encryption/ACLs and rehearse rollback and reverse replay after local writes.
4. Complete authenticated mobile profile/Tasks/Events/Notes CRUD and status/result relay from outside the LAN through the selected private overlay to the NestJS System on the Home PC, with the independent app/session/device checks and negative-reachability evidence required by ADR-0009.

For the export attempt, PostgreSQL 17.11 `pg_dump`/`pg_restore` binaries are now installed under the ignored D:-resident `.cache/r2-export-tools/pgsql/bin`; their executables report version 17.11. A TLS-enabled session-pooler export script writes an encrypted custom-format data-only archive for the four mapped business tables and checks before/after row counts. It is waiting for the database password in a hidden terminal prompt and a new encryption passphrase; neither belongs in chat. No dump exists until that interactive step completes. The local Supabase Docker daemon is still unavailable, and no public NestJS HTTPS host is provisioned. The Supabase MCP supports read-only SQL but not export. Supabase's backup guidance recommends `supabase db dump` for Free projects; its restore guide documents the Docker-based CLI path. See [Supabase backup docs](https://supabase.com/docs/guides/platform/backups) and the [CLI restore guide](https://supabase.com/docs/guides/self-hosting/restore-from-platform). A synthetic SQLCipher database/backup rehearsal is recorded in `sqlcipher-rehearsal-20261009.md`; it is not a substitute for the real export/import items above.
