# Production PWA asset integrity — 2026-10-13 08:37 ICT

- Public Production `/login`, `manifest.webmanifest`, `ngsw.json`, `ngsw-worker.js`, and runtime config all returned HTTP 200 with their expected content types. The PWA asset routes serve actual manifest/JSON/JavaScript, not an SPA HTML fallback.
- Re-fetched all **52** same-origin URLs in Angular's `ngsw.json` hash table and matched every response against its listed SHA-1 hash (**52/52**, no failures). The manifest declares 30 prefetched app assets and 22 lazy assets.
- Production runtime config points to the Vercel relay and Supabase Auth; public signup, Memory, and Audio flags are false in this snapshot. Supabase Auth health returned **200** using the configured publishable key; the response body was not read. This proves service availability, not that a user's credentials work. No sign-in, pairing, session, or business-data operation was made.
- Fresh local diagnostics report API/Gateway responding, private overlay online, storage/backups healthy (**8** fresh backups), **6,590,582,784 bytes** RAM available, **12,926 MiB** VRAM free, and **9,639,260,160 bytes** free on D:.
- A fresh model run was skipped because free RAM is below the approved **8 GiB** D05/M01 threshold. Actual isolated-browser Service Worker installation and offline reload remain open; this HTTP/hash check does not prove browser caching or offline navigation.

Machine-readable evidence and SHA-256 sidecar: [JSON](system-production-pwa-integrity-20261013T0837-ict.json) and [hash](system-production-pwa-integrity-20261013T0837-ict.json.sha256).
