# Local System health after live Core qualification — 2026-10-13 11:39 ICT

Post-run local diagnostics remain healthy: API and Node Gateway respond, private overlay is online, encrypted storage is healthy, **8** encrypted backups are fresh, D: has **9,620,832,256 bytes** free above the configured floor, and verify-only ACL checks pass for **44** data objects and **3** secret files. Available host RAM is **13.97 GiB** and free VRAM **12,688 MiB** after the isolated model runners finished. Ports 3101/3102/11435 are closed. TTS remains unreachable as expected with Audio disabled.

The run results are hash-verified separately: [P08 full path](../P08/ai-core-live-memory-route-20261013T043503791Z.json), [D05 composite profile](../D05/d05-isolated-run-20261013T113537739.json), [Gateway 4/4](../D05/gateway-qualification-20261013T113651951.json), and [Router 80/80](../D05/hybrid-intent-qualification-20261013T043719619Z.json). These use synthetic fixtures and do not select a production model or change Production Memory/Audio.

Machine-readable snapshot: [JSON](system-live-core-gates-20261013T1139-ict.json), [SHA-256](system-live-core-gates-20261013T1139-ict.json.sha256).
