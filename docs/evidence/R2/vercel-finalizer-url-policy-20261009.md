# Remote finalizer URL policy evidence

- Checked: 2026-10-09 (Asia/Bangkok)
- Scope: local Node-RED flow configuration and NestJS API typecheck
- Result: **7/7 URL-policy checks passed; no deployment or external request was made**

## Checks

`node --test scripts/test-p07-finalizer-url.mjs` passed 7 tests:

- The deployed-flow JSON Function body matches its source template.
- HTTPS is accepted for the exact `/internal/ai-runs/finalize` path.
- HTTP is accepted only for loopback (`127.0.0.1` in this rehearsal).
- Non-loopback HTTP, a different path, URL query, and URL credentials are rejected before queue processing.

`npm run build:contracts && npm run build:behavior && npm run typecheck:api` completed successfully after changing the NestJS finalizer's platform guard. On Vercel, the endpoint remains protected by the existing short-lived HMAC run capability and existing read-only tool restriction. Local API behavior remains loopback-only when `VERCEL` is not `1`.

The repository test command passed **88/88** (`npm test`), including these seven URL-policy checks, and `npm run lint` passed after removing two unused imports from the HPKE rehearsal script.

## Evidence boundary

These are source-level and isolated runtime checks. They do not prove Vercel project configuration, a public deployment, secrets/environment setup, Supabase-backed finalization over HTTPS, mobile access outside the LAN, or Android/PC key interoperability. No deployment was made. ADR-0007/0008, D12/D20, and P08 remain subject to their other evidence gates.
