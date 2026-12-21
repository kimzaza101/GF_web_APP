# ADR-0009: Private overlay ingress to the Home System API

> **Superseded for the Rev4 application request path on 2026-10-11:** The user selected Vercel Client + Supabase Auth/relay + outbound PC polling with local SQLite as the canonical data plane. See [ADR-0010](0010-vercel-supabase-pc-relay.md). Keep this ADR as historical evidence of the earlier Tailscale ingress choice; do not configure Tailscale Serve for app traffic under the current direction.

- Status: **Accepted direction by explicit user instruction on 2026-10-10; implementation and acceptance evidence pending**
- Amends: D03/D04 and only the network-direction portion of ADR-0006
- Scope: Rev4 target network path for the client and NestJS System on the Home PC

## Context

The previously accepted D03/D04 direction kept the Home PC outbound-only and used HTTPS NestJS/Supabase plus a Home-pull queue. The user explicitly amended that direction on 2026-10-10 to permit private-overlay ingress. Rev4 proposes running the NestJS System on the Home PC and letting an authenticated client reach its application API through a private overlay.

The user's System target explicitly lists Tailscale under Network/Access, so Tailscale is the selected private-overlay provider for Rev4. This is not proof that the PC is logged into a tailnet, that an HTTPS Serve endpoint, hostname, certificate, access rule, client session, or PC service is configured, or that a remote client can connect.

## Decision

1. The Rev4 target request path is `client -> private overlay -> NestJS System API on the Home PC`. The ingress terminates at the System API, which remains responsible for application authentication, session and device checks, owner derivation, authorization, rate limits, and request validation.
2. Overlay membership grants network reachability only. It does not authenticate the application user, establish ownership, or authorize an operation. Do not trust an overlay identity as a substitute for System authorization.
3. Expose only the routes needed by the reviewed client through the private overlay. Do not create a public listener, public tunnel/Funnel, public DNS route, or general-purpose port forward. Keep Ollama, AI Core/FastAPI, the Home AI Gateway, SQLite, and internal executor/port endpoints loopback-only; the client must not reach them directly.
4. The old G07 Supabase queue result remains valid historical evidence for its synthetic tool-free hosted-poll slice. It does not prove the Rev4 ingress path. Keep the current worker and queue available until a separately reviewed migration, rollback, and retention decision authorizes retirement; do not silently cut them over as part of this ADR.
5. Tailscale is the selected provider. Tailnet membership is currently online on this host. Serve/TLS certificate behavior, device enrollment/revocation, local session/auth policy, OS firewall policy, deployment topology, and LAN/offline fallback remain open C0/S1 configuration/evidence items. No Serve route is active and no remote API reachability has been verified.
6. This network amendment alone did not accept ADR-0007/0008 or D12/D13/D19/D20, pass C0/R2/G08, or release P08. The user separately released local P08–P12 implementation on 2026-10-10. R2 remains mandatory before production-data use/cutover; G08 remains **NOT PASSED**.

## Acceptance evidence required before remote use

- Freeze provider, routing, certificate/TLS, ACL, firewall, host-binding, and enrollment/revocation rules.
- Prove from an external mobile network that only the intended NestJS client API routes are reachable, while all model, database, Core, and internal executor ports remain unreachable.
- Verify user/session authentication, single-owner checks, device authorization/revocation, rate limits, and safe behavior for expired or revoked sessions independently of overlay membership.
- Verify PC-offline, overlay-offline, certificate failure, restart/re-entry, and recovery behavior without losing or duplicating writes.
- Record commands, endpoint/port scope, device/network context, artifacts, and negative reachability checks. A diagram, installed client, LAN test, or overlay connection alone is insufficient.

## Consequences

- Rev4 no longer requires a hosted queue as the client-to-PC request path once the new route is implemented and accepted. Supabase Auth/queue/control decisions and G07 history remain governed by their own ADRs and gates until explicitly reconciled.
- Remote access depends on the Home PC and its private overlay being available. The client must present a clear offline/degraded state and cannot bypass System authorization.
- D03/D04 now permit private ingress as a target; they do not claim a public HTTPS service or an operational remote-mobile route.
