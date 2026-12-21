# System and AI Core regression — 2026-10-13 10:32 ICT

- `npm test` rebuilt contracts, behavior planner, and API, then passed **422/422** tests (0 failed, cancelled, or skipped; 24.9 s).
- Node emitted one non-fatal `MODULE_TYPELESS_PACKAGE_JSON` warning while loading `runtime-config-validation.ts`; it did not affect the test result.
- Post-test System diagnostics remain `ok`: API/Gateway respond, private overlay is online, encrypted storage is healthy, and **8** encrypted backups are fresh. TTS is unreachable while Audio is disabled.
- RAM after tests is **5.42 GiB** and free VRAM is **12,931 MiB**. No D05/M01 inference ran below the approved **8 GiB** RAM gate. ADB sees emulator-5554 only; the physical phone is absent.
- The test suite is automated regression evidence. It does not prove a fresh Owner login, physical mobile relay, model inference, or production acceptance. The latest hosted PWA asset integrity check remains **52/52**; isolated-browser offline reload is still open.

Machine-readable evidence and SHA-256 sidecar: [JSON](system-core-regression-20261013T1032-ict.json) and [hash](system-core-regression-20261013T1032-ict.json.sha256).
