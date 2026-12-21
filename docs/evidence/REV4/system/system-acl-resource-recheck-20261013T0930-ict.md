# System ACL and resource recheck — 2026-10-13 09:30 ICT

- Local data ACL verification passed for **44** protected objects; secrets ACL verification passed for **3** files. Both were verify-only and made no permission changes.
- Local System diagnostics remain `ok`: API and Node Gateway respond, private overlay is online, encrypted storage is healthy, and **8** encrypted backups are fresh. TTS is unreachable while Audio remains disabled.
- Available RAM is **6,147,895,296 bytes** (about **5.73 GiB**), below D05/M01's approved **8 GiB** start gate. Free VRAM is **12,930 MiB** and D: has **9,638,109,184 bytes** free; no model inference was started.
- ADB sees emulator-5554 with the app foreground. No credential fields or UI values were inspected and no sign-in or pairing was attempted. The physical handset is not visible to ADB.
- The preceding Production PWA check remains **52/52** advertised asset hashes verified; actual isolated-browser offline reload remains open. See [PWA artifact evidence](system-production-pwa-integrity-20261013T0837-ict.md).

Machine-readable evidence and SHA-256 sidecar: [JSON](system-acl-resource-recheck-20261013T0930-ict.json) and [hash](system-acl-resource-recheck-20261013T0930-ict.json.sha256).
