# System and AI Core follow-up — 2026-10-13 07:16 ICT

## Verified now

- Fresh `npm run test:rev4:system`: **104/104 passed**. This covers C0/P08 HTTP integration, SQLite/System routes, pairing and owner isolation, encryption/backup/ACL, retention, Memory/vector Memory, resilience, and plugin tests using synthetic fixtures.
- Fresh RuntimeResourceGuard + P08 harness regressions: **14/14 passed**; PowerShell parser accepts `scripts/rev4-p08-live-isolated.ps1`.
- Local API and Node Gateway respond; private overlay is online. Audio remains disabled, so TTS being unreachable is expected. Shared Ollama has no resident models and isolated ports 11435/3102 are closed.
- Production `/login`, runtime config, and Supabase Auth health return HTTP 200. The visible emulator APK uses the expected Supabase/Vercel relay config, PC-local data, and owner-only signup policy; emulator network reaches the Auth host.

## AI Core qualification status

The latest full P08 at 8K before the harness issue completed at 06:45 ICT with synthetic System/SQLite and vector Memory fixtures, receipt-based replanning, one-model concurrency, Router **80/80**, and composite Gateway **4/4**. A subsequent fresh P08 attempt at 07:03 ICT failed at `MODEL_UNAVAILABLE`; the hash-verified artifact shows `qwen3.5:4b` still resident after the separate Router evaluation. It did not report an OOM. The runner now checks ownership of isolated port 11435, unloads only its known model tags, waits for an empty model inventory, and rechecks host/GPU reserves before starting the System/Gateway run. The parser and targeted regressions pass, but the corrected live route still needs a full rerun.

At this check, free host RAM is **8.15 GiB**, below the corrected runner's **11 GiB** start floor; free VRAM is **12,951 MiB**. No model inference was started. This leaves D05/M01 and production model selection unaccepted despite prior bounded results.

## Login boundary

The emulator is open on `/login`, the form is visible, and the installed APK has the expected Production runtime config. Production endpoints and network are reachable, but no credentials were entered and no Auth request was submitted. Thus the current evidence cannot distinguish an Owner credential/confirmation error from a post-login device-pairing error. No physical phone is visible to ADB.

No Production deployment or Owner business-data change occurred. See the [machine-readable checkpoint](system-ai-core-followup-20261013T0716-ict.json) and its SHA-256 sidecar.
