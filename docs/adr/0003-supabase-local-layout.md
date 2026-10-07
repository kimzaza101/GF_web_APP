# ADR-0003: Supabase local project layout

- Status: Accepted for P01
- Date: 2026-10-07

## Decision

Use `infra/` as the Supabase CLI work directory. The CLI-owned config and migration folder live at `infra/supabase/`, so commands use `supabase --workdir infra ...`. Do not nest another `supabase/` folder below `infra/supabase/`.

Prepare local config only. Do not link to an existing hosted project. Local startup is deferred while Docker Desktop's daemon is unavailable; no Docker settings/data will be moved or changed as part of this gate.

Future public-schema migrations must explicitly define grants and RLS policies. Current Supabase defaults no longer expose new public tables automatically; RLS and grants are separate controls.

## Evidence

- `supabase --version`: `2.109.0`.
- `supabase projects list`: no project linked to this workspace; visible hosted projects were inactive.
- `docker version`: CLI present, server connection failed at the Docker Desktop named pipe.
- Official docs: https://supabase.com/docs/guides/local-development and https://supabase.com/docs/guides/api/securing-your-api
- Changelog: https://supabase.com/changelog?types=breaking-change
