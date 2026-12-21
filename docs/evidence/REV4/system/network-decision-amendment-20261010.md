# Rev4 network decision amendment — 2026-10-10

## User decision

The user explicitly amended D03/D04 to permit private-overlay ingress. The accepted target direction is client → private overlay → NestJS System API on the Home PC. See [ADR-0009](../../../adr/0009-private-overlay-ingress.md).

## Scope and evidence boundary

- This records an architecture direction only; it does not show a configured or reachable overlay, selected provider, deployed API, or completed remote-mobile test.
- Tailscale is selected from the user's System target. Tailnet sign-in, DNS/hostname, Serve/TLS certificate, firewall/ACL rules, device enrollment/revocation, and the application session/auth policy remain open.
- Overlay membership is network reachability, not user identity or authorization. NestJS System checks remain mandatory.
- Do not expose Ollama, AI Core/FastAPI, Home AI Gateway, SQLite, or internal executor/port routes through the overlay. No public listener, Funnel, or public port forward is in scope.
- G07 remains historical evidence for its hosted synthetic tool-free queue path. Do not retire Node-RED/queue until a separate migration, rollback, and retention decision is accepted.
- At the time of this network-decision snapshot, P08 was still on hold. The user separately released P08–P12 implementation later on 2026-10-10; current P08 status is **IN PROGRESS**, while G08 remains **NOT PASSED**. R2 remains mandatory before production data use/cutover, not a prohibition on local/synthetic implementation.

## Verification performed

## Initial Tailscale provider and local host check — 2026-10-11

The user's System target lists Tailscale as the Network/Access component; ADR-0009 now records Tailscale as selected, with operational setup still pending. The installed Tailscale **1.96.3** Windows service is running but logged out. A local `tailscale up --accept-dns=false --accept-routes=false --advertise-exit-node=false` attempt returned without connecting; `tailscale status` remains `NoState` (not online), and `tailscale serve status` reports no configuration. The command was constrained to avoid accepting tailnet DNS/routes or advertising an exit node. No API listener or Serve route was exposed.

The intended ingress is Tailscale Serve HTTPS to the loopback-only NestJS API. Serve is tailnet-only; Funnel is public and remains out of scope. See the [Tailscale Serve documentation](https://tailscale.com/docs/features/tailscale-serve) and [CLI up reference](https://tailscale.com/docs/reference/tailscale-cli/up). Tailnet connectivity is now verified locally as of 00:59 ICT; HTTPS/Serve consent, ACL policy, and remote-client reachability remain pending.

## Authenticated-state recheck — 2026-10-11 00:54 ICT

The user reports the sign-in app shows an error or still requests sign-in. The local CLI reports `NoState` (`Online=false`); constrained `tailscale up` exited 0 while reporting logged out and a canceled control-key fetch. The Windows service is running and `tailscale serve status` reports no Serve configuration. A read-only TCP probe to `controlplane.tailscale.com:443` succeeded at 00:58 ICT, but that does not validate TLS, account authentication or tailnet membership. Do not treat the overlay as connected or the System API as remotely reachable; resolve sign-in/control-plane authentication before configuring or accepting ingress.

## Tailnet connection recheck — 2026-10-11 00:59 ICT

The user then shared a Tailscale app screenshot showing Connected. A fresh local CLI query reports `BackendState=Running` and `Online=true`; the filtered System service diagnostic independently reports the private overlay online. `tailscale serve status` still reports no Serve configuration, and API/Gateway/TTS remain unreachable. This establishes current tailnet connectivity only; it does not establish HTTPS Serve, application authentication, ACL safety, or remote System access.
