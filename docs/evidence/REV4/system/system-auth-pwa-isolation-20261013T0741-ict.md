# Auth and PWA isolation checkpoint — 2026-10-13 07:41 ICT

- Production login/runtime configuration, Supabase Auth health, and native-origin Auth CORS preflight returned HTTP 200. Runtime config keeps PC-local data, remote relay enabled, and public signup disabled. This proves availability, not Owner credentials or a fresh login.
- An aggregate Auth log query found successful token grants but cannot identify a client or account. No token rows appeared in the checked 07:00–07:28 ICT interval.
- The Codex in-app browser reused an authenticated session instead of providing an isolated context. Testing stopped before any form action, pairing, or data mutation. PWA offline reload remains open.
- Fresh local System diagnostics are ok with eight fresh encrypted backups. Free RAM is 7.52 GiB and free VRAM is 12,927 MiB; D05/M01 inference was not started below the 8 GiB RAM threshold.
- ADB currently sees only emulator-5554; no physical phone is attached.

Machine-readable details and SHA-256 sidecar: [JSON](system-auth-pwa-isolation-20261013T0741-ict.json) and [hash](system-auth-pwa-isolation-20261013T0741-ict.json.sha256).
