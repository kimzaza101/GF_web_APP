# System mobile login and AI Core recheck — 2026-10-13 03:35:15 +07:00

- Root 
pm run ci: **PASS, 420/420 tests**; format, lint, typecheck, builds, and local SQLite health smoke passed.
- Android login root cause: the installed APK had local development endpoints (127.0.0.1:25431 and 127.0.0.1:3001) and remote relay disabled. Built with the live public Production config, signed with the existing app certificate, and installed in place without clearing app data. APK SHA-256: $apkHash.
- WebView now uses the Production Supabase/API hosts, local SQLite via relay, signup disabled, and relay enabled. It opened guarded /home; no password was entered or read. The unauthenticated Auth health probe returned HTTP 401 as expected because it intentionally omitted the public key and credentials; this verifies network/CORS reachability only. Fresh password login was not resubmitted.
- P08 isolated live run: **PASS** at context **8192**. Router **80/80** synthetic cases; 94 resource samples; maximum one model resident; minimum sampled host RAM **10.38 GiB**, minimum free VRAM **7,435 MiB**; synthetic automatic vector Memory capture/search passed. The isolated Ollama/API/Gateway were shut down; shared Ollama had zero loaded models and normal API/Gateway remained healthy.
- Mobile relay acceptance is still pending: ADB disconnected before the read-only Tasks request could be made. Other remaining gates are listed in the JSON snapshot.

Machine-readable evidence: [$(Split-Path -Leaf docs\evidence\REV4\system\system-mobile-auth-p08-recheck-20261013T0335-icA.json)]($(Split-Path -Leaf docs\evidence\REV4\system\system-mobile-auth-p08-recheck-20261013T0335-icA.json)); SHA-256: $sha.
