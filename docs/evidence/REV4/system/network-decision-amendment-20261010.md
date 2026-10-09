# Rev4 network decision amendment — 2026-10-10

## User decision

The user explicitly amended D03/D04 to permit private-overlay ingress. The accepted target direction is client → private overlay → NestJS System API on the Home PC. See [ADR-0009](../../../adr/0009-private-overlay-ingress.md).

## Scope and evidence boundary

- This records an architecture direction only; it does not show a configured or reachable overlay, selected provider, deployed API, or completed remote-mobile test.
- Tailscale, WireGuard, DNS/hostname, certificate handling, firewall/ACL rules, device enrollment/revocation, and the application session/auth policy remain open.
- Overlay membership is network reachability, not user identity or authorization. NestJS System checks remain mandatory.
- Do not expose Ollama, AI Core/FastAPI, Home AI Gateway, SQLite, or internal executor/port routes through the overlay. No public listener, Funnel, or public port forward is in scope.
- G07 remains historical evidence for its hosted synthetic tool-free queue path. Do not retire Node-RED/queue until a separate migration, rollback, and retention decision is accepted.
- R2 remains a mandatory pre-P08 gate. P08 remains **ON HOLD / NOT STARTED**; G08 remains **NOT PASSED**.

## Verification performed

Documentation decision recorded only. No provider was selected or installed; no network, certificate, firewall, client, server, or remote endpoint was configured or tested.
