# Android emulator auth validation and System/Core checkpoint — 2026-10-13 06:45 ICT

Updated 06:51 ICT after auditing the P08 harness and rerunning read-only System diagnostics.

## Work completed

- Reproduced a stuck Login state on the existing Android 15 AVD by submitting empty fields: the button stayed at “กำลังเข้าสู่ระบบ…” and the old handler entered Auth before checking required input.
- Updated `apps/client/src/app/pages/login.page.ts` to validate email/password and the six-digit pairing code before entering busy state or calling Auth/relay.
- The rebuilt debug APK installed in place on `emulator-5554`; its SHA-256 signer certificate matched the installed package, so no app-data wipe was needed. The emulator showed the Thai Login form. Submitting empty Login fields now shows “กรุณากรอกอีเมลและรหัสผ่าน” and returns the button to its ready state. Empty pairing shows “กรุณากรอกรหัสจับคู่ 6 หลัก” without entering the pairing request.
- No credentials, Owner session, pairing code, or business records were entered/read/changed. This is client validation evidence only; it does not verify Owner sign-in or relay pairing.
- Client typecheck, production build, Capacitor Android sync, offline Gradle debug build/install, and the full repository CI passed. Root CI passed **422/422** tests, plus format/lint/typecheck/build and SQLite `/health`/`/ready` smoke.
- A fresh live System diagnostic at 06:47 ICT reports API and Node Gateway responding, SQLite healthy, **8** encrypted backups fresh, private overlay online, **10.88 GiB** available host RAM, **13,461 MiB** free VRAM, and **9.02 GiB** free D: space. TTS is unreachable, so Audio output remains open.

## Model/System integration evidence

The latest isolated P08 route passed at **8192 context** after a **10.45 GiB** start-RAM preflight. It started the real local System API and Node Gateway on isolated loopback ports, paired a synthetic device session, wrote synthetic task/event fixtures into an isolated SQLite database through the System API, and submitted conversation runs through that API so the live local Gateway/model path could read and replan from System receipts. Synthetic vector-Memory capture/search also completed. The runner observed at most **one** resident model. Minimum observed free RAM was **5.34 GiB** and free VRAM **7,423 MiB**. The separate Router qualification smoke uses `FakeSystemPort`; the full P08 path does not. These tests do not prove hosted Owner-data operations, production model acceptance, or the physical-phone relay path. The harness starts the services and seeds fixtures in [rev4-p08-live-local-smoke.mjs](../../../../scripts/rev4-p08-live-local-smoke.mjs).

- [P08 route artifact](../../P08/ai-core-live-memory-route-20261012T233557314Z.json), SHA-256 `3ce47fbe6fb3d6a5abe1d5ce6f57c6a26b620a9d4a70323c54dc27c738b3b2f6`
- [Hybrid Router qualification](../../D05/hybrid-intent-qualification-20261012T233237349Z.json), **80/80** synthetic cases
- [Composite Gateway qualification](../../D05/gateway-qualification-20261013T055550055.json), **4/4** bounded scenarios
- [M01 result](../../R2/memory-m01-active-512d-th035-20261013T0625+0700.json), measured-only, not accepted

## Evidence images and artifacts

- Login shell before submit: `emulator-login-current-20261013T0640-ict.png`
- Login validation after fix: `emulator-login-validated-20261013T0643-ict.png`
- Empty pairing validation after fix: `emulator-pair-empty-validation-20261013T0644-ict.png`
- Android debug APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk` (debug build, not a signed production release)

Machine-readable results and SHA-256 sidecar are adjacent to this report.

The local policy blocked cleanup of the exact generated emulator XML/APK cache files and synthetic P08 database under `.cache`. I did not try another deletion path; the evidence screenshots remain saved under `docs/evidence`.

## Remaining gates

Physical-phone Owner login, authenticated device pairing and Web→relay→PC→SQLite, signed release APK, PWA offline/service-worker reload, Audio playback/lip-sync, Owner-reviewed Memory/deletion, current-source R2 recovery/key custody, production model selection, and final C0/P08/G08–G12 acceptance remain open. The emulator was shut down after the checks to restore host RAM.
