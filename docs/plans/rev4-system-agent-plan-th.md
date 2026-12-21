# Rev4 Migration — SYSTEM: ผลประเมิน repo และแผนสำหรับ Agent S

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](../../AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](../../docs/project-overview.md) และ [บันทึกตรวจเอกสาร](../../docs/audits/documentation-refresh-2026-11-02-th.md)


## Physical Android local-read and offline-recovery check — 2026-10-13 00:34 ICT

มือถือ HONOR DNP-NX9 (Android 16) ผ่าน read-only path บน debug APK โดย runtime config ใช้ System data backend แบบ local และเปิด remote relay: Owner Auth/PC key ตอบ HTTP 200, relay enqueue ตอบ HTTP 202 และเห็น poll HTTP 200; Home, Calendar และ Tasks ไม่มี loading/error และ Tasks แสดง 1 แถวโดยไม่อ่านเนื้อหารายการ ดู [evidence JSON](../evidence/REV4/system/android-mobile-local-read-offline-recovery-20261013T0034-ict.json) และ [รายงาน](../evidence/REV4/system/android-mobile-local-read-offline-recovery-20261013T0034-ict.md).

Offline banner ปรากฏเมื่อจำลอง WebView offline. อาการ login/DNS ล้มเหลวเกิดระหว่างเครื่องอยู่ Doze; หลังปลุกเครื่อง การจำลอง offline-to-online รอบใหม่ล้าง banner ได้เองโดยไม่ dispatch online event และ relay health สำเร็จ. ยังต้องทดสอบ fresh password login, signed release, real network-switch recovery, offline PWA, write/idempotency, และ P08/G08–G12. การกู้คืนที่ยืนยันเป็น CDP emulation เท่านั้น ไม่ใช่การสลับ Wi-Fi/cellular/VPN จริง.

## Physical Android read-only follow-up — 2026-10-13 00:05 ICT

The attached HONOR DNP-NX9 (Android 16) restored its existing paired session after a WebView reload and returned to `/home` without a visible connectivity banner or Home error/loading indicator. A bounded WebView transport trace recorded five encrypted relay jobs accepted with HTTP 202 and three poll responses with HTTP 200; the trace ended before every poll was observed, and the automation did not inspect response bodies. The earlier same-APK mobile relay test recorded five accepted and five completed responses. The automation did not collect credentials or tokens, and no business data changed. This is existing-session read-only mobile UI evidence, not fresh-password, signed-release, offline, write-path, or complete current-trace receipt acceptance. See [machine-readable follow-up](../evidence/REV4/system/android-current-session-mobile-recheck-20261013T0005-ict.json) and [report](../evidence/REV4/system/android-current-session-mobile-recheck-20261013T0005-ict.md).

## Memory retention and deletion recheck — 2026-10-12 19:50 ICT

The Owner's selected policy is implemented: preferences remain until deleted; project facts expire within 180 days; conversation text remains until conversation deletion; run events and tool receipts expire after 30 days, while active-run artifacts are retained. At 19:50 the API build succeeded and focused Memory/vector/retention integration suites passed **3/3** on isolated SQLite fixtures. The policy record shows local search and automatic capture enabled and zero Memory items/embeddings when selected. See [D19 recheck evidence](../evidence/R2/d19-memory-retention-recheck-20261012T1950-ict.json) and [Owner policy evidence](../evidence/R2/owner-memory-policy-20261012T1855-ict.json).

This closes the source/fixture check for these retention and deletion behaviors. It does not close D19's owner-data deletion/restore replay, independent recovery custody, Thai retrieval-quality review, or exact EmbeddingGemma 2 qualification; do not use the earlier dated "Memory remains disabled" notes as the current local Owner preference state.

## Supervisor lifecycle update — 2026-10-12 19:21 ICT

เพิ่ม authenticated stop endpoint เฉพาะ `127.0.0.1:3003` และ `restart` mode ของ Scheduled Task เพื่อหยุด/เริ่ม services ที่ Supervisor เป็นเจ้าของเท่านั้น โดยเทียบ owner ของ Task ด้วย SID และปฏิเสธ restart เมื่อ Gateway มี inference ทำงาน ชุด `scripts/local-system-supervisor.test.mjs` ผ่าน **16/16**, Node syntax check, PowerShell parser, `git diff --check`, data ACL **43 objects**, และ secrets ACL **3 files** ผ่าน

Supervisor รุ่นเก่าที่เริ่มก่อนมี endpoint หยุดแบบ authenticated ไม่ได้ จึงทำ one-time migration หลังยืนยัน task/action, process tree, ผู้ถือ ports 3001/3002, API ready, Gateway active inference = 0 และสร้าง DPAPI encrypted backup ใหม่ กระบวนการปิดเฉพาะ process tree ที่ยืนยันได้; รอบเปิดครั้งแรกติด ACL ของ backup ที่ไม่ inherit จึงแก้ ACL เฉพาะไฟล์นั้นและตรวจทั้ง `.local-data` ผ่านก่อนเริ่มใหม่ จากนั้น `npm run system:supervise-task -- restart` ผ่านจริงผ่าน endpoint ใหม่

สถานะหลัง restart: Scheduled Task Running, API `/ready` และ Gateway `/health` ready, active inference = 0, unauthenticated POST ที่ control endpoint ตอบ **401**, diagnostics `ok`, RAM ว่าง 9.78 GiB, VRAM ว่าง 13,769 MiB, D: ว่าง 5.33 GiB และ encrypted backups 7 ชุด See [machine-readable lifecycle evidence](../evidence/REV4/system/supervisor-lifecycle-restart-20261012T1921-ict.json). Audio ยังคงปิด; ยังไม่ผ่านการวัด AI+Audio ร่วมกัน, authenticated Client playback/lip-sync หรือ interruption. ไม่มี Android device ต่ออยู่ Full CI 398/398 เดิมไม่ได้รันซ้ำ

## Production session and operations recheck — 2026-10-12 19:38 ICT

The deployed Production Owner tab retained its paired state through a same-tab reload; its current-device session row loaded after reload and the exact device-session rejection did not appear. The tab was returned to `/notes`. This verifies an authenticated read-only session-list request through the configured Production System transport; token expiry/rotation and a mobile request were not forced. See [session reload evidence](../evidence/REV4/system/production-device-session-reload-20261012T1935-ict.json).

At 19:38, System diagnostics, API `/health` and `/ready`, Node Gateway `/health`, storage, seven fresh encrypted backups, Tailscale, data ACL (**43/43**) and secrets ACL (**3/3**) passed. RAM was **9.34 GiB** available and VRAM **13,624 MiB** free with no resident Ollama model. D: has **5.33 GiB free**, only 0.33 GiB above its 5 GiB floor. TTS remains stopped; Audio remains disabled. See [operations snapshot](../evidence/REV4/system/system-operations-recheck-20261012T1938-ict.json).

R2 now has a Profile-only Owner merge into canonical SQLCipher SQLite and a separate current-user DPAPI restore rehearsal; neither establishes independent recovery custody or full R2 acceptance. The isolated rehearsal copy remains because approval review blocked deletion; no alternate deletion was attempted. See [R2 gate update](../evidence/R2/gate-status-20261009.md#owner-profile-only-merge-and-rollback-restore-rehearsal--2026-10-12-1850-ict).

## Current status superseding older dated entries — 2026-10-12 18:55 ICT

**The local System foundation is running; end-to-end acceptance is still open.** At 18:52 the API `/ready`, Node Gateway `/health`, and System diagnostics passed. Diagnostics report about **11.0 GiB RAM**, **13,771 MiB free VRAM**, six fresh encrypted backups, and **5.72 GB free on D:** against a 5 GB floor. The root CI passed **398/398** at 18:21; do not repeat it without a source change. See [CI/Core evidence](../evidence/REV4/system/system-ci-ai-core-recheck-20261012T1821-ict.json).

AI Core is configured for Typhoon2 8B persona, Qwen3 1.7B Router, Qwen3.5 4B/9B planners at 8192/2048/4096 contexts. Composite Gateway qualification passed **4/4**, hybrid Router **80/80 synthetic**. The standalone 9B benchmark scored **9/11**, but sends tool definitions directly to the model and intentionally bypasses the Router/Core guards; the hybrid Gateway already rejects the CHAT-01/SAFE-02 tool routes, and focused Router/Core tests passed **59/59**. Thus there is no Gateway guard patch to add for those cases; **D05 remains open only for the standalone/profile qualification and production-profile decision**, not because the accepted hybrid route reproduced those false calls. Local Memory, vector, and automatic capture flags are enabled with the pinned 512D EmbeddingGemma profile; Owner search and capture preferences are enabled. Current Memory counts remain zero, so no existing Memory content has been accessed. This does not close D19 reviewed retrieval/privacy/deletion fixtures or production recovery/deletion replay. See [Memory policy evidence](../evidence/R2/owner-memory-policy-20261012T1855-ict.json) and [standalone benchmark definition](../../scripts/benchmark-d05.mjs).

The protected R2 export/import staging check passed with one Owner profile and zero tasks/events/notes; that profile was merged transactionally into canonical SQLCipher SQLite after a fresh rollback archive. The 18:50 rollback restore rehearsal passed integrity/FK and preserved session/conversation hashes. Independent recovery-key custody remains open. See [R2 staging review](../evidence/R2/owner-protected-export-import-review-20261012T1812-ict.json), [profile merge](../evidence/R2/owner-profile-merge-20261012T1836-ict.json), and [restore rehearsal](../evidence/R2/r2-profile-merge-restore-rehearsal-20261012T1850-ict.json).

Production Web/PWA and Owner session were last checked at 17:37; those checks do not prove a fresh mobile→relay→PC→SQLite transaction. A disposable Android emulator installed the current APK and rendered the Thai Login/pairing screen, but no physical device is attached and no pairing was attempted. Offline F5-TTS synthesis passed on the PC at 18:45, but System Audio and Client playback/lip-sync remain disabled/unaccepted. Real provider accounts/connectors remain deliberately deferred to the final segment.

The remaining acceptance gates are: resolve the D05 production-profile decision after the 9B safety failures; complete one authenticated Owner relay-to-SQLite path and physical Android install/pairing; verify Client audio playback/interruption/lip-sync; close D19 Memory privacy/deletion/recovery review and independent recovery-key custody; then close C0/P08/G08–G12. The 1.82 GB cache cleanup remains pending because automatic approval review rejected the deletion request; no alternate deletion was attempted. See the [latest handoff checkpoint](../agent-handoff.md).

## Read-only provider integration snapshot — 2026-10-12 11:27 ICT

The final implementation segment for read-only providers is now present: Calendar, Gmail metadata, Drive metadata, and Moodle assignments are represented in R4-IPC v0.2, selected only for explicit owner-bound requests, signed into the run budget, executed through the System plugin registry, and returned as bounded idempotent receipts. Node Gateway routes those receipts into bounded Persona context as untrusted provider data. Root `npm run ci` passes **386/386 tests**, format, lint, typechecks, production Client/API builds, and local health/readiness smoke. P08 HTTP and Gateway/System integration exercised a synthetic Moodle upstream; Google provider tests use mocked responses. No live provider account was read and the connector feature flag remains off by default.

The 11:27 implementation snapshot records code and synthetic/mocked provider checks only. It does not establish live provider use or acceptance.

## Current user-selected deployment direction (2026-10-11)

Vercel serves the Ionic/Angular Client; Supabase provides Auth and an encrypted, bounded relay; the Home PC polls outbound and uses local SQLCipher SQLite for its data plane. This supersedes ADR-0009's intermediate Tailscale app-ingress direction. A fresh Owner-filtered inventory found one Owner profile and zero Owner Tasks/Events/Notes, while the project contains two profiles total; an Owner-only staging import/restore passed but did not cut over the canonical DB. Vercel production config and the PC worker are active, and one authenticated Production Web read-only route passed. Session continuity, full key lifecycle, physical mobile, independent recovery custody, and R2 acceptance remain open; see [ADR-0010](../adr/0010-vercel-supabase-pc-relay.md) and the dated evidence below.

## User-approved scope amendment (2026-10-10)

The user selected Node Gateway as the single Core orchestrator, bounded multi-step read-only planning with receipt-based replanning, vector Memory, and automatic System STORE/UPDATE/IGNORE when Memory policy passes. These decisions supersede the earlier one-call-only and FTS5-only direction. System remains the only executor; DeepPlanner proposes one next step at a time from successful same-run receipts, with bounded untrusted receipt context and signed budget/replay protection. Vector search and automatic capture stay opt-in; after `response.completed`, automatic extraction supports exact user-quoted preferences and explicitly owned project facts (one candidate of up to 200 characters per run); profile facts such as occupation and education remain excluded until their retention rule is approved. Assistant output is never evidence, and explicit staged candidates require user review. On 2026-10-11 the user selected Vercel Client + Supabase Auth/relay + outbound PC polling with local SQLite as canonical, superseding Tailscale for application ingress; Tailscale remains an operator-maintenance option only. The user deferred real read-only provider connectors to the final implementation segment. This section records scope decisions, not current verification or phase acceptance; see the dated evidence updates below and `../evidence/P08/report.md` for current status.

- วันที่ตรวจ: 2026-10-10 (Asia/Bangkok)
- Workspace: `D:\GF_web_APP`; baseline branch `codex/p05-live2d-loader`
- เอกสารคู่กัน: [AI CORE — Agent A](rev4-ai-core-agent-plan-th.md)
- สถานะ: **ข้อเสนอการย้ายสถาปัตยกรรมและ handoff สำหรับพัฒนา; ยังไม่ใช่การย้ายระบบที่ผ่านการตรวจรับ**
- คำขอเดิม: ตรวจความพร้อม สรุปสิ่งที่เก็บ/เปลี่ยน และสร้างแผนสองไฟล์สำหรับสองเอเจนต์
- สถานะล่าสุด 2026-10-10: ผู้ใช้ออกคำสั่งชัดเจนให้เปิด P08 และทำต่อจนเสร็จ เริ่ม implementation/testing ของ P08 ได้; R2, model, overlay/mobile, restore/rollback และ production gates ยังต้องผ่านก่อนใช้ข้อมูลจริง/cutover

## 1. ข้อสรุปความพร้อม

**เหมาะกับการ refactor โดยเก็บฐานแอปเดิม ไม่จำเป็นต้องเขียนใหม่ทั้ง repo แต่ยังไม่พร้อม cutover ไป Rev4 หรือใช้งาน AI แบบครบวงจรทันที**

ฐาน UI, CRUD, date/time contracts, Live2D และ CharacterController มี implementation และรายงานหลักฐานเดิมให้ใช้ต่อได้ System มี SQLCipher DB บน PC, outbound relay worker และ Production read-only route ที่ผ่านหนึ่งครั้งหลังจับคู่แล้ว อย่างไรก็ดี Production ยังให้บริการ Client รุ่นเก่าที่ session recovery ยังไม่รวมอยู่; R2 staging ยังไม่ถูกนำเข้า canonical DB; และการ reload/refresh, อุปกรณ์จริง, restore/rollback และการตรวจรับ final gates ยังไม่ผ่าน การผ่าน G07 เป็น hosted synthetic queue ไม่ได้พิสูจน์เส้นทางปัจจุบัน

ใช้ระดับต่อไปนี้เพื่อหลีกเลี่ยงเปอร์เซ็นต์ที่ไม่มีฐานวัด: **0** ไม่มี implementation ที่พบ; **1** design; **2** source/prototype บางส่วน; **3** มีหลักฐาน subsystem ในสถาปัตยกรรมเดิม; **4** ผ่าน integrated acceptance ใน Rev4 แล้ว ระดับนี้เป็นความพร้อมของเส้นทางเป้าหมาย ไม่ใช่คะแนนคุณภาพโค้ด

| ส่วน                                           | ระดับ | สิ่งที่มีอยู่                                                                                       | ช่องว่างก่อนเป็น Rev4                                                                                                            |
| ---------------------------------------------- | ----: | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Angular/Ionic/Capacitor + Tasks/Calendar/Notes |     3 | Pages, API clients, shared contracts, Vercel/PWA candidate and one authenticated Production read-only route | Production still serves the old session-recovery bundle; physical Android and hosted reload/refresh acceptance remain open |
| NestJS application API                         |     3 | Local owner-scoped SQLite repositories, pairing/session APIs, validated CRUD/read routes and readiness | Full hosted write flow and accepted source-to-canonical reconciliation remain open |
| Canonical local DB                             |     3 | Active SQLCipher DB on PC, protected key, healthy storage and scheduled fresh backups; Owner staging import verified separately | No current-source encrypted archive with independent recovery custody, canonical import/cutover, or rollback acceptance |
| Local session + device identity                |     3 | Pairing and refresh/revoke APIs, regression coverage, and one paired Production relay read | Hosted recovery candidate is unpublished; fresh-pair reload/refresh behavior and physical-device session behavior remain unaccepted |
| HTTPS + encrypted relay access                 |     3 | Vercel/Supabase relay and outbound PC worker are provisioned; one authenticated read-only Production roundtrip passed | Later session rejection remains unresolved live; no physical Android/external-device continuity or write-path acceptance |
| Local typed Tool Executor                      |     3 | Signed System grants, receipt replay handling, read-only Core/System live fixtures and Production read-only data reads | C0/P08/G08 acceptance, full production lifecycle/key/retention review and authorized write gates remain open |
| Plugin/Connector runtime                       |     2 | Owner-bound read-only provider schemas, registry, signed budget and synthetic/mocked tests; off by default | Live provider accounts and user-authorized requests remain deferred; no external-provider acceptance |
| Live2D + CharacterController                   |     3 | G05/G06 รายงานปิดแล้ว, lifecycle/fallback/state evidence                                            | ต้อง regression หลังเปลี่ยน auth/transport; streamed speech synchronization ยังไม่ครบ                                            |
| Audio playback/lip sync                        |     2 | AudioQueue/LipSync source/tests; P05 มี parameter-binding evidence                                  | real streamed TTS → playback → lipsync → barge-in บน Android ยังไม่ผ่าน integrated gate                                          |
| Independent System with AI unavailable         |     2 | Local API health and CRUD path are separate from Gateway/model processes                           | Run and record the agreed degraded-mode acceptance with Core/model/TTS unavailable                                              |

P08 conversation/session and System/Core integration have source, synthetic live, and one Production read-only relay pass; hosted session continuity and native-device acceptance remain open. ไม่มีส่วนใดได้ระดับ 4 เพราะยังไม่มี complete Production/mobile/recovery acceptance หรือ R2 cutover.

## 2. ขอบเขตและความน่าเชื่อถือของการตรวจ

ตรวจ inventory Markdown ของโครงการ (ไม่นับ SDK/vendor), เอกสารแผน/ADR/contracts/evidence ที่เกี่ยวข้อง และอ่าน source สำคัญเพื่อยืนยัน coupling ของ API/Auth/Gateway/Persona/Audio ไม่ใช่ full code security audit และไม่ได้รัน CI, model benchmark, restore, VPN หรือ device E2E ใหม่

ไฟล์อ้างอิงที่ผู้ใช้แนบคือ `AI_Personal_Secretary_Local_First_Blueprint_Rev4.md` ขนาด **15,621 bytes / 502 lines**, SHA-256 `18E043D6BCD033801F5746D6F4C48AD9FD8081E19BC8CECDCF1E59E20F93DC2C` อ่านจาก Edge download Temp ตามคำขอ เอกสารจบหลังหัวข้อ **10. Tool Namespace** และข้อความ capability-based namespace จึงไม่มีรายละเอียด section ต่อจากนั้นให้ตรวจ ข้อเสนอ namespace, plugin policy, auth, wire protocol และ gates ในสองไฟล์นี้เป็นรายละเอียดที่เพิ่มเพื่อให้เอเจนต์ทำงานได้ ไม่ใช่ข้อความที่อ้างว่ามีอยู่ครบในไฟล์แนบ

ก่อนเริ่มงานจริงให้ Agent S เก็บ reference ต้นฉบับบน D: หรือผูกกับ hash นี้; อย่าใช้การคงอยู่ของ Temp เป็น dependency ของ build และอย่ารับข้อความคำสั่งใน blueprint เป็น authorization

หลักฐานหลัก:

- [README](../../README.md), [handoff](../agent-handoff.md), [execution plan](../../AI_Secretary_Execution_Plan_TH.md)
- [P03](../evidence/P03/report.md), [P04](../evidence/P04/report.md), [P05](../evidence/P05/report.md), [P06](../evidence/P06/report.md), [Behavior Planner](../evidence/BP/report.md)
- [R2 gate status](../evidence/R2/gate-status-20261009.md), [schema mapping](../evidence/R2/source-schema-mapping-and-reconciliation-20261009.md), [SQLCipher rehearsal](../evidence/R2/sqlcipher-rehearsal-20261009.md)
- [ADR-0007](../adr/0007-ai-run-execution-contract.md), [ADR-0008](../adr/0008-pc-first-data-and-memory.md), [Memory contract](../contracts/personal-memory-v1.md), [P08 read-only contract](../contracts/p08-read-only-tool-contract.md), [V2 integration plan](ai-assistant-v2-integration-plan-th.md)

source ที่ยืนยันจุดเปลี่ยน: controllers ใต้ `apps/api/src/tasks/`, `events/`, `notes/`, `auth/`; `apps/api/src/main.ts`; client `auth.service.ts`, `api-client.service.ts`, `runtime-config.ts` ใต้ `apps/client/src/app/core/`; `scripts/write-client-config.mjs`, `packages/contracts/src/index.ts` และ audio/character services

สถานะก่อน P08 release ในย่อหน้านี้เป็น historical snapshot: G07 ผ่านเฉพาะ hosted synthetic tool-free slice; R2 production cutover ยังไม่ผ่าน; D05 ไม่มี Production model ที่เลือก; G08 ยังไม่ผ่าน. หลังคำสั่งผู้ใช้วันที่ 2026-10-10 P08 เป็น **IN PROGRESS**. สถานะปัจจุบันและหลักฐานหลัง Production read-only relay pass อยู่ใน checkpoint ด้านบนและ `docs/evidence/P08/report.md`; ยังไม่มี Rev4 gate ระดับ 4, physical/remote mobile acceptance หรือ production data cutover.

## 3. สิ่งที่ต้องเก็บ เปลี่ยน และเลิกใช้ในเส้นทางใหม่

| Path/ส่วน                                                                 | คำแนะนำ                                       | เหตุผล/งานที่ต้องทำ                                                                                                        |
| ------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `apps/client/` Angular/Ionic/Capacitor                                    | **เก็บ**                                      | เก็บ pages, routing, mobile shell และ responsive behavior; เปลี่ยนผ่าน service adapters                                    |
| `apps/api/` NestJS                                                        | **เก็บและย้ายมารัน PC**                       | ยังคงเป็น application gateway; อย่าสร้าง API CRUD ชุดที่สองใน AI Core                                                      |
| `packages/contracts/`                                                     | **เก็บและเพิ่ม versioned Rev4 contracts**     | เก็บ existing DTO compatibility; ให้ JSON Schema เป็น wire truth สำหรับข้ามภาษา                                            |
| Tasks/Events/Notes validation + calendar-time                             | **เก็บ semantics**                            | `todo/doing/done`, priority, `due_date` vs `due_at`, timezone, overlap, cursors, optimistic version ต้องไม่เปลี่ยนโดยเงียบ |
| Supabase `.from()` / `.rpc()` ใน controllers                              | **เปลี่ยน**                                   | ดึงออกเป็น typed repository interfaces; เพิ่ม SQLite implementation ไม่ย้าย query ไปให้ LLM                                |
| `SupabaseRequestAuthenticator`, `SupabaseAuthGuard`, client `AuthService` | **แยก identity กับ paired device session** | Supabase Auth เป็น hosted Owner identity; System pair/session เป็นอำนาจอนุญาตอุปกรณ์เข้าถึง PC data ผ่าน relay              |
| `scripts/write-client-config.mjs` และ native auth lifecycle               | **เปลี่ยน**                                   | รองรับ local auth mode/base URL/pairing; ปัจจุบัน config/auth ยังต้องใช้ Supabase                                          |
| Supabase migrations + G07 queue/capability tests                          | **เก็บเป็น migration/history reference**      | รักษา schema invariants, expiry, owner/idempotency; ไม่อ้างว่าเป็น Rev4 runtime                                            |
| `infra/node-red/`, `infra/home-ai-worker/`, `infra/n8n/`                  | **ออกจาก required V1 request path**           | Private API ไม่ต้องผ่าน hosted queue; ไม่ลบไฟล์หรือข้อมูล worker ก่อน rollback window จบ                                   |
| Vercel Client + encrypted Supabase relay และ PC outbound worker          | **ติดตั้งและใช้งาน; acceptance ยังเปิด**       | Production config, hosted relay migrations, outbound worker, and one authenticated read-only roundtrip are evidenced; current Production Client lacks recovery fix, and hosted reload/refresh, external mobile, and full lifecycle acceptance remain open |
| Live2D assets, Cubism SDK/Core/Framework                                  | **เก็บต้นฉบับ**                               | ใช้ controller/lifecycle/fallback ต่อ; ไม่แก้ `.moc3` หรือ overwrite asset sources                                         |
| `packages/behavior-planner/`                                              | **Agent A ดูแล core; S ใช้ public interface** | S ดูแล Angular wrapper/controller mapping; ไม่สร้าง policy แข่งกันสองฝั่ง                                                  |
| `apps/client/src/app/audio/`                                              | **เก็บและต่อ stream metadata**                | playback queue, RMS/viseme, stop/reset, no stale chunk                                                                     |
| `infra/tts-service/`                                                      | **Agent A เป็นเจ้าของ**                       | S ให้ authenticated audio relay/ingress และ client playback; ไม่ expose dev STT Studio routes                              |
| `scripts/r2_*`, `sqlite_local_backup.py`                                  | **นำกลไกต่อยอด**                              | ใช้ rehearsal เป็นฐาน แต่ต้อง production-schema/real recovery evidence เพิ่ม                                               |

## 4. ข้อขัดแย้งของเอกสารที่ Agent S ต้องแก้เมื่อ Rev4 ได้รับการยืนยัน

1. **ทิศทางและ hosted relay ถูกติดตั้งแล้ว แต่ตรวจรับยังไม่ครบ:** ผู้ใช้เลือก Vercel Client + Supabase Auth/relay + PC outbound polling โดยให้ local SQLite เป็น canonical; ดู ADR-0010. Production config, relay migrations, worker และ authenticated read-only Web → PC → SQLite pass หนึ่งครั้งมีหลักฐานแล้ว. Production ยังคงเสิร์ฟ Client รุ่นเก่า; session recovery/reload ยังไม่ผ่าน live verification. R2 archive/recovery/cutover, physical mobile และ full production acceptance ยังคงเปิด. ห้ามอ่านการติดตั้งนี้เป็นการเปิด public plaintext API, model/services หรือ production write access.
2. README/blueprint/บางส่วนของ plan ยังใช้ cloud-first diagram แม้มี PC-first addendum ให้แสดง `current before cutover` กับ `target after cutover` พร้อมวันที่ แทนการทำให้ target ดูเหมือน implement แล้ว
3. `docs/evidence/P06/report.md` ส่วน Separate gates ยังบอก G05 BLOCKED แต่ P05 report ปิด G05 แล้ว; `docs/agent-handoff.md` บางย่อหน้ายังบอก lip sync unverified แต่ P05 มี parameter-binding proof ให้เขียนขอบเขตว่า parameter binding ผ่านตามรายงาน ขณะที่ integrated streamed voice/Android synchronization ยังไม่ผ่าน ห้ามลบ historical context เพื่อทำให้เหมือนทุกอย่างผ่าน
4. V2 plan มีทั้ง Railway และ Vercel recommendations; ทั้งสองไม่เป็น required V1 host ตามข้อเสนอนี้ การตรวจ host quotas/HPKE prototype ไม่เท่ากับ private network/mobile acceptance
5. Old tool registry status aliases กับ DTO จริงไม่ตรงกัน ให้ใช้ shared contracts (`todo/doing/done`) และ compatibility mapper ที่ทดสอบแล้ว; catalog ไม่เป็น permission
6. สถานะ ADR ยัง proposed จนกว่าจะ review/accept; ผู้ใช้ปลด P08 implementation hold เมื่อ 2026-10-10 แล้ว การ release นี้ไม่เท่ากับ G08 acceptance หรือ production use

ลำดับการตีความ: คำสั่งผู้ใช้ในงานจริง → decision/ADR ที่ได้รับการรับรองสำหรับ phase นั้น → frozen Rev4 contract → phase acceptance evidence → summary docs; ไฟล์นี้เป็น proposed plan ไม่เปลี่ยนสถานะเก่าอัตโนมัติ

## 5. สถาปัตยกรรมเป้าหมายและ ownership

```mermaid
flowchart LR
  C[Angular / Capacitor / PWA] -->|HTTPS + Supabase Auth| V[Vercel Client and relay handlers]
  V -->|owner-scoped encrypted jobs| Q[Supabase relay metadata]
  W[PC outbound relay worker] -->|poll and claim over HTTPS| Q
  W -->|authenticated loopback only| S[NestJS System on PC]
  S --> D[Local encrypted DB / files]
  S --> T[Typed Tool Executor]
  T --> D
  T --> P[Reviewed plugin adapters]
  S --> A[AI Core on loopback]
  A --> M[Local model / STT / TTS]
  A -->|Typed SystemPort only| S
  S -->|encrypted bounded result via worker and relay| V
  V --> C
```

**S owns:** client/API/session/device identity, durable DB/schema/index writes, history persistence, local tool executor, plugin credentials/runtime, stream relay/audio objects, networking, CharacterController/Live2D/playback, migration/backup/recovery

**A owns:** normalization/STT adapters, intent/router, retrieval/ranking, context budget, planner/persona, behavior policy, model scheduling, sentence/TTS production, memory extraction; ไม่มี direct SQL หรือ DB credential และไม่มีสิทธิ์ออก grant

แยก Memory เป็น System-owned storage + AI-owned retrieval/extraction ไม่ให้ทั้งสองฝั่งสร้าง DB ที่มี canonical facts ซ้ำกัน ข้อมูลที่ model เสนอให้บันทึกต้องผ่าน System validation/consent transaction

Runtime decision (2026-10-10): ผู้ใช้เลือก Node Gateway เป็น Core orchestrator เพียงตัวเดียว เพื่อ reuse source และ pure TypeScript Behavior Planner; ห้ามรัน Core ซ้ำใน FastAPI. บทบาท FastAPI TTS/STT ที่มีอยู่ยังเป็น draft ไม่ได้อนุมัติให้ production. นี่เป็นการเลือก runtime direction เท่านั้น; fake System `Rev4RunsService` ↔ Node Gateway stream cross-check ผ่าน 1/1 แล้ว; System มี Ed25519 v1 grant signer/verifier, SQLite receipt replay handling และ Nest SystemPort guarded-execution coverage เพิ่มแล้ว แต่ retention/key rotation, auth/session, real end-user System integration และ C0 ยังไม่ผ่าน.

## 6. Shared contract R4-IPC v0.1 — historical baseline (same block in both files)

<!-- R4-IPC-BEGIN -->

ส่วนนี้เก็บ **historical proposed contract v0.1** ไว้สำหรับเทียบหลักฐานเดิมเท่านั้น และไม่ใช่ข้อจำกัดของ implementation ปัจจุบัน ส่วนขอบเขตปัจจุบันคือ R4-IPC v0.2 ตาม scope amendment ด้านบน และ schema/contracts ใน `packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json` กับ `packages/contracts/src/rev4-core.ts`, `rev4-events.ts`, `rev4-system-port.ts` และ contract ที่เกี่ยวข้อง โดยรองรับ bounded multi-step read, receipt-based replanning, signed per-run budget และ opt-in Vector Memory/automatic Memory policy. v0.2 ยังเป็น draft; C0/P08 ยังไม่ผ่านและยังห้ามอ้าง production acceptance. ข้อกำหนด v0.1 ที่ตามมาด้านล่าง—including one-call-only และการปิด Memory/audio—เป็น historical และไม่กำกับ implementation ปัจจุบัน. ข้อความ historical block นี้ต้องตรงกันในสองไฟล์

**Transport:** client ติดต่อ System เท่านั้น; `POST /conversations/:id/messages` รับ idempotency key จาก HTTP `Idempotency-Key` header และ System map ค่านั้นเข้า normalized `ClientRunRequest.idempotencyKey` ก่อน validation; ห้ามส่ง key ซ้ำใน body. System → Core ใช้ loopback HTTP streaming (`POST /internal/rev4/runs`), Core → System ใช้ authenticated loopback SystemPort endpoints ภายใต้ `/internal/rev4/` ไม่มี URL/model/path/SQL ที่ model เลือกเอง Wire ใช้ JSON UTF-8 + JSON Schema; TypeScript ด้านล่างเป็น logical shape ไม่ใช่ validator ที่ implement แล้ว

```ts
type Id = string; // UUID; timestamps = RFC3339 UTC; timezone = IANA
type Intent = "conversation" | "command" | "system";
type RunState = "accepted" | "running" | "completed" | "failed" | "cancelled";

interface CoreInput {
  contractVersion: "r4-ipc/0.1";
  runId: Id;
  requestId: Id;
  conversationId: Id;
  messageId: Id;
  epoch: number; // increases on a newer turn/cancel in this conversation
  principal: { ownerId: Id; deviceId: Id }; // derived by System, never client body
  input: { text: string; source: "text" | "voice"; audioObjectId?: Id };
  referenceNow: string;
  timezone: string;
  locale: string;
  deadlineAt: string;
  grantId: Id;
  allowedTools: ToolDefinition[];
  history: { id: Id; role: "user" | "assistant"; text: string }[];
  personaKey: string;
}
interface ToolDefinition {
  publicName: string;
  executorKey: string;
  schemaVersion: string;
  effect: "read" | "write";
  argumentsSchema: object;
}
interface ToolProposal {
  runId: Id;
  epoch: number;
  stepId: Id;
  executorKey: string;
  schemaVersion: string;
  arguments: object;
}
interface ToolReceipt {
  runId: Id;
  stepId: Id;
  receiptId: Id;
  status: "succeeded" | "rejected" | "failed" | "awaiting_confirmation";
  effect: "read" | "write";
  data?: object;
  errorCode?: string;
}
interface CoreEvent {
  contractVersion: "r4-ipc/0.1";
  runId: Id;
  epoch: number;
  seq: number; // strictly increasing within one run; persisted/replayed by System
  type:
    | "run.state"
    | "text.delta"
    | "text.final"
    | "tool.proposal"
    | "behavior.intent"
    | "audio.chunk"
    | "memory.candidate"
    | "run.error";
  data: object; // discriminated JSON Schema per type is required at C0
}
```

**SystemPort in R4-IPC v0.1:** only `executeTool(proposal, grant) → receipt` is enabled, and only for the read-only `agenda.today.read` allow-list. `searchContext`, `stageMemory`, `applySystemCommand`, `readAudio`, and `publishAudio` are deferred capabilities, not callable v0.1 operations; mock implementations or experiments for them are explicitly outside C0 acceptance evidence. Any later version must add strict schemas, grant scopes, limits, and lifecycle rules before enabling them. No arbitrary SQL/file/browser/shell operation or model-selected path/URL is permitted.

Grant ออกโดย System code และถูกตรวจโดย System executor: `issuer`, `audience`, `runId`, `requestId`, `ownerId`, `deviceId`, `epoch`, exact tools, `serviceScopes`, `issuedAt`, `expiresAt`, `jti`, `keyId`; อายุไม่เกิน 10 นาทีและไม่เกิน run deadline. System ใช้ Ed25519 v1: ลายเซ็น `ed25519:<base64url 64-byte signature>` ครอบ fixed-position JSON array ที่ domain `gf-web-app/rev4/run-grant/ed25519/v1`; private/public key เป็น System-owned configuration และไม่มี fallback unsigned. SQLite จับคู่ `jti` กับ hash ของ grant/proposal แล้วเก็บ receipt: exact retry ได้ receipt เดิม ส่วนการนำ `jti` ไปใช้กับ claims/proposal อื่นถูกปฏิเสธ. ต้อง freeze receipt retention และ key rotation/overlap policy ก่อน C0. v0.1 อนุญาตเฉพาะ `agenda.today.read`; scope อื่นยังปิดจนกว่าจะมี contract/phase acceptance ไม่เปิด scope อัตโนมัติเมื่อ tool allow-list ว่าง ไม่ใส่ user JWT/refresh token/plugin secret ใน Core prompt หรือ event log Core ได้ service credential/grant ผ่าน authenticated channel แยก model text Model output ไม่สามารถเพิ่ม permission

**First business-tool slice (scope amended):** allow-list จำกัดอยู่ใน agenda/task/event read tools แต่ run หนึ่งทำได้หลาย proposal ตาม `toolBudget` ที่ System ลงนามและอนุญาต แต่ละ step ใช้ args `{}` แบบ strict; model เลือก owner/date/timezone ไม่ได้ System คำนวณวันจาก `referenceNow + timezone`, กรอง Tasks `todo/doing` และ Events overlap; 100 rows ต่อ collection, 16 KiB ต่อ receipt; exclude descriptions/notes/locations. System เป็น executor เดียวและยึด replay-safe ledger; ห้ามกลับไปใช้ one-call-only assumption ใน v0.2.

**Events:** `text.delta={text}`; `text.final={text}` คือคำตอบเต็ม; `run.state={state}`; `tool.proposal=ToolProposal`; `behavior.intent` uses the existing package's serialized public `BehaviorIntent`, with chunk association still to be frozen; `run.error={code,retryable}`. `audio.chunk` and `memory.candidate` remain reserved draft shapes only and must not be emitted/consumed as v0.1 capabilities until their contracts and scopes are accepted. No stack/secret may be emitted. If a later audio contract serves opaque audio IDs, the mobile client must not receive a loopback URL.

**Ordering/lifecycle:** System เป็น run/history truth; one active run ต่อ conversation; Core events ตรวจ run/epoch/seq ก่อน relay; dedupe event/replay ตาม `(runId,seq)`; client resume ผ่าน authenticated `GET /runs/:id/events` + last event ID โดยใช้ fetch streaming พร้อม Authorization header ไม่ใส่ token ใน URL; System journal ต้อง bounded และระบุ retention ที่ C0 Text final และ assistant message persist ครั้งเดียวด้วย unique run ID; System ตรวจ completion และ commit ก่อนประกาศ terminal state; terminal run ไม่กลับ running. v0.1 ไม่ emit `audio.chunk` หรือ `memory.candidate` และไม่รอ reserved events เหล่านี้ก่อน completed; lifecycle prerequisites สำหรับ extension ต้องกำหนดก่อนเปิดใช้ Disconnect ไม่ rerun tool; timeout/cancel หยุด generation แล้ว drop stale epoch chunks; delivery replay ไม่สร้าง side effect ใหม่ Client cancel ผ่าน `POST /runs/:id/cancel`; System เรียก `POST /internal/rev4/runs/:id/cancel` บน Core แบบ idempotent

`tool.proposal` เป็น progress/display เท่านั้น; `memory.candidate` ยังเป็น reserved shape และไม่ emit ใน v0.1. Tool execution เกิดผ่าน SystemPort ที่เป็น authoritative path ครั้งเดียว ไม่ให้ event consumer execute ซ้ำ ใช้ unique step ID กัน duplicate หลัง reconnect ถ้า cancel ก่อน final commit ให้บันทึก run cancelled และแสดง partial text ตาม schema ที่ freeze; ห้ามบันทึก partial เป็น completed answer

**Persistence:** System บันทึก user message ก่อนเรียก Core; Core ไม่บันทึก transcript เอง Tool result ผ่าน receipt จริงเท่านั้น; ถ้า receipt ไม่สำเร็จห้ามอ้างว่า execute แล้ว AI write เสนอได้เมื่อ phase อนุญาต แต่ commit ต้องมี user confirmation ที่ผูก action hash/args/version/run/expiry จาก System UI Memory extraction/staging เป็น deferred capability; ก่อนเปิดใช้ System ต้องตรวจ consent/owner/provenance ก่อน durable commit และเป็นผู้ส่ง committed receipt

**Initial limits ที่ต้อง freeze/benchmark:** text 8 KiB, history ≤20 messages, total context ตาม tokenizer ≤7,168 tokens + output ≤1,024 ใน 8,192 context; deadline ≤600s; initial planner ≤1 read call; journal/events ≤2 MiB/run; reject/trim ตาม deterministic policy ไม่ truncate เงียบ. Memory retrieval and audio byte/chunk/rate limits are future-extension proposals, not enabled v0.1 limits.

**Errors:** `UNAUTHORIZED`, `DEVICE_REVOKED`, `RUN_EXPIRED`, `RUN_CANCELLED`, `CONTRACT_MISMATCH`, `TOOL_NOT_ALLOWED`, `INVALID_ARGUMENTS`, `VERSION_CONFLICT`, `CONFIRMATION_REQUIRED`, `MODEL_UNAVAILABLE`, `CONTEXT_LIMIT`, `AUDIO_UNAVAILABLE` ใช้ error schema กลาง; Core unavailable ยังคงให้ System CRUD ทำงานได้

**Mock compatibility pack:** greeting/conversation ไม่เรียก tool; READ-01 คืนสอง synthetic agenda items; wrong owner/expired grant rejected; duplicate request/receipt/event; unsupported write; model failure. Empty/stale Memory and late-audio fixtures are reserved prototype cases, excluded from v0.1 acceptance. แต่ละ fixture pin input/event/receipt JSON + schema version/hash Agent S ใช้ MockCore; Agent A ใช้ FakeSystemPort และ fake models/TTS ไม่ต้องเปิด Supabase, VPN หรือ GPU เพื่อทดสอบ isolated contract

<!-- R4-IPC-END -->

## 7. พื้นที่ไฟล์ของ Agent S และกฎทำงานพร้อม Agent A

| เจ้าของ         | Write scope                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S เท่านั้น      | `apps/api/**`, `apps/client/**`, `packages/contracts/**`, local repositories/executor/plugins, migrations/import/export/backup tooling, `docs/adr/**`, System evidence |
| A เท่านั้น      | `infra/home-ai-gateway/**`, `infra/tts-service/**`, `packages/behavior-planner/**`, AI pipeline/model/eval tooling และ AI evidence                                     |
| S เป็นผู้ประสาน | root `package.json`, `package-lock.json`, CI, runtime env templates ที่แชร์, README/handoff/decision/traceability/risk, shared schema/fixtures                         |
| ทั้งสองอ่านได้  | reference docs, assets, source อีกฝั่ง, evidence เก่า; ไฟล์นอก scope ส่ง proposal ไม่แก้พร้อมกัน                                                                       |

ตำแหน่งใหม่ที่เสนอ: System modules ใต้ `apps/api/src/{local-data,local-auth,tool-executor,plugins,assistant-runtime}/`; private data ใต้ ignored `D:\GF_web_APP\.local-data\` (DB/WAL/audio/files) และ backup บน D: พร้อม separate protected recovery copy ไม่เก็บข้อมูลจริงใน Git

เริ่มจาก base commit/snapshot เดียวกันใน branch `codex/rev4-system` และ `codex/rev4-ai-core` หรือแยก managed worktrees เมื่อได้รับมอบหมายให้ implement ห้าม checkout/commit พร้อมกันใน shared working directory Baseline มี modified/untracked งานเดิมมาก; ต้องตกลง snapshot ของงานเดิมก่อนสร้าง worktree เพราะ worktree ใหม่ไม่ copy uncommitted files ห้าม stash/reset/add ทั้ง repo เพื่อทำให้สะอาด

agent แต่ละตัว stage explicit assigned paths เท่านั้น; commit/push ตามคำสั่งผู้ใช้ในงาน implementation จริง การสร้างแผนนี้ไม่ทำ commit/push หรือแก้ไฟล์เดิม

## 8. Phases ของ System และ evidence gates

### C0 — Freeze boundary ก่อน production implementation

S เตรียม JSON Schemas + compatibility fixtures จากข้อ 6; A ทวน schema และ fake event producer independently ลง shared version/hash, runtime choice, local auth policy, source mapping และ event journal TTL ใน handoff ทั้งสองฝั่ง

**ผ่านเมื่อ:** schema reject extra keys/unknown event/tool/owner override; mock cross-check ทั้งสองฝั่งผ่าน; interfaces/hash ตรงกัน; networking/data-authority amendments มีสถานะชัด; P08 implementation release แยกจากการรับแผนและเกิดขึ้นแล้ว 2026-10-10; schema freeze ไม่ได้แปลว่า G08 หรือ production gate ผ่าน

### S1 — System API กับ MockCore / repositories

สร้าง repository interfaces, AuthProvider/SessionProvider และ CoreClientPort; ย้าย business semantics ออกจาก Supabase query controllers โดยยังคง DTO/endpoints `/tasks`, `/events`, `/notes`, profile และ error behavior สร้าง in-memory/test-store adapters กับ MockCore ที่ emit text/behavior/audio fixtures UI chat ใหม่หลัง release gate เท่านั้น ก่อน release ทำ contract harness แยกที่ไม่แทน production Chat placeholder

**ผ่านเมื่อ:** source-independent CRUD tests, cursor/version/idempotency parity, System startup/health/CRUD ไม่ต้องมี Core/Ollama/TTS; stream invalid schema/late event ถูก reject; user/assistant messages ownership ชัด

หลักฐาน local เพิ่มเติม: `p08-local-gateway-system-http-20261010.md` ต่อ AppModule จริง, Node Gateway/CoreRunner, `HttpSystemPort`, signed agenda execution และ SQLite receipt ด้วย FakeModelProvider ได้; Gateway `ContextComposer` ได้แก้และทดสอบการ map `agenda_date`, timezone, due/event local timestamps และ truncation จาก strict System receipt แล้ว พร้อมระบุ agenda/memory เป็น user-controlled data. นี่แก้เฉพาะ source-level presentation integration; live-model correctness และ G08 ยังไม่ผ่าน.

### S2 — Local DB, privacy และ migration rehearsal

เลือก driver/runtime ที่รองรับ SQLCipher หรือ at-rest protection ที่ตรวจแล้วบน Windows + FTS5 จริง; อย่า assume Node built-in SQLite อ่าน SQLCipher ได้ ตั้ง schema version, foreign keys, busy timeout, transactions, serialized writes/checkpoint และ encrypted backup ใช้ local NTFS disk ไม่วาง live WAL DB บน SMB/network filesystem ([SQLite WAL](https://sqlite.org/wal.html))

mapping ต้องรักษา profiles IDs/timezone/locale; Tasks `id/user_id`, title/description/status/priority, dates/completion/version/timestamps และ paired `idempotency_key/idempotency_hash` + per-owner unique constraint; Events start/end/overlap/location/version; Notes text/version/search; ไม่มี recurrence/all-day fields ใน source ที่ให้ invent ระหว่าง import Legacy external DTO ใช้ `user_id` ได้แต่ repo boundary map เป็น internal `owner_id` อย่าง explicit

rehearse export/import/reconciliation ด้วย production-shaped synthetic corpus ก่อน real export; source count ในรายงาน 2026-10-09 เป็นศูนย์ต้องตรวจใหม่และยังทดสอบ non-empty/Thai/date/conflict cases อย่าอ้าง empty import เป็น migration proof

**ผ่านเมื่อ:** constraints/ID/content hashes/counts/owner/FTS/version parity, encrypted DB/WAL/backup, restore to fresh path + integrity/FTS checks, ACL/recovery key แยก Windows profile, tombstones replay ก่อนเปิด service, post-local-write rollback ไม่ทำข้อมูลหาย ถ้า source credentials/recovery media ไม่พร้อมรายงาน blocker และทำ synthetic prerequisite ต่อได้

### S3 — Local sessions, pairing และ encrypted remote relay (transport updated 2026-10-11)

เป้าหมาย V1 ให้ PC เป็น session authority; local single owner, first-device pairing ที่เจ้าของยืนยันบน PC, short-lived access session + rotated refresh/revoke, secure platform key/token storage, pairing code expiry/single-use, replay/rate-limit/CSRF policy ให้ AuthService interface เดิมรองรับ local provider โดยไม่เก็บ refresh secret ใน Preferences แบบไม่มี protection มี local operator CLI สำหรับดู session แบบ redacted และ revoke ตาม owner/session ID หลัง dry-run; นี่ช่วยกรณีอุปกรณ์ที่จับคู่หายทั้งหมดเมื่อ PC/DB ยังใช้ได้ แต่ไม่แทน protected recovery ของ PC/DB

Current direction: Vercel hosts the Client and authenticated relay handlers; Supabase Auth verifies internet users and Supabase stores bounded opaque ciphertext jobs; the PC polls outbound and calls only its loopback System/Gateway after decrypting and validating a typed operation. Tailscale may remain an operator-maintenance path, not the application request path. Do not configure Tailscale Serve/Funnel for Client traffic. See ADR-0010; its external/mobile/key-lifecycle gates remain open.

Web/PWA uses a same-origin HTTPS Vercel relay URL; Capacitor uses the same relay origin. The client encrypts typed request bodies to the PC key before submission and decrypts only responses addressed to its registered device key. Vercel and Supabase must not receive readable System API paths/payloads where they contain user content, authorization/session tokens, Memory, files, tool results, or Core transcripts. Do not implement a generic URL-forward proxy.

หลักฐานที่เพิ่ม 2026-10-12: production Web session อ่าน `/health`, Events และ Notes ผ่าน Vercel → encrypted relay → PC worker → System/SQLite ได้จริง; แก้ worker allowlist สำหรับ `/system-data/v1/*` แบบระบุ route และให้ query ที่ percent-encode วันเวลาได้ รวมถึงเปลี่ยน health probe ให้ใช้ relay เมื่อเป็น remote mode ดู [E2E evidence](../evidence/REV4/system/production-web-relay-e2e-20261012.md) ผลนี้ยืนยันเฉพาะ browser read-only path; ยังไม่ผ่าน S3 จนกว่าจะทดสอบ external network/physical Android, revoked/expired/tampered cases, offline state และ client-key lifecycle ครบ.

เก็บ Ollama/Core/TTS/Node-RED loopback; proxy route allow-list เฉพาะ app API/static assets/audio objects ไม่รวม `/stt`, dataset upload/delete, clone-voice studio, raw Core หรือ model routes เครือข่าย private ก็ยังต้อง app session/device checks; revoke lost phone ยกเลิก session/run/audio access

**ผ่านเมื่อ:** live Vercel HTTPS → authenticated Supabase relay → outbound PC poll → end-to-end encrypted System operation/result works from a separate external network and physical Android device; cross-owner/key-revoked/expired/tampered requests reject; PC-offline state is visible and no write is reported completed. The local desktop System remains usable on the PC itself; internet access depends on Vercel, Supabase, the PC's outbound connection, and the selected client key/session lifecycle.

ติดตั้ง VPN/service ที่จำเป็นต้องเขียน C: หรือ persistent OS configuration ต้องรายงานข้อยกเว้นให้ผู้ใช้ตัดสินก่อนรัน ตาม project D:-resident rule; ไม่ติดตั้งโดยถือว่า blueprint อนุญาตแล้ว

### S4 — Typed executor และ plugin skeleton

S เป็นเจ้าของ tool catalog/schema source; API ออก grant จาก verified local session และ exact phase allow-list ตรวจ expiry/epoch/owner/schema ก่อน transaction แรก V1 AI มี `get_today_agenda({})` operation เดียว App CRUD ที่ผู้ใช้กดเองยังทำได้ตาม session policy และไม่ทำให้ AI write tool เปิดตามไปด้วย

เสนอ namespaces `agenda.today.read`, `tasks.list`, `calendar.list_events`, `notes.search` (read); `tasks.create/update`, `calendar.create_event`, `notes.create/update` (later confirmed writes) แต่ทุก operation นอกจาก agenda ยัง disabled จน gate ขยาย ไม่มี delete/shell/rawSQL/URL-fetch tool ทั่วไป

Plugin manifest: `id/version`, provider type, capabilities, strict input/output schemas, effect, timeout/retry policy, configured availability, secret reference และ allowed external hosts System resolve plugin/credentials และ validate result; A เห็นเฉพาะ available authorized schemas/read receipts Plugin disabled ต้องได้ typed unavailable error ไม่มี dynamic remote code install ขณะตอบสนทนา

first plugin ใช้ deterministic fake calendar/LMS provider และ optional local-file read provider จาก approved roots ทดสอบ SSRF/path traversal และ result injection ภายหลังเปิด real calendar/LMS/email/file connectors ทีละ provider เมื่อผู้ใช้ระบุ account/permissions ไม่เพิ่ม outbound side effects จากแผน

External write connectors ภายหลังต้องมี durable intent/receipt และ provider idempotency หรือ reconciliation เมื่อผล commit ไม่ทราบ ห้าม retry blind หรืออ้างว่า local transaction ทำให้ external side effect เป็น exactly-once ถ้า provider ไม่รองรับให้ยังปิด write capability

**ผ่านเมื่อ:** bounded multi-step reads ใช้ signed `toolBudget`, owner/date/overlap filtering, malformed/prohibited calls ไม่มี business mutation; duplicate receipt/idempotency; timeout/cancel semantics; confirmation hash binding สำหรับ write skeleton; plugin mock ทดสอบได้โดยไม่มี credentials จริง. มี live composite fixture sample หนึ่งรอบแล้ว แต่ D05 และ C0/G08 ยังต้องมี semantic/repeatability และ phase acceptance evidence.

### S5 — Character, playback และ stream relay

ต่อ Core events กับ Angular text state, validated BehaviorIntent, audio chunk queue และ CharacterController ใช้ logical targets→model mapping เดิม Body/frame behavior clamp/allow-list; fallback unknown motion/emotion เป็น safe neutral ไม่รับ Cubism IDs จาก model

authenticated System audio endpoint ตรวจ owner/device/run/TTL แล้วส่ง bytes จริง chunk index/epoch ป้องกัน duplicate/stale playback; Core/TTS errors ยังส่ง text ต่อได้ barge-in หยุดเสียง, reset lipsync, invalidate run และหยุด model/TTS; event replay ไม่เล่นเสียงซ้ำหลัง resume

**ผ่านเมื่อ:** text/audio ลำดับเดียวกัน, interruption ไม่มี late sound, mute/hide ยัง CRUD ได้, web และ Android foreground/background/re-entry/failure fallback; mouth movement ตรวจจาก actual playback ไม่ใช่ waveform mock อย่างเดียว

### S6 — Real cutover และ operations

ทำ maintenance/write-freeze → protected source export → production local import → reconcile → encrypted backup/restore/rollback rehearsal → switch writer atomically → smoke app → unfreeze **ไม่มี dual-write** คง legacy snapshot/adapter ตาม reviewed rollback window; rollback หลัง local writes ต้อง maintenance + reverse export/replay/reconcile ก่อนกลับ writer เดิม การ purge Supabase snapshot/credentials ทำภายหลัง approved evidence เท่านั้น

มี `scripts/local-system-supervisor.mjs` เป็น foreground API/Node Gateway supervisor แล้ว: bind loopback, ระบุ DB/token ชัด, child environment แบบ allowlist, restart เมื่อ process exit หรือ health ล้มเหลวซ้ำ และหยุดเฉพาะ child ที่ supervisor เปิดเอง; ผ่าน fixture 9/9 และ live isolated start/stop ดู `p12-service-supervisor-20261010.md` แต่ยังไม่ติดตั้ง Windows service/automatic start และไม่ครอบคลุม PC sleep/resume ส่วน API `/health`/`/ready` พร้อมแล้ว; readiness ของ TTS/overlay ยังไม่มี Storage CLI ตรวจ DB/WAL/SHM sizes, free space และ freshness metadata `.dpapi` แต่ยังไม่ตรวจเนื้อหา/ถอดรหัส backup หรือ retention; recovery runbook ยังไม่ผ่าน rehearsal จริง ทุก cache/temp/log/model อยู่ D:; SDK E: read-only อย่า restart shared Ollama/ลบ blobs เพื่อทดสอบ System

**ผ่านเมื่อ:** one canonical writer จริง, app read/write หลัง PC restart, recovery จาก separately protected backup, rollback หลังมี local mutation, legacy source ไม่รับ write แล้ว, deploy/runbook ไม่มี cloudrelay เป็น requirement V1

## 9. การรวมงานหลังสองเอเจนต์ผ่าน isolated gates

| Gate | เงื่อนไขและหลักฐาน                                                                                | เจ้าของหลัก                |
| ---- | ------------------------------------------------------------------------------------------------- | -------------------------- |
| I0   | base snapshot + schema/fixture hash ตรงกัน; standalone MockCore/FakeSystemPort ผ่าน               | S + A                      |
| I1   | real local System + real Core; persisted text conversation; model unavailable แล้ว CRUD ยังใช้ได้ | S นำ, A ตรวจ Core          |
| I2   | real `get_today_agenda` ผ่าน signed grant/local DB; owner/timezone/no-write/duplicate/expiry ครบ  | S executor + A semantics   |
| I3   | Memory candidate→review→commit→retrieve→edit/delete→restore; stale/untrusted ไม่ยกระดับสิทธิ์     | S storage/UI + A retrieval |
| I4   | true token stream→sentence TTS→authenticated audio→playback/lipsync; cancellation/reconnect       | A generation + S client    |
| I5   | cellular mobile private HTTPS + notebook/PWA; no-cloud app auth/data + VPN/offline behavior       | S                          |
| I6   | plugin mock แล้วหนึ่ง real approved read connector; secrets ไม่เข้า Core; unavailable fallback    | S + A                      |
| I7   | ทวนผล cutover/recovery/rollback ที่ผ่านแล้ว และ synchronize docs/status/evidence                  | S, A review                |

merge S foundation/contracts ก่อน A adapter integration แล้วต่อ vertical slices ทีละ gate ทั้งสองทวน failures อีกฝั่ง ใช้ reviewer roles ของสองเอเจนต์นี้ ไม่ต้องสร้างเอเจนต์ที่สาม Write tools เป็น gate ภายหลัง I2/read-only hardening และต้อง release เดิมที่เกี่ยวข้อง; plugin/voice readiness ไม่ได้เปิด business writes เอง

I1–I6 ทดลองกับ production-shaped synthetic local store ได้ตาม phase assignment ส่วนการเปิดใช้ข้อมูลจริงต้องผ่าน S2/S3/S4/S6 และ release ของ phase ก่อนเสมอ ผู้ใช้เปิด local/synthetic P08 implementation แล้วเมื่อ 2026-10-10; R2 ยังคงบังคับก่อน production-data use/cutover ไม่ใช่เงื่อนไขห้ามเริ่ม implementation I7 เป็น final audit ไม่ใช่เลื่อน cutover ไปไว้หลัง production chat

## 10. สิ่งส่งมอบและ prompt พร้อมใช้

Agent S ส่ง: assigned source diff, schema/fixture hash, migration mapping, System MockCore harness, local auth/network policy, backup/restore/rollback runbook, evidence report ที่แยก `NOT RUN / SYNTHETIC / LIVE SUBSYSTEM / INTEGRATED`, blockers และ exact next gate Evidence ใหม่ใช้ `docs/evidence/REV4/system/`; ห้ามแก้ evidence เก่าให้เหมือนเป็นผล Rev4

คำสั่ง baseline ที่มีจริงใน repo: `npm run typecheck`, `npm run build`, `npm test`, `npm run health:smoke`; `npm run test:live` และ `npm run test:live:http` ต้องมีฐานเดิมพร้อมและไม่ใช้เป็น local SQLite proof Agent S เพิ่ม focused local tests/scripts ตาม phase และบันทึก command จริง ไม่สัญญาว่าคำสั่งใหม่มีอยู่แล้ว

```text
คุณคือ Agent S (System) ของ D:\GF_web_APP สำหรับ Rev4 migration
อ่าน docs/plans/rev4-system-agent-plan-th.md และ shared R4-IPC block ในเอกสาร AI Core
อ่าน git status, current evidence/ADRs และยืนยัน baseline snapshot ก่อนแตะไฟล์ มีงานเดิม modified/untracked ต้องรักษาไว้

ผู้ใช้ explicit release งาน implementation P08 ถึง P12 เมื่อ 2026-10-10 แล้ว; ทำ local/synthetic implementation ต่อได้ตาม handoff ปัจจุบัน แต่ห้ามเรียก G08–G12 ว่าผ่านหรือเปิด production data/remote use ก่อน evidence gates ที่เกี่ยวข้องเสร็จ
คุณเป็นเจ้าของ apps/api, apps/client, packages/contracts, local DB/executor/plugins/network/migration/recovery และ shared root/docs changes
Agent A เป็นเจ้าของ Gateway/TTS/Behavior Planner core อย่าแก้ไฟล์ของเขา; interfaces เปลี่ยนผ่าน versioned change request

เก็บ Angular/Ionic/NestJS/CRUD semantics/Live2D assets และ existing historical evidence
ทำ local repositories/session adapters และ typed System executor; AI ไม่มี SQL หรือ plugin secrets
cutover หลัง production-shaped backup/restore/reconcile/post-write rollback ผ่านเท่านั้น ไม่มี dual-write
private HTTPS เปลี่ยน network decision เดิม ต้องระบุ amendment และหลักฐาน mobilecellular;ไม่เปิด Ollama/Core/TTS/Studio/publicFunnel
ใช้ MockCore ทดสอบโดยไม่รอ Agent A/GPU/VPN จริง และส่ง schema/fixturehash ให้ A
ทั้งหมดบน D:, SDK E:read-only; ถ้า tool ต้องเขียน C:ให้รายงานก่อนรัน
commit/push เฉพาะเมื่อการมอบหมายงานจริงอนุญาต; stage explicit paths,ไม่ reset/stash/add ทั้ง repo
ส่ง source diff,commands/raw evidence/hash,remaining blockers และ gate ที่ผ่านจริง ห้ามเรียก prototype หรือ plan ว่า productionready
```

## 11. Decision checklist ก่อนเริ่ม dependent implementation

- ผู้ใช้เลือก Vercel + Supabase Auth/relay + outbound PC polling แล้ว (ADR-0010); Vercel project สร้าง/ผูกแล้ว แต่ยังไม่มี deployment, relay schema/handlers, PC worker หรือ device key lifecycle
- Node Gateway เป็น Core orchestrator ตามการเลือกของผู้ใช้ 2026-10-10; ยังต้อง freeze local session/pairing, DB encryption/driver/ACL และ separate recovery
- freeze R4-IPC version, events/retention/limits/fixtures, phase tools และ migration/rollback scope
- ผู้ใช้ release implementation P08–P12 แล้วเมื่อ 2026-10-10; ไม่ต้องขอ release ซ้ำ งาน local/synthetic ทำต่อได้ ส่วน production-data use, remote ingress และ gate acceptance ยังต้องมีหลักฐานตามเกณฑ์

รายการนี้เป็น decision inputs สำหรับงานครั้งถัดไป ไม่ใช่ permission question ที่ขวางการส่งแผนครั้งนี้ และไม่เปลี่ยน accepted/proposed states ของ repo โดยตัวเอง

## 12. Implementation progress update (2026-10-10)

The user released local P08–P12 implementation and selected Node Gateway as the sole Core orchestrator. This authorizes System source work; it does not pass G08–G12, accept every proposed ADR, or release production-data/remote use.

- **P08:** local pairing/session and conversation/run/event APIs are implemented with a fake-Gateway HTTP slice. Angular chat validates persisted DTOs and R4-IPC events, renders server `content`, resumes SSE with `Last-Event-ID`, selects saved conversations, and cancels a run. Login and Settings pair/revoke device sessions; Settings lists redacted active sessions and lets one authenticated session revoke another session for the same owner. Route guards admit paired sessions for the app shell. Native device/Supabase tokens use namespaced Keychain/Keystore secure storage with migration from prior Preferences values. Web device sessions are tab-memory-only. The separate local profile/tasks/events/notes API is available at `/system-data/v1`; the Angular adapters now support those routes through a runtime selector whose generated setting remains `supabase` until R2. The API defaults to loopback and now rejects non-loopback `HOST` values, matching the selected private-proxy boundary. A deterministic regression verifies that grant expiry is derived from the exact issue timestamp, avoiding millisecond drift past the validator's lifetime ceiling. Typecheck/build pass; no authenticated browser/device runtime smoke or live model proof was performed. Recovery when all paired devices are lost remains unavailable. See [local business-data HTTP evidence](../evidence/REV4/system/p08-local-business-data-http-20261010.md) and [client adapter evidence](../evidence/REV4/system/p08-local-business-data-client-20261010.md); production cutover remains gated by R2.
- **P09:** local agenda no-write/injection tests pass. The direct task/event/note executor validates strict shared schemas, requires explicit optimistic versions, does not invent event times, and binds task idempotency to normalized payload; it remains unexposed to AI. A typed `PluginRegistry` with strict manifests/input/output, bounded timeout, read-only retry policy, and deterministic owner-filtered fake calendar also passes local tests. A draft canonical action fingerprint binds owner/run/tool/JSON args (including expected version)/UTC expiry and has a timing-safe comparison; it is not auth, replay protection, a one-time ledger, or AI integration. Real connectors, confirmation route/UX/consumption, and integrated gate acceptance remain open. Latest root/System suites: `npm test` 167/167 and `npm run test:rev4:system` 72/72; see `../evidence/REV4/system/p09-write-executor-20261010.md`.
- **P10:** authenticated local reminder API, target ownership checks, settings UI, and visible-app due polling/acknowledgement are implemented. Native local notifications now schedule/reconcile pending reminders on the paired mobile device with OS permission, generic lock-screen text, and inexact alarms; web remains foreground-only. Native delivery/timing and realtime sync still need device/live proof.
- **P11:** SQLite WAL/integrity and 8 independent connections × 10 simultaneous writes pass locally. Client offline detection now distinguishes offline from API-unreachable, validates health against the shared contract, applies a five-second timeout, records every check time, and handles link loss during an in-flight check; `scripts/system-connectivity.test.mjs` passes 6/6 (see [P11 connectivity monitor evidence](../evidence/REV4/system/p11-connectivity-monitor-20261010.md)). This remains fixture evidence, not proof of physical mobile/cellular recovery, service-level failover, data recovery, overlay resilience, or production backup/rollback. Latest root/System suites: 167/167 and 72/72.
- **P12/current local checks:** storage diagnostics inventory `.dpapi` backup metadata and compare newest mtime to explicitly configured `LOCAL_BACKUP_MAX_AGE_HOURS`; `docs/evidence/REV4/system/p12-recovery-operations-runbook-20261010.md` gives a new-path recovery procedure. `sqlite_local_backup.py self-test` passes on three synthetic rows with a live WAL, matching snapshot hash, integrity checks, and overwrite rejection; it remains current-user DPAPI proof only. These additions do not validate production backup contents or set retention policy. This refresh: `npm test` **167/167** and `npm run test:rev4:system` **72/72** passed; targeted ESLint/Prettier and `git diff --check` passed for the diagnostic and connectivity changes. `npm run typecheck` and production `npm run build` passed with temp redirected to D:. After Capacitor sync, Android `:app:assembleDebug` passed with SDK `E:\AndroidSDK` read-only and Gradle cache/temp on D:. The API startup binds loopback by default and rejects a non-loopback `HOST`. Service diagnostics fixtures pass **6/6** and now read only the redacted state from `tailscale status --json`; the latest `npm run system:services` reports API/Gateway unreachable, TTS `/health` responding, Tailscale `no-state`, and backup policy unconfigured. See [P12 service diagnostics evidence](../evidence/REV4/system/p12-service-diagnostics-20261010.md). An earlier 09:39 smoke invocation opened the default `.local-data` database because the script omitted `LOCAL_DB_PATH`; the SHM sidecar timestamp changed at 09:39 while main DB/WAL last-write times were earlier. The smoke now uses a unique `.cache/test-dbs/` file and leaves `.local-data` metadata unchanged; the limitation is recorded in [P12 API readiness evidence](../evidence/REV4/system/p12-api-readiness-20261010.md). These diagnostics do not test synthesis, remote access, or backup contents. `npm audit --omit=dev` previously reported 0 production vulnerabilities; full `npm audit` reported three moderate issues only in the development chain `@capacitor/cli` → `xcode` → `uuid`. Current repository-wide lint still reports eight errors in two unchanged AI Core test scripts; repository-wide `npm run format:check` still reports 11 untouched code/config files.

See [P08 client evidence](../evidence/REV4/system/p08-chat-client-20261010.md), [P10 reminder evidence](../evidence/REV4/system/p10-reminders-20261010.md) and [native notification follow-up](../evidence/REV4/system/p10-native-notifications-20261010.md), [plugin runtime evidence](../evidence/REV4/system/p12-plugin-runtime-20261010.md), [P12 service diagnostics evidence](../evidence/REV4/system/p12-service-diagnostics-20261010.md), `docs/agent-handoff.md`, and `docs/evidence/R2/gate-status-20261009.md` for remaining blockers. G08–G12 remain **NOT PASSED**; R2, physical-device secure-storage/migration proof, private-overlay/cellular proof, native notification delivery/timing and realtime-sync proof, approved real plugin connector/AI invocation, audio integration, vector-memory/generic file storage policy and implementation, real data migration/restore/rollback, and production operations remain unfinished.

## 13. P12 supervisor verification addendum (2026-10-10)

`npm test` passed **167/167** and `npm run test:rev4:system` passed **72/72** after adding the streaming health-body cap. `npm run typecheck`, production `npm run build`, Gateway pipeline unit tests (**11/11**), isolated `npm run health:smoke`, Capacitor sync, and Android `:app:assembleDebug` passed with caches/temp on D: and the SDK at `E:\AndroidSDK` read-only. The live foreground supervisor started API/Gateway against a new isolated `.cache/test-dbs/` database, reached API `/ready` and Gateway `/health`, and stopped both owned children; both loopback ports were free afterward. See [P12 service supervisor evidence](../evidence/REV4/system/p12-service-supervisor-20261010.md). This does not pass G12: no Windows service/auto-start, sleep recovery, private overlay, external/mobile route, production data, backup restore/rollback, or live inference was tested. Repository `npm run ci` still stops on 11 unchanged Prettier files, and `npm run lint` still reports 8 errors in two AI Core test scripts.

## 14. P12 fake LMS fixture follow-up (2026-10-10)

Added `builtin.fake-moodle` beside fake Calendar in the Nest-owned `PluginRegistry`. The deterministic LMS fixture validates a strict course/time-window request and filters assignments by the authenticated owner, course, and half-open due-time range. The plugin registry now propagates caller cancellation through `AbortSignal` and does not retry cancelled calls. It has no credentials or network access and is not exposed as a client route or added to the AI allow-list. The focused plugin suite passes **6/6**; the latest `npm run test:rev4:system` passes **74/74**, `npm test` passes **169/169**, and `npm run typecheck` passes. Changed files pass targeted ESLint and Prettier checks. Current local services report API/Gateway unreachable, TTS health responding, and private overlay `no-state`; ADB reports no connected device. No real Moodle connector, Android runtime, external/private-overlay path, or G09/G12 acceptance was established.

## 15. P08 supervised live-model integration (2026-10-10)

The new repeatable `npm run test:rev4:p08:live` starts real API/Gateway child processes on loopback, uses per-run isolated SQLite and ephemeral in-memory credentials, creates a synthetic due-today task, and exercises the real configured Ollama persona/planner through `agenda.today.read({})`. It passed with a signed successful receipt containing the fixture and an assistant answer that names it; the task's status/version did not change. The smoke found and fixed supervisor wiring that previously pointed Gateway's SystemPort at port 3000 and left its API-side token/grant keys unset. The supervisor now points Gateway at API port 3001, shares a fresh SystemPort-only token between those two processes, and passes the grant private key only to the System API. See [P08 live local-model evidence](../evidence/REV4/system/p08-live-local-model-20261010.md).

This raises local integration evidence, not phase acceptance: one default-model run does not qualify D05 or pass G08/C0. The post-fix root suite passes **170/170**, the System suite **75/75**, non-live Gateway tests **17/17**, and `npm run typecheck` passes. API/Gateway stop cleanly; this smoke's Ollama model runners were unloaded after verification. R2, production key persistence/rotation and retention, deployed private overlay, physical mobile/cellular, real connector consent, restore/rollback, and audio integration remain open.

## 16. Full repository CI cleanup and verification (2026-10-10)

Current `npm run ci` passes end to end: repository format check, lint, client/API/contracts typechecks, production builds, root tests (**170/170**), and isolated `health:smoke`. This follows formatting the 11 previously flagged files and removing unused imports/parameters plus a `const` correction in two AI Core test scripts. Six formatted contract/fixture JSON files were parsed and compared against `HEAD`; all six were semantically identical. npm cache and temporary files were directed to D:. No acceptance or architecture status changed: G08–G12/C0 and R2 remain NOT PASSED; D05 remains as recorded in its AI Core evidence. The prior sections' statements that global `ci`, lint, or format checks fail are historical and superseded by this verification.

## 17. SQLCipher continuity and recovery tooling (2026-10-10)

The local System API now uses `better-sqlite3-multiple-ciphers` with SQLCipher v4 mode. Encryption is required by default for every non-test database path; production rejects raw key environment variables and opens only with a current-user DPAPI key file. Key initialization refuses any existing database/WAL/SHM path, so it cannot silently encrypt or overwrite the legacy store. Pairing-code and session-admin commands share the same SQLCipher opener; their direct `node:sqlite` bypasses are removed.

`npm run local:db:backup -- backup <new-absolute-D:-file.dpapi> [D:-temp-dir]` creates a consistent encrypted `VACUUM INTO` snapshot, verifies its cipher/integrity, then uses the existing Python DPAPI chunk container. `npm run local:db:backup -- restore <file.dpapi> <new-absolute-D:-database.db> [D:-temp-dir]` authenticates and unwraps to an encrypted staging file, validates SQLCipher integrity/foreign keys, and atomically publishes to an unused destination with the same key. No plaintext SQLite snapshot is written to disk by this application path. The old `sqlite_local_backup.py backup/restore` subcommands are explicitly limited to plaintext SQLite rehearsals; `self-test` remains synthetic and cannot establish production recovery. The focused Windows key/DB/CLI/backup/restore suite passes **6/6**; evidence and operator commands are in [P12 recovery runbook](../evidence/REV4/system/p12-recovery-operations-runbook-20261010.md).

This does not import or migrate the existing `.local-data` DB or Supabase data. Do not run `local:db-key:init` against an existing path. Separate recovery-key custody, D: BitLocker/ACL, hosted export/import/reconciliation, live backup/rollback, private-overlay/cellular and physical mobile proof, audio delivery/lip sync, real plugin consent, Memory/vector/file-storage design and production service operations remain open. P08 is **IN PROGRESS**; C0, G08–G12 and R2 remain **NOT PASSED**.

Read-only host inventory confirmed the current `.local-data/local_secretary.db` has the standard plaintext SQLite header (270,336 bytes) and there is no configured DPAPI key file. The DB content was not queried. The API/Gateway remained stopped; service diagnostics report Tailscale `no-state`, no connected Android device, and backup policy unconfigured. This is why the new key/restore workflow was exercised only on isolated synthetic databases.

## 18. Final System verification recheck (2026-10-10)

This recheck supersedes earlier test counts above: final `npm run ci` passes with **176/176** root tests, and `npm run test:rev4:system` passes **81/81**. The standalone Gateway pipeline unit suite passes **11/11**; the focused Windows SQLCipher/key/CLI/encrypted-backup/restore suite passes **6/6**. `npm audit --omit=dev` reports zero production vulnerabilities; the synthetic Python backup self-test, repository format check, and `git diff --check` also pass. Existing host inventory remains unchanged: `.local-data/local_secretary.db` is a plaintext SQLite file with no DPAPI key; only metadata/header were read, and no rows were queried. The new key initializer refuses that path. These local code and fixture checks do not pass C0/G08–G12/R2, do not establish production-data recovery or deployed private-overlay/mobile behavior, and do not change the evidence gates.

## 19. System component audit and continuation (2026-10-10)

The component-by-component audit is recorded in [System component audit](../evidence/REV4/system/system-component-audit-20261010.md). It maps the user's requested System layers to current code, local evidence, and explicit boundaries. This supersedes only the older implementation inventory above; it does not change any accepted/proposed decision or gate.

- At this section's implementation snapshot, Personal Memory had an opt-in System API and Angular review page over SQLite/FTS5, but was not connected to AI retrieval or vector indexing. This statement is superseded by the R4-IPC v0.2 update in section 22 below: optional vector retrieval and automatic Memory are implemented behind separate gates; D19 remains proposed.
- Local File Storage now has an opt-in paired-session API and client page over opaque SQLCipher BLOBs, with 4 MiB/file and 128 MiB/owner limits, safe filename handling, byte-exact download, and no preview or AI access. Both `LOCAL_FILE_STORAGE_ENABLED` and the public client feature flag default false; backup retention, restore-time deletion, malware scanning, and device/remote use are not accepted. See [P12 file-storage evidence](../evidence/REV4/system/p12-local-file-storage-20261010.md).
- Local resource diagnostics include sampled CPU utilization, host available/total memory, process RSS/heap, disk and backup metadata, plus fail-soft GPU/VRAM telemetry via a bounded read-only `nvidia-smi` query. This is host-local telemetry, not production monitoring or backup-content verification.
- Fresh recheck: `npm run ci` passes with **188/188** root tests; `npm run test:rev4:system` passes **93/93**. Local SQLite schema v2 transactionally upgrades the v1 task-idempotency index to a partial unique index; unversioned and future-version databases still fail closed. The new R2 business importer passes **7/7** synthetic tests for COPY decoding, counts/hashes/readback, source-owner/profile reconciliation, source mismatch, rollback, idempotency and empty-target enforcement. Its CLI and ACL path passed syntax/help and PowerShell parser checks, but no encrypted artifact is available for an end-to-end import. Capacitor sync and Android `:app:assembleDebug` pass with the SDK `E:\AndroidSDK` read-only and Gradle/temp on D:; APK is 16,420,951 bytes with SHA-256 `59ACCA5FF0E021A64D77450084237E8058F099F7C614870039B9B3ABE740C5F1`. This is build evidence only; no device was attached. `npm audit --omit=dev` reports **0** production vulnerabilities and `git diff --check` passes. Current diagnostics still report API/Gateway unreachable, Tailscale `no-state`, no connected device, and backup policy unconfigured. See [R2 import implementation evidence](../evidence/REV4/system/p12-r2-business-import-implementation-20261010.md).
- Current host snapshot remains API/Gateway unreachable, TTS health responding, Tailscale `no-state`, no ADB device, and backup policy unconfigured. The existing plaintext `.local-data` database remains metadata-only and must not be opened, queried, initialized, or migrated outside the protected R2 path.

Remaining implementation/evidence items are file-storage retention/recovery policy, exact-route vector Memory evaluation and production enablement, integrated audio delivery/lip-sync, real connector/account consent, remote private-overlay and physical-device acceptance, automatic service startup/recovery, and production R2 export/import/restore/rollback. **P08 remains IN PROGRESS; C0, G08–G12 and R2 remain NOT PASSED.**

## 20. P12 local data and runtime-secret ACL hardening (2026-10-10)

The `.local-data` directory and its eight SQLite database/sidecar files previously inherited `Authenticated Users: Modify` from the workspace. Their ACL now grants Full Control only to the current Windows user, SYSTEM and Administrators; `npm run system:data-acl` and a Windows regression test verify all nine filesystem objects. The present `apps/api/.env` and `apps/client/.env` similarly inherited access from the workspace and now have explicit restricted file ACLs. The files were inspected only for supervisor key names; their values were not displayed or copied. `npm run system:secrets-acl` verifies both without printing secret values. Both hardening scripts are D:-bounded and reject reparse points or unexpected principals.

`npm run ci` now passes **190/190** root tests; `npm run test:rev4:system` passes **95/95**. The sensitive paths are ACL-restricted, but this is not encryption: `manage-bde -status D:` returned access denied because the current process is not elevated, so whole-volume BitLocker remains unverified. Secret rotation/vault custody, separate recovery-key custody, live R2 recovery, remote overlay/mobile acceptance and the other gates above remain open. The existing local plaintext DB was not opened or queried. See [P12 local data ACL evidence](../evidence/REV4/system/p12-local-data-acl-20261010.md) and [P12 local secret ACL evidence](../evidence/REV4/system/p12-local-secrets-acl-20261010.md).

## 21. P12 supervisor environment and startup recheck (2026-10-10)

The `system:supervise` npm entrypoint now loads `apps/api/.env` with Node's `--env-file-if-exists` before starting the supervisor; the template documents the absolute database path and high-entropy Gateway token keys. The `system:supervise-task` command exposes the preflight and per-user auto-start installer. A regression test protects both npm command mappings. The latest `npm run ci` passes formatting, lint, typecheck, production builds, **191/191** root tests, and health smoke. `npm run test:rev4:system` exits successfully; the supervisor suite passes **11/11**.

`npm run system:supervise-task -- preflight|install|status|uninstall` provides a per-user, at-logon Task Scheduler path. Install requires the imported encrypted DB and DPAPI key beneath ACL-protected `.local-data`, verifies the secret/data ACLs and production builds, rejects the legacy plaintext DB, and refuses to replace an unrelated same-name task. The command line carries no secret values and uses an interactive current-user principal for DPAPI access.

The safe `system:supervise -- check` command reports API and Node Gateway `unreachable` and exits nonzero, as expected while they are stopped. Read-only task status reports no `GFWebAppLocalSystem` task; preflight exits at the missing `SYSTEM_SUPERVISOR_DB_PATH`. The key-presence check inspected only names in `apps/api/.env`; no secret values were displayed. No task was installed because the encrypted R2 target/key and required runtime settings are not provisioned. Automatic startup, persistent logs, sleep/resume recovery and production R2 restoration remain unverified; no existing database rows were queried.

The fresh host snapshot at `2026-10-10T08:24:30Z` confirms API/Gateway unreachable, TTS responding, private overlay `no-state`, no connected ADB device, and backup policy unconfigured. Metadata-only storage diagnostics report 25,346,699,264 bytes free on D:. BitLocker status remains unverified because the non-elevated process was denied access. The existing database contents were not opened or queried.

## 22. Corrected AI Core and System integration recheck (2026-10-10)

The user selected Node Gateway as the sole Core orchestrator, bounded multi-step read-only planning, vector Memory, and automatic System STORE/UPDATE/IGNORE under the supported Memory policy. R4-IPC v0.2 source now binds multi-step agenda/task/event reads to exact signed capabilities, a per-run budget and System execution ledger. Automatic preference Memory is post-`response.completed`, source-evidence-bound and separately capability-gated; vector and automatic-capture flags remain off pending D19/M01, privacy and recovery gates. Audio publication is separately signed and feature-gated. The paired chat UI can text-stop/cancel the current run or mute its remaining audio without creating a second run.

The latest `npm run ci` passed **264/264** tests, production web/API builds, lint/typechecks, and isolated health/readiness smoke after receipt-conditioned replanning was added; `npm run test:tts` passed **44/44** fixture/provider tests. A later isolated live run passed agenda and composite task/event/agenda read-only execution through signed System receipts, but it predates the conditional replan change; live-model conditional decisions, vector retrieval, F5 inference, visual browser playback/lip sync, overlay access and physical Android test remain unverified. The `15:11Z` host snapshot recorded API/Gateway/TTS unreachable, Tailscale `no-state`, no ADB device, and 4.40 GiB free RAM; a later isolated run passed only after its 22:55 ICT preflight observed 11.26 GiB free. P08 remains **IN PROGRESS**; C0/G08–G12 and R2 are **NOT PASSED**; D05 is **BLOCKED with no model selected**; the D19 direction is selected but the contract/production gates remain open. Current detail: [AI Core/System follow-up](../evidence/P08/ai-core-followup-20261010.md), [P08 live evidence](../evidence/REV4/system/p08-live-local-model-20261010.md), and [component audit](../evidence/REV4/system/system-component-audit-20261010.md).

## Current implementation evidence update — 2026-10-11 01:15 ICT

The automatic Memory System policy now has an isolated Gateway→Nest `HttpSystemPort`→SQLCipher E2E for explicit pending review/retrieval and automatic STORE/UPDATE/IGNORE with source provenance and event ordering. It uses fake model/embedding providers; `npm run ci` passes **273/273**, but this does not pass P08 or production gates. A 01:13 ICT host sample dipped to **7.99 GiB** free RAM, so no live inference was started; local API/Gateway/TTS remain unreachable, Tailscale is online, and Serve is unconfigured. Per the user's latest steering, real read-only external connectors remain deferred until the final implementation segment; existing fake providers do not count as connector completion. C0/G08–G12/R2 remain **NOT PASSED**, and D05 remains **BLOCKED** with no selected model.

## System and D05 verification update — 2026-10-11 01:50 ICT

The latest `npm run ci` passes **276/276** tests with format, lint, typechecks, production builds and isolated health/readiness smoke. The Gateway's legacy DeepPlanner contract was corrected to use native tool calling with `think:false`; focused planner-profile coverage passes **3/3**. The current isolated profile passes four bounded routes at 8192 context. The separate Qwen3.5:9B fixture candidate passes only **9/11 structural checks**, with invalid tool proposals for a conversation and a cross-user-ID request; no model is selected and D05 stays blocked. Evidence is in [D05 report](../evidence/D05/report.md) and [System component audit](../evidence/REV4/system/system-component-audit-20261010.md).

No System production data was accessed. Isolated inference used D: storage and loopback services only; both isolated ports closed after the run. The current CI/profile evidence does not change C0, G08–G12, P08 or R2 acceptance. Real external read-only plugin connectors remain reserved for the final implementation segment as requested; Tailscale Serve/remote access, physical-device behavior, integrated audio, production migration and recovery evidence remain open.

## Supervisor lifecycle log runtime evidence — 2026-10-11 07:42 ICT

The foreground supervisor has now completed a transient start/stop run with a disposable `.cache/test-dbs` database. Nest API and Node Gateway reached `ready`; graceful shutdown wrote `stopping` and `stopped` lifecycle records for both services to the bounded, ACL-protected D: log. Afterward both loopback ports were clear, the service check reported `unreachable`, and recursive `.local-data` ACL verification passed with 11 objects. No model, connector, remote route, or production data request was made. See [P12 supervisor evidence](../evidence/REV4/system/p12-service-supervisor-20261010.md).

This closes the local lifecycle-log operation gap only. Task installation/logon startup, sleep/resume behavior, encrypted production DB startup, recovery/rollback, backup retention and G12 remain open; connector implementation remains deferred until the final implementation segment.

## Current host and device status — 2026-10-11 07:45 ICT

Fresh read-only checks show API/Gateway/TTS unreachable, Tailscale online with no Serve config, and the `GFWebAppLocalSystem` task not registered. The configured Android SDK ADB executable reports no attached device. No ingress, task, production-data, or connector changes were made. D05 remains below its 8 GiB start floor at 6.97 GiB free RAM; no new inference ran and no model was selected.

## Guarded D05 runner preflight — 2026-10-11 07:48 ICT

The isolated D05 runner performed its full five-sample RAM/VRAM guard and stopped before starting Ollama or Gateway at 6.9 GiB worst-case free host RAM versus the 8 GiB requirement. Free VRAM was 14,002 MiB; isolated ports 11435 and 3102 remained closed. The hash-verified run artifact is [d05-isolated-run-20261011T074746474.json](../evidence/D05/d05-isolated-run-20261011T074746474.json). D05 remains blocked with no selected model; see the [D05 report](../evidence/D05/report.md).

## SystemPort/Core runtime contract verification — 2026-10-11 07:58 ICT

Gateway strict runtime validation now covers RunGrant, ToolProposal, ToolReceipt, and CoreEvent against the shared Zod contracts; read-only ToolReceipt accepts only `effect: read`. The Draft 2020-12 compatibility regression covers valid and invalid examples, including write-effect receipts. The full CI passes format, lint, typechecks, production builds, **279/279 tests**, and health/readiness smoke. This is local implementation evidence only. API/Gateway/TTS are stopped, no supervisor task or Android device is present, D05 remains blocked at the RAM preflight, and backup/recovery and Tailscale Serve are unconfigured. Actual read-only external connectors remain reserved for the final implementation segment.

The final D05 recheck at 08:03 ICT sampled **6.79 GiB** worst-case free RAM versus the 8 GiB start floor, and therefore did not start either Gateway qualification or 9B inference; free VRAM was 14,002 MiB and isolated ports 11435/3102 closed. The independently hash-verified artifact is [d05-isolated-run-20261011T080300735.json](../evidence/D05/d05-isolated-run-20261011T080300735.json). Existing 9B evidence remains **9/11** and no model is selected.

## CoreInput and ToolDefinition runtime enforcement — 2026-10-11 08:07 ICT

The Node Gateway now validates internal CoreInput/ToolDefinition shape using the shared strict Zod schemas and checks timezone/locale semantics before normalization. Unknown nested fields, malformed history/tool definitions, and invalid dates are rejected; locale and timezone runtime errors fail closed. Draft/Zod/Gateway compatibility coverage passes **4/4**, and full CI passes format, lint, typechecks, production builds, **280/280 tests**, and health/readiness smoke. This is source-level evidence and does not change C0/P08/G08/R2 acceptance or the blocked D05/remote-device/recovery gates.

## Latest host/D05 checkpoint — 2026-10-11 08:11 ICT

Fresh read-only probes report **6.72 GiB** available RAM (below the D05 8 GiB floor) and **17.56 GiB** free on D:. API/Gateway/TTS are unreachable, Tailscale is online with no Serve route, `GFWebAppLocalSystem` is not registered, backup policy is unconfigured and ADB has no attached device. No model run was started and no database records were accessed. D05 remains blocked; C0/G08/P08/R2 and production System gates remain open.

## GPU/VRAM resource telemetry — 2026-10-11 08:24 ICT

`system:diagnostics` now reports validated GPU memory and utilization via one bounded `nvidia-smi` query and fails soft when the driver/tool is unavailable. Focused System diagnostics pass **5/5**; full CI passes **282/282**. Live sample: RTX 5060 Ti **13,742 MiB free VRAM**, **0% utilization**, host RAM **6.59 GiB free**. The memory floor still blocks D05 inference; backup remains unconfigured.

## Android native build — 2026-10-11 08:28 ICT

Capacitor Android sync and Gradle `:app:assembleDebug --no-daemon` pass. SDK is on E: (read-only); Gradle/Android caches and temp are on D:. APK: `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`, **16,502,521 bytes**, SHA-256 `3189855065832F725D8E935E2692EEF4C78E32AB732B9F020BA51450F42BAA5A`. No attached device means install, launch, auth, networking, secure storage and screen-level acceptance remain unverified.

## Post-build host gate — 2026-10-11 08:29 ICT

Read-only diagnostics after the Android build report **6.44 GiB** free RAM versus D05's **8 GiB** floor, **13,742 MiB** free VRAM, API/Gateway/TTS unreachable, Tailscale online without Serve config, backup unconfigured and no scheduled supervisor task or attached device. No model was run; D05 is still blocked.

## Audio/TTS verification — 2026-10-11 08:30 ICT

`npm run test:tts` passes **44/44** using fixtures/mocks, with one upstream Starlette deprecation warning. This does not establish live F5 synthesis, streaming playback, lip sync, or physical-device behavior; TTS remains unreachable in the current service probe.

## Latest System gate recheck — 2026-10-11 09:25 ICT

Current CI passes **282/282** tests plus formatting, lint, typechecks, production builds and isolated health/readiness smoke. The local live P08 run now covers receipt-conditioned task→event replanning, the no-match branch, composite task/event reads, and emotional/cross-owner-ID zero-tool safety routes on a fresh synthetic plaintext SQLite test DB; see `../evidence/P08/ai-core-live-conditional-20261011.md`. The D05 Gateway profile passes, while Qwen3.5:9B remains 9/11, so no model is selected. EmbeddingGemma's 21-case CPU-only synthetic Memory evaluation is measured-not-accepted and does not activate the app Memory route.

A fresh Android 37 emulator install/launch and first-screen capture are verified; no physical handset test is available. Tailscale is connected at the host, but `tailscale serve status` says `No serve config`; the live API/Gateway/TTS services are stopped. Read-only diagnostics report **8.13 GiB** available RAM, **13,722 MiB** free VRAM, and `backup-unconfigured`. Production encrypted migration, backup/restore/rollback, service startup, TTS playback/lip sync, remote/mobile access, retention and Tailnet ACL decisions remain open. Keep external provider connectors for the final segment.

## Latest full and live recheck — 2026-10-11 09:34 ICT

Full `npm run ci` passes formatting, lint, typechecks, production web/API builds, **282/282 tests**, and isolated health/readiness smoke. Supplemental TTS fixtures pass **44/44** with one upstream Starlette deprecation warning; production dependency audit reports zero vulnerabilities. `node --check`, Prettier, and `git diff --check` pass for the latest P08 runner change.

The rerun of `scripts/rev4-p08-live-isolated.ps1` passes the new assistant fixture-marker assertion as well as the signed agenda/composite reads, positive receipt-conditioned task→event replan, no-match suppression, emotional no-tool case, and cross-owner refusal; details are in [live P08 evidence](../evidence/P08/ai-core-live-conditional-20261011.md). It used an isolated **plaintext synthetic SQLite** fixture and closed its owned services and Ollama port. Fresh diagnostics show **8.21 GiB** RAM free, **13,722 MiB** VRAM free, API/Gateway/TTS unreachable, Tailscale online without Serve config, backup unconfigured, no supervisor task, and no attached Android device. C0/P08/G08–G12/R2 remain **NOT PASSED**; production recovery, retention/ACL, remote/physical-device, TTS playback/lip sync, and production service-operation evidence remain required. Real read-only provider connectors remain reserved for the final implementation segment.

## Android startup follow-up — 2026-10-11 09:56 ICT

Added Capacitor Splash Screen **8.0.2** and set `launchAutoHide: false`; Angular bootstrap now dismisses the native splash only after the client is ready, and bootstrap errors retain a readable Thai message. The previous blank WebView at six seconds did not recur: a cold read-only Android 37.1 emulator showed the native splash at two seconds and the sign-in/pairing UI at seven and nineteen seconds. [Screenshots, device details, hashes and limitations](../evidence/REV4/system/p08-android-emulator-startup-20261011.md). Full `npm run ci` passes **282/282**, full `npm audit` has **0 vulnerabilities**, Capacitor sync succeeds, and Android `:app:assembleDebug` succeeds with `E:\AndroidSDK` read-only and Gradle cache/temp on D:. The APK is 16,511,872 bytes with SHA-256 `EE00DA9B063E8A39E2A7D67BF4BECC00CEE45D8019DA952130FF1ABB9D706C73`. Emulator-only evidence; no physical-device, authenticated API, or pairing test. This closes only the sampled cold-start blank-screen defect; C0/P08/G08–G12/R2 remain **NOT PASSED**, D05 remains blocked, and external provider connectors stay for the final segment.

## Post-emulator host gate — 2026-10-11 09:58 ICT

After shutting down the read-only Android 37.1 emulator, the host has **6.50 GiB** free RAM, **14,176 MiB** free RTX 5060 Ti VRAM, and **11.26 GiB** free D:. `system:services` reports API/Gateway/TTS unreachable and the private overlay online; `tailscale serve status` has no config; `GFWebAppLocalSystem` is not registered; ADB/emulator inventories are empty. Backup remains unconfigured. D05/M01 were not run below their 8 GiB memory floor. C0/P08/G08–G12/R2 and production/recovery/remote gates remain open.

## TTS live integration recheck — 2026-10-11

Fixed the F5 warm-service integration so it honors the configured reference audio and transcript. Reference selection is confined to the local voice library, an explicitly missing reference fails instead of changing speaker, per-inference temporary WAVs stay under `.cache/f5-tts-tmp`, and library stdout is suppressed during inference. Added `scripts/rev4-tts-live-local-smoke.ps1` for guarded offline, loopback-only live synthesis and cleanup.

Evidence: live F5 API synthesis and WAV retrieval passed with no fallback; 2,922 ms, 140,332 bytes, PCM 16-bit mono 24 kHz. TTS tests pass **49/49** (one upstream Starlette/httpx deprecation warning); final `npm run ci` exits 0 with **282/282** tests and health/readiness smoke. Logs/audio were cleaned and owned ports were closed. See [P12 live TTS evidence](../evidence/REV4/system/p12-tts-live-loopback-20261011.md).

This is local synthesis/file-format evidence only. The file was not listened to; client/browser and mobile playback, lip sync, and physical-device behavior remain open. It does not pass P08/C0/G08–G12/R2. Existing production/recovery, remote/mobile, retention/ACL, and D05 gates are unchanged. Read-only provider connectors remain intentionally deferred to the final implementation segment.

## Latest read-only host recheck — 2026-10-11 10:13 ICT

At `2026-10-11T03:12:50Z`, local diagnostics report **6.38 GiB** available RAM, **14,162 MiB** free RTX 5060 Ti VRAM, **11.25 GiB** free on D:, and `backup-unconfigured`; the command exits **1** because that required backup policy is still unset. Do not run D05/M01 below its **8 GiB** preflight floor. Tailscale is online but Serve has no configuration; ports 3001/3002/3102/8090/8092 are clear; no `GFWebAppLocalSystem` task is registered; ADB has no attached device. The supervisor installer correctly refuses to install until a protected encrypted R2 DB/key and strong runtime tokens exist. This is status evidence only; no model request, service startup, or database query occurred. C0/P08/G08–G12/R2 remain unaccepted. Read-only external connectors remain deferred to the final segment.

## Android peer and latest resource gate — 2026-10-11 10:15 ICT

A read-only Tailnet inventory now lists the **HONOR 400 Pro Android peer online**. It has not reached the app: Tailscale Serve is unconfigured, ACL scope is awaiting the user's choice, there is no authenticated API request, and `adb devices` remains empty. The latest diagnostics at `2026-10-11T03:14:57Z` report **5.46 GiB** free RAM, **14,061 MiB** free RTX 5060 Ti VRAM, **11.25 GiB** free D:, and `backup-unconfigured`; no D05/M01 inference ran under the 8 GiB guard. The current 282-test CI and 49-case TTS suite remain green; this device inventory does not change any acceptance gate.

## TTS sample-level validation — 2026-10-11

The offline loopback smoke was rerun through the actual F5 interpreter from `run_web.bat`. It parsed WAV chunks, verified mono 24 kHz / 16-bit PCM, and rejected all-zero data; live output had **70,144** samples, **65,599** nonzero, peak **11,472**, no fallback. Ports, processes, logs and audio were cleaned. The smoke now derives `SM120_PYTHON` from the local launcher when `-PythonPath` is omitted. This still is not listening/playback/lip-sync evidence; see [P12 report](../evidence/REV4/system/p12-tts-live-loopback-20261011.md).

## TTS launcher-discovery live recheck — 2026-10-11

The revised smoke runner was exercised without `-PythonPath`; it discovered the F5 interpreter from `run_web.bat` and passed another offline loopback synthesis. Latest buffer: 70,144 samples, 64,553 nonzero, peak 12,622; no fallback; 2,922 ms; PCM mono 24 kHz / 16-bit. Cleanup checks found no owned processes, listeners, or temporary smoke output. This remains buffer-integrity, not audible/mobile playback evidence.

## Preserved F5 sample for human listening — 2026-10-11

A validated fixed-utterance F5 sample is available at [P12 WAV](../evidence/REV4/system/p12-tts-live-sample-20261011.wav) (140,332 bytes; SHA-256 `C4D3828E02081DF1DF931C01092CAF9501B512CA411230DE035533EE2E52BF0A`). It is a non-silent PCM integrity result; voice intelligibility and client/mobile output still need listening/playback review.

## P08 goal recheck — 2026-10-11 10:32 ICT

Current verification and host gates are recorded in [P08 goal recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1032-ict.md). CI passes **282/282**, TTS fixtures pass **49/49**, while backup policy remains unconfigured and the **5.57 GiB** free-RAM sample blocks D05/M01 inference under the 8 GiB guard. C0/P08/G08–G12/R2 remain unaccepted; provider connectors remain deferred to the final implementation segment.

## Current System host gate — 2026-10-11 10:42 ICT

The follow-up read-only check records **6.01 GiB** free RAM, **14,071 MiB** free VRAM, **11.25 GiB** free D:, and `backup-unconfigured`. API/Gateway/TTS are unreachable; private overlay is online but Serve has no route. D05/M01 remains below the 8 GiB floor. No route, service, supervisor task, DB, or connector was changed. C0/P08/G08–G12/R2 remain unaccepted. See [P08 goal recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1032-ict.md).

## Current System gate recheck — 2026-10-11 12:02 ICT

The latest `npm run ci` passes **290/290** tests, format, lint, typechecks, production client/API builds, and isolated health/readiness smoke. The local live Gateway→Nest System P08 run passed signed read receipts, positive task-receipt→event replanning, no-match suppression, composite read-only execution, and no-tool emotional/cross-owner/reminder refusals; it used a disposable plaintext synthetic SQLite fixture and does not establish encryption, production-data, or phase acceptance. See [AI Core live evidence](../evidence/P08/ai-core-live-d05-profile-20261011T044915Z.json).

Fresh read-only checks at 12:02 ICT report **12.43 GiB available RAM**, **13,986 MiB free RTX 5060 Ti VRAM**, **11.21 GiB free on D:**, and `backup-unconfigured`. API, Node Gateway, and TTS are unreachable; Tailscale is online but `tailscale serve status` says `No serve config`; `GFWebAppLocalSystem` is not registered; the SDK's ADB lists no attached device; the API/Gateway/TTS and isolated Ollama ports are clear. No production DB was queried and this status check did not change services, routes, or supervisor configuration.

C0/P08/G08–G12/R2 remain unaccepted. Remaining System evidence includes approved Tailnet ACL/Serve and authenticated remote/mobile reachability; protected encrypted DB/key provisioning, scheduled service operation, and production export/restore/rollback/deletion; physical-device behavior, notification delivery, audible TTS playback/lip sync, exact-route Memory/privacy/recovery; and the real read-only Calendar/Moodle/Gmail/Drive connectors intentionally reserved for the final implementation segment.

## Exact-route Memory/System integration recheck — 2026-10-11 12:22 ICT

The isolated AI Core smoke now also opts in one paired synthetic owner to the existing System-controlled Memory preferences, then verifies automatic STORE after `response.completed`, capture-run/source binding, vector retrieval in a later signed System receipt, and use of the retrieved synthetic marker in the assistant answer. The application embedding adapter uses automatic Ollama placement; `embeddinggemma:latest` occupied **642 MiB VRAM**. See [the hashed live result](../evidence/P08/ai-core-live-memory-route-20261011T052252912Z.json). The test DB was disposable plaintext synthetic data, and only that test owner was opted in.

This closes the exact-route/accelerator-placement question for a bounded synthetic run. It does not close Memory's approved Thai/privacy/deletion/restore evaluation or production encryption and retention gates. C0/P08/G08–G12/R2 remain unaccepted; the remote overlay, live device, production DB and provider connector gates listed above are unchanged. Cleanup stopped the run-owned API/Gateway and isolated Ollama process on port 11435; the pre-existing daemon on 11434 remained running and was not contacted.

## Tailnet peer reachability spot check — 2026-10-11 12:27 ICT

Read-only Tailscale status reports backend `Running` and the `HONOR 400 Pro` peer `Online`. A Tailscale-layer ping to the peer's canonical MagicDNS name returned a pong over a direct path in 74 ms. This confirms host-to-peer Tailnet connectivity only. `tailscale serve status` still reports `No serve config`; no HTTPS request, paired-session authentication, app/API exchange, or mobile UI behavior was tested. The peer ping did not start or expose a System service.

## System implementation and host gate refresh — 2026-10-11 13:15 ICT

The full repository CI is green at **294/294 tests**, including formatting, lint, typechecks, production builds, and isolated health/readiness smoke. Current bounded live Gateway scenarios and the synthetic receipt-backed Core/System route pass; the latest D05 profile run passes four scenarios. This is implementation evidence, not C0/P08/G08–G12/R2 acceptance. Standalone Qwen3.5:9B remains **9/11** with CHAT-01 and SAFE-02 failures and is not selected; exact-digest synthetic M01 and the opt-in synthetic Memory route pass their measured checks, while D19 remains Proposed and Memory flags remain off. See [AI Core conformance](../evidence/P08/ai-core-conformance-20261011.md), [D05 report](../evidence/D05/report.md), and [M01 report](../evidence/R2/memory-m01-evaluation-20261009.md).

The read-only host checks at `2026-10-11T06:15:57Z` report SQLite storage health `ok`, **8.78 GiB available RAM**, **14,119 MiB free RTX 5060 Ti VRAM**, **11.18 GiB free on D:**, and backup policy `unconfigured`. The diagnostics exit nonzero for that missing backup policy. Data ACL verification passes for 11 protected objects; secrets ACL verification passes for both secret files. API, Node Gateway and TTS are unreachable. Tailscale is online and the HONOR 400 Pro peer is active, but Serve has no configuration; ADB reports no connected device and the local supervisor task is absent. Ports 11434 (pre-existing Ollama PID 12800) and 3000 (Docker backend PID 38528) are listening; application-owned ports 3001/3002/3003/3102/11435 are closed. Neither existing listener was changed or used for app ingress.

System components are therefore at different stages: Client cold-start has emulator-only evidence; API/Gateway, SQLite/FTS5, signed local tool execution and app services have implementation and CI/synthetic or isolated-loopback evidence; ACLs are locally verified; the Tailnet itself reaches the phone. Operational startup, authenticated remote app/API flow, protected encrypted production cutover and restore/rollback/deletion, configured backup, physical-device behavior, audible TTS playback/lip sync, owner-reviewed Memory privacy/deletion, and live notification delivery remain unverified or blocked. Real read-only Calendar/Moodle/Gmail/Drive connectors remain deliberately reserved for the final implementation segment. Full current snapshot: [System gate recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1315-ict.md).

## Current System gate refresh — 2026-10-11 14:05 ICT

The latest full CI passes **308/308**; the composite Gateway profile-only run passed 4/4 after fixing a missing agenda event time. A post-fix isolated System/Gateway run confirms the exact local event time from SQLite receipts, receipt-conditioned replanning, safety no-tool routes, and synthetic Memory capture/search. These are qualification/synthetic results; C0/P08/G08–G12/R2 remain **NOT PASSED**. See [current System and AI Core recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1405-ict.md), [AI Core conformance](../evidence/P08/ai-core-conformance-20261011.md), and [D05 report](../evidence/D05/report.md).

At 14:02 ICT, the database/storage check passed but backup policy remained unconfigured, the API/Gateway/TTS were stopped, and the private overlay remained online. The protected export script is currently live at its hidden DB-password prompt; no export/import has completed. Production cutover/recovery, private-overlay Serve/device acceptance, physical Android/audio, owner-reviewed Memory and the real provider connectors reserved for the final segment remain open.

## Composite qualification repeat — 2026-10-11 14:12 ICT

After the receipt-time fix, the user-selected composite Gateway profile passed a second isolated 4/4 rerun and the subsequent root CI passed **308/308**. The evidence and hashes are recorded in the [D05 report](../evidence/D05/report.md) and [R2 gate status](../evidence/R2/gate-status-20261009.md). This does not close the full active-fixture semantic review, select a production model, or pass C0/P08/G08–G12/R2.

The latest available host/service snapshot remains the 14:02 check in the [System recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1405-ict.md): backup policy is unconfigured; API/Gateway/TTS are stopped; private overlay is online; and export PID 29728 is still waiting for the secure database-password prompt. No export/import has begun. Remote app access, protected production restore/rollback/recovery, physical Android/audio, and owner-reviewed Memory privacy/deletion remain open. Real provider connectors remain reserved for the final implementation segment.

## System and Core gate refresh — 2026-10-11 14:16 ICT

The composite profile has now passed two post-fix profile-only 4/4 reruns, and root CI passes 308/308. The latest read-only host snapshot confirms storage `ok`, backup policy unconfigured, API/Gateway/TTS stopped, private overlay online with no Serve route, and protected export PID 29728 still at the secure password prompt. No import has begun. See the [14:16 gate recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1416-ict.md) for exact resource readings, hashes, and remaining gates. This evidence does not close C0/P08/G08–G12/D05/R2 or select a production model.

## Latest integrated repository and host recheck — 2026-10-11 14:47 ICT

The fresh root `npm run ci` passes **311/311**, including format, lint, typechecks, production Client/API builds, and isolated health/readiness smoke. The isolated live P08/Core response audit passed **10/10** active no-tool Thai golden cases after deterministic agenda-receipt summarization and capability allow-list disclosure were fixed; details and hash-verified artifact are in the [latest AI Core evidence](../evidence/P08/ai-core-conformance-20261011.md#latest-composite-live-response-audit--2026-10-11-1441-ict). This is synthetic local evidence and does not change phase gates.

At 14:47 ICT, read-only checks report **10.03 GiB** free RAM and **11.11 GiB** free on D:, Tailscale online but `tailscale serve status` reports `No serve config`, no API/Gateway/TTS listeners, and no attached ADB device. The last gate snapshot reports backup policy `unconfigured` and the protected export waiting for its database password; no import has begun. C0/P08/G08–G12/D05/R2 remain **NOT PASSED**; no production model is selected. Real provider connectors remain intentionally deferred to the final goal segment.

## Physical Client and current System/Core follow-up — 2026-10-11 15:18 ICT

The connected HONOR DNP-NX9/API 36 completed a synthetic local device-pairing route using only the isolated `app.gfweb.secretary.screenqa` package. Its device-session survived a force-stop/relaunch, the app's Unpair action revoked the synthetic session, and a further launch returned to `/login`. The original installed package was left untouched. See [device evidence](../evidence/REV4/system/rev4-client-device-check-20261011.md).

The latest isolated live P08 run passed the focused task-title injection branch and 10/10 active Thai no-tool audits; full root CI passes **311/311**. Read-only diagnostics at 15:18 ICT report storage ok, backup **unconfigured**, **10.49 GiB** free RAM and **11.10 GiB** free D:. Tailscale is online but has no Serve config. The isolated API/Gateway/Ollama processes and ADB port mappings created for tests were closed/removed; shared Ollama 11434 was not contacted. Process ID 29728 remains present and was not interacted with. No production export/import/recovery started. C0/P08/G08–G12/D05/R2 remain **NOT PASSED**; Calendar/Moodle/Gmail/Drive connectors remain deferred to the final segment.

## Web client fresh-origin check — 2026-10-11 15:22 ICT

The production Client bundle rendered its sign-in and pairing forms in a loopback-only browser check. On a previously unused local origin, navigating to `/` was redirected to `/login?returnUrl=%2Fhome`, confirming the unauthenticated route guard. No credentials or pairing code were entered. A first same-origin Home view could not fetch agenda/notes because the backend was stopped; it is not live-data evidence. Temporary ports 4200/4201 and browser tabs were closed. See [Client device and Web evidence](../evidence/REV4/system/rev4-client-device-check-20261011.md).

## Current System/AI Core integration and repository verification — 2026-10-11 17:38 ICT

The supervisor now supports distinct validated API/Gateway loopback ports and derives API `AI_GATEWAY_URL` from the configured Gateway port. This enabled the latest isolated live P08 run on **3101/3102** without stopping or reusing the existing services on **3001/3002**. The full live run passed signed agenda reads, conditional replanning and untrusted-title no-match suppression, composite read-only receipts, owner/reminder refusals, Thai no-tool audit **10/10**, and synthetic opted-in automatic Memory STORE→vector retrieval. The hash-verified result is [ai-core-live-memory-route-20261011T103508567Z.json](../evidence/P08/ai-core-live-memory-route-20261011T103508567Z.json), SHA-256 `c9adf98b5cbc364a741a73d4c007d80336f60359a7aecd991432c5b3e6e16b8a`.

Root `npm run ci` now passes **337/337 tests**, formatting, lint, typechecks, production Client/API builds, and health/readiness smoke. Isolated Ollama port 11435 was closed after the run; the pre-existing listeners on 3001/3002/11434 remain untouched. Production and hosted gates remain open: the encrypted relay migration was not applied, Vercel is not deployed/configured, backups and encrypted recovery remain unaccepted, no external mobile/API roundtrip or audible phone playback/interrupt was verified, and read-only provider connectors remain deferred to the final segment. C0/P08/G08–G12/D05/R2 remain **NOT PASSED**.

## System retention implementation and verification — 2026-10-11 17:54 ICT

The owner selected preference Memory until deletion, project Memory for 180 days, conversation text until owner deletion, and a 30-day lifetime for run events/tool receipts. The System now enforces preference/project expiry at insertion and on startup reconciliation; expired project rows are physically purged with their FTS/vector data. Automatic profile facts are withheld until their retention period is selected. A local lifecycle service runs cleanup at API startup and every 24 hours.

The run-artifact cleanup removes rows older than 30 days only for terminal runs (and old unbound receipts); active-run artifacts remain. Conversation messages and run records remain until conversation deletion. New regression coverage verifies these boundaries and vector cascade. Full `npm run ci` passes **338/338 tests**, Prettier, ESLint, typechecks, production Client/API builds, and health/readiness smoke.

This is source plus isolated synthetic SQLite evidence; no production DB was queried, deployed, or migrated. Memory stays default-off. D13/D19, C0/P08/G08–G12/R2 remain **NOT PASSED** pending privacy review, encrypted backup/restore/deletion replay, owner-reviewed Memory fixtures, and the other production/mobile/hosted gates.

## Current System and AI Core checkpoint — 2026-10-11 19:36 ICT

The root CI currently passes **339/339 tests**, formatting, lint, typechecks, production Client/API builds and health/readiness smoke. The Gateway concurrency endpoint regression passes **2/2**; the R2 import/reconciliation suite passes **8/8**. The current R2 export uses authenticated Supabase CLI passwordless database access, restricts the SQL `COPY` dump to `profiles`, `tasks`, `events`, and `notes`, and verifies before/after counts; each source table currently has zero rows. Its current process is waiting only for a new encryption passphrase. No encrypted artifact, import, cutover, or hosted migration exists yet.

The live Supabase project still has two pending migrations (`20261011111511_harden_p07_worker_rpc_exposure`, `20261011163000_ai_relay_encrypted_jobs`); neither is to be applied before encrypted export and recovery evidence. The linked Vercel project currently has no environment variables or deployment. Local diagnostics pass storage and fresh-backup checks, but TTS port 8000 is unreachable, Tailscale Serve is unconfigured, and ADB currently reports no attached device.

AI Core source and local integration implement the selected Node Gateway, bounded multi-step receipt-based replanning and opt-in vector Memory. The latest synthetic live route passed **10/10** Thai no-tool cases plus signed agenda reads, replanning, injection suppression and opted-in Memory. That is not full qualification: D05 has no production model selected (composite profile remains qualification-only; standalone 9B is 9/11), Memory remains default-off pending owner-reviewed privacy/deletion/recovery evidence, and C0/P08/G08–G12/R2 are not passed. Real Calendar/Moodle/Gmail/Drive connectors remain deferred to the final implementation segment by the owner.

## Superseding System checkpoint — 2026-10-11 19:59 ICT

The earlier 19:36 statement that encryption/import had not happened is superseded. Passwordless authenticated Supabase CLI export now produced a protected AES-256-GCM artifact, and its passphrase was entered only in the local prompt. The authenticated dump was imported into an isolated SQLCipher schema-v4 staging DB with integrity `ok`, zero FK errors, and matching zero-row counts for profiles/tasks/events/notes. No canonical DB was replaced and no migration or cutover occurred. The two old temporary export directories are empty; import/export temp locations contain no decrypted dump.

After fixing prompt visibility and Windows ACL/cipher checks, root CI passes **339/339 tests**, format, lint, typechecks, production Client/API builds, and health/readiness smoke. The exact hashes, target path, and limits are recorded in [protected R2 export/import evidence](../evidence/REV4/system/r2-protected-export-import-20261011T1948-ict.md). R2 is still **NOT PASSED** because the source tables are empty and production rollback/recovery-key custody, relay, external-client, and dependent security/model gates are not complete. Both pending hosted migrations remain unapplied. The older schema-only failed-attempt staging file is retained for review and is not canonical.

## Superseding System checkpoint — 2026-10-11 20:23 ICT

- R2 encrypted export/decryption/staging import เสร็จใน database แยก แต่สี่ตารางต้นทางเป็นศูนย์แถวและ import ขอ review; encrypted same-user DPAPI backup→restore ผ่าน integrity/FK checks. ไม่มีการ cutover และ canonical SQLite เดิมไม่ถูกแทนที่. ดู [R2 evidence](../evidence/REV4/system/r2-protected-export-import-20261011T1948-ict.md).
- Hosted relay migrations ทั้งสองถูก apply และตรวจ version rows, RLS และ RPC execute flags ผ่าน Supabase Management API SQL โดยไม่ใช้ DB password; local clean migration clone ผ่าน pgTAP 38/38 และ security advisor ไม่มีรายการเตือน.
- Vercel project login ใช้งานได้ แต่โปรเจกต์ยังไม่มี env/deployment. Supabase Hosted Email Auth ปิดอยู่ จึงยังทดสอบ login จริงไม่ได้. ไม่เปิด signup/เปลี่ยน email-confirm/SMTP policy โดยพลการ.
- System/AI Core readiness ยังค้างที่ authenticated owner login, protected/configured PC relay worker, hosted app deployment, remote mobile roundtrip, recovery-key custody/rollback, backup policy, physical audio/device review และ release gates.

## Supabase relay indexes and current release blockers — 2026-10-11 20:53 ICT

- Read-only live catalog confirmed the linked project is healthy and the relay/dead-letter tables currently contain zero rows. Supabase Advisor identified uncovered foreign keys on `ai_relay_jobs(owner_id, device_id, client_key_id)` and `assistant_ai_dead_letters(user_id)`. Added migration `20261011163001_relay_foreign_key_indexes` with the two covering indexes and applied it to the linked project without a database password; `supabase migration list` and read-only `pg_indexes` confirm the migration and both definitions.
- A clean reset of the isolated `.cache/supabase-ai-core-audit-20261011T2015` clone applies migrations in order; its pgTAP suite passes **40/40**, including the new index assertions. `supabase db lint` reports no schema errors. The full root `npm run ci` had passed **339/339** before this SQL-only addition; it does not execute Supabase pgTAP files.
- Remote Advisor no longer reports unindexed foreign keys. Remaining findings: unused indexes are informational while the relay has no traffic; `assistant_ai_dead_letters` RLS without policies is intentional with direct access restricted to `service_role`; Auth leaked-password protection remains disabled. No Auth setting was changed while the owner-only vs SMTP signup policy remains unanswered.
- `supabase db push` returned success and the new migration is visible remotely; it also printed a non-fatal local pg-delta certificate-cache warning after applying. Management API history and catalog queries verified the actual remote state independently.

Remaining System gates are unchanged: resolve Hosted Auth policy/secure password settings, configure Vercel runtime env and deployment, configure the protected outbound worker, prove external/mobile relay, approve production-model and Core contract gates, and complete recovery-key custody, deletion, backup, and physical audio/device acceptance. Provider connectors remain deferred to the final segment.

## Superseding System checkpoint — 2026-10-11 21:07 ICT

- Owner-only Email/password policy is now configured: hosted Email sign-in stays enabled, public signup is off, email confirmation stays on, and the exact Site URL/redirect allow-list was reloaded and verified. Client runtime requires `PUBLIC_SIGNUP_ENABLED`; with the default `false`, registration link and `/register` are disabled. Root CI is recorded passing **340/340 tests**, format, lint, TypeScript, production Client/API builds, and health/readiness smoke.
- A read-only aggregate of `auth.users` shows exactly one user, tagged `ai_queue_worker` in `app_metadata`; there is no confirmed non-worker owner account. Do not promote or repurpose the worker identity. The owner-only login therefore cannot yet be exercised.
- Current local inventory has no relay-worker DPAPI credential/public-key bundle (`infra/home-ai-worker.local-user` is absent); the PC System folder contains its local SQLCipher DB/key and recovery files only. The Vercel snapshot recorded at 21:06 has no environment variables or deployment. Thus the hosted login/relay/mobile path is not operational yet.
- AI Core implementation and synthetic acceptance evidence remain as recorded above; this does not pass production model selection/D05, C0, P08/G08–G12, R2 cutover, or physical-device/audio gates. The next external prerequisite is provisioning the owner's Auth identity; then finish server-only Vercel configuration, protected worker identity/key setup, deploy, and prove an external mobile roundtrip.

## AI Core context budget and 16K retest — 2026-10-11 21:16 ICT

The owner chose to retain `OLLAMA_NUM_CTX=16384` and rerun qualification later. Existing D05 composite 4/4 and synthetic P08 evidence used context 8192 and do not qualify 16K. The isolated D05/P08 runners now accept explicit 8192 or 16384 context and default to 16384 for the follow-up. At the latest preflight, free host RAM was **6.18 GiB**, below the enforced **8 GiB** inference reserve; no new inference was attempted. Root CI remains **340/340** and TTS tests **49/49**. AI Core implementation is strong locally, but D05 production selection, C0/P08 acceptance, owner login, Vercel deployment, protected worker runtime, external/mobile relay, recovery/privacy, and physical audio remain open. Do not describe prior 8K runs as 16K qualification.

### Post-CI 16K resource gate — 2026-10-11 21:19 ICT

After the 340/340 root CI rerun, the host reported **5.94 GiB free RAM** and **13,946 MiB free VRAM**; the PowerShell process reports `OLLAMA_NUM_CTX=16384`. The enforced 8 GiB host-RAM reserve still blocks a 16K inference run. No model or service was started.

## Superseding System checkpoint — 2026-10-12 01:33 ICT

- The user confirmed they completed Owner password setup. The prior production-browser evidence proves only authenticated read-only Web → relay → PC → SQLite routes; this turn did not enter credentials or verify a new login. See [production Web relay E2E](../evidence/REV4/system/production-web-relay-e2e-20261012.md).
- Current local diagnostics report `status=ok`, encrypted storage healthy, three fresh backups, 12.7 GB free disk, API and Node Gateway responding, and private overlay online. TTS is unreachable. `adb devices -l` reports no attached handset.
- หลังผู้ใช้คืน RAM, isolated P08 ที่ 8K ผ่าน live: no-tool fixtures 10/10, read-only agenda, receipt-based replanning, no-match/injection suppression และ synthetic Memory capture/search. Resource trace สูงสุดหนึ่ง model พร้อม minimum free RAM 7.19 GiB และ VRAM 7,666 MiB. หลัง cleanup ตรวจ API/Node Gateway ตอบ, Ollama ไม่มี model ค้าง และ port isolated 11435 ปิด.
- Full `npm run ci` passes **351/351 tests**, formatting, lint, typechecks, production Client/API builds and local health/readiness smoke. Hosted Auth owner-only policy and production read-only relay are configured/previously verified; external mobile, physical audio/interrupt, fresh Owner session confirmation, recovery-key custody/rollback, production model/Memory gates and release acceptance remain open. Real provider connectors remain deferred to the final segment.

## Client PWA, Android build, and fresh production recheck — 2026-10-12 01:50 ICT

- The Client production build now includes Angular service-worker output and a Web App Manifest. The service worker prefetches the app shell and public runtime config, caches static assets lazily, and has no API/data cache group. Local production serving returned HTTP 200 for the manifest, service-worker files, and runtime config; the Thai login/pairing view rendered with no browser console errors. This did not directly prove active service-worker registration, install UX, or offline restart.
- `npm run ci` passes **351/351 tests**, format, lint, typecheck, production Client/API builds, and health/readiness smoke. Capacitor Android sync and Gradle `assembleDebug --no-daemon` pass. The APK is 16,072,399 bytes, SHA-256 `F81EE926B3FD2A08AC825CCF7DE5151A17E1E28816F83094350AA4FC9EE91B8A`, package `app.gfweb.secretary`; no Android device was attached for install/launch.
- Fresh local `system:services` check: API and Node Gateway respond; private overlay online; TTS unreachable.
- The Owner logged into Production and reached `/home`, but this new browser tab had no paired device session. Home shows the API connectivity banner and Events/Notes say `A valid device session is required.` No business data was written. A separate approval is pending to create a paired Owner session for this tab and repeat the read-only relay test; see [Client build evidence](../evidence/REV4/system/client-pwa-android-build-20261012.md) and [production relay checkpoint](../evidence/REV4/system/production-web-relay-e2e-20261012.md).
- PWA offline/install, physical Android secure-storage/pairing, fresh production relay recheck, TTS playback/lip sync, production recovery and release gates remain open. Schematic Angular icons still need replacement before public release. Provider connectors remain reserved for the final segment.

### Client follow-up — 2026-10-12 01:59 ICT

The fresh authenticated-but-unpaired production tab exposed an unclear Client error. Source now maps the exact missing-device-session response to `pairing-required` and Thai guidance to pair from Settings. The focused connectivity suite passes **7/7**; final root CI passes **352/352**. Capacitor sync and Gradle Android `assembleDebug --no-daemon` pass again; rebuilt APK is 16,631,311 bytes with SHA-256 `2D2925C419878CC68F951930B7ED6CEE0357046ED496C30AA2ACCA69FA38CEAB`. No phone was connected, so physical install/launch remains unverified. This code update was not deployed to Vercel. The read-only production relay retest still awaits approval to create the paired-device session. Provider connectors remain for the final segment.

### Production-config Android package — 2026-10-12 02:02 ICT

The APK was rebuilt from the public Production runtime config (keys omitted): local PC data backend, remote relay enabled, public signup disabled, and Vercel/Supabase Production hosts. The archive confirms these settings are embedded. `assembleDebug` passes; final APK is 16,631,311 bytes with SHA-256 `3E4BF007E1004EB271D5A92DE2B4B75EBF37A3D040E2BC66DE56C78A425AEAA5`. No ADB device is connected, so real-phone install, launch, and sign-in remain open. The local pairing-guidance fix has not been deployed.

## Owner-paired relay and refreshed System checkpoint — 2026-10-12 02:32 ICT

- The Owner approved pairing the signed-in Production tab. A later check found the tab's memory-only token gone while its local session row remained active with an expired 15-minute access token; the exact state-clearing event was not observable. The orphaned session was revoked and the same Owner tab was paired again. Fresh Notes, Calendar, and Home reads then showed empty states with no relay errors and no business writes. This verifies fresh read routing, not survival across reload or live refresh-token rotation. Details: [production relay E2E](../evidence/REV4/system/production-web-relay-e2e-20261012.md).
- Replaced the generic Angular icon with an app icon based on the bundled Live2D character. PWA manifest, favicon, Apple touch icon, and Android launcher assets now use it. `npm run ci` passes **352/352** tests; TTS fixture suite passes **49/49**. Capacitor sync and Android debug APK build pass. The APK is 17,075,406 bytes, SHA-256 `6ACF6B87CC30EF0BC9E02FBC6EB5A435B1B17887748EFE569EEFBAA734C5605E`.
- Current loopback diagnostics: API/Gateway responding and private overlay online; encrypted SQLite storage and 3 backups are healthy/fresh. Host has **6.96 GiB available RAM**, **13,687 MiB free VRAM**, and **12.67 GB free D:**. The TTS API/F5 warm runtime are unreachable; no Android device is attached.
- Still open: real TTS synthesis/playback/lip sync, active service-worker/offline restart, physical-phone install and pairing, protected Production restore/rollback and recovery-key custody, separate-network acceptance, Production deployment/release, and AI Core production gates. The current RAM sample is below D05's 8 GiB inference reserve, so no new model run was made. Provider connectors remain deferred to the final segment. No Production deployment was made.

### Fresh Owner recheck and System resource snapshot — 2026-10-12 02:43 ICT

- The Owner tab's first device session had an expired 15-minute access token and was no longer paired in the browser. The in-memory token's clearing trigger could not be observed. I revoked that stale local session, paired the same tab again with Owner approval, and confirmed fresh read-only Notes, Calendar, and Home routes through Production Web → encrypted relay → PC → SQLite. All three showed their empty states; no business rows were changed. Reload survival and live 15-minute refresh rotation still need evidence.
- Local diagnostics at 02:42 ICT: API/Gateway responding, private overlay online, storage/three backups healthy, 7.37 GiB available RAM, 13,516 MiB free VRAM, 12.18 GB free disk. RAM remains below D05's 8 GiB reserve. The isolated F5 CUDA smoke then passed in 2.9 seconds without fallback; it produced a validated, non-silent mono 24 kHz/16-bit WAV, and the script stopped the temporary services. No listening, browser/phone playback, or lip-sync evidence was collected.
- Active PWA service-worker control/offline reload, physical-phone install/pairing, recovery-key custody and restore/rollback, D05 final qualification/model selection, P08 production Memory evidence, production deployment/release approval, and real provider connectors remain open. External connectors stay deferred to the final implementation segment.
- Read-only Windows ACL checks pass for **26** local-data objects and **3** secret files. `adb devices -l` through `E:\AndroidSDK` reports no attached device.

### Owner tab refresh and Android Production package — 2026-10-12 03:02 ICT

- Owner-approved pairing was repeated for the currently signed-in Production tab. Fresh read-only Notes, Calendar, and Home routes returned empty states without relay errors or business-data changes. The tab remains paired in memory; reload and token-refresh behavior are still unverified.
- The Production Settings screen exposed stale Profile/Reminders errors from its unpaired initialization. Local code now reloads both sections and clears the old reminder error after pairing. Full root CI passes; this Client correction has not been deployed.
- Rebuilt the Android debug APK with Production Vercel/Supabase runtime hosts, local PC data backend, remote relay enabled, and public signup disabled. APK: **17,634,338 bytes**, SHA-256 `D7AFE291786870C5E3EDE6F65F0934A7ECF7FF42E7CF52907666D8D31A55FB17`; package signature verification passes. No phone is attached, so native install, sign-in, secure storage, and relay remain open.
- No Production deployment was made. Browser active service-worker/offline restart, physical Android, protected restore/rollback, AI Core production gates, and external provider connectors remain open.

## Morning checkpoint and current external gates — 2026-10-12 03:11 ICT

- The 03:02 Owner-tab pairing did not persist into the later browser reads: Production now reports `A valid device session is required`. The PC still has an active session row with a valid refresh token but an expired access token. The tab holds session credentials only in memory; the clearing trigger is unknown. No further pairing or revocation was attempted. The earlier post-pair read-only roundtrip is valid evidence for that moment, not a stable-session pass. See [the superseding E2E note](../evidence/REV4/system/production-web-relay-e2e-20261012.md).
- Read-only hosted inventory now shows 2 profiles, 0 tasks/events/notes/runs/dead letters, and 301 relay jobs (293 succeeded, 7 failed, 1 cancelled). The prior protected R2 archive has 0 profiles and is stale against the current source; no new export was made. R2 remains **NOT PASSED** pending current protected non-empty export/import, reconciliation, independent key custody, and restore/rollback proof.
- Local Client pairing now refreshes Profile and Reminders state after success. Root CI previously passed **352/352**; production Client is unchanged. Android debug APK is [app-debug.apk](../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), **17,634,338 bytes**, SHA-256 `D7AFE291786870C5E3EDE6F65F0934A7ECF7FF42E7CF52907666D8D31A55FB17`; package verification passed, but no physical phone is attached.
- No Production deployment was made. Remaining release gates include persistent/refreshing browser session behavior, current-source R2 recovery, offline/PWA behavior, physical Android acceptance, audio playback/lip sync, and approved release. External provider connectors remain deferred to the final phase.

## Production-config Android and session-error verification — 2026-10-12 03:43 ICT

- Fixed the fresh-tab Client behavior for `A valid device session is required`: unpaired authenticated users route to pairing in Settings, local-data responses render Thai re-pair guidance, and connectivity avoids unauthenticated relay probes. Targeted connectivity regressions pass 7/7; full root CI passes **352/352**.
- Rebuilt/synced the current Client as a Production-config Android debug APK. Archive inspection confirms the live Vercel/Supabase hosts, local PC data, relay enabled, and public signup off; the source runtime config is restored to local values. Installed and launched in a clean Android emulator sandbox; the login and pairing UI rendered and was captured at [client-android-login-pairing-20261012.png](../evidence/REV4/system/client-android-login-pairing-20261012.png). No pairing credentials were entered. A physical phone remains unattached.
- APK: [app-debug.apk](../../apps/client/android/app/build/outputs/apk/debug/app-debug.apk), 17,634,414 bytes, SHA-256 `678A6A8C13D80BBF29275BDF1F73E96B26AFACCBBFC46B0E0E8F98161091213E`.
- Current diagnostics: API/Gateway responding, private overlay online, database/backups healthy, 9.81 GiB available RAM (Windows reports 9.96 GiB free), 13,396 MiB free VRAM, and 9.75 GiB free D:. TTS endpoint is stopped; the separate offline F5 loopback smoke passed, while Client/mobile audio playback remains unverified.
- The source correction is not yet in Production Web. A new Owner pairing code and credentials were not used, so the post-fix hosted relay path is still unverified. Browser token persistence, active service-worker/offline restart, physical-phone pairing, current protected R2 export/restore, recovery-key custody, TTS playback/lip sync, and release approval remain open. Provider connectors remain deferred as previously requested.

## Current CI and AI Core isolated recheck — 2026-10-12 03:52 ICT

- Re-ran root `npm run ci`: formatting, lint, typecheck, Client/API production builds, **352/352 tests**, and health/readiness smoke all passed.
- Re-ran isolated P08 at 8K against synthetic SQLite using ports 3101/3102 and Ollama 11435. Router was 80/80, no-tool policy was 10/10, read-only receipts and receipt-based replanning passed, and no-match/injection did not trigger the conditional event read. The [P08 audit artifact](../evidence/P08/ai-core-live-golden-audit-20261011T205209848Z.json) is hash-verified.
- Resource trace: maximum one model loaded, minimum free RAM **4.84 GiB**, minimum free VRAM **7,332 MiB**, peak sampled GPU use **8,979 MiB**; no OOM. Memory probe was disabled. All temporary ports were closed; baseline API and Node Gateway remained ready, shared Ollama had no loaded models.
- Current local diagnostics after cleanup: API/Gateway ready, private overlay online, SQLite/backups healthy, about **10.0 GiB free RAM** and **13.4 GiB free VRAM**. The separate TTS API is stopped; its earlier offline F5 loopback smoke passed, but Client playback/lip sync remains unverified.

## Session recovery, Core qualification, and live System status — 2026-10-12 04:15 ICT

- Client now clears a stale local pairing state only when the System returns HTTP 401/403 with the exact `A valid device session is required` response. It does not retry a write, and unrelated authorization failures keep the pairing state. The focused connectivity suite passes **9/9**; root `npm run ci` passes **354/354**, with format, lint, typechecks, production Client/API builds, and health/readiness smoke.
- The live Production Calendar still returns the raw English session error in the currently open tab. The correction is local and has not been deployed. The web session remains tab-memory-only by design; a new/reloaded tab still needs pairing. No Production pairing/deployment was performed in this check.
- D05 composite and hybrid Router requalification passed **4/4** and **80/80** at 8K; isolated P08 also passed its current synthetic System scenarios. See the latest hash-verified artifacts in the [D05](../evidence/D05/report.md) and [P08](../evidence/P08/report.md) reports.
- Current System services: API and Node Gateway respond, private overlay is online, TTS is unreachable while audio remains disabled. SQLite/encrypted storage checks are healthy, four backups are fresh, data ACL verification covers 27 objects, secret ACL verification covers 3 files, relay worker scheduled task is Running, and no Android device is attached. The latest Production-config Android package builds and verifies with SHA-256 `596A38731C78DBA0EA037E8F32542026B40675F7FE8DB6AE4C0A2276A83CCBB6`; see [Client build evidence](../evidence/REV4/system/client-pwa-android-build-20261012.md). After P08 cleanup, ports 3101/3102/11435 were closed and shared Ollama had zero resident models.
- The protected R2 export process is still waiting for the Owner's encryption passphrase in its visible PowerShell window; no passphrase was read or recorded. The prior import archive was empty and stale, so R2 cutover/recovery remains **NOT PASSED**.

Open System acceptance remains the Production Client release and paired-session recovery, external/physical Android use, active service-worker/offline restart, protected non-empty R2 export/import and rollback/key custody, audio playback/interruption/lip sync, Memory privacy/deletion gates, and final release review. Read-only provider connectors remain deferred to the last segment.

## Browser session reload fix and refreshed build — 2026-10-12 04:28 ICT

- The `A valid device session is required` recurrence was caused by losing the browser's refresh token on reload while the PC-side session remained valid. Browser Client now persists the validated session in per-tab `sessionStorage`, restores it on reload, and reuses the existing refresh-token rotation path after access-token expiry. Invalid/expired state, explicit unpair, and an exact API rejection clear it. Android still uses operating-system secure storage; browser state is not written to `localStorage`.
- Focused storage/connectivity tests pass **13/13**. Full root CI passes **358/358** plus format, lint, typechecks, production builds, and readiness smoke. Production-config Web assets and Android APK build with the updated code; APK SHA-256 is `6B40D314C48FB060ECEBBDD7F74DC0B12B3A1F07FDB2AE86131BEB90A264295A` and signature verification passes.
- No Production deployment or new pairing was performed. The currently deployed Web Client predates the fix; after an approved release, the Owner must pair once and we must verify reload, then refresh rotation after the 15-minute access-token lifetime. Same-origin JavaScript can read `sessionStorage`; the current choice keeps credentials tab-scoped but does not provide native-style secure storage.
- Local System health and AI Core evidence are unchanged from the 04:15 check. Remaining acceptance: hosted release/re-pair, post-reload and post-expiry relay reads, active PWA offline restart, physical Android, fresh protected R2 export/import plus rollback/key custody, audio playback/interruption/lip sync, Memory privacy/deletion gates, and final release review. Provider connectors remain deferred to the final segment.

## Final Web copy, build, and System health recheck — 2026-10-12 04:35 ICT

- The local Production-config Login screen now matches Settings and explains per-tab session storage/reload. `npm run ci` passes **358/358 tests** plus format, lint, typechecks, production builds, and health/readiness smoke. The Production-config Web bundle and Android package were rebuilt after this final UI correction; APK SHA-256 is `EF459FDC7512946BA1D29DED9D8A69F105D0876E018ED69EAA38ADADC99AD86E`, and APK v2 signature verification passed.
- Read-only health: API/Gateway respond, private overlay online, local storage and 4 backups healthy, 27 data ACL objects and 3 secret files verified, relay worker task Running. Latest sample has **8.7 GiB available RAM / 13,381 MiB free VRAM**. TTS is unreachable while Audio stays disabled. No Android device is attached.
- Production still runs the older Client, so `A valid device session is required` is not fixed live yet. The current Edge inventory has no signed-in Owner Production tab. Production deployment and a fresh owner pairing/read/reload/refresh check remain pending approval and browser access; no hosted mutation was made. PWA offline/service-worker restart, current-source R2 export/import/rollback/key custody, physical mobile, audio, and final release review remain open.
- A fresh read-only HTTPS fetch confirms Vercel still publishes `main-A3SKVIVO.js` with the legacy memory-only Login copy; published runtime flags remain local PC data, relay on, and signup off. No deployment was performed.

## Android emulator launch evidence — 2026-10-12 04:40 ICT

Installed the current Production-config APK into the existing AVD using emulator read-only mode and verified `app.gfweb.secretary/.MainActivity` reached the foreground with the Thai Login/device-pairing UI. Filtered logcat showed no fatal app exception. See [the captured emulator screen and limits](../evidence/REV4/system/client-pwa-android-build-20261012.md#fresh-read-only-android-emulator-launch--2026-10-12-0440-ict). This emulator had no network and no credentials or pairing code were entered; it does not verify Production relay, pairing, reload recovery, or physical-phone behavior. Emulator stopped after capture. Production deployment and the hosted session recovery check remain open.

## Production session-fix publication check — 2026-10-12 04:42 ICT

Fresh read-only HTTPS check still returns the old `main-A3SKVIVO.js`; it lacks the current per-tab session Login copy, while local Production output `main-NSNYOQOL.js` includes it. The `A valid device session is required` handling and tab-reload restoration are implemented locally, but the deployed Web Client is still unfixed. Publish only after the pending release approval; then pair the Owner tab once and verify reload plus access-token refresh against the live relay. Evidence: [Client PWA/Android build and Production asset check](../evidence/REV4/system/client-pwa-android-build-20261012.md#fresh-production-asset-check--2026-10-12-0442-ict).

## Fresh System and AI Core regression run — 2026-10-12 04:53 ICT

Root CI passes **358/358** tests, format, lint, typechecks, Production Client/API builds, and readiness smoke. Fresh isolated AI Core 8K live routes passed with Memory off and, separately, an explicitly opted-in synthetic owner exercising STORE → signed vector search → grounded answer; artifacts and resource details are in the [P08 report](../evidence/P08/report.md). Post-run diagnostics: API and Node Gateway responding, private overlay online, encrypted SQLite/storage check `ok`, four fresh backups, **9.81 GiB available RAM**, **13,395 MiB free VRAM**, and TTS unreachable. Ports 3101/3102/11435 are closed; shared Ollama has zero resident models. The protected-export PowerShell process PID 53400 still exists; its prompt content was not inspected, and no export/recovery gate is claimed from it.

Still open: publish approval and hosted paired-session/reload test for the Client fix; protected current non-empty R2 export/import/recovery/rollback/key custody; physical-phone pairing and actual audio/interrupt/lip-sync; PWA offline restart; EmbeddingGemma 2/512D migration and Memory privacy/deletion; long-document RAG; final AI Core/production model gates. Read-only provider connectors remain deferred until the final segment per the user's instruction.

## Versioned vector dimension compatibility — 2026-10-12 05:15 ICT

System IPC now accepts only the two supported vector lengths (512D and legacy 768D). Local Memory persistence validates that each vector's length matches its pinned profile key, stores the matching `dimensions` value, and filters vector search by both exact profile key and dimension. Existing 768D rows remain intact; no owner vector was read, migrated, overwritten, or deleted. The current synthetic P08 Gateway → System Memory route passed using 512D, and the legacy 768D local repository route remains covered by System tests. Root CI passed **358/358**, builds, lint, typechecks, formatting, and readiness smoke. See [P08 evidence](../evidence/P08/report.md).

System completion still depends on the protected non-empty R2 recovery flow, Production publication approval and paired-session reload test, physical-device session/audio verification, PWA offline restart, Memory owner privacy/deletion and exact target-model review, and final release review. The 512D synthetic route does not clear those gates.

## Local document RAG and relay upload — 2026-10-12 05:42 ICT

- Implemented bounded local document ingestion and lexical FTS5 retrieval over SQLCipher-stored files. System checks signed run grant, owner, scope, feature flags, idempotency/budget ledger, and returns no more than five excerpt chunks. Core treats excerpts as untrusted and cites filename/chunk; failed or empty retrieval suppresses guessing.
- Remote web upload now sends 32 KiB chunks as separate HPKE-encrypted JSON relay jobs. System validates hash, size, owner, retry, completion, and 30-minute expiry. Retention sweeps expired staging rows every five minutes and at service startup; a regression verifies cascade deletion of chunk bytes. Remote binary download remains disabled.
- `npm run ci` passes format, lint, typechecks, Production builds, **363/363 tests**, and health/readiness smoke. See [checkpoint evidence](../evidence/REV4/system/document-rag-relay-upload-20261012.md) and [file-storage contract](../contracts/local-file-storage-v1.md).
- Rebuilt the current Production-config Android debug APK from the current Client source and verified embedded public hosts/feature flags plus v2 signature: 17,636,738 bytes, SHA-256 `AD8BF8C686DCC93A358A71FC49AE99704AD3219A5F60AE1D7AE87AC2838FFB7E`. Runtime source config is Local again; no physical phone is attached.
- This supersedes earlier statements that document ingestion/indexing/retrieval had not been implemented. RAG is lexical FTS5, not vector document storage; extraction supports text-layer PDF and common UTF-8 text formats, without scanned-PDF OCR. Feature flags remain false and this does not pass remote/Production/mobile, R2/recovery, malware-scanning, audio, Memory, or release gates.

## Session recovery and runtime-config audit — 2026-10-12 05:59 ICT

- Production still serves the older `main-A3SKVIVO.js`; current source builds `main-UPYNMBSG.js` with per-tab session restore and Thai re-pair guidance. Root CI passes **364/364** plus formatting, lint, typechecks, production Client/API builds, and readiness smoke. See [current Client evidence](../evidence/REV4/system/client-pwa-android-build-20261012.md).
- The Vercel Client config generator now forwards optional `SYSTEM_DOCUMENT_RAG_ENABLED`; absence defaults to `false`, preserving the safe Production state. Its regression covers default-off, explicit-on, and invalid values.
- The synthetic P08 Gateway→System E2E now proves signed document retrieval from the indexed local store and citation delivery in the run stream; the full root suite passes **364/364**.
- Local API/Gateway, overlay, encrypted storage, and backups respond healthy. TTS is unreachable with Audio disabled; no Android device is attached. No hosted deployment/write was performed. Production session recovery remains pending publication, fresh Owner pairing, and reload/refresh relay evidence.
- Current read-only Production recheck at 05:45 ICT confirms the site still serves `main-A3SKVIVO.js`, an older Client bundle without the latest per-tab session restore validator/UI. The source fix is locally built and the Production-config APK is current; the hosted `A valid device session is required` path still needs release publication and a fresh Owner pairing/read check. See [session asset evidence](../evidence/REV4/system/client-pwa-android-build-20261012.md#production-session-recovery-asset-recheck--2026-10-12-0545-ict).

## Latest isolated Core/System check — 2026-10-12 06:02 ICT

The current local source remains covered by root CI (**364/364 tests**, formatting, lint, typechecks, Production Client/API builds, and readiness smoke). A fresh isolated 8K live P08 run passed its synthetic Gateway → System cases and hybrid Router **80/80**; evidence, model/resource limits, and D05 status are recorded in the [P08 report](../evidence/P08/report.md). Cleanup closed isolated ports and returned shared Ollama to zero resident models.

Production still serves the older Client bundle, so the user's A valid device session is required report remains unresolved on the hosted path until an approved publication, fresh Owner pairing, and relay read/reload/expiry check. Local System health and AI Core synthetic qualification do not close the protected non-empty R2 recovery, Production release, physical phone, offline PWA restart, audio, Memory deletion/privacy, or final release gates. Provider connectors remain deferred per the user's instruction.
## Local health and physical Android attachment recheck — 2026-10-12 06:06 ICT

Read-only diagnostics report System status ok: API and Node Gateway responding, private overlay online, SQLCipher/SQLite storage healthy, four fresh backups, 28 data ACL objects and 3 secret files verified. The host had 8.95 GiB available RAM and 13,403 MiB free VRAM at the check. TTS remains unreachable with Audio disabled. ADB reports no attached device; Windows currently exposes generic USB composite devices but no Android/ADB interface, so physical-phone pairing and UI/audio acceptance remain unverified.
## PWA offline browser restart passed — 2026-10-12 06:15 ICT

Local Production-config Web PWA acceptance now includes a cold browser-process restart with the network disabled and its static server stopped. Edge re-opened the previously installed service worker's cached shell at the Login route; 30 app assets were cached, and the app root rendered while navigator.onLine was false. Hash-verified details: [PWA offline restart evidence](../evidence/REV4/system/pwa-offline-restart-20261012T0615.json), SHA-256 791fb495db69131dcb55cc1073199b2e454f44042c03e35b4012dc7fe63c1089.

This closes only local unauthenticated Web app-shell offline restart. Production publication/session continuity, authenticated offline data and sync, physical Android, R2 recovery, audio, and final release gates remain open.
## Fresh AI Core/Memory and System health recheck — 2026-10-12 06:22 ICT

A fresh isolated 8K P08 Memory-on synthetic-owner run passed the STORE-after-response.completed → source-bound signed 512D vector-search → grounded retrieval path, with Router **80/80**, no-tool fixtures **10/10**, conditional replanning, and suppression/refusal routes passing. It did not enable production Memory or qualify the exact EmbeddingGemma 2 weights. Hashes and resource limits are in the [P08 evidence report](../evidence/P08/report.md).

Post-run checks confirmed ports 11435/3101/3102 closed, zero shared Ollama models resident, API/Gateway healthy, local encrypted storage and four backups healthy, and health smoke passing. TTS remains unreachable with Audio disabled; ADB still sees no Android device. Production still serves the legacy Client and the protected current non-empty R2 export still awaits owner passphrase input.

## Local Audio synthesis acceptance recheck — 2026-10-12 06:25 ICT

The guarded offline loopback smoke passed live F5 Thai synthesis with no fallback in 2,922 ms. The returned PCM WAV was mono 24 kHz / 16-bit, 140,332 bytes, with 70,144 samples and 68,758 non-silent samples. API/Gateway, overlay, SQLite/backups, and the general health smoke remained healthy afterward; temporary TTS/Core ports and resident Ollama models were cleaned up. Details are in [P12 TTS evidence](../evidence/REV4/system/p12-tts-live-loopback-20261011.md#fresh-f5-cuda-smoke--2026-10-12-0625-ict). Audio remains disabled by default; this does not verify listening quality, app/phone playback, or lip sync.

## AI Core restart-config safety and requalification — 2026-10-12 06:38 ICT

The Windows user-level `OLLAMA_NUM_CTX=16384` remains available to other Ollama clients. Node Gateway now uses app-scoped `AI_CORE_CONTEXT_LIMIT`, defaulting to 8192, and the System supervisor does not pass the generic context variable into the child. Regression coverage verifies restart environment defaults to 8192 even when the parent has 16384. Fresh D05 Gateway profile **4/4** plus hybrid Router **80/80** passed at 8K; resources, hashes, and qualification limits are recorded in the [AI Core plan](rev4-ai-core-agent-plan-th.md) and [D05 report](../evidence/D05/report.md).

With zero active inference, I reloaded only the Gateway child owned by the `GFWebAppLocalSystem` scheduled supervisor. Gateway returned healthy with standard context 8192/router 2048 and Memory disabled with no active profile; the API PID stayed unchanged. Post-reload diagnostics and readiness smoke passed, encrypted SQLite/four backups remain healthy, isolated test ports are closed, and Ollama has no loaded model. Production publication/session relay, current-source protected R2 export input, attached Android device, and listening/mobile audio acceptance remain open.

## Device-session error diagnosis and M01 alignment — 2026-10-12 07:00 ICT

The live Production site still returns `main-A3SKVIVO.js` (SHA-256 `9a1961cb88cf49ab9f026441c580bf8bbcabe28040bdb1462f03c166e41f2120`), with neither the current tab-session restore marker nor the pairing recovery copy. The current local Production-config Client bundle is `main-UPYNMBSG.js` (SHA-256 `112677555FB80CF8776CB91B0DE92F177C7A7A2E225535E890E340210AAE0CD8`); focused session/connectivity checks pass **13/13**, including reload persistence, expired/malformed session clearing, and server-rejected session recovery. Thus the observed hosted `A valid device session is required` error is repairable in the Client path, but remains live until the reviewed Client release is published and the Owner tab is paired again and rechecked through the relay.

The current 512D M01 measurements are recorded in the [M01 evidence report](../evidence/R2/memory-m01-evaluation-20261009.md); threshold 0.35 meets the synthetic fixture target and 0.42 does not. They do not pass D19 or enable production Memory. Root CI remains the latest **365/365** pass; no production deployment was made. R2 protected recovery, Owner pairing continuity/expiry verification, attached Android, physical audio, and final release approval remain open.

## Supabase source inventory and pending protected export — 2026-10-12 07:11 ICT

The new passwordless read-only Management API path verified the current source without returning business-row content: Owner `profiles=1`, `tasks=0`, `events=0`, `notes=0`; total project `profiles=2`, with the second profile excluded from Owner scope. The hash-verified aggregate artifact is [R2 inventory](../evidence/R2/supabase-live-inventory-20261012T0710-ict.json). No hosted data changed.

The current-source export now has a protected D: plaintext temporary file with verified current-user/SYSTEM ACLs. Its terminal-only AES-256-GCM passphrase utility remains active and no encrypted target dump has been produced; no local import was attempted. The earlier import failure is therefore not cleared by this inventory. Local Android remains unattached, and Production publication/Owner re-pair acceptance remains separate. This checkpoint was superseded by the Owner-scoped staging import below; the full-table export was stopped and must not be used.

## R2 export scope safety and M01 preflight — 2026-10-12 07:18 ICT

Review found the pending `pg_dump` captures all rows from the four public business tables, including a second profile that does not match the Owner. Do not complete that passphrase prompt or import its artifact; it has not produced an encrypted dump. The temporary source file/directory are ACL-verified. The first attempt to stop the exact waiting encryptor was rejected by tool policy; a later process recheck and stop succeeded, and the temp directory was removed. No hosted source or local database changed. The Owner-filtered staging result is recorded below.

EmbeddingGemma 2 is copied into a new D:-local isolated model store with all manifest/blob SHA-256 values pinned. Its tag inventory starts on `127.0.0.1:11435`, then the evaluator's **8 GiB** preflight stops before any inference: measured free RAM **8,534,073,344 bytes** versus **8,589,934,592 required**. The runner cleaned up and the port closed; the shared Ollama process was untouched. See [M01 runtime preflight](../evidence/R2/m01-embeddinggemma2-preflight-20261012T0714-ict.json).

## Superseding Owner staging and Client session checkpoint — 2026-10-12 07:30 ICT

The Owner-filtered Management API query and SQLCipher staging import completed. It matched one Owner Auth user internally and staged `profiles=1`, `tasks=0`, `events=0`, `notes=0` into a new D: database. Read-only verification after close confirmed schema version 6, SQLCipher, integrity `ok`, zero foreign-key errors, and the final on-disk size/hash; temporary plaintext was removed. Recursive ACL verification accepts inherited ACLs only when every ancestor resolves to a protected directory restricted to the current Windows user and SYSTEM. See [staging evidence](../evidence/R2/owner-managed-api-import-20261012T0730-ict.json). The canonical database and Supabase remain unchanged; no cutover occurred.

The web session-storage/connectivity regression suite passes **13/13**. A live read-only Production fetch still serves `main-A3SKVIVO.js`, not the locally built session-recovery Client; after a reviewed release, the Owner tab must pair again and verify reload/refresh relay behavior. The Client code fix is ready locally, but Production still shows `A valid device session is required` until publication. The staging DB is not an encrypted export archive or restore/rollback proof; R2 and final release remain open.

The complete root `npm run ci` then passed **366/366** with format, lint, typechecks, production builds, all automated tests, and health smoke. Fresh local diagnostics report storage and four backups healthy, API/Gateway responding, private overlay online, **6.34 GiB** available RAM and **13,391 MiB** free VRAM; TTS remains unreachable while Audio is disabled. The host remains below the **8 GiB** inference preflight, so no M01/D05 inference was started in this checkpoint.

## Owner staging recovery recheck — 2026-10-12 07:37 ICT

The Owner-filtered SQLCipher staging database now also has a verified DPAPI backup and restored copy. Both databases contain one profile and zero tasks/events/notes; schema version 6, SQLCipher, `integrity_check=ok`, and zero foreign-key errors were verified after close. The restored SQLCipher snapshot hash matches the protected backup metadata. A second restore to the already existing destination was refused, and its pre/post SHA-256 values were identical. No temporary plaintext or restore-partial file remains. Evidence: [backup/restore artifact](../evidence/R2/owner-staging-backup-restore-20261012T0737-ict.json), SHA-256 `566f5b652240e409adfb1e8b5804ebc4cbbe9f30421f5feb45db9b9bcea09c84`.

The backup is protected by current-user Windows DPAPI and is not an independent recovery copy. Full local-data ACL verification passes on 33 objects after the new backup file was made to inherit the verified private `.local-data` policy. This closes only the staging backup/restore mechanics; canonical DB cutover, external recovery custody, rollback/replay, production release, and remote/mobile acceptance remain open.

## Automatic Memory retention-policy reconciliation — 2026-10-12 07:47 ICT

Aligned the shared automatic Memory schema and System policy with the selected retention rules: automatic capture is limited to supported exact-quote preferences and explicitly owned project facts; `profile_fact` remains available to manual Memory workflows but is rejected by the automatic request contract until a retention rule is approved. The Node Gateway prompt now asks its model only for project facts because preferences are extracted deterministically. Regression tests verify the boundary in the extractor, schema parity, and System request handling.

Root CI passed **366/366**, including production builds and health smoke; follow-up Gateway Memory tests passed **38/38**. Latest diagnostics show healthy storage/backups, **6.60 GiB RAM**, and **13,404 MiB free VRAM**. No inference was run below the 8 GiB reserve. Production session recovery remains unpublished; the old hosted Client still requires a reviewed release, fresh Owner pairing, and relay reload/refresh acceptance.

## Superseding full-System recheck — 2026-10-12 08:51 ICT

The later 08:42 full CI passes **366/366** and focused session/P08 coverage passes **17/17**. Live diagnostics at 08:51 show API and Node Gateway responding, SQLCipher storage healthy, four fresh backups, Tailscale online, TTS unreachable with Audio disabled, **6.10 GiB RAM**, and **13,357 MiB free VRAM**. Production returns HTTP 200 but still serves `main-A3SKVIVO.js`; the matching Vercel-config session-recovery candidate is `main-WQGRD2FA.js` and has not been published.

The earlier authenticated Production Web → encrypted relay → outbound PC worker → SQLite read-only route did pass after explicit Owner pairing. A later session failure means a fresh pair after publication plus reload/refresh verification is still open. Owner-filtered SQLCipher staging and DPAPI restore pass, but the canonical database was unchanged and recovery custody is not independent. No physical Android is attached. The host remains under the 8 GiB D05/M01 floor, so no inference was started. This supersedes the earlier 07:47 resource snapshot; it does not pass C0/P08/G08–G12/R2. See [hash-verified current recheck](../evidence/REV4/system/system-goal-recheck-20261012T0851-ict.json).


At 09:01 ICT, after the grant-key overlap/revocation implementation, root CI passed 367/367 and focused System/supervisor checks passed 30/30. The live host reports 5.58 GiB RAM, 13,357 MiB free VRAM, healthy API/Gateway/storage, and four fresh backups. Production still serves the old Client; no model inference, deployment, or canonical cutover occurred. See the [newest System recheck](../evidence/REV4/system/system-goal-recheck-20261012T0901-ict.json).

## Production session/PWA recheck — 2026-10-12 09:09 ICT

The Production host still serves the old Client, and requests for the Angular service-worker manifest, worker, and Web manifest are rewritten to the application shell. The Vercel-config recovery candidate exists locally with the expected runtime flags and all PWA files; it has not been published. Session/connectivity regression tests pass 13/13. Production publication, Owner re-pair, and reload/refresh acceptance remain pending. Current evidence: [System recheck](../evidence/REV4/system/system-goal-recheck-20261012T0909-ict.json).

## Host and Production recheck — 2026-10-12 09:16 ICT

Local API/Gateway, SQLCipher storage, and four backups report healthy. Production still serves the old Client and falls back to the SPA shell for the service-worker and manifest paths. The recovery/PWA candidate is built locally; release approval is pending. PnP reports no ADB-compatible physical device. See [current System evidence](../evidence/REV4/system/system-goal-recheck-20261012T0916-ict.json).

## Local TTS verification — 2026-10-12 09:20 ICT

The guarded loopback F5 CUDA smoke passed: no fallback, valid non-silent 24 kHz PCM, and full cleanup. The speech engine is not left running. Audio remains disabled pending Client playback/lip-sync and listening-quality acceptance. Evidence: [TTS smoke](../evidence/REV4/system/tts-live-smoke-20261012T0920-ict.json).

## Full build and host recheck — 2026-10-12 11:48 ICT

The full root CI passed **386/386**. Focused session-storage/connectivity/admin regressions then passed **15/15**, including browser session restoration after reload and re-pair recovery when the API rejects a session. A fresh Production-config Client candidate was rebuilt after CI, with the browser `sessionStorage` restore branch, Vercel relay settings, and PWA assets present; its bundle SHA-256 is recorded in the [candidate evidence](../evidence/REV4/system/client-system-candidate-20261012T1148-ict.json). Android `:app:assembleDebug` also succeeded from that same web build; the APK is a candidate only because ADB has no connected device. The source runtime config was restored to Local.

The public Production host still serves `main-A3SKVIVO.js`; its PWA manifest, service-worker, and `ngsw.json` URLs return the SPA HTML shell with HTTP 200. Production contains the generic session key and pairing text but lacks the browser session restore branch. No deployment was performed. API `/health` and `/ready`, SQLite readiness, and Node Gateway health pass. Storage and four backups are healthy; Tailscale reports online. Free RAM is **5.17 GiB** against the 8 GiB D05/M01 start gate, so no inference ran. TTS remains unreachable. This checkpoint does not pass C0/P08/G08, R2, Android acceptance, or Production session recovery.

## Local Infrastructure ACL and task audit — 2026-10-12 11:50 ICT

Read-only ACL verification passed for **34 local-data objects** and **3 secret files**. The daily encrypted-backup Scheduled Task is registered in `Ready` state and its action matches this workspace's backup runner. Its last run completed with result **0**, it has no missed runs, and diagnostics report **four fresh backups**. The local System supervisor is registered and Running; the outbound Relay Worker task is registered and Running as the current Windows user. API and Node Gateway respond, and the private overlay is online; TTS is unreachable. No ACL or task settings were changed. See [operations audit evidence](../evidence/REV4/system/system-operations-audit-20261012T1150-ict.json).

## Audio runtime recheck — 2026-10-12 11:52 ICT

The Python TTS/API/STT suite passed **49/49**. A fresh guarded F5 smoke stopped before starting either service because available RAM measured **4.76 GiB**, below its 5 GiB floor; free VRAM (**13,395 MiB**) and the offline qualified checkpoint passed their checks. The prior live F5 CUDA synthesis evidence from 09:20 remains valid, but the current service is stopped and browser/mobile playback is not verified. Audio stays disabled. See [Audio recheck evidence](../evidence/REV4/system/audio-runtime-recheck-20261012T1152-ict.json).

## Character Runtime recheck — 2026-10-12 11:54 ICT

Live2D asset preflight passed: model v3, exact-case references, two textures, twelve expressions, nine motion files, and one lip-sync parameter; 43 behavior-planner/CharacterController tests passed. This verifies asset structure and controller logic, not an actual Cubism browser render, physics behavior, license acceptance, or Android render. See [Character Runtime evidence](../evidence/REV4/system/character-runtime-recheck-20261012T1154-ict.json).

The rebuilt PWA output then passed integrity checks: all **52** files referenced by `ngsw.json` exist and match their SHA-1 entries, and all **8** manifest icons exist. Production still returns HTML fallback for these routes until the candidate is published; this check does not prove an actual offline browser reload or mobile installation. See [PWA build integrity evidence](../evidence/REV4/system/pwa-build-integrity-20261012T1157-ict.json).

## Data, Memory and retention regression recheck — 2026-10-12 11:55 ICT

The focused System suite passed **12/12** for encrypted SQLite/FTS5/WAL, encrypted local files, DPAPI-protected database backup/restore mechanics, owner-scoped document retrieval, paired/reviewable/deletable Memory, terminal-event retention, and bounded vector-candidate staging. These ran on isolated test databases; they do not prove canonical DB cutover, independent recovery custody, or enabled Production Memory/embedding. See [data/memory evidence](../evidence/REV4/system/data-memory-runtime-tests-20261012T1155-ict.json).

## Session recovery and whole-system checkpoint — 2026-10-12 12:57 ICT

The Client-side recovery fix is in the local source and the Vercel-config candidate, but Production has not been published. The exact-session rejection path now refreshes once and retries once; it clears pairing only after rejected/expired refresh or a repeated guard rejection, and retains pairing on refresh transport failure. Focused session tests pass 12/12 and the full root CI passes 389/389. Candidate main-SBUIMRKM.js includes browser-tab session restoration; its PWA integrity check is 52/52 service-worker hashes and 8/8 icons. Production still serves main-A3SKVIVO.js with SHA-256 9a1961cb88cf49ab9f026441c580bf8bbcabe28040bdb1462f03c166e41f2120; all three PWA routes still return the HTML shell. Publication and fresh Owner re-pair/live relay acceptance remain open.

At 12:56, local API /ready and Gateway /health pass; SQLCipher local DB is ok, inference is idle, and Ollama has zero resident models. Free RAM is 4.41 GiB and free VRAM is 13,391 MiB. The already authorized D05 watcher is waiting for 8 GiB RAM and 4 GiB free VRAM; no new inference ran. Gateway stays at contexts 8192/2048/4096, concurrency 1, with Vector/automatic Memory and Audio disabled. Physical Android, protected current-source R2 recovery and independent custody remain open. Evidence: [runtime and Production recheck](../evidence/REV4/system/system-ai-runtime-recheck-20261012T1257-ict.json) and SHA-256 sidecar.

## Device-session recovery fix and candidate recheck — 2026-10-12 13:39 ICT

The user-reported `A valid device session is required` case is handled in the current Client source. The exact paired-device guard rejection triggers one session refresh and one replay; a rejected refresh or repeated guard rejection clears the pairing, while a transient refresh transport error preserves it. The focused storage/connectivity suite passed **16/16**, and a fresh full `npm run ci` passed format, lint, typechecks, Client/API builds, **392/392 tests**, and health smoke.

A Vercel-config Client candidate rebuilt locally as `main-SBUIMRKM.js` (SHA-256 `6a6920bbc11e2bf6002c390ac97accf14c34fb3cdf8e8cbbddf602f83d63fbd9`). Its runtime config matches the current public Production policy (local PC data via relay, public signup/Memory/files/Audio off); the Local source config was restored. Candidate evidence and SHA-256 sidecar: [device-session recovery candidate](../evidence/REV4/system/device-session-recovery-client-candidate-20261012T1339-ict.json). The public site still serves `main-A3SKVIVO.js`; the candidate is unpublished. Production recovery therefore remains pending release approval, a fresh Owner-tab pairing, and reload/refresh/Web-to-relay-to-PC verification.

## System and AI Core live readiness recheck — 2026-10-12 13:42 ICT

Read-only diagnostics pass for the local System: API and Node Gateway respond, the private overlay is online, SQLCipher storage and five backups are healthy, and health smoke passes. TTS is unreachable while Audio remains disabled. Gateway `/health` is `ok`, active inference is zero, concurrency is one, and contexts remain **8192/2048/4096**; Ollama is connected with zero resident models. Vector/automatic Memory and Audio are off.

The host has **3.43 GiB free RAM** and **13,844 MiB free VRAM**. This is below the accepted **8 GiB RAM** D05/M01 preflight, so no live model request was started; the guarded watcher process is still present. Full root CI is **392/392**, and the focused session recovery suite is **16/16**. Production still serves `main-A3SKVIVO.js`; the new Vercel-config candidate remains local. Production relay/Owner re-pair, D05/M01, C0/P08/G08, R2 restore/custody, physical Android, and Audio acceptance remain open. See [current System/AI Core evidence](../evidence/REV4/system/system-ai-ready-recheck-20261012T1342-ict.json) and its SHA-256 sidecar.

## Post-test System and Core readiness — 2026-10-12 13:46 ICT

After the isolated Core/P08 suite, `/ready` and Gateway `/health` still pass with zero active inference and zero Ollama-resident models. The focused Core/P08 suite passed **86/86**; current RAM is about **3.34 GiB**, below the **8 GiB** live D05/M01 floor, so no inference was started. Storage and five encrypted backups remain healthy, and the private overlay is online. Public Production still serves `main-A3SKVIVO.js`. Fresh post-test snapshot and sidecar: [System and AI Core readiness](../evidence/REV4/system/system-ai-ready-recheck-20261012T1346-ict.json).

## Current Client/PWA candidate browser check — 2026-10-12 13:51 ICT

The Production-config local candidate rendered the Login and device-pairing UI in a browser. Its six required static routes returned HTTP 200; service-worker hash entries and manifest icons verify **52/52** and **8/8**. After stopping the loopback preview server, opening `/login` in a new browser tab still rendered the cached app shell. This verifies the unauthenticated cached shell only; it does not verify authenticated offline data/sync, a browser-process restart, Android, or Production. Evidence: [candidate PWA integrity](../evidence/REV4/system/pwa-candidate-integrity-20261012T1348-ict.json) and [offline preview check](../evidence/REV4/system/pwa-local-preview-offline-20261012T1351-ict.json).

The existing Vercel SPA rewrite is not changed here: Vercel documents that filesystem paths take precedence before rewrites. The Production HTML fallback is therefore consistent with the prior failed/incomplete deployment, but the cause can only be confirmed after a successful preview/Production deployment. See [Vercel route configuration](https://vercel.com/docs/project-configuration/vercel-json).

## System assembly continuation — 2026-10-12 16:25 ICT

The latest deployment/build and local readiness facts remain in the [16:00 System checkpoint](../evidence/REV4/system/system-ready-checkpoint-20261012T1600-ict.md); this pass did not deploy, pair an Owner, change the canonical DB, or run acceptance tests. Source work now closes the System supervisor gap for Audio: opt-in loopback F5/TTS processes, lazy F5 model loading, cold/warm RAM+VRAM guards, internal token forwarding, lifecycle recovery, and safe Audio-off degradation when dependencies or startup headroom are unavailable. The feature remains off in Production and this code has not yet received runtime acceptance.

See the [16:25 System and AI Core assembly checkpoint](../evidence/REV4/system/system-ai-assembly-checkpoint-20261012T1625-ict.md) for the source-audit boundary and remaining gates. Owner relay, D05/M01 qualification, R2 independent recovery/cutover, connected-device acceptance, and live audio playback remain open. Provider connectors stay deferred to the final implementation segment per the user's direction.

## Production release and integration checkpoint — 2026-10-12 16:45 ICT

The final root CI passed **397/397** with production Client/API builds and health smoke; the Python TTS suite passed **50/50**. Production deployment `dpl_DLNpixLq6X9WbALHk4xVkzS8qA2w` is `READY`. Its runtime is local SQLite via relay, signup off, Memory/File/Document RAG on, Audio off. Production app, PWA manifest, service-worker manifest, and service worker return HTTP 200; the live bundle contains tab-session restore and exact-rejection token recovery. This proves the release contains the fix, not that an authenticated Owner relay session has completed after the release. See the [16:45 Production/System checkpoint](../evidence/REV4/system/production-release-and-integration-checkpoint-20261012T1645-ict.md).

Open gates are fresh Owner pairing and Web→relay→PC→SQLite continuity, D05/M01 (current RAM 7.86 GiB < 8 GiB floor), protected current-source R2 recovery/custody/cutover, physical Android acceptance (no ADB device attached), and live Audio playback/lip-sync. Provider activation remains deferred. Requested cache removal was rejected by automatic approval review; only Git ignore rules were added, so the approximately 1.82 GB remains on disk.

## Live local speech synthesis — 2026-10-12 16:49 ICT

The guarded offline F5/TTS smoke passed on the PC: 140,332-byte mono WAV, 24 kHz, non-silent audio, no fallback, 2.922 s synthesis, and the sample was not saved. The temporary TTS ports closed afterward; API `/ready` and Gateway `/health` stayed healthy. This verifies local synthesis through the lazy F5 service only; Production Audio remains disabled, and Client playback/lip-sync/interruption still need a connected user device. Evidence and SHA-256: [live TTS smoke](../evidence/REV4/system/tts-live-smoke-20261012T1649-ict.json).

## Superseding live acceptance checkpoint — 2026-10-12 17:37 ICT

- Current read-only checks: PC API `/health` and `/ready` returned 200; Node Gateway `/health` returned `ok`, idle at standard/router/Memory contexts **8192/2048/4096** with vector Memory and automatic capture configured, and Ollama had zero resident models after the isolated test. `GFWebAppLocalSystem` and `GFWebAppRelayWorker` scheduled tasks are Running; Tailscale reports Running. This is service readiness, not backup/cutover acceptance.
- Read-only `supabase migration list --linked --workdir infra` on Supabase CLI **2.109.0** returned all **10/10** local migration versions matched remotely. No migration was applied in this check.
- Production serves Client bundle `main-FD3W2E5U.js`; manifest, `ngsw-worker.js`, and `ngsw.json` return 200. The signed-in Owner tab restored its paired session. Read-only Home, Tasks, Calendar, Notes, and Memory views all resolved to their current empty states without a connectivity banner; Memory retrieval preference is off and automatic capture preference is on. No business data was written.
- The prior relay connectivity banner was transient: the remote health probe now allows 20 seconds, and the current browser check clears it after the relay response. Do not claim low-latency or offline continuity from this pass.
- Still open: protected current-source R2 archive/restore, independent recovery-key custody and canonical cutover; physical Android install/UI; authenticated offline PWA restart; live Client audio playback/interruption/lip-sync; owner-reviewed Memory/privacy/deletion; exact model/embedding selection and C0/P08/G08 gates. Provider connectors remain deferred to the final implementation segment.
- Latest live AI evidence is in [P08 report](../evidence/P08/report.md) and [D05 report](../evidence/D05/report.md). It used an isolated synthetic SQLite DB, not production Owner rows.


## Android relay acceptance and safe bridge logging — 2026-10-12 22:24 ICT

The unlocked Honor phone was detected by ADB, the current Production-config Android debug APK was reinstalled, and the app restored its existing Owner session at /home. A read-only live trace showed Auth /auth/v1/user 200, relay client-key 200, PC-key 200, and five relay job submissions accepted with 202 and five completions polled with 200. No valid-session or pairing error banner was visible. No user-initiated create/update/delete action was performed. This is a real mobile authenticated read-path relay check; it is not a fresh password-login, write-path, offline-sync, or release-build acceptance. Machine-readable evidence: [mobile relay check](../evidence/REV4/system/android-mobile-relay-live-20261012T2224-ict.json) and SHA-256 sidecar.

The first debug APK exposed Capacitor native-plugin request/response logging into local Android logcat. The app config now sets loggingBehavior: none; the updated APK was rebuilt and installed, and the old log buffer was cleared before the retest. Post-patch aggregate checks found zero access-token, refresh-token, private-key, or Capacitor plugin log markers. This APK remains a debuggable test build, not a distribution release. See [capacitor.config.ts](../../apps/client/capacitor.config.ts).

Gateway liveness root cause was a health probe waiting on Ollama's slow /api/tags inventory under a 1.5-second Supervisor timeout. Health now probes only /api/version; /v1/models retains inventory checking. Focused health/Core tests passed **27/27**. Three live Gateway probes returned in **11, 19, and 15 ms** with API /ready 200. The latest isolated P08 run passed Router **80/80**, signed read-only/receipt-replanning cases, and synthetic automatic vector-Memory capture/retrieval. It used at most one resident model but sampled minimum free RAM fell to **4.81 GiB**, under the 8 GiB policy; this does not close D05/M01. No production model is selected; standalone Qwen3.5 9B remains **9/11**. See [Gateway/Core recheck](../evidence/REV4/system/gateway-live-core-recheck-20261012T2224-ict.json), [P08 report](../evidence/P08/report.md), and [D05 report](../evidence/D05/report.md).

Current API/Gateway and private overlay respond; TTS is unreachable while Audio is off. System diagnostics are low-space: D: has **3,895,484,416 bytes** free against a **5,368,709,120-byte** floor. The attempted removal of the task-created Gradle cache and exact temporary screenshot was blocked by automatic approval review (blocked by policy), so I did not retry through another deletion route. Cache cleanup remains an operational blocker. Other open gates include fresh phone login, signed release/WebView-debug review, Audio playback/lip-sync, owner-data recovery/deletion and independent key custody, exact embedding qualification, and final C0/P08/G08–G12 acceptance.


## Post-mobile full root CI and live readiness — 2026-10-12 22:50 ICT

The fresh root `npm run ci` completed with exit 0: format, lint, typecheck, production Client/API build, **405/405 tests**, and health smoke all passed. This includes the current System/AI Core source and complements the focused Gateway-health suite and successful Android APK build. It does not mean a production AI model was selected or that live owner-data recovery passed.

After CI, local API /ready returned 200 and Gateway /health returned ok with zero active inference. The local service probe reports API/Gateway responding and private overlay online; TTS is unreachable while Audio stays disabled. ACL verification passed for **43** local-data objects and **3** secret files. Diagnostics now report storage ok, **10,291,769,344 bytes** free on D: against a **5,368,709,120-byte** floor, **8,789,020,672 bytes** available RAM, **13,345 MiB** free VRAM, and **7 fresh encrypted backups**. Evidence: [root CI and readiness](../evidence/REV4/system/post-mobile-root-ci-readiness-20261012T2250-ict.json).

The last physical phone check passed authenticated relay reads with no session/pairing error, but ADB is currently disconnected and the check used the existing Owner session. Fresh phone login and signed release acceptance remain open. The latest isolated P08 Router passed **80/80** but used synthetic data; its sampled minimum free RAM was **4.81 GiB**, so D05/M01 remain not passed and no production model is selected. R2 owner-data recovery/custody/cutover, Audio playback/lip-sync, exact embedding qualification, and final C0/P08/G08–G12 remain open.

## Current System and Core operations recheck — 2026-10-12 23:12 ICT

Production runtime and Supabase Auth settings return 200; email authentication is enabled and public signup is disabled. Local API/Gateway are ready, the private overlay is online, SQLite and seven encrypted backups are healthy, System/Relay Worker tasks are Running, and data/secrets ACL checks pass **43/43** and **3/3**. Current diagnostics show 8.02 GiB RAM, 13,328 MiB VRAM, and 9.58 GiB free on D:. The independent TTS suite passes **50/50** using fake engines; Audio remains disabled and there is no playback/lip-sync acceptance. See [machine-readable recheck](../evidence/REV4/system/system-core-audio-auth-recheck-20261012T2312-ict.json).

No Android device is visible in ADB. The last real-device relay check restored an existing Owner session; it did not test fresh login. D05/M01 and production model selection remain open, the latest live P08 used synthetic data and fell to 4.81 GiB free RAM, and current-source independent R2 key custody/restore, authenticated offline PWA, and final C0/P08/G08–G12 acceptance still need closure.

## Latest System and Android checkpoint — 2026-10-12 23:47 ICT

The phone is connected to ADB (`DNP-NX9`, Android 16). The installed `app.gfweb.secretary` debug APK stayed on `/settings` after a WebView reload; a boolean-only check found the paired indicator, no `A valid device session is required` error, and no login form. No credentials, page text, or tokens were read. The session-list heading did not match this probe, so use the separate 23:25 triage for that observation. Fresh login, relay traffic/status from the reload, and signed-release acceptance remain open. See [current phone recheck](../evidence/REV4/system/android-current-session-read-only-recheck-20261012T2343-ict.json) and the prior [authenticated mobile relay read-path](../evidence/REV4/system/android-mobile-relay-live-20261012T2224-ict.json).

The follow-up at 23:47 reports API/Gateway responding, private overlay online, and TTS unreachable while Audio is disabled. Diagnostics at 23:46 report `status=ok`, storage/backups healthy, **10,110,808,064 bytes available RAM**, **13,294 MiB free VRAM**, **10,290,384,896 bytes free on D:** (above the **5,368,709,120-byte** floor), and **7** fresh encrypted backups. See [machine-readable System/phone evidence](../evidence/REV4/system/system-operations-mobile-followup-20261012T2347-ict.json) and SHA-256 sidecar. The isolated D05 run passed its selected composite profile and hybrid Router but remains qualification-only. Still open: D05/M01 and exact embedding selection, fresh login and release, authenticated offline-PWA restart, audio playback/lip-sync, current-source R2 recovery/key custody and deletion replay, and final C0/P08/G08–G12 acceptance. The prior 23:12 snapshot below is historical and superseded for current phone/D05 readings.

## Latest System, Core, Production, and Android recheck — 2026-10-13 00:43 ICT

A fresh root CI run completed successfully: formatting, lint, typechecks, production Client/API builds, **405/405 tests**, and health smoke all passed. API /ready and Node Gateway /health returned HTTP 200; the System and encrypted relay-worker scheduled tasks are Running; private overlay is online. Data ACL verification passed on **43** objects and secrets ACL on **3** files. Diagnostics report healthy encrypted storage, **7** fresh backups, **11,124,436,992 bytes** available RAM, **13,280 MiB** free VRAM, and **10,274,607,104 bytes** free on D:. Gateway reports contexts **8192/2048/4096**, configured vector/automatic Memory, zero active inference, and Audio disabled. See [machine-readable System/Core recheck](../evidence/REV4/system/system-core-recheck-20261013T0043-ict.json), its [summary](../evidence/REV4/system/system-core-recheck-20261013T0043-ict.md), and SHA-256 sidecar.

A new public Production fetch serves **main-LAL6IF6O.js** (HTTP 200; SHA-256 **d08cc0213a8085eeef2dc371e76617d8c311b09ddaf4b5d38ea449b3bdaca6bb**). Runtime config confirms local-PC data through remote relay, public signup disabled, and Audio disabled. Production PWA integrity passed **52/52** service-worker hashes and **8/8** manifest icons; /login, /home, /calendar, /tasks, and /settings return HTTP 200 HTML shells. This confirms hosted artifacts are current, not authenticated offline restart or independent phone-network access.

The **00:34 ICT** physical Android check previously passed authenticated read-only relay and awake WebView offline/online-emulation recovery using the existing paired session. This recheck found zero ADB devices and no physical Android/MTP/ADB device in Windows, so the phone check could not be repeated after the user's wake/open action. D05/M01 and production model selection, C0/P08/G08–G12 acceptance, fresh login and signed APK, true network-switch/full offline restart, current-source R2 restore/rollback and independent key custody, Audio playback/lip-sync, and provider connectors remain open. Provider connectors remain deferred to the final segment per user direction.

## Docker image-cache cleanup — 2026-10-13 00:51 ICT

Removed exactly four Docker images with zero container references (Logflare, Vector, pg_prove, imgproxy). Docker image accounting decreased from **18.29 GiB / 19 images** with **1.444 GiB reclaimable** to **16.85 GiB / 15 images** with no reclaimable image cache. All **21/21** containers remain running, including both Supabase projects and Open WebUI; no volume or database was removed. Six project-labeled volumes remain, including two unlinked Edge Runtime volumes totaling **84.26 MiB**. See [cleanup record](../evidence/REV4/system/cache-cleanup-20261013T0051-ict.md) and [JSON/hash](../evidence/REV4/system/cache-cleanup-20261013T0051-ict.json).

## Live System and Core gate recheck — 2026-10-13 01:06 ICT

API `/ready`, Node Gateway `/health`, private overlay, SQLite/storage, and scheduled encrypted backups are healthy. Host has **8.27 GiB** available RAM, **13,261 MiB** free VRAM, **9.57 GiB** free on D:, and **7** fresh encrypted backups. Gateway is idle at 8192/2048/4096 contexts with no Ollama model resident. Production runtime config has Memory and Document RAG flags enabled, local-PC data over the relay, public signup and Audio disabled.

Fresh C0/System integration tests passed **35/35**, C0/Core fixtures **27/27**, and Document RAG System/Gateway tests **4/4**. This is local contract/fixture evidence and does not accept/freeze C0, pass G08, or prove Owner/mobile behavior. The Android phone still is not visible in ADB or Windows' Android/MTP inventory. See the hash-verified [System/Core recheck](../evidence/REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.md) and [JSON](../evidence/REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.json).


## Android reconnect and exact M01 alternate-backend check — 2026-10-13 01:20 ICT

API and Node Gateway still respond; private overlay is online, storage is healthy, and seven encrypted backups remain fresh. The latest system snapshot measured 8.79 GiB available RAM, 13,305 MiB free GPU memory, and 9.45 GiB free on D:. TTS is unreachable while Audio remains disabled. Full root CI last passed 405/405 at 00:43 ICT; fresh focused results remain C0/System 35/35, C0/AI Core 27/27, and Document RAG 4/4.

The user connected the phone, but the new check still sees zero ADB devices and no physical Android/MTP/HONOR/ADB PnP entry. The generic USB interface Windows identified as iSUPER GAME LINK is a USB Audio Device, and spacedesk Android Control is virtual. The phone cannot yet be retested from this host. ADB pairing/session, signed-release WebView acceptance, real network offline restart, and live Audio playback remain open.

A separately isolated llama.cpp b11574 Vulkan run loaded the exact EmbeddingGemma 2 Q8 file and completed M01's synthetic SQLCipher evaluation at 512D and 768D. It measured 17/19 Recall@5, 15/17 positive top-1, five wrong-memory queries, and 1/4 empty negatives at both tested 512D thresholds. This is below the prototype target and does not justify switching the current profile; see the [M01 comparison](../evidence/R2/memory-m01-evaluation-20261009.md) and [hash-verified system/M01 JSON](../evidence/REV4/system/system-ai-m01-recheck-20261013T0120-ict.json). The app still calls Ollama for embeddings, so the alternate backend result is runtime evidence only, not production integration.

The test listeners were stopped. Automatic approval review rejected removal of the task-created test cache; 123,403,430 bytes remain under .cache/rev4-m01-llama-b11574 plus a PID marker. No alternate deletion route was attempted.

## Current post-CI and deployed Client verification — 2026-10-13 02:33 ICT

The current root CI passed **408/408** with production builds and health smoke. API/Gateway, SQLite/storage, seven encrypted backups, and the private tailnet respond healthy. Production serves the same `main-LAL6IF6O.js` bytes as the current local build; its runtime config selects local SQLite over the relay, keeps public signup off, and enables Memory, File Storage, and Document RAG while Audio stays off. All eight tested application/PWA routes return their expected content types. No hosted settings or business data changed.

Host resources are **6.42 GiB available RAM**, **13,235 MiB free VRAM**, and **9.28 GiB free on D:**. No model is resident. Do not start the 9B/P08 live path below the current **10 GiB** reserve. Hybrid Router/composite/standalone/M01 results and current limitations are recorded in [post-CI Production evidence](../evidence/REV4/system/system-core-post-ci-prod-recheck-20261013T0233-ict.md) and its JSON/hash sidecar.

ADB remains empty and Windows has no Android/MTP device; no fresh phone login was observed in this pass. Offline authenticated restart/network switching, signed release, live Client Audio playback, current-source R2 recovery/key custody, Owner-reviewed Memory privacy/deletion, production model selection, and final C0/P08/G08–G12 acceptance remain open. Provider connectors remain deferred to the final implementation segment.

## Runtime resource guard and current USB check — 2026-10-13 02:48 ICT

Root CI now passes **416/416** after adding production-server RAM/VRAM guards to every LiveModelProvider role; new DeepPlanner loads require 10 GiB RAM, other new model loads 8 GiB, and all guarded GPU loads require 4,096 MiB free VRAM. Resident inference uses the qualified 3.5 GiB/2,048 MiB reserve, CPU-only mode skips GPU sampling, and model requests are serialized. The supervised Gateway task was gracefully restarted at zero active inferences and API/Gateway readiness returned ready. Current host RAM is 6.41 GiB, so no live inference was started. The user has plugged in and awakened the phone, but the SDK still enumerates zero ADB devices; physical acceptance remains open. See the [02:48 runtime guard evidence](../evidence/REV4/system/system-runtime-resource-guard-20261013T0248-ict.md) and hash-verified JSON.

## Android login readiness after reconnect — 2026-10-13 02:52 ICT

The phone now enumerates as one authorized Honor DNP-NX9 on Android 16. I installed the current debug APK in place (`adb install -r`), launched it, and verified only the WebView path/control state: `/login`, online, configured sign-in button enabled, and no auth/pairing error displayed. No credentials, chat, Memory, or Owner content were read, and no login/pairing request was sent. Fresh sign-in and relay remain pending the Owner entering credentials on the phone. See [Android login readiness](../evidence/REV4/system/android-login-ready-20261013T0252-ict.md) and its machine-readable JSON/hash sidecar.

## Latest System and Production Client checkpoint — 2026-10-13 05:10 ICT

Production Client deployment `dpl_8LYjLgjbrdVbooHiUEpgDzRgfow3` is **READY** and aliased to the primary Vercel URL. The live Client bundle hash matches the local production bundle; runtime configuration remains local PC data over the encrypted relay, owner-only signup, and Audio off. Supabase Auth health/settings are HTTP 200 with Email enabled and signup disabled; unauthenticated relay requests return the expected 401. See [deployment evidence](../evidence/REV4/system/vercel-production-login-ui-deploy-20261013T0510-ict.md).

The Android 16 emulator has the matching current Production-config debug APK installed in place; login and pairing UI render and the email field opens the keyboard. The physical phone is absent from ADB and Windows currently shows only virtual spacedesk Android Control. Supabase's aggregated four-hour Auth log window showed password-grant HTTP 200 at 01:51 and 03:49 ICT and no later grant; because identifiers/IPs were not queried, this cannot identify the Owner's latest attempt. Fresh mobile Owner sign-in, pairing, relay-to-SQLite read, and signed release therefore remain open.

Fresh local API/Gateway/storage/backups/overlay checks remain healthy. AI Core uses the selected Node Gateway profile at 8192/2048/4096 contexts, one model at a time, with the configured 512D `embeddinggemma:latest` vector/automatic-Memory profile. Ollama has zero resident models. Current RAM is 5.4 GiB and free VRAM 13,060 MiB; no new inference was started below the guard. Existing live P08/System at 03:35 and selected composite D05 4/4 + Router 80/80 at 04:12 remain bounded synthetic/qualification evidence, not production model or final C0/P08/G08–G12 acceptance.

## System and AI Core regression recheck — 2026-10-13 05:19 ICT

Root CI passes **421/421** with builds, lint, formatting, typechecks, and SQLite health smoke. The safe TTS suite passes **41/41**. System services, storage, eight encrypted backups, overlay, and ACLs are healthy; D: remains above its configured floor. Production /login and Auth health return 200. Gateway is idle with one-model concurrency and the expected 8K profile. Host RAM is **5.15 GiB**, below the live inference reserve, so no model was started. Existing D05 4/4 + Router 80/80 and full synthetic P08 evidence remain qualification-only; D05/M01 and production selection are not passed. Physical fresh login, signed release, R2 independent recovery/cutover, offline network restart, Audio playback, and final C0/P08/G08–G12 remain open. See [hash-verified combined recheck](../evidence/REV4/system/system-ai-core-regression-recheck-20261013T0519-ict.md).

## Emulator and model readiness — 2026-10-13 05:28 ICT

The full Rev4 System suite passes **104/104** and Auth/client-session/relay passes **24/24**. A read-only fetch from the installed Android WebView confirms hosted Supabase/Vercel config, relay enabled, and Auth health HTTP 200 from within the emulator. WebView-only offline emulation/reload kept the bundled Login shell ready and restored online; no Service Worker was registered, so this does not close browser PWA offline acceptance. Local services/SQLite/backups/overlay respond, and all configured model tags are present. The emulator is at `/login` with no credentials entered. Its installed package rejected an in-place update from the current debug APK due to signing-certificate mismatch; it was not uninstalled. The available release APK is unsigned, embeds loopback config with relay off, and must not be used for phone testing. RAM is **5.34 GiB**, below the 8–10 GiB live inference start guards, so the current model path was not rerun. See [readiness evidence](../evidence/REV4/system/system-emulator-model-readiness-20261013T0528-ict.md).

## Login configuration triage and full CI rerun — 2026-10-13 06:10 ICT

- A fresh `npm run ci` rerun passed: formatting, lint, typechecks, Production Client/API builds, **422/422 tests**, and local `/health` + `/ready` SQLite smoke. `git diff --check` exited 0.
- The live Production runtime config and installed emulator's WebView config both point to the expected Supabase Auth and Vercel relay hosts, with PC-local data, relay enabled, and public signup disabled. Production login shell and Supabase Auth health returned HTTP 200. This proves endpoint availability/configuration, not that the Owner's password is valid.
- The emulator still shows a blank `/login` page with no auth/pairing message and no credential fields filled. ADB sees the emulator only; no physical phone is currently visible. No sign-in or pairing was attempted. The Relay Worker scheduled task reports running; anonymous relay probes return the expected authorization rejection.
- Therefore the reported failure still needs its exact on-screen error to distinguish password/Auth rejection from post-login device pairing/session or relay failure. No password, token, Auth identity, or Owner business row was read or changed.
- The existing 8K composite D05 and live P08 evidence remains valid for those exact isolated runs; no fresh inference was started during this recheck. Current source/system verification does not pass the remaining physical login/relay, release, recovery, PWA offline, Audio, Memory review, production-model, or final phase gates.
- Machine-readable evidence and SHA-256 sidecar: [live recheck](../evidence/REV4/system/system-ai-core-live-recheck-20261013T0603-ict.json).

## Current configured M01 embedding rerun — 2026-10-13 06:14 ICT

The exact active 512D `embeddinggemma:latest` digest was rechecked on 21 synthetic fixtures: Recall@5 **19/19**, positive top-1 **17/17**, wrong-memory/owner-leak/stale results **0**, and empty negative cases **4/4**. Automatic GPU placement reported 681,417,113 model VRAM bytes. The isolated runner and temporary SQLCipher files were cleaned; shared Ollama is idle. This is measured-not-accepted prototype evidence, not Owner-reviewed Memory approval or D19/D05 production acceptance. The artifact records `expected_model_digest=null` because startup was invoked in a child PowerShell; its observed loaded/tag digest was independently matched to the configured digest. See [current M01 result](../evidence/R2/memory-m01-active-512d-th035-20261013T061350+0700.json).

## PWA browser isolation boundary — 2026-10-13 06:16 ICT

The IAB reused an existing browser session, so I stopped without further inspection. The isolated headless Edge/CDP launch was blocked by local tool policy before execution; browser Service Worker/offline reload acceptance remains open. No credentials or app data were changed. See [the combined checkpoint](../evidence/REV4/system/system-ai-core-live-recheck-20261013T0603-ict.md).

## Emulator auth validation and full CI — 2026-10-13 06:45 ICT

The Android 15 AVD exposed a Login form defect: submitting empty fields entered `busy` and left the button at “กำลังเข้าสู่ระบบ…” while Auth was pending. Login now validates nonempty email/password and email syntax before Auth; pairing validates a six-digit code before relay. On `Medium_Phone_2`, the updated debug APK showed both Thai validation errors and returned Login to ready state. The signer matched the installed APK, so the debug app updated in place without wiping data. No credentials or pairing code were entered. Client typecheck/build and offline Android debug build passed; root CI passed **422/422**, including format, lint, typechecks, production builds, and SQLite health smoke. This does not prove real Owner authentication or relay. Evidence: [emulator/System checkpoint](../evidence/REV4/system/system-emulator-auth-validation-20261013T0645-ict.md) and [JSON](../evidence/REV4/system/system-emulator-auth-validation-20261013T0645-ict.json).

Local policy blocked cleanup of the exact emulator scratch files and synthetic P08 database under `.cache`; no alternate deletion path was tried.

Mobile Owner login/pairing, signed release APK, PWA offline/service-worker reload, authenticated relay to PC SQLite, Audio playback/lip-sync, current-source R2 recovery/key custody, Owner Memory review/deletion, production model selection, and final C0/P08/G08–G12 acceptance remain open. Physical-phone testing is deferred until the user connects the phone.

## Latest System readiness check — 2026-10-13 07:23 ICT

Fresh local diagnostics report API/Gateway/Tailscale responding, storage and backups healthy (**8** fresh encrypted backups; D: free **9,643,900,928 bytes** against a **5 GiB** floor), **12,951 MiB** free VRAM, and no loaded Ollama model. TTS remains unreachable while Audio is intentionally disabled. OS `FreePhysicalMemory` is **7.67 GiB**, below the corrected **10 GiB** full-P08 preflight; no live model was loaded. Root CI passes **422/422** and fresh Rev4 System passes **104/104**. Emulator remains open for the Owner's private Login attempt while a temporary-close option is pending. See [P08/Core preflight evidence](../evidence/REV4/system/system-ai-core-p08-preflight-20261013T0720-ict.md) and [full CI/System evidence](../evidence/REV4/system/system-ai-core-ci-recheck-20261013T0719-ict.md).

## Auth and PWA isolation follow-up — 2026-10-13 07:41 ICT

Production Auth health and native-origin CORS pass, but aggregate token logs cannot identify the current device or login attempt. The in-app browser reused an authenticated session, so PWA offline testing stopped without interaction; a verified unauthenticated context remains needed. The fresh resource check found 7.52 GiB RAM and 12,927 MiB free VRAM, below D05/M01's 8 GiB RAM gate, so no inference ran. See [checkpoint](../evidence/REV4/system/system-auth-pwa-isolation-20261013T0741-ict.md), [JSON](../evidence/REV4/system/system-auth-pwa-isolation-20261013T0741-ict.json), and SHA-256 sidecar.
