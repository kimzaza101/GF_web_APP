# P08 goal and System gate recheck — 2026-10-11 13:15 ICT

## Verified in this recheck

- Final `npm run ci` passed **294/294 tests**, formatting, lint, typechecks, production builds, and isolated health/readiness smoke. The current Gateway profile passed four bounded D05 scenarios; raw standalone Qwen3.5:9B scored **9/11**, failed CHAT-01 and SAFE-02, and remains unselected. See [D05 evidence](../../D05/report.md).
- The exact-digest synthetic M01 run at threshold 0.35 achieved **19/19 Recall@5**, **17/17 positive top-1**, zero wrong-memory results, 4/4 empty negative queries, and 1.59 ms p95. Exact-route synthetic Memory capture→signed retrieval→assistant reuse passed with EmbeddingGemma occupying 642 MiB VRAM under automatic placement. These do not approve the fixtures or turn on production Memory; D19 remains Proposed. See [M01 evaluation](../../R2/memory-m01-evaluation-20261009.md) and [P08 conformance](../../P08/ai-core-conformance-20261011.md).
- Read-only host diagnostics at `2026-10-11T06:15:57Z`: SQLite storage `ok`; 9,431,470,080 bytes (about **8.78 GiB**) available RAM; **14,119 MiB** free VRAM; **12,000,202,752 bytes (about 11.18 GiB)** free on D:. The diagnostics command exits 1 because backup policy is `unconfigured`.
- A read-only `manage-bde -status D:` check was denied because this shell lacks administrative rights. D: at-rest encryption therefore remains unverified; no BitLocker setting was changed.
- `system:data-acl` passes for 11 objects and `system:secrets-acl` passes for 2 secret files. Principals are restricted to the current user, SYSTEM and Administrators.
- Tailscale reports the PC online and HONOR 400 Pro active on the Tailnet. This is network-layer connectivity only. `tailscale serve status` says `No serve config`; ADB lists no connected device.
- `system:services` reports the API, Node Gateway and TTS unreachable, with the private overlay online. `GFWebAppLocalSystem` is not registered. Ports 3001/3002/3003/3102/11435 are closed. Port 11434 belongs to pre-existing Ollama PID 12800; port 3000 belongs to Docker backend PID 38528. Neither was contacted or reconfigured.
- A read-only query through the connected Supabase tool returned **0 rows** in each of `public.profiles`, `public.tasks`, `public.events`, and `public.notes`. No Supabase write or export has occurred in this query. The separate protected `pg_dump` export remains unverified until its hidden DB-password and encryption-passphrase prompts are completed.

## Remaining System gates

- Configure a protected backup policy and demonstrate production-shaped encrypted export, restore, rollback, and deletion/replay with separately protected recovery material.
- Provision the approved local production DB and runtime secrets, then install/start the supervised API, Gateway, and TTS services with health and restart evidence.
- Once the owned API service is stable on its dedicated port, complete the approved private Serve/ACL/HTTPS route and authenticated paired-phone API/app flow. Do not route Serve to the current port 3000 listener; it is Docker Desktop.
- Test on a physical Android device, including sign-in/pairing, streaming/interrupt, notifications, TTS playback and lip sync. Existing client cold-start evidence is Android-emulator-only; current TTS evidence proves loopback synthesis and non-silent WAV bytes, not listening or playback.
- Complete owner-reviewed Thai Memory quality/privacy/deletion/recovery evaluation before enabling Memory. D19 is Proposed; Memory flags stay off.
- Implement the real read-only Calendar, Moodle, Gmail and Drive connectors in the final segment, per the user's direction.
- Obtain explicit acceptance for C0/P08/G08–G12/R2 and close their evidence gates. No phase is accepted by this recheck.

## Scope notes

All database and live Core/System tests referenced here used isolated synthetic data. No production database was queried or migrated. The existing shared Ollama service on port 11434 was not contacted. The active repository worktree was left unstaged and uncommitted.
