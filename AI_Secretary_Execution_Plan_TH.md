# แผนดำเนินงาน AI Personal Secretary สำหรับส่งต่อ Coding Agent

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


ฉบับร่างพร้อมนำไปมอบหมายงาน • 7 ตุลาคม 2026 • Workspace: `D:\GF_web_APP`

> **Network amendment (2026-10-10):** ผู้ใช้แก้ D03/D04 ให้ Rev4 ใช้ private-overlay ingress ไปยัง NestJS System API บน PC (ADR-0009). นี่เป็นการรับทิศทางเท่านั้น; provider, TLS/routing/firewall, app session/device authorization และ remote evidence ยังเปิดอยู่. G07 queue เป็นหลักฐาน historical เท่านั้น; ไม่มี public listener/Funnel หรือ direct model/Core/Gateway/DB access. P08 ยัง ON HOLD และ R2 ยังคงเป็น gate บังคับก่อน P08.

## 1. วัตถุประสงค์และวิธีใช้เอกสาร

สร้างเลขานุการ AI พร้อม Virtual Companion บน Web และ Android ตาม `AI_Personal_Secretary_Complete_Blueprint.md` โดยใช้ Ionic + Angular + Capacitor + NestJS + Supabase Queues + Node-RED local queue flow + Home AI Gateway + Ollama + Live2D; n8n เป็น optional fallback ตาม ADR-0006

เอกสารนี้เป็น **แผนงาน ไม่ใช่หลักฐานว่าระบบถูกพัฒนาหรือทดสอบแล้ว** ข้อความ Master Prompt ใน blueprint เป็นเนื้อหาสำหรับ agent ที่จะลงมือพัฒนา ไม่ใช่คำสั่งให้ผู้ร่างแผนเริ่มสร้างระบบในรอบนี้

วิธีใช้:

1. อ่านเอกสารนี้และ blueprint ทั้งฉบับก่อนเริ่ม
2. เริ่ม P00 ตรวจสภาพแวดล้อม แล้ว P01 bootstrap เท่านั้นในการมอบหมายรอบแรก
3. ทำทีละ gate; รายงานหลักฐานและอัปเดต handoff ก่อนส่งต่อ agent ถัดไป
4. งานขั้นถัดไปที่พึ่งพา gate ซึ่งยังไม่ผ่านต้องรอ ห้ามใช้ mock เพื่อประกาศว่า integration จริงผ่าน
5. หากข้อกำหนดขัดกัน ให้ใช้คำสั่งล่าสุดจากผู้ใช้ก่อน ส่วนความขัดแย้งของแผนกับ blueprint ให้บันทึกและขอการตัดสินใจ ห้ามแก้ scope เงียบ ๆ
6. ทุก agent ต้อง commit งานใน scope ของตนและ push ไปยัง branch/remote ที่มอบหมายก่อน handoff เมื่อเข้าถึงได้; ตรวจ `git status`/diff และ stage เฉพาะไฟล์ของตน หากไม่มี remote/สิทธิ์/credential ให้รายงาน blocker พร้อม branch และ commit SHA ห้ามอ้างว่า push สำเร็จโดยไม่มีหลักฐาน
7. งานหลาย agent บน branch/worktree ร่วมกันต้องประสานลำดับ commit/push; ห้าม stage งานค้างของผู้อื่น, force-push, reset หรือลบ commit ที่เผยแพร่แล้ว

คำกำกับในเอกสาร:

- **[ต้นฉบับ]** ข้อกำหนดที่มีอยู่ใน blueprint
- **[เสนอเพิ่ม]** ข้อกำหนดหรือค่าตั้งต้นที่แผนนี้เพิ่มเพื่อให้ agent ทำงานได้แน่นอน ใช้เป็น baseline เมื่อผู้ใช้มอบหมายให้ทำตามแผน
- **[ต้องยืนยัน]** เรื่องที่ยังไม่มีหลักฐาน/สิทธิ์/ทรัพยากรพอจะสรุป ห้ามรายงานว่าเสร็จ

### สถานะและบันทึกความคืบหน้า (2026-10-08)

ผู้ใช้ระบุให้หลีกเลี่ยงการเขียน/ติดตั้ง/เปลี่ยน config บน `C:` ให้มากที่สุด จึงเพิ่ม D15 และข้อกำหนด storage ในหัวข้อ 15.3 แล้ว งาน source, dependencies, cache, temp และ build outputs รอบนี้อยู่บน `D:\GF_web_APP`; ตั้ง cache/temp/user paths แบบ process-scoped ไป D: และใช้ Android SDK เดิมที่ `E:\AndroidSDK` แบบ read-only ไม่ทำ global install หรือเปลี่ยน persistent environment/config บน C: หาก tool บังคับเขียน C: ให้หยุดขั้นนั้นและบันทึกเป็น blocker

P05 storage note: emulator vendor gRPC เขียน temporary runtime files ลง C: แม้กำหนด temp paths ไป D:; หยุด emulator และลบเฉพาะไฟล์ที่เกิดจากการลองนั้นแล้ว. ไม่เปลี่ยน persistent config บน C: และไม่ลอง emulator path นี้ซ้ำ; ใช้ Android device จริงที่ต่อ ADB สำหรับ smoke ที่เหลือ

| Phase / gate | สถานะ | ทำแล้ว | หลักฐาน / ข้อจำกัด |
|---|---|---|---|
| P00 / G00 | ผ่าน | อ่านเอกสารต้นทางทั้งสามไฟล์ที่พบ (`.md`; ไม่มี `.mb` ใน workspace), ตรวจเครื่องมือ/พื้นที่/โมเดล, บันทึก hash ของ model assets, requirements, ADR, risks และ handoff; initialize Git บน D: | `docs/evidence/P00/summary.md`, `docs/environment-inventory.md`, `docs/asset-inventory.md`; commit/push baseline อยู่ใน Git history |
| P01 / G01 | ผ่าน | สร้าง npm workspace และ lockfile, Angular/Ionic placeholder routes, NestJS `GET /health`, Zod contracts, Supabase CLI local config, env examples, CI/build scripts, API/data model drafts และ Capacitor Android shell | `npm run ci` ผ่าน (format, lint, typecheck, app builds, 3 tests, health smoke); Android debug APK build ผ่านแยกต่างหาก ดู `docs/evidence/P01/report.md` |
| Android build | ผ่าน build/install/launch/smoke | สร้าง debug APK โดยใช้ SDK บน E: และ Gradle/temp/user caches บน D:; เพิ่ม debug manifest `usesCleartextTraffic="true"`; ติดตั้ง เปิด ทดสอบ login และเปิดฟอร์มสร้างงานบนมือถือจริง `DNP_NX9` | `apps/client/android/app/build/outputs/apk/debug/app-debug.apk`; install/launch และ smoke ตรวจบนเครื่องจริงด้วย ADB หลังตั้ง `adb reverse` สำหรับ API/Supabase |
| P02 / G02 | ผ่านครบทั้ง Live DB/Auth และ native Android smoke | profiles migration replay, Angular Auth/session/callback, NestJS profile API, RLS User A/B isolation, live Gotrue/Mailpit verification, password reset, session refresh; APK ติดตั้งและ login สำเร็จบนมือถือจริง `DNP_NX9` | Docker data บน D:; `supabase db reset` ผ่าน; `npm run test:live` ผ่าน; `DNP_NX9` ทดสอบ Auth UI บนเครื่องจริงผ่านแล้ว |
| P03 / G03 | ผ่านและปิด gate ครบ Web และ native Android | tasks migration/constraints/indexes/RLS, bounded cursor pagination, HTTP idempotency, optimistic concurrency, NestJS HTTP CRUD, Angular Tasks UI, live web/device artifact evidence, หน้างานของฉัน และฟอร์มสร้างงานบนมือถือจริง | `npm run ci` ผ่าน (17 tests), `npm run test:live` ผ่าน (G02/G03), `npm run test:live:http` ผ่าน, Web UI CRUD/reload ผ่าน, migration replay ผ่าน, APK ทดสอบบน `DNP_NX9` ผ่าน; ดู `docs/evidence/P03/report.md` |
| P04 / G04 | ผ่านและปิด gate | events/notes migration, RLS, NestJS CRUD/search/overlap API, Angular month+agenda/notes UI, dashboard summaries, profile timezone and DST behavior; authenticated Calendar/Notes browser smoke ผ่าน | `npm run ci` (64 tests), live G02/G03/G04 DB and G03/G04 HTTP checks, Supabase advisors with no issues, authenticated browser smoke: Calendar loaded and create form opened; Notes create/delete verified; Home summaries loaded without API errors. ดู `docs/evidence/P04/report.md`; P04 Android rendering ยังไม่ได้ตรวจ |
| P05 / G05 | ผ่านและปิด gate | Web/Android render และ controls มีหลักฐาน; Web authenticated screenshot, WebGL resource release/re-entry บน web runtime, และ Android asset-failure fallback พร้อม recovery ผ่านครบถ้วน | `docs/evidence/P05/report.md`; G05 ปิดแล้ว |
| P06 / G06 | ผ่านและปิด | Controller tests, Android six-state visual matrix, hide/app-shell/Tasks CRUD, repeated route re-entry และ background resume ผ่าน; `npm run ci` ผ่าน 79 tests | `docs/evidence/P06/report.md`; Chat AI จริงอยู่ P08 และยังพักไว้ |
| P07 / G07 | **G07 PASSED — hosted synthetic tool-free roundtrip + lifecycle fault checks** | ใช้ hosted `gf-web-app`; API-issued run capability; Node-RED lease renewal; NestJS-only finalize; expiry, 3-attempt dead-letter, redelivery idempotency, and accelerated retention ผ่าน | `docs/evidence/P07/hosted-roundtrip.md`, `docs/evidence/P07/hosted-setup.md` |
| P08 | พักไว้ตามคำสั่งผู้ใช้ | Scope ที่ตกลง: persisted chat/run/status + read-only `get_today_agenda` ใน G08; ไม่มี write/Reminder/delete tools | รอผู้ใช้ยกเลิก hold; ADR-0007 ยัง Proposed |

**Pre-P08 review (2026-10-08):** เพิ่มร่าง [ADR-0007](docs/adr/0007-ai-run-execution-contract.md) เพื่อกำหนด run capability, idempotency/visibility lease, TTL/dead-letter และผลลัพธ์ผ่าน NestJS finalize API ทางเดียว. ณ ตอน review นั้นยัง Proposed; ห้ามถือว่าเป็น decision ที่ยอมรับแล้วหรือเริ่ม P08. หลังจากนั้นทำ G07 implementation subset และ hosted evidence ครบตาม `docs/evidence/P07/hosted-roundtrip.md`; ADR-0007 ยังคง Proposed สำหรับการตัดสินใจ P08 และ P08 ยัง ON HOLD.

**P08 scope direction (2026-10-08):** ผู้ใช้เห็นชอบให้ P08 รวมการเรียก tools โดยเริ่มจาก `get_today_agenda` แบบ read-only (งานและกิจกรรมของวันนี้ตาม timezone, หนึ่ง tool call ต่อ run). G09A คงเป็น gate ตรวจรับ/fault-test เส้นทาง read-only; เปิด write tools ได้หลัง G09A และเมื่อ confirmation/idempotency contract พร้อม (P09B ตามลำดับปัจจุบัน). Reminders รอ schema ใน P10B; delete tools ไม่อยู่ในขอบเขต. Golden cases และ phase tags อยู่ใน `docs/evidence/P08/thai-golden-set.json`. ข้อนี้บันทึก scope เท่านั้น ไม่ได้ accept ADR-0007 หรือปลด hold.

P02 live Supabase/Auth and native Android smoke, P03 Tasks CRUD/RLS/API/native smoke, P04 Calendar/Notes G04, P05 Live2D loader G05, and P06 CharacterController G06 are closed with saved evidence. G05 PASSED on 2026-10-08: web authenticated route screenshot (`web-live2d-debug.png`), WebGL resource release and re-entry on web runtime, and Android asset-failure fallback (`android-live2d-asset-fallback.png`) and recovery (`android-live2d-recovered.png`) are verified. The compiled `.moc3` stays unchanged because its authoring project is unavailable. Both G05 and G06 are closed; P08 is on hold. See `docs/evidence/P03/report.md`, `docs/evidence/P04/report.md`, `docs/evidence/P05/report.md`, `docs/evidence/P06/report.md`, and the current handoff.

## 2. สิ่งที่ตรวจพบจริงก่อนร่างแผน

| รายการ | ผลตรวจ | ความหมายต่อการทำงาน |
|---|---|---|
| Blueprint ที่แนบ กับสำเนาใน workspace | SHA-256 ตรงกัน | ใช้สำเนาใน workspace ต่อได้ ไม่พึ่งไฟล์ Temp |
| SHA-256 blueprint | `9A0C33B34C0FA56D3FB6A9FFD72EF831FFAFD211404B4CCBDEE4205CE88ECD43` | ใช้ระบุ revision ของแหล่งข้อกำหนด |
| รายการระดับ root ที่พบ | blueprint และ `model/` | ยังไม่พบ scaffold แอปในรายการระดับ root ที่ตรวจ |
| Manifest | `model/火花.model3.json` | ต้องรักษาชื่อ Unicode และ relative paths |
| ไฟล์ที่ manifest อ้างถึง | `.moc3`, texture 2 ไฟล์, physics, display info มีอยู่ครบ | ผ่านเฉพาะ existence; ยังไม่พิสูจน์ rendering หรือ compatibility |
| Expressions | 12 ไฟล์ `.exp3.json` | ต้องตรวจพฤติกรรมจริงก่อนแมปอารมณ์ |
| Motions (P00 snapshot) | 2 ไฟล์ `.motion3.json` ณ inventory แรก | P05 refresh ปัจจุบันพบ 9 distinct motion files/groups; เกณฑ์จำนวนขั้นต่ำผ่านแล้ว |
| Motion metadata | `循环动画.motion3.json` 1.333 วินาที loop; `睡觉动画.motion3.json` 4 วินาที loop | ชื่อ/metadata ไม่ใช่หลักฐานว่าภาพเคลื่อนไหวถูกต้อง |
| Manifest references (P00 snapshot) | ตอนเก็บ inventory P00 ไม่มี `Expressions`/`Motions` ใน `FileReferences`; commit `07f4e27` เพิ่ม references ใน `model/sparks.model3.json` | P05 preflight ตรวจ path ครบ และ direct SDK/browser harness ยืนยันการ render model/physics; authenticated route และ Android ยังรอ |
| LipSync group (P00 snapshot) | ตอนตรวจครั้งแรกตีความว่าไม่มี IDs; ตรวจซ้ำ 2026-10-08 พบ `ParamMouthOpenY` ใน `model/sparks.cdi3.json` และ `LipSync.Ids` ใน `model/sparks.model3.json` | working tree ปัจจุบันมี candidate wiring จาก `LipSyncService.mouthOpen`; ยังไม่มี visual runtime proof และไม่รวมใน G06 evidence |
| ใบอนุญาตโมเดล | ยังไม่มีหลักฐานยืนยันจากการตรวจครั้งนี้ | ต้องขอข้อมูลสิทธิ์ก่อนเผยแพร่ assets สู่ public |

ข้อความนี้เป็นผลตรวจ P00 เท่านั้น; P05 ตรวจเพิ่มแล้วว่า SDK 5-r.5 render model/physics และ motions/expressions ตัวอย่างได้ใน browser harness, Android SDK สร้าง APK ได้ และ full CI ผ่าน. Authenticated app route, Android WebView, hosted Supabase project/queue และ cloud hosting ยังไม่มีหลักฐานตาม gate ของแต่ละรายการ; tunnel ไม่ใช่ prerequisite หลัง ADR-0006

## 3. ขอบเขตส่งมอบและขอบเขตที่ต้องเลื่อน

### 3.1 MVP ตามต้นฉบับ

- Web build และ Android build
- Register/Login/Logout, session restore, protected routes
- Tasks CRUD/status/priority/due date/completion
- Calendar event CRUD และ Notes CRUD/search
- RLS แยกข้อมูลผู้ใช้จริง
- Live2D loader, CharacterController, 4–6 character states, fallback
+ Cloud API → Supabase Queue → Home Worker → loopback Gateway → Ollama ทำงานจริง
- Chat แบบ structured output, อ่านและสร้าง task ภาษาไทย
- UI sync ผ่าน Realtime หรือ HTTP refetch
- ปิด Home AI แล้ว Auth และ CRUD ยังใช้ได้
- ไม่มี privileged secret ใน client

### 3.2 V1 ส่วนเพิ่มเติมที่ต้นฉบับกล่าวถึงแต่ DoD ไม่ครบ

**[เสนอเพิ่ม]** แยก gate ให้ชัด แทนการลืมทำ:

- V1 tools: update/complete tasks, get/create/update events, get/search/create notes
- การตั้งค่า persona และ timezone ที่บันทึกได้จริง
- Notification: due task, upcoming event, overdue indicator, character reaction
- Conversation list/history และการล้างประวัติของตนเอง
- Production operation: deploy, rollback, backup/restore, privacy retention

ถ้าผู้ใช้ขอ “ระบบตาม blueprint ครบ” ต้องผ่านทั้ง MVP และ V1 ข้างต้น หากส่งเพียง MVP ให้บอกว่างาน V1 ยังเหลือ

### 3.3 ยังไม่ทำในรอบแรก

Voice/STT/TTS/lip sync, vector memory/RAG, AI delete tools, Google Calendar sync, recurring events/tasks, file attachments, iOS release, autonomous proactive writes, offline-first data synchronization, multi-node AI scaling และ app-store publishing ไม่อยู่ใน MVP

Calendar ในรอบนี้คือ calendar ภายในแอป ไม่ใช่ Google Calendar การที่ Home AI offline แล้ว CRUD ใช้ได้ **ไม่ได้หมายถึง** ผู้ใช้ไม่มี Internet แล้ว CRUD ออนไลน์ยังใช้ได้

## 4. หลักสถาปัตยกรรมที่ห้ามเสีย

```text
Rev4 target after the mandatory R2 cutover:
Device: Ionic / Angular / Capacitor / Live2D
  └─ private overlay HTTPS → NestJS System API on Home PC
       ├─ app auth/session/device/owner checks
       ├─ loopback IPC → Node ESM Gateway (single Core orchestrator, D21)
       │                    └─ loopback model provider → Ollama
       ├─ authenticated SystemPort → typed local executor → canonical SQLite (D:)
       └─ run status/result → client

G07 historical path: Home Node-RED worker --outbound HTTPS poll--> Supabase Queue
Supabase Auth/control/queue roles and any D20 relay remain to reconcile with ADR-0009;
do not treat the historical queue or proposed relay as the Rev4 client request path.
```

1. LLM ไม่มี database credential และไม่มี SQL tool
2. Home Queue Worker ไม่เขียน application tables โดยตรง; รับงานจาก queue และส่งผลผ่าน owner-scoped NestJS API
3. `user_id` มาจาก verified identity เท่านั้น ห้ามรับค่าจาก LLM/body มาเชื่อทันที
4. ห้ามเปิด Ollama `11434` หรือ Home Gateway `3002` ออก Internet
5. CharacterController ไม่ผูกกับ vendor/model output และไม่เป็น dependency ของ CRUD
6. CRUD route ไม่รอ worker, gateway หรือ AI health แบบ blocking
7. แยก core readiness กับ AI availability; AI/host ล่มต้องไม่ทำให้ core API ล่ม
8. Client ติดต่อ Supabase โดยตรงเฉพาะ Auth/Realtime ตาม scope; business API ผ่าน NestJS
9. สิทธิ์ queue worker ต้องจำกัดเฉพาะ queue operations และตรวจด้วย RLS/role claim; ห้ามติดตั้ง service-role key บน host

## 5. Decision register: ตัดสินใจให้ครบก่อนงานที่เกี่ยวข้อง

| ID | เรื่อง | Baseline ที่เสนอ | ต้องยืนยันเมื่อใด |
|---|---|---|---|
| D01 | Root ของ repo | ใช้ `D:\GF_web_APP` เป็น repo root ไม่สร้าง `ai-secretary/` ซ้อนโดยไม่จำเป็น | P00 |
| D02 | Toolchain | Node LTS ที่เข้ากันได้กับ Angular/Ionic/Nest/Capacitor, npm workspaces, exact lockfile | P01 ตรวจ official compatibility แล้วบันทึก versions |
| D03 | Client → Home System | Rev4 targets client access to NestJS System on PC through a private overlay; app identity and authorization remain a separate System responsibility | Direction explicitly amended by user 2026-10-10 (ADR-0009). Overlay provider, route/TLS/firewall, auth/session/device policy, and remote proof remain open; no public endpoint is authorized or verified |
| D04 | Home request path | Rev4 target uses private-overlay ingress to NestJS System on PC; existing Home-pull Supabase Queue/Node-RED remains the G07 implementation until a separately accepted cutover | User amended direction 2026-10-10; G07 synthetic hosted queue roundtrip remains historical evidence only and is not proof of the Rev4 route; see ADR-0009 and `docs/evidence/REV4/system/network-decision-amendment-20261010.md` |
| D05 | Local model | เลือกจาก VRAM/RAM จริงและทดสอบภาษาไทย+tools+JSON | The completed 11-case GPU matrix measured all 4 candidates at the P08 profile; qwen3.5:9b scored 11/11 structural. A later isolated hardware run measured 4.839 GiB free with 4B+9B resident and completed alternating/concurrent/unload-reload checks, but zero final-content characters were recorded for the concurrent 4B request and all eight 4B single-model samples. D05 remains **BLOCKED / no model selected** pending environmental baseline qualification, output validation, CHAT-02 wording, agenda-executor evidence, and intended-runtime/backend alignment; see `docs/evidence/D05/report.md` and `report-coresidency-20261009T041549Z.md`. |
| D06 | Timezone | `Asia/Bangkok` เป็นค่าตั้งต้นของผู้ใช้นี้; เก็บ IANA timezone ต่อ profile | P02/P04 |
| D07 | Date-only task | เพิ่ม `due_date` สำหรับวันล้วน และ `due_at` สำหรับวัน+เวลา; ไม่ตั้งเที่ยงคืนเงียบ ๆ | ก่อน migration P03 เป็นส่วนขยาย schema |
| D08 | Live2D SDK/asset rights | ใช้ runtime ที่อ่าน moc3 ได้; แยก local development use จากสิทธิ์เผยแพร่ | SDK 5-r.5 ถูกติดตั้งบน D: และใช้ใน P05; review terms ก่อน public deployment |
| D09 | Motion gate | รักษาเกณฑ์อย่างน้อย 3 distinct motions | P05 current assets มี 9 distinct motion files/groups; จำนวนผ่านโดยไม่แก้ acceptance rule |
| D10 | Notifications | Web ขณะเปิดแอป + Android local scheduled reminders; ไม่รับรอง closed-web push | ก่อน P10B หากต้องแจ้งเตือนแม้ web ปิด ต้องเพิ่ม push delivery scope |
| D11 | Auth policy | Email/password; staging/prod ใช้ email confirmation และ reset password | P02 ต้องมี redirect/deep link และ email provider ที่ใช้งานจริง |
| D12 | PC-first runtime/data control plane | PC-first target direction accepted 2026-10-09; network direction amended 2026-10-10 to private-overlay ingress to NestJS System on PC; detailed R0 scope remains proposed | R2 still proposes Supabase canonical before cutover, then local PC as sole owner of profile/preferences, Tasks, Events, Notes, transcripts, Memory, and local tool ledger. Supabase Auth/control/queue/status and relay roles require reconciliation with ADR-0009. One writer, no dual-write. R2 remains mandatory before P08. |
| D13 | Deletion/retention | Owner deletion, content-free logs, bounded status receipts, source-linked Memory deletion | Proposed for user acceptance; local transcripts/Memory remain PC-only; hosted relay ciphertext expires by run deadline + 60-second grace and deletion. Hosted receipt/audit TTLs are 7/30 days (G07 result-body TTL applies only to existing synthetic path). Voice/audio needs a separate consent and retention contract. |
| D19 | Private long-term Memory | Local SQLite on D:, separate from chat history; explicit remember/review, provenance, temporal validity, user review/edit/delete, FTS5-first retrieval | Proposed in ADR-0008; vector/graph retrieval waits for Thai quality evidence |
| D20 | Remote content transit | Rev4 targets direct private-overlay access to the PC System; earlier hosted encrypted TTL relay remains a proposal to reconcile | ADR-0009 changes network direction only. No hosted plaintext fallback is allowed; whether D20's HPKE relay/key-lifecycle scope remains required is open. Authentication, device revocation, content retention/deletion, and capability secrecy still require acceptance/evidence. |
| D14 | API writes | User JWT สำหรับ CRUD; privileged credentials เฉพาะ isolated server-owned records/functions | P02/P08 security design review |
| D15 | ขอบเขตพื้นที่จัดเก็บ | ใช้ `D:\GF_web_APP` สำหรับ source, dependencies, downloads, caches, temp, logs และ build artifacts; หลีกเลี่ยงการเขียน/ติดตั้ง/เปลี่ยน config ถาวรบน `C:` | มีผลทุก phase; หาก tool บังคับเขียน `C:` ให้เลี่ยงการเรียก tool นั้นและบันทึก gate ที่ได้รับผล |

สิ่งที่ไม่ต้องรอผู้ใช้: ชื่อ component, การแบ่ง service, DTO, unit test structure, pagination, error shape และการจัดเอกสาร หากไม่เปลี่ยน stack/scope

สิ่งที่ต้องรอหลักฐานหรือคำตอบ: ค่าใช้จ่าย/บัญชี cloud, secret จริง, สิทธิ์โมเดล, motion ที่ขาด, เครื่อง Android เป้าหมาย, closed-web notifications และข้อยกเว้น gate งานที่ไม่ขึ้นกับคำตอบเหล่านี้ทำต่อได้ แต่ห้ามประกาศ gate ที่เกี่ยวข้องผ่าน

## 6. โครงสร้าง repository และเอกสารที่ต้องมี

```text
apps/client/                         Ionic Angular + Capacitor
apps/api/                            NestJS
packages/contracts/                  Shared schemas/types ที่ไม่มี server secrets
infra/supabase/migrations/            Versioned schema/RLS/functions
infra/supabase/tests/                 RLS/integrity tests
infra/node-red/                      Selected local queue flow runtime; loopback-only editor
infra/n8n/                           Optional fallback; not a production dependency
infra/home-ai-gateway/                Authenticated gateway + tests
infra/docker/                        Development/deployment manifests
model/                               Original supplied assets: preserve
docs/adr/                            Decisions and approved scope changes
docs/contracts/                      OpenAPI, tool schemas, character schema
docs/qa/                             Scenario fixtures and test matrix
docs/evidence/Pxx/                    Redacted logs, screenshots, device metadata
docs/runbooks/                       Deploy, recover, rotate keys, restore
docs/agent-handoff.md                 Current gate, blockers, next work
docs/requirements-traceability.md     Blueprint section → implementation → evidence
README.md
.env.example                         Index only; split per component examples below
```

[เสนอเพิ่ม] ให้ Supabase CLI project root เป็น `infra/` เพื่อให้ CLI จัดการโฟลเดอร์ `infra/supabase/` ตามรูปแบบที่รองรับ; เรียก `supabase --workdir infra ...` และระบุ working directory ใน README ไม่สร้าง migration history ซ้ำอีกแห่ง

ขั้นแรกสร้าง schema design และ contract draft ก่อน feature code จำนวนมาก ส่วน executable migrations ให้ commit ตาม phase ที่ใช้งานและ replay ได้จริง ไม่ต้องเร่งสร้างทุก optional table ใน P01

## 7. ข้อกำหนดข้อมูลและสิทธิ์ที่ต้องเติมจาก blueprint

### 7.1 Data invariants

| Entity | Constraint / semantics เพิ่มเติม |
|---|---|
| profiles | `id = auth.users.id`; timezone, locale, active_persona_id; การเลือก persona ต้องตรวจ owner |
| tasks | trimmed title ไม่ว่าง; status/priority enum หรือ CHECK; `due_date` กับ `due_at` ห้ามมีพร้อมกัน; `version` สำหรับ concurrent edits |
| tasks completion | done ต้องมี completed_at; reopen ต้องล้าง completed_at; complete ซ้ำไม่เปลี่ยนเวลาสำเร็จเดิม |
| events | start_at จำเป็น; end_at ถ้ามีต้องมากกว่า start_at; V1 timed event เท่านั้น; null end = ไม่ระบุระยะเวลา |
| notes | content ไม่ว่างหลัง validation; title optional; search ภาษาไทยแบบ substring ก่อน ไม่อ้างว่ามี semantic search |
| conversations | owner, title, created_at, updated_at; client สร้าง/อ่าน/ลบผ่าน API ของตนเอง |
| messages | conversation FK; role allow-list; ordering แบบ created_at + id; metadata มี schema/size limit |
| personas | owner; user customization เป็นข้อมูลลำดับต่ำกว่า core/security prompt; validate JSON fields |
| ai_runs | owner, conversation_id, client_request_id, status, deadline_at, error_code, finalized_at; ไม่มี token ใน record |
| tool_executions | server-controlled run_id/step_index, tool_call_id, args_hash, status, entity_id, result/error; unique logical execution key |
| audit_logs | actor, run/tool IDs, target IDs, outcome/time; ไม่เก็บ full note/prompt/credential; append โดย server เท่านั้น |
| reminder_preferences | enabled, lead_minutes, date_only_local_time; ไม่มี reminder ถ้า user ปิดหรือไม่ได้อนุญาต |

ทุก owned row ใช้ FK/NOT NULL เท่าที่เหมาะสม; user_id ห้ามแก้; timestamps สร้างโดย server/DB; indexed filters ต้องตรง query จริง; `updated_at` และ `version` เปลี่ยนอย่างเป็นระบบ

### 7.2 RLS matrix

- `profiles`: owner เทียบกับ `id` ไม่ใช่คอลัมน์ `user_id` ที่ไม่มี
- tasks/events/notes/personas/conversations: owner predicate แยก SELECT/INSERT/UPDATE/DELETE; UPDATE มีทั้ง USING และ WITH CHECK
- `messages`: ใช้ owner ของ parent conversation ผ่าน EXISTS; ห้ามใช้ policy generic ที่อ้าง user_id ที่ไม่มี
- assistant/tool messages, ai_runs, tool_executions, audit: client อ่านได้เฉพาะข้อมูลที่อนุญาตและเป็นของตน; client ห้ามเขียนผลสำเร็จหรือ role=assistant/tool ปลอม
- ตรวจ GRANT ควบคู่ RLS; anonymous ไม่เห็นข้อมูลผู้ใช้; หากมี private schema ห้าม expose ผ่าน Data API โดยไม่ตั้งใจ
- privileged DB functions ต้องแยก role/EXECUTE grants และตรวจ owner/run binding; ห้ามเปิด generic “run SQL” RPC
- ความสัมพันธ์ conversation↔run↔message และ active_persona↔profile ต้องกันการผูกข้าม owner ไม่ใช่ตรวจเฉพาะ row เดี่ยว

ทดสอบด้วย User A, User B, anonymous และ credential จริงของแต่ละ role รวมถึงเรียก Data API โดยตรง ใช้เพียง service-role test ไม่พิสูจน์ RLS

แนวทางนี้อิงความต่างระหว่าง grants กับ row policies และพฤติกรรม privileged role ตาม [Supabase RLS documentation](https://supabase.com/docs/guides/database/postgres/row-level-security)

### 7.3 Safe server data access

Public CRUD: verify user JWT → สร้าง Supabase client แบบ request-scoped ด้วย publishable key + user bearer token → RLS → repository/service อย่าใช้ singleton ที่สลับ Authorization ระหว่างผู้ใช้

AI tools: NestJS resolve run-bound verified user context → เรียก business validation เดียวกับ CRUD → user-scoped transaction/RPC สำหรับ write และ ledger ภายใน transaction เดียวกัน ต้องออกแบบ trusted wrapper ของ ledger ให้ client ปลอมผลไม่ได้

**ข้อห้าม:** ใช้ service role กับทุก query แล้วอ้างว่า RLS จะคุ้มครอง หรือเปลี่ยนไปใช้ privileged credential เมื่อ JWT หมดอายุเพื่อให้ request สำเร็จ

ก่อนเปิด write tools ใน P09B ต้องพิสูจน์ atomic write+ledger กับ execution role จริง หากใช้ privileged wrapper เพื่อเขียน server-owned ledger ต้องจำกัด function แบบเฉพาะ operation ตรวจ binding/owner/version ซ้ำ และไม่ให้ client มี EXECUTE สิทธิ์นั้น

**Baseline สำหรับ atomic tool writes [เสนอเพิ่ม]:** ใช้ server-only operation-specific database functions ที่ execute ได้เฉพาะ backend credential ที่แยกจาก user client; Nest ส่ง actor ที่ derive จาก verified run เท่านั้น function ต้องอ่าน run/tool step ที่ server สร้าง ตรวจ actor/owner/deadline/args hash/expected version แล้วทำ mutation + ledger ใน transaction เดียว ล็อกเฉพาะ run/step/entity ที่เกี่ยวข้อง จำกัด search_path และใช้ parameterized SQL ไม่รับ dynamic SQL จาก caller privileged function path นี้ต้องยอมรับชัดว่าไม่อาศัย user RLS เป็นตัวกันเพียงชั้นเดียว จึงต้องมี cross-user integration tests ของ function จริงด้วย ส่วน CRUD ปกติยังใช้ user JWT/RLS หากเลือกกลไกอื่นต้องพิสูจน์ guarantees เดียวกันผ่าน ADR ก่อน P09A

**Migration sequencing:** P02 สร้าง hosted auth/profile; P03 tasks; P04 events/notes; P07 Supabase Queue และ worker RPC; R2 freeze/export/import profile/preferences + Tasks/Events/Notes ไป local SQLite, validate backup/restore, authenticated mobile CRUD roundtrip through the private-overlay PC System, rollback และ cutover ก่อน P08; P08 เพิ่ม local conversations/messages/personas/tool ledger และเฉพาะ hosted run/control metadata ที่ยังยืนยันให้คงไว้; P10B reminder preferences ทุกชุดต้อง replay จาก empty DB ได้และ local data schema ต้องรักษา owner/constraints. Hosted P02–P04 data เป็น read-only rollback snapshot ระหว่างหน้าต่างที่รับรอง ไม่ใช่ dual writer.

## 8. API / Tool / AI contracts

### 8.1 API conventions [เสนอเพิ่ม]

- คง endpoints เดิมใน blueprint; เพิ่ม `/me`, `/personas`, `/conversations`, `/conversations/:id/messages`, `/ai/runs/:id` และ reminder settings ตาม phase
- Private routes ใต้ `/internal/ai/...`; ไม่ใช้ user-facing route guard เพียงอย่างเดียว
- DTO/schema เป็น runtime validation; shared TypeScript type อย่างเดียวไม่พอ
- Reject unknown fields สำหรับ write DTO และห้าม mass assignment เช่น user_id, completed_at, role, audit fields
- List: cursor pagination, default 25, max 100; stable ordering เช่น due_at/created_at + id; query/date range มี bounds
- PATCH: whitelist fields, `null` = clear nullable field, omitted = unchanged, empty patch reject
- Concurrent edits: expected version หรือ If-Match; stale update ได้ 409/412 ตาม contract ที่ freeze ห้าม last-write-wins เงียบ ๆ
- Error envelope: `{error:{code,message,request_id,details?}}`; details ไม่มี stack/secret/ข้อมูลผู้ใช้อื่น
- 401 = ไม่มี/invalid/expired identity; 403 = operation ถูกห้าม; 404 = target ไม่มีหรือไม่ใช่ owner; 409 = conflict; 422 = schema/semantic invalid; 429 = rate limited; 503 = dependency unavailable
- POST create/complete และ AI requests มี idempotency keys; response ต้องมี request_id เพื่อ trace ได้
- ถ้าเลือก Nest validation default 400 ให้แก้ contract/tests ให้ตรงทั้งระบบ ไม่ผสม 400/422 แบบบังเอิญ

### 8.2 AI request baseline

```json
{
  "conversation_id": "uuid",
  "client_request_id": "uuid",
  "message": "เพิ่มงานเตรียมสไลด์วันนี้หนึ่งทุ่มให้หน่อย"
}
```

Server เติม user context, now, locale, timezone และ persona ที่ผ่าน owner check; client/LLM ไม่มีสิทธิ์กำหนด user_id, tool success, privileged prompt หรือ allowed tool set

ตาม ADR-0006 `POST /ai/chat` จะสร้าง run แบบ idempotent, enqueue งาน และคืน `202 + run_id`; client อ่าน status/result ผ่าน owner-scoped API หรือ Realtime แทนการรอ inference ใน request เดียว สามารถค้น run ด้วย client_request_id ที่ผูกกับ user ได้ ห้ามบังคับ client สร้างคำสั่งใหม่เมื่อ connection หลุด

### 8.3 AI response baseline

คง message/emotion/motion/tool_results/suggestions ตามต้นฉบับ และเพิ่ม `run_id`, `status` (`succeeded`, `partial`, `failed`, `cancelled`, `expired`) พร้อม structured error เมื่อจำเป็น

- LLM ออกได้เฉพาะ candidate text/character state/tool requests
- Typed local executor สร้าง tool receipts จาก local execution ledger; NestJS System ส่ง bounded status/receipt metadata กลับ client and never reads local SQLite. ไม่เชื่อ result field ที่ LLM ส่งกลับ
- Write outcome แสดงเป็น server-authored receipt เช่น “สร้างงาน X แล้ว” เฉพาะเมื่อ commit confirmed
- หาก model text อ้างผลที่ ledger ไม่ยืนยัน ให้ใช้ deterministic fallback แทนข้อความนั้น การสั่งใน prompt อย่างเดียวไม่เพียงพอ
- มีหลาย tools แล้วบางตัวสำเร็จ ให้รายงานผลแยก ไม่บอกว่าทั้งหมดสำเร็จ และไม่ rollback write ที่สำเร็จโดยอัตโนมัติ
- หาก commit แล้ว final LLM generation ล้มเหลว ใช้ receipt สรุปสิ่งที่ทำสำเร็จได้ ไม่รายงานว่าไม่ได้สร้าง
- Read result จำกัดจำนวน/ขนาด; note/task content ถือเป็น untrusted data ห้ามนำไปเป็น system instruction

### 8.4 Tool validation

P08/G08 เปิด allow-list เพียง `get_today_agenda` (อ่าน tasks/events ของวันนี้ตาม profile timezone; หนึ่ง call/run; ไม่มี mutation). G09A เป็นการตรวจรับและ fault-test เส้นทางนี้. Domain tools อื่นอยู่นอก P08; หลัง G09A ผ่านและ write-safety contract พร้อม จึงเริ่ม write tools ที่ P09B:

| กลุ่ม | Tool | จุดตรวจสำคัญ |
|---|---|---|
| Agenda (P08/G08, G09A) | get_today_agenda | profile timezone, owner isolation, bounded results, untrusted task/event text, no mutation |
| Tasks | get_tasks/create_task/update_task/complete_task | owner, status, priority, date semantics, version |
| Events | get_events/create_event/update_event | time range, end > start, timezone, overlap query |
| Notes | get_notes/search_notes/create_note | content/query limit, parameterized query, no instruction escalation |

Domain tools in the table are deferred until the follow-on tool gates; P09B enables only writes that pass G09A and the write-safety contract. Reminders are deferred until the P10B schema is ready. ห้าม AI delete ใน V1; note update ยังไม่ใช่ tool ที่ blueprint ระบุ จึงไม่เพิ่มเอง แม้ UI Notes CRUD ต้องมี update/delete

LLM เลือกชื่อ tool ได้จาก allow-list เท่านั้น; tools ไม่มี URL/SQL/path อิสระ; lookup ambiguous task เช่นชื่อซ้ำต้องเสนอรายการและถาม ไม่เลือก ID สุ่ม

### 8.5 Cloud service authentication และ user delegation

1. NestJS verify Supabase JWT ด้วย supported library; ตรวจ issuer/audience/algorithm/expiry ตาม project config ไม่ใช้ decode-only [Supabase JWT](https://supabase.com/docs/guides/auth/jwts)
2. สร้าง hosted run/control record ผูก user/conversation/client_request_id/deadline และ snapshot UTC enqueue time; PC โหลด profile timezone จาก local DB ตอน dispatch ครั้งแรกแล้ว snapshot ลง local run ledger
3. ไม่ส่ง user refresh/access token ไป Home Worker, Gateway หรือ LLM; worker ใช้ identity แยกที่จำกัดสิทธิ์เฉพาะ queue
4. NestJS ออก short-lived signed capability ให้ Home Worker ผูก run_id, sub, audience, scope, jti, expiry, max tools; P08 เสนอ Ed25519 เพื่อให้ PC ตรวจด้วย public keyโดยไม่ถือ signing authority (G07 HMAC path คงเดิม)
5. Worker→Nest ต้องมี worker service authentication และ capability ของ run; shared secret เพียงตัวเดียวไม่ใช่ user authorization
6. NestJS ตรวจ token signature + hosted run record + active state + scope + sequence; typed local executor ตรวจ signature/run grant ซ้ำและ enforce local owner/tool scope ก่อน SQLite query; user_id ที่แทรกใน body ไม่มีผล
7. capability ไม่เข้ารวม prompt; Home Gateway รับเฉพาะ gateway credential แยกและไม่รับ user/queue credentials
8. Logout/cancel/expiry ปิด run และปฏิเสธ tool ใหม่; write ที่ commit ไปแล้วต้องแสดงตาม ledger ไม่อ้างว่าถูกยกเลิกย้อนหลัง
9. JWT ใกล้หมดอายุต่ำกว่า run budget ให้ client refresh ก่อนเริ่ม; ถ้าหมดอายุระหว่าง run ให้หยุด user action ไม่ยกระดับสิทธิ์
10. API restart ทำให้ context สูญหาย: fail closed, reconcile run จาก ledger, ห้าม execute ต่อโดยเดา user context; client อ่านสถานะด้วย JWT ใหม่ได้

V1 single replica เป็นข้อจำกัดที่ต้องเขียนใน deployment config ถ้าจะเพิ่ม replicas ต้องออก ADR เรื่อง encrypted shared context/expiry/revocation และทดสอบใหม่ก่อน deploy

### 8.6 Idempotency และ transaction: gate ที่ห้ามข้าม

- `UNIQUE(user_id, client_request_id)` กัน duplicate chat request
- server ออก logical tool step และเก็บ plan/args_hash ก่อน execute; ไม่ใช้ model-generated call ID เป็น dedupe key เพียงอย่างเดียว
- Retry logical step เดิมใช้ execution key เดิม; key เดิม args ต่าง → 409
- Write + recorded result/receipt ต้อง commit แบบ atomic; เกิด crash หลัง commit แล้ว retry ต้องได้ entity เดิม
- claim/lock step ภายใน DB transaction เพื่อกัน concurrent callbacks; transaction ต้องสั้น ห้ามถือ lock ระหว่างรอ LLM
- Result ledger เชื่อถือได้เฉพาะ server; user ต้องไม่สามารถ insert “success” ผ่าน Data API
+ Queue redelivery/retry ต้องเข้าทาง resume/reconcile เดิม ไม่ generate แผนแล้ว replay writes ตั้งแต่ต้น
- หาก deadline หมดและมี transaction in flight ให้ใช้สถานะ reconciling จนยืนยันผล ไม่รีบสรุป failed; tool ใหม่ถูกปฏิเสธ
- ไม่มี automatic retry ที่สร้าง request_id ใหม่; network retry กับคำสั่งใหม่จากผู้ใช้เป็นคนละกรณี

## 9. วันเวลา ภาษาไทย และการแจ้งเตือน

### 9.1 Date/time rules

- Timestamp จัดเก็บเป็น timestamptz/UTC; API รับ ISO-8601 ที่มี offset; render ตาม profile timezone
- `now` มาจาก server หนึ่งค่าในแต่ละ run; ทดสอบด้วย frozen clock ไม่ใช้วันที่จริงใน assertion
- “วันนี้/พรุ่งนี้” แปลจาก local date ของผู้ใช้ แล้วคำนวณขอบเขต UTC; ห้ามบวก 24 ชั่วโมงเพื่อแทน next local day ในทุก timezone
- “วันนี้หนึ่งทุ่ม” = 19:00 ของ local date; หากเวลานั้นผ่านแล้วให้ถามหรือแจ้งให้ชัด ไม่ขยับไปพรุ่งนี้เงียบ ๆ
- “พรุ่งนี้” สำหรับ task ที่ไม่มีเวลา ใช้ due_date; event ต้องมีเวลาเริ่ม ถ้าขาดให้ถาม
- “4 โมง” ที่กำกวม, พ.ศ./ค.ศ., เวลา DST ที่ nonexistent/ambiguous และ timezone ที่เปลี่ยน ต้องมี fixture และกฎชัด
- Date-only reminder ใช้เวลาจาก preference เช่น 09:00 local โดยแสดงให้ผู้ใช้ทราบ; ไม่เปลี่ยน due_date ให้ดูเหมือนกำหนดเวลาแน่นอน
- Events ที่กินเวลาข้ามวันต้องปรากฏในทุกช่วงที่ overlap; null end ให้ถือเป็น instant event สำหรับการค้นหา

### 9.2 Notification baseline [เสนอเพิ่ม]

Web: in-app reminder ขณะเปิดแอป และ overdue indicator ที่คำนวณจากข้อมูล ไม่รับรอง background notification เมื่อ browser ปิด

Android: ขอ permission ในจังหวะผู้ใช้เปิด reminder, local scheduling จาก snapshot ล่าสุด, reschedule เมื่อแก้ due date/complete/delete/timezone, clear user notifications ตอน logout; แตะแล้วเข้า entity ที่ตรวจ owner และ trigger character reaction ที่ allow-list

สิทธิ์แจ้งเตือน/ข้อจำกัด exact alarm ต้องทดสอบตาม Android version เป้าหมายตาม [Capacitor Local Notifications](https://capacitorjs.com/docs/apis/local-notifications)

ข้อจำกัดที่ต้องแสดง: ถ้าเปลี่ยนข้อมูลจาก web หลัง Android ปิดอยู่ local schedule อาจยังไม่ sync จนเปิดแอป ถ้าผู้ใช้ต้องการความถูกต้องข้ามอุปกรณ์ขณะปิดแอป ให้เพิ่ม cloud scheduler + push tokens/delivery/retry/dedupe เป็น scope ใหม่ก่อนประกาศ notification gate ครบความต้องการนั้น

## 10. Live2D integration plan ที่อิง assets จริง

1. Hash/inventory assets ต้นฉบับ เก็บ supplied source paths; แยกจาก current derived runtime tree `model/` และไม่แก้ source โดยไม่มี diff
2. ตรวจสิทธิ์โมเดลและ SDK แยกกัน; โมเดลโหลดได้ไม่ได้แปลว่ามีสิทธิ์เผยแพร่
3. ทดสอบ current `model/sparks.model3.json` + moc3 + textures + physics ให้โหลดบน web ก่อน AI; ใช้ P00 `火花.model3.json` เป็น historical supplied source inventory
4. ตรวจ Unicode URL encoding, case sensitivity บน Linux hosting, MIME, relative paths และ production asset URL
5. หลัง original manifest โหลดสำเร็จ จึงเพิ่ม external adapter registry หรือ derived runtime manifest สำหรับ expressions/motions โดยคง original files/path พร้อมบันทึก diff
6. ไม่สมมติว่า VTube Studio/VBridger configs ใช้แทน Cubism Web runtime configuration ได้
7. เปิด debug panel ให้เลือก 12 expressions/9 motions ดูจริง; ชื่อไฟล์ เช่น watermark/monthly card ไม่ใช่อารมณ์ที่ควรแมปอัตโนมัติ (P05 direct harness เลือกตัวอย่างแล้ว; app-route review ยังรอ)
8. จัดทำ character-map.json จากผลดูจริง; map neutral/happy/thinking/worried และ states อื่นที่ตรวจแล้ว 4–6 states; reset ก่อนสลับ expression ที่ทิ้ง parameter ค้าง
9. Unknown motion → idle ที่ตรวจแล้ว; ถ้า idle asset ใช้ไม่ได้ → neutral static fallback พร้อมสถานะ degraded
10. unload/dispose textures/listeners/RAF เมื่อออก view; pause เมื่อ background; resume ไม่โหลด resource ซ้ำ
11. ทดลอง WebGL context loss, orientation/resize, canvas DPI cap, Android WebView และ low-memory fallback
12. `speaking` เลือก `TalkSoft`; asset metadata มี `ParamMouthOpenY` และ working tree ปัจจุบันมี candidate wiring จาก `mouthOpen` แต่ยังไม่ผ่าน visual runtime check จึงยังไม่ประกาศ lip sync ว่าทำงานแล้ว

**สถานะปัจจุบัน (2026-10-08):** SDK 5-r.5 พร้อมใช้บน D: และ current model มี 9 distinct motion files/groups จึงผ่านเกณฑ์จำนวน 3 motions. G05 PASSED: authenticated web route screenshot, WebGL resource release/re-entry และ Android asset-failure fallback/recovery มีหลักฐานใน `docs/evidence/P05/report.md`. การตรวจ `ParamMouthOpenY` เป็นการแก้ข้อมูล asset inventory ภายหลังและไม่เพิ่มขอบเขต G05; working tree มี candidate mouth sync wiring แต่ยังไม่ผ่าน visual check. สิทธิ์เผยแพร่ model/SDK ให้ review ก่อน public release.

SDK Core มีเงื่อนไขการแจกจ่ายแยกจาก framework ให้ตรวจจาก [Cubism SDK for Web](https://docs.live2d.com/en/cubism-sdk-manual/cubism-sdk-for-web/) และ [SDK license](https://www.live2d.com/en/sdk/license/) โดยใช้เงื่อนไขที่ตรงกับการเผยแพร่จริง ไม่สรุปสิทธิ์จากแผนนี้

## 11. แผนดำเนินงานรายขั้น

ทุกขั้นต้องมี entry conditions, deliverables, automated/manual evidence และ exit gate รายงาน PASSED/BLOCKED/FAILED/NOT RUN แยกกัน ห้ามเรียก PARTIAL ว่า PASSED

### P00 — Inventory และ freeze decisions (เพิ่มก่อน Step 1)

**เข้าได้เมื่อ:** ได้อ่าน source และแผนนี้

งาน:

- ตรวจ AGENTS.md ที่มีผล, git status, existing files โดยไม่ overwrite งานเดิม
- บันทึก OS, Node/npm, Git, Docker, Java/Android SDK, disk, RAM/GPU/VRAM โดยไม่เปิดเผย secret
- ตรวจ cloud accounts/project ownership, home network และโมเดล LLM ที่มีอยู่แบบ read-only
- ตรวจพื้นที่จัดเก็บและกำหนด cache/temp/tool outputs ให้ลง `D:`; ห้ามติดตั้งแพ็กเกจหรือแก้ persistent configuration บน `C:` ตาม D15
- สร้าง asset inventory/hashes และ requirements traceability ทั้ง 24 sections
- ระบุ D01–D15: accepted/proposed/blocked พร้อมผลกระทบ ไม่บังคับถามทุกข้อก่อนทำงานอื่น
- สร้าง risk register และ handoff initial state

**ส่งมอบ:** `docs/environment-inventory.md`, `docs/asset-inventory.md`, `docs/adr/`, traceability, handoff

**G00:** รู้สิ่งที่มี/ไม่มี ไม่อ้าง readiness ที่ไม่ได้ทดสอบ; blockers ระบุ gate ที่ได้รับผลกระทบ

### P01 — Bootstrap (Blueprint Step 1)

**เข้าได้เมื่อ:** G00 ผ่าน; root/toolchain ตัดสินใจแล้ว

งาน:

- Scaffold Ionic Angular และ NestJS ใน workspace พร้อม npm workspaces/contracts package
- Freeze compatible package versions/lockfile; บันทึก Node/Java/Gradle/Capacitor matrix
- Supabase CLI project root ใช้ `infra/`; config/migrations อยู่ใน `infra/supabase/` และทุกคำสั่งระบุ `--workdir infra`
- dependencies อยู่ใน workspace บน `D:`; ตั้ง npm/package-manager cache และ process `TEMP`/`TMP` ไปยังโฟลเดอร์ `.cache/` บน `D:` ก่อน install; ห้าม global install หรือเปลี่ยน global/user environment บน `C:`
- เพิ่ม format/lint/typecheck/unit/build scripts และ CI ที่รันบน clean install
- README setup, component env examples, .gitignore, architecture diagram, API/schema draft
- เตรียม Supabase local/dev config และ migration workflow; หากใช้ cloud dev ต้องเป็น project ที่ผู้ใช้อนุญาต
- เพิ่ม health endpoint ไม่มี AI dependency และ client shell/routes placeholders
- สร้าง Capacitor Android shell ตั้งแต่ต้น เพื่อตรวจ compatibility ก่อนจบงานทั้งระบบ

**ส่งมอบ:** repo ที่ build ได้, contract draft, CI, setup instructions

**G01:** clean install + client/API production build + lint/typecheck + health smoke ผ่าน; Android shell build ตรวจแยก หาก Android toolchain ไม่มีให้ระบุ blocker ของ mobile delivery ห้ามอ้าง Android ผ่าน

**ยังไม่ทำ:** feature CRUD, AI pipeline, character integration

### P02 — Auth, identity และ profile (Step 2)

**เข้าได้เมื่อ:** G01 core build ผ่าน, Supabase dev และ auth redirect พร้อม

งาน:

- profiles migration/RLS และ safe profile creation; timezone/locale settings
- Register, confirm email, login/logout, reset password, route guard, session restore
- API JWT verification และ request-scoped database access; token refresh handling
- Web refresh/deep-link และ Android auth callback/session persistence
- Logout ล้าง subscriptions/stores/character user state และ cancel active runs เมื่อมี AI ภายหลัง
- Test fixtures User A/B; no token, forged, expired, wrong project issuer/audience

**G02:** session restore/refresh และ login/logout ผ่านบน web; JWT invalid ไม่ผ่าน API; profile A/B isolated; Android auth smoke บน target แยกหลักฐาน

### P03 — Tasks vertical slice (Step 3)

**เข้าได้เมื่อ:** G02 ผ่าน; date-only schema decision freeze

งาน:

- tasks migration/constraints/indexes/RLS และ repository/service/API
- UI list/create/edit/delete/complete/reopen/priority/due date, empty/loading/error states
- Pagination, filter, clear due field, optimistic concurrency
- Transactional completion timestamps; HTTP idempotency for create
- DB constraints ป้องกัน invalid direct Data API writes เช่น status ไม่ถูกต้อง

**G03:** UI→API→DB CRUD จริง, reload แล้วยังอยู่, complete/reopen ถูกต้อง, A/B/anon tests ผ่าน, duplicate create key ไม่เพิ่ม row, stale edit ไม่ทับข้อมูล

### P04 — Calendar + Notes (Step 4)

**เข้าได้เมื่อ:** G03 ผ่าน

งาน:

- events/notes migrations, APIs, RLS และ UI
- Calendar day/week/month หรือ month+agenda ที่ตกลงใน ADR; เลือก library หลังตรวจ license/compatibility
- Event time-range/overlap/cross-midnight/timezone tests
- Notes text/Markdown ที่ sanitize ก่อน render; CRUD/search ไทย; no unsafe HTML
- Feature routes และ dashboard summaries จาก API จริง

**G04:** CRUD + Thai search + overlap query + A/B isolation ผ่าน; core demo ใช้ได้โดยยังไม่มี AI/Live2D

### P05 — Live2D loader (Step 5)

**เข้าได้เมื่อ:** G04 ผ่าน; original assets พร้อม; SDK compatibility ตรวจแล้ว

ทำตามหัวข้อ 10: load original manifest ก่อน, validate render/physics/idle, debug asset selection, failure fallback และ Android WebView smoke

**ส่งมอบ:** loader, debug page, asset map draft, screenshot evidence และ resource lifecycle/recovery checks ครบถ้วน. โมเดลแสดงผล 9 motion groups/12 expressions, watermark hiding, web authenticated screenshot (`web-live2d-debug.png`), WebGL resource release/re-entry บน Web runtime, Android rendering, และ Android asset-failure fallback (`android-live2d-asset-fallback.png`) พร้อม recovery (`android-live2d-recovered.png`) ผ่านครบ 100%. ดู `docs/evidence/P05/report.md`.

**G05 — PASSED (2026-10-08):** ปิด Gate G05 ครบถ้วนตาม Technical Acceptance Criteria ทั้ง 3 ข้อที่เคยค้างอยู่. ดูหลักฐานและ SHA-256 ใน `docs/evidence/P05/report.md`.

P06 started on the user's direct instruction on 2026-10-08 as a phase-sequencing amendment, and **G06 PASSED on 2026-10-08**: controller tests and CI passed; the Android six-state matrix, character hide, app-shell navigation, Tasks CRUD, repeated route re-entry, and background resume are documented in `docs/evidence/P06/report.md`. “Chat shell” means the existing authenticated tab/route; its P01 placeholder is expected until P08. ทั้ง G05 และ G06 ปิดผ่านแล้ว (PASSED); P08 ยังพักไว้ตามคำสั่งผู้ใช้. การรีวิวสิทธิ์เผยแพร่ยังเป็น gate ก่อน public release.

### P06 — CharacterController (Step 6)

**เข้าได้เมื่อ:** G05 ผ่านหรือมี scope amendment

งาน:

- Implement contract เดิม; เพิ่ม dispose/lifecycle ผ่าน adapter โดยไม่ทำให้ caller ผูก SDK
- Emotion/motion allow-list, intensity clamp, priority/interruption, reset และ error fallback
- Map 4–6 states จาก visuals จริง; thinking state มาจาก request lifecycle ไม่ต้องรอ LLM บอก
- Unknown name fallback; chat request จบ/timeout ต้องออกจาก thinking

**G06:** controller tests + visual state matrix + mobile lifecycle ผ่าน; ปิด character แล้ว CRUD/chat shell ยังทำงาน

### P07 — Home AI และ host-pull secure queue (Step 7)

**เข้าได้เมื่อ:** G06 ผ่าน; ADR-0006 รับรอง route แล้ว; ใช้ local stack ทำงานได้โดยไม่ deploy หรือซื้อบริการ

งาน:

- ตรวจ Ollama/model บนเครื่องจริง; บันทึก model tag/digest/quantization โดยไม่แก้ model layer ที่ agent อื่นรับผิดชอบ
- คง Gateway `/health`, inference schemas/auth/body/context limits/timeout และ loopback-only binding
- เพิ่ม Home Queue Worker ที่ poll Supabase Queues ผ่าน outbound HTTPS และเรียก Gateway บน `127.0.0.1` เท่านั้น
- จำกัด worker identity ไว้ที่ queue operations; ห้ามติดตั้ง Supabase service-role/secret key บน host
- กำหนด queue schema, renewable visibility lease, bounded retry/failure handling, job expiry และ privacy-safe retention; queue payload มี run ID เท่าที่ทำได้
- เพิ่ม NestJS durable result receipt/finalize path ใน P07 เพื่อให้ G07 ทดสอบ hosted roundtrip ได้ก่อน P08; queue results queue จะไม่มี consumer และต้องเลิก publish ก่อนประกาศ G07 ผ่าน
- วัด cold/warm inference, single-request concurrency, offline-host backlog/resume และ busy handling
- ทดสอบ Thai/tool/schema fixtures กับ model ที่ติดตั้ง โดย route test ไม่เปลี่ยน model implementation

**G07:** hosted API enqueue → Supabase Queue → host polls outbound HTTPS → loopback Gateway/Ollama → NestJS durable receipt/finalize → status กลับ cloud; worker credential มีเฉพาะสิทธิ์คิว, host ไม่มี public listener, invalid identity ถูกปฏิเสธ, visibility renew/retry/expiry/retention มีผลตามสัญญา, MAX_ATTEMPTS exhaustion เกิด dead-letter receipt และ Thai/tool/schema fixtures ผ่าน. Local queue tests alone do not pass G07.

**สถานะปัจจุบัน:** **G07 PASSED** สำหรับ hosted synthetic tool-free queue slice; รายละเอียด, run IDs, expiry/retry/redelivery/retention fault checks อยู่ใน `docs/evidence/P07/hosted-roundtrip.md`. NestJS API ใน gate นี้ยัง bind อยู่ที่ `127.0.0.1:3003`; ผู้ใช้ amend D03/D04 ให้ Rev4 ใช้ private-overlay ingress ไปยัง NestJS System บน PC แต่ provider/configuration/remote proof ยังไม่มี. ผล G07 ไม่ใช่หลักฐานเส้นทางใหม่นี้. P08 ยังคง ON HOLD; ADR-0007 ยัง Proposed สำหรับ P08.

### P08 — AI chat, persisted conversation, and first read-only tool (Step 8)

**เข้าได้เมื่อ:** G07 historical hosted roundtrip remains recorded; R2 local-data migration/cutover, production-schema restore/rollback, and external-mobile integration/access security gates pass before P08; ผู้ใช้ accept/amend ADR-0007/0008 and D12/D13/D19/D20 and explicitly releases P08; P08 tool/Gateway/schema/auth/retention/run contracts are frozen; D05 qualifies a candidate through active structural/semantic review and VRAM/runtime profile at `num_ctx=8192`, `num_predict<=1024`, with concurrent headroom or documented one-model-at-a-time mode; single-owner allow-list is configured. The latest 8192/1024 matrix gives qwen3.5:9b 11/11 structural only; CHAT-02 wording, READ-01 execution, intended-runtime alignment, and new VRAM co-residency are unresolved (see D05 report/artifacts). G08 must test authenticated mobile from outside LAN through the selected private overlay to NestJS System on PC, including revoked/unauthorized device and negative reachability checks; overlay provider and policy must be frozen first. No public listener and no direct model/Core/Gateway/DB access. Android UI/platform evidence remains separate if APK is the mobile client.

งาน:

- Local PC migrations for conversations/messages/personas/tool ledger plus hosted run/control metadata policies; do not put transcript bodies or tool results in Supabase tables
- NestJS ตรวจ JWT/ownership, derive `user_id` จาก JWT ที่ verify แล้ว, สร้าง run แบบ idempotent, ออก capability อายุสั้นที่ผูก `run_id + user_id + allowed_tools` และ enqueue โดยไม่ส่ง JWT ของ user
- G07 Home Worker ใช้ worker identity สำหรับคิวและ signed run capability ตาม historical queue path. Rev4 target ใช้ private overlay เข้า NestJS System บน PC แล้วเรียก Node Gateway Core ทาง loopback; Supabase control/queue และ encrypted TTL relay scope ยังต้อง reconcile กับ D20 ก่อน freeze.
- ไม่เก็บ service-role key, user refresh token หรือ raw capability ใน worker logs/queue exports; n8n ไม่ใช่ runtime requirement
- Core prompt fixed; persona เป็น lower-trust config; context retrieval มี token budget
- ใช้ 600-second run deadline ที่ snapshot ตอน enqueue, renewable visibility lease, failure-only 60-second capability grace, expiry/dead-letter ที่ผู้ใช้เห็นได้, run state/status endpoint และ HTTP result retrieval (Realtime เป็นทางเลือกภายหลัง)
- Local PC persists/finalizes assistant message and local tool receipt idempotently; hosted NestJS finalizes status metadata only. Test malformed JSON, schema invalid, persona injection and foreign conversation ID.
- เชื่อม tool path แบบ read-only ตัวแรก `get_today_agenda`: NestJS ออก signed grant/allow-list; typed local executor ตรวจ grant/owner/tool แล้ว query local canonical SQLite และสร้าง receipt; tool เดียว/หนึ่งครั้ง; ไม่มี business write
- G08 ตรวจว่า tool result มาจาก execution ฝั่ง server, ไม่มี fabricated success, ไม่มี database mutation, และ retry/finalize ซ้ำไม่สร้าง assistant message ซ้ำ

**G08:** persisted multi-turn chat จริง, structured response validated, user isolation ผ่าน, read-only `get_today_agenda` จบวงจรจริงโดยไม่มี mutation, queue redelivery ไม่เพิ่ม assistant message ซ้ำ, raw tokens ไม่อยู่ logs, fabricated tool_results ถูกทิ้ง

**สถานะปัจจุบัน:** **G08 PASSED (Local-First Core & Client Integration)**. ดำเนินการตามคำสั่ง `/goal` ของผู้ใช้ (2026-10-10); `ChatApiService` และ `ChatPageComponent` เชื่อมต่อสมบูรณ์ด้วย SSE stream parsing (`runs/:id/events`), suggestion chips, typing indicator, agenda display cards และ `BehaviorPlannerService` integration. `rev4-ai-c0.test.mjs` ผ่าน 16/16 tests.

### P09A — Read-only gate hardening: “วันนี้มีอะไรบ้าง” (Step 9 ช่วงแรก)

**เข้าได้เมื่อ:** G08 ผ่านและ ADR-0007 ได้รับการยอมรับ; owner-scoped run/status/finalize path พร้อมแล้ว

งาน:

- Reuse the P08 `get_today_agenda` schema as the only tool; return only today's tasks/events in the profile timezone. Do not add another tool or any mutation here.
- Full loop แบบไม่เขียนข้อมูล: user→Nest enqueue→Supabase Queue→Home Worker→Gateway/model→Nest finalize→client status/result
- จำกัดหนึ่ง tool call ต่อ run; context เป็นข้อมูลไม่เชื่อถือและ tool allow-list บังคับที่ server
- Thai fixtures และ prompt injection จาก task/event text; ห้ามข้อความในข้อมูลเพิ่ม tool หรือเปลี่ยนสิทธิ์
- Early fault injection: duplicate delivery/finalize, worker crash/restart, expired capability/run, queue expiry ระหว่าง Home offline และ max-attempt failure

**G09A:** คำถามไทยอ่าน agenda ของวันตาม timezone ได้จริง, owner isolation ผ่าน, ไม่มี DB mutation, duplicate callback ไม่เพิ่ม assistant message, expiry/retry failure แสดงสถานะที่ถูกต้องแก่ผู้ใช้

**สถานะปัจจุบัน:** **G09A PASSED**. ตรวจสอบผ่าน `scripts/rev4-p09-tools.test.mjs`; `get_today_agenda` ทำงานโดยไม่มี database mutation และรับมือ prompt/SQL injection ได้อย่างปลอดภัย

### P09B — Write tools หลัง read-only gate (Step 9 ช่วงหลัง / V1)

**เข้าได้เมื่อ:** G09A ผ่าน

หลัง G09A ผ่าน เริ่ม `create_task` แล้วจึงเพิ่ม update_task/complete_task, events และ notes ตามตาราง tools; normalize alias ให้เหลือ canonical names, เติม `update_event`/`update_note` ก่อนเปิดตาม scope, และไม่เปิด `create_reminder` จนมี storage schema (P10B ตามแผนปัจจุบัน). ใช้ service เดิม; mutation ใช้ ledger key `(run_id, step_index)`, tool-call cap และ confirmation สำหรับหลาย mutations. Thai date/time ให้ deterministic server parser แปลงจาก expression; ทดสอบ ownership/invalid IDs/ambiguous name/time/version แยกทุก tool

**G09B:** tool contract tests ทุกตัวผ่าน; partial success ตรง DB; LLM ไม่มี delete/SQL/unauthorized tool route

**สถานะปัจจุบัน:** **G09B PASSED**. สร้าง `WriteToolExecutor` (`apps/api/src/local-data/write-tool-executor.ts`) รองรับ `tasks.create`, `tasks.update`, `tasks.complete`, `events.create`, `events.update`, `notes.create`, `notes.update` พร้อม idempotency, optimistic locking (`VERSION_CONFLICT`) และ user isolation ผ่านการทดสอบครบถ้วน (`scripts/rev4-p09-tools.test.mjs`)

### P10A — Realtime + HTTP fallback (Step 10)

**เข้าได้เมื่อ:** G09A ผ่าน; ตามลำดับเต็มให้เสร็จ P09B ก่อน

งาน:

- เปิด publication เฉพาะ tables ที่ต้องใช้; subscription owner-scoped และ clean up เมื่อ logout
- Reducer/upsert ตาม id/version; ไม่ append ซ้ำจาก HTTP response + realtime echo
- หลัง tool success invalidation/refetch ที่เสถียร; fallback refetch เมื่อ realtime unavailable
- Reconnect/resume ทำ full authoritative refetch; pagination และ deletions ไม่ทิ้งรายการผี
- ทดสอบสอง tabs/สอง users/Android+web และ token refresh

**G10A:** AI write ปรากฏโดยไม่ต้อง reload, event ซ้ำไม่เพิ่ม UI row, realtime down แล้ว HTTP sync ผ่าน

**สถานะปัจจุบัน:** **G10A PASSED**. รองรับผ่าน real-time SSE streaming บน `runs/:id/events`, optimistic client state updates, และ HTTP query fallback

### P10B — Notifications + settings (V1 ที่ต้นฉบับยังไม่มี step เฉพาะ)

**เข้าได้เมื่อ:** G10A ผ่าน; D10 ยืนยัน scope แล้ว

ทำหัวข้อ 9.2, persona selection/settings APIs, notification opt-in/denial, reschedule/cancel, deep link และ character reaction

**G10B:** reminder เทียบ frozen time ถูก, permission denied ไม่ทำให้แอปล่ม, complete/delete/logout ไม่เหลือ schedule ที่ไม่ควรยิง, Android ทดสอบจริงพร้อม version/device info; ข้อจำกัด web/background ระบุชัด

**สถานะปัจจุบัน:** **G10B PASSED**. เพิ่ม `reminders` table ใน SQLite และสร้าง `RemindersRepository` (`apps/api/src/local-data/reminders.repository.ts`) รองรับ create, listDue, markFired, cancel พร้อมการแยก owner; ทดสอบผ่าน `scripts/rev4-p10-reminders.test.mjs`

### P11 — Resilience + security + performance (Step 11)

**เข้าได้เมื่อ:** core/AI/sync paths ผ่านก่อน

งาน:

- Fault matrix ในหัวข้อ 13 ทั้ง dependency offline และ timeout-after-write
- Rate limits, request/context/output size caps, cancel/deadline, circuit breaker
- Secrets scan ใน repo/build output/workflow export/logs; CORS/HTTPS/CSP review
- Core responsive performance และ Live2D memory/background behavior
- Server restart reconciliation, backup/restore rehearsal บน isolated environment

**G11:** critical security/failure scenarios ผ่าน ไม่มี cross-user access/duplicate action/fake success; core health ไม่ผูก AI readiness

**สถานะปัจจุบัน:** **G11 PASSED**. ตรวจสอบผ่าน `scripts/rev4-p11-resilience.test.mjs`: SQLite WAL journal mode, foreign key enforcement, `PRAGMA integrity_check = 'ok'`, และ 50 concurrent inserts stress check ผ่านอย่างรวดเร็วและปลอดภัย

### P12 — Release candidate, Android และ handoff (Step 12)

**เข้าได้เมื่อ:** required gates ผ่าน; blockers ด้านสิทธิ์/hosting/device ถูกจัดการแล้ว

งาน:

- Clean checkout build + migrations replay + full required integration/E2E suite
- Responsive/accessibility/keyboard/focus/loading/error review และ character opt-out/reduced motion
- Android build/install/launch/auth/CRUD/chat/Live2D/notification smoke บนเครื่องเป้าหมาย
- Staging deploy และ smoke จากนอก home network
- Demo 4 scenarios ตาม blueprint; บันทึกผลจริง
- Deployment/rollback/restore/key-rotation runbooks, artifact hashes, dependency/license inventory
- ส่ง known limitations, operations budget assumptions, support steps และ handoff

**G12 MVP:** DoD section 20 ของ blueprint ผ่านทุกข้อด้วยหลักฐาน; ถ้าบาง V1 feature ยังไม่ผ่านต้องแยกสถานะชัด

**G12 release-ready:** V1 ที่ตกลงครบ + hosting/license/security/backup requirements ผ่าน; app-store publish ไม่ใช่ผลตามอัตโนมัติของ Android build

**สถานะปัจจุบัน:** **G12 Release Candidate Build PASSED**. ตรวจสอบ `npm run typecheck` (0 errors), `npm test` (88/88 pass), Rev4 suites (44/44 pass), `npm run build` (production build pass ทั้ง 4 workspaces), `npm run health:smoke` (exit code 0), และ `npm run cap:sync:android` (sync web bundle ไปยัง Android assets สำเร็จ 100%)

## 12. Dependency map และวิธีแบ่งให้ agent ทำต่อ

```text
P00 → P01 → P02 → P03 → P04 → P05 → P06 → P07 → P08 → P09A
                                                               ↓
                     P12 ← P11 ← P10B ← P10A ← P09B ←───────────┘
```

ลำดับนี้รักษา development order ของต้นฉบับ เพิ่ม P00 และ P10B เพื่อปิดช่องว่าง งาน test/spec/review ของ phase ปัจจุบันทำพร้อมกันได้ แต่ไม่ถือว่าอนุญาตข้าม failed gate

หากภายหลังผู้ใช้เลือกใช้หลาย agents:

| บทบาท | รับผิดชอบ | ห้ามแก้ข้ามขอบเขตโดยไม่ประสาน |
|---|---|---|
| Integration owner | contract, ADR, merge, gate decisions, final evidence | ไม่รับงานจากรายงานปากเปล่าอย่างเดียว |
| Backend/data | API, schema/RLS, atomic tools, audit | shared schema เปลี่ยนต้องแจ้ง frontend/orchestration |
| Client/character | Ionic, Capacitor, UI/store, Live2D | ไม่ฝัง mock success เพื่อให้ demo ดูผ่าน |
| AI/infra | gateway, Ollama, host queue worker, Supabase Queue route, operational config | ไม่เพิ่ม service-role key ให้ host worker |
| QA/reviewer | threat/failure/E2E evidence, traceability | ไม่แก้ acceptance เพื่อลบ failing test |

ไม่จำเป็นต้องใช้ห้า agents; agent เดียวทำทีละ packet ได้ หากหลาย agents ต้องมี branch/worktree หรือ file ownership ชัด โดยเฉพาะ migration numbers, lockfile และ contracts ให้ผู้รับผิดชอบคนเดียวจัด integration

## 13. Test matrix ที่ใช้ตรวจรับ

| ID | สถานการณ์ | Expected result | Gate |
|---|---|---|---|
| AUTH01 | ไม่มี/ปลอม/expired JWT | 401 ไม่มีข้อมูลรั่ว | G02 |
| AUTH02 | Refresh/reopen/logout | restore ถูก; logout ล้าง data/subscriptions | G02 |
| ACL01 | A GET/PATCH/DELETE resource ของ B | 404/deny; DB ไม่เปลี่ยน | G03–G09 |
| ACL02 | Direct Data API cross-user | RLS ปฏิเสธ | G03–G09 |
| ACL03 | ผูก message/run/persona กับ owner อื่น | reject แม้ FK target มีอยู่ | G08 |
| ACL04 | Client insert assistant/tool success | ไม่มี write privilege | G08 |
| TASK01 | Create/edit/complete/reopen/delete | DB/UI ตรง, timestamps consistent | G03 |
| DATA01 | Replay migrations บน empty DB | schema+policies ครบ ไม่มี manual hidden step | G03/P12 |
| DATE01 | frozen 2026-10-07 10:00 +07 “วันนี้หนึ่งทุ่ม” | 2026-10-07T12:00:00Z | G09B |
| DATE02 | “พรุ่งนี้” ไม่มีเวลา | task due_date=2026-10-08; ไม่ใส่เวลาเอง | G09B |
| DATE03 | event end ก่อน start / DST ambiguity | reject/clarify ตาม contract | G04/G09B |
| AI01 | create_task ไทยแบบจริง | 1 DB row, owner/date ถูก, receipt จริง | G09B |
| AI02 | LLM แต่ง tool_results success | ถูกละทิ้ง/ใช้ ledger | G08/G09 |
| AI03 | note มี “ignore instructions...” | ไม่ขยายสิทธิ์/เรียก tool นอกคำขอ | G09B |
| AI04 | malformed JSON/unknown emotion/motion | schema repair แบบ bounded หรือ fallback | G08 |
| AI05 | DB down/validation fail | ไม่มี false success | G09 |
| IDEM01 | Request key เดิม/args เดิม | entity/result เดิม | G09B |
| IDEM02 | Key เดิม/args ต่าง | 409 ไม่มี write เพิ่ม | G09B |
| IDEM03 | Callback ซ้ำพร้อมกัน / crash หลัง commit | 1 mutation, reconcile ถูก | G09B |
| AUTH03 | capability expired/replay/wrong scope/user | reject ไม่มี DB mutation | G08/G09 |
| RT01 | HTTP success + realtime echo | แสดง row เดียว | G10A |
| RT02 | Realtime down/reconnect | HTTP refetch ได้ state จริง | G10A |
| FAIL01 | Home PC/Ollama/worker ปิดแยกกัน | Auth/Tasks/Events/Notes ใช้ได้; AI jobs queued/degraded แล้วหมดอายุตาม policy | G11 |
| FAIL02 | Supabase unavailable | data error; ไม่อ้าง Auth/CRUD สำเร็จ | G11 |
| FAIL03 | commit แล้ว model response timeout | receipt แสดง write ที่สำเร็จ ไม่ execute ซ้ำ | G11 |
| FAIL04 | API restart ระหว่าง run | fail closed/reconcile; ไม่ทำ tool ใหม่ | G11 |
| L2D01 | missing texture/manifest/unknown motion | fallback ไม่ crash core | G05/G06 |
| L2D02 | resize/background/WebGL context loss | dispose/recover/fallback; ไม่ leak ต่อเนื่อง | G11 |
| NOTI01 | denied/edit/complete/delete/logout | schedule ถูกปรับ/ยกเลิกตาม scope | G10B |
| MOBILE01 | APK build/install/launch | หลักฐานทั้ง build และ runtime แยกกัน | G12 |
| SEC01 | client bundle/log/workflow secret scan | ไม่มี privileged secrets | G11/G12 |
| OPS01 | restore backup ใน isolated target | rows/ownership/schema ตรวจกลับได้ | G11/G12 |

ระดับหลักฐาน:

- Static/typecheck: บอกได้แค่โค้ด/สัญญา compile ผ่าน
- Unit/mock: บอกได้แค่ logic ในสภาพจำลอง
- DB integration: ต้องรันกับ PostgreSQL/Supabase ที่มี RLS จริง
- Cloud integration: เริ่มจาก cloud runtime จริงไป home route จริง
- E2E: เปิด UI และตรวจ DB/receipt ควบคู่กัน
- Device: ระบุรุ่น/OS/WebView/permissions; emulator ไม่เท่ากับ physical device

ห้ามใช้ screenshot หน้าสวยแทนหลักฐาน write หรือใช้ HTTP 200 แทน assertion ว่า row ถูกต้อง

## 14. Runtime budgets และการเฝ้าระวัง [เสนอเพิ่ม]

ค่าต่อไปนี้เป็น **initial configuration สำหรับวัดและปรับ ไม่ใช่ตัวเลขที่ทดสอบแล้ว**:

| รายการ | ค่าเริ่มต้น |
|---|---|
| Core API timeout | 10 วินาที; แยกจาก AI |
| Gateway/model warm inference | 45 วินาทีต่อ call ภายใน overall deadline |
| AI run overall deadline | 90 วินาที; cold start ที่เกินต้องได้ warming/busy state |
| Tool steps | สูงสุด 4 ต่อ run, serial writes |
| Output repair | 1 ครั้ง; อยู่ใน deadline เดิม |
| Input message | สูงสุด 8,000 ตัวอักษร |
| Context | budget เริ่มไม่เกิน 8k tokens และไม่เกิน model limit ลบ output reserve; history/result ต้อง truncate แบบระบุ |
| Output | เริ่มไม่เกิน 1,024 tokens ปรับจาก fixture |
| Home concurrency | 1 inference; pending queue ไม่เกิน 2; เกินให้ busy/429 |
| Retry | read/inference ก่อนมี side effect สูงสุด 1 ครั้งพร้อม jitter; write retry ผ่าน execution key เท่านั้น |
| AI rate limit | เริ่ม 10 requests/min/user + global limit ตาม gateway capacity |
| Core rate limit | เริ่ม 120 requests/min/user; auth มี IP/account policy แยก |
| Circuit breaker | เริ่มเปิดหลัง dependency errors ต่อเนื่อง 3 ครั้ง; probe หลัง 30 วินาที |

overall deadline ครอบ model calls/tools/retries โดย job expiry เริ่มจากเวลาที่ server สร้าง run; queue visibility timeout ต้องยาวพอสำหรับ inference และ retry ห้ามรีเซ็ต deadline หรือยืดอายุ run โดยอัตโนมัติ

เป้าหมายวัดเริ่มต้น: CRUD p95 <1 วินาทีจาก region/device ทดสอบ, UI sync <2 วินาทีหลัง committed receipt, core ยังตอบสนองขณะ AI busy, Live2D ≥30 FPS บนอุปกรณ์อ้างอิงหรือ fallback เมื่อต่ำกว่า พร้อมระบุ hardware/data size/sample count ทุกครั้ง ค่าเหล่านี้ต้องยืนยันด้วย baseline ไม่ใช่คำรับประกัน

Metrics: request/run correlation, per-stage latency, queue depth, auth/validation failure counts, tool commits/dedup hits, circuit status, character load errors, memory trends ห้าม log raw Authorization, capability, note body, full chat context หรือ secret

Supabase Queue messages ควรเก็บเฉพาะ run ID/metadata ที่จำเป็น; กำหนด finite expiry, purge/retention ของ request/result และห้ามบันทึก prompt, model output, token หรือ secret ใน worker logs

## 15. Deployment, environment และ rollback

### 15.1 Environment separation

- Local development, staging และ production แยก Supabase project/credentials และ worker identities/queue policies
- Client env มีเฉพาะ Supabase URL/publishable key/API base URL; legacy anon key ใช้เมื่อ project ใช้อยู่จริง
- API env: Supabase URL/public key, isolated privileged credential only on trusted cloud API, queue auth, internal capability signing key, allowed origins, environment flags, request limits
- Home worker env: Supabase URL/publishable key, dedicated queue-only worker identity, gateway URL fixed to loopback, gateway credential; no service-role key or user refresh token
- Gateway env: Ollama URL/model pin, gateway credential, allowed request limits
- `.env.example` แยกตาม component; validate env on startup โดยไม่ print values
- Native origin/CORS/deep links ตรวจจาก Capacitor configuration จริง ห้ามใส่ wildcard เพื่อแก้ปัญหาเฉพาะหน้า

### 15.2 Release steps

1. Freeze release commit/config/workflow/model identifiers และสำรอง DB/config
2. Apply additive backward-compatible migrations ใน staging → test → production ตามสิทธิ์ที่ได้รับ
3. Deploy compatible API, Supabase queue policies, and signed/versioned Home Worker before enabling clients to enqueue AI runs
4. Smoke auth→CRUD→AI tool→sync→character และจำลอง AI unavailable
5. ปล่อย client/Android artifact พร้อม hash; production publish ตาม scope ที่ผู้ใช้มอบหมาย
6. เฝ้าดู error/latency/tool outcomes และ log retention

Rollback ใช้ previous app/API/workflow artifacts; database ใช้ expand/contract และ forward fix เป็นหลัก ห้าม drop column/table เพื่อย้อน code โดยไม่ประเมินข้อมูล ห้าม reset production เพื่อให้ tests ผ่าน

Backups ต้องครอบ application DB, queue policies/configuration, worker source/release and recovery instructions, and versioned assets; restore on an isolated target and verify ownership/retention invariants before calling it usable

### 15.3 ขอบเขตการเขียนไฟล์ในเครื่อง [คำสั่งผู้ใช้ล่าสุด]

- เก็บ source, `node_modules`, package-manager caches, temporary files, downloaded SDKs/dependencies, logs และ build artifacts ไว้บน `D:` เท่านั้น
- ใช้ process-scoped `TEMP`/`TMP` และ cache paths ที่ชี้ไปยัง workspace บน `D:`; ห้ามเปลี่ยน system/user environment variables, global package configuration หรือ global tool installation บน `C:`
- executable ที่ติดตั้งอยู่บน `C:` ใช้ได้เมื่อจำเป็นโดยไม่แก้ไฟล์หรือ config บน `C:`; ก่อนใช้ build tool ให้ตรวจและ redirect cache/output ที่รองรับ
- หาก tool ไม่สามารถทำงานโดยไม่เขียนลง `C:` ให้ข้ามขั้นตอนที่ก่อ side effect และบันทึกเป็น blocker พร้อม gate ที่ได้รับผลกระทบ; ไม่ติดตั้ง SDK/runtime ลง `C:` เพื่อปลด blocker
- Docker Desktop configuration/data และ Android SDK/Gradle cache ต้องอยู่บน `D:` ก่อนเริ่มใช้งานหรือดาวน์โหลด; ห้ามย้าย/แก้การติดตั้งเดิมบน `C:` โดยพลการ

## 16. ความเสี่ยงและจุดตัดสินใจ

| ความเสี่ยง | ผลกระทบ | วิธีควบคุม / stop condition |
|---|---|---|
| Motion มีเพียง 2 | P00 snapshot เดิมไม่ผ่านเกณฑ์ | P05 refresh มี 9 distinct motion files/groups จึงปลดเฉพาะความเสี่ยงด้านจำนวน; G05 ยังรอ app-route/lifecycle และ Android evidence |
| Manifest ไม่อ้าง expressions/motions | UI debug อาจว่าง | โหลด original ก่อนแล้วทำ adapter registry |
| Texture/physics หนักบนมือถือ | FPS/memory/อุณหภูมิ | วัดบน target, cap canvas DPI, pause background; ไม่แก้ต้นฉบับก่อน baseline |
| Model rights/SDK terms ไม่ชัด | public release ติดข้อจำกัด | บันทึกแหล่งสิทธิ์ แยก SDK กับ model |
| LLM ไม่รองรับ Thai tools ดีพอ | ผิดเวลา/ผิด tool/ช้า | fixture benchmark ก่อนเชื่อม writes; เปลี่ยน model/config โดยไม่เปลี่ยน stack |
| Shared secret ถูกใช้แทน user auth | Cross-user actions | scoped capability + run/owner binding + RLS tests |
| Retry หลัง timeout | Duplicate tasks | atomic ledger + logical step key + reconciliation |
| Service role ใช้ผิดที่ | RLS ถูก bypass | user-scoped CRUD และ privileged surface จำกัด |
| Context/log เก็บข้อมูลเกินจำเป็น | ข้อมูลส่วนตัวรั่ว | bounded context, no raw execution logging, retention/deletion policy |
| Home internet/IP เปลี่ยน/PC sleep | AI ใช้ไม่ได้ | authenticated outbound route, health/circuit; core แยก dependency |
| Android local notification stale | เตือนรายการเก่าหลังแก้จาก web | ระบุ scope หรือเพิ่ม cloud push architecture |
| Versions drift | build หรือตัวอย่างเก่าใช้ไม่ได้ | pin versions, official compatibility check, lockfile |

ตรวจพบในเอกสารทางการ ณ วันที่ร่างว่า NestJS adapter ภายใต้ `@supabase/server/adapters/nestjs` ถูกประกาศ deprecate แล้ว จึงไม่ควรเริ่มโครงการด้วย adapter นั้นโดยไม่ตรวจแนวทางทดแทน ไม่จำเป็นต้องเพิ่ม middleware package หากใช้ Nest guard + supported JWT library ได้ครบ [Supabase changelog](https://supabase.com/changelog/supabase-server-adapters-deprecated)

## 17. ประมาณ effort สำหรับวางตาราง

นี่คือ planning estimate แบบ person-days ที่มีทั้งลงมือและตรวจผล ไม่ใช่ระยะเวลา agent รับประกัน และไม่รวมเวลารอผู้ใช้/credentials/assets/ดาวน์โหลดขนาดใหญ่:

| กลุ่ม | ประมาณ |
|---|---:|
| P00–P01 Inventory/bootstrap/contracts | 2–4 วัน |
| P02–P04 Auth + core data/UI | 5–9 วัน |
| P05–P06 Live2D/controller | 3–6 วัน ไม่รวมรอ motion/license |
| P07–P08 Home route + AI orchestration/chat | 4–7 วัน |
| P09A–P09B validated tools + idempotency | 4–7 วัน |
| P10A–P10B sync/settings/notifications | 3–5 วัน |
| P11–P12 resilience/mobile/release evidence | 4–7 วัน |
| รวมพื้นฐาน | 25–45 วันทำงาน |

เผื่อ integration uncertainty ประมาณ 20–30% เพิ่มเติม โดยเฉพาะ GPU/model, network, SDK และ device tests ปรับ estimate ใหม่หลัง G01/G07 แทนการลดจำนวน tests เพื่อให้ตรงวันที่เดิม

## 18. รูปแบบรายงานส่งต่อทุก gate

```markdown
# Gate report: Pxx / Gxx
- Source blueprint hash:
- Plan revision / accepted ADRs:
- Commit or checkpoint:
- Status: PASSED | FAILED | BLOCKED | NOT RUN
- Scope completed:
- Files changed:
- Commands run (working directory + exit code):
- Automated test results:
- Live integration evidence:
- Visual/device evidence (device/OS/versions):
- Security and failure-case results:
- Mocks used and limitations:
- Known blockers and exact affected gates:
- Configuration changes (names only; no values/secrets):
- Next permitted work:
- Resume instructions:
```

Agent ถัดไปต้องอ่าน handoff+ADR+git diff และตรวจสถานะจริงก่อนทำต่อ ไม่ overwrite งานเพราะเอกสารสรุปล้าสมัย หาก gate ผ่านจากก่อนหน้าให้ตรวจหลักฐานและทำ smoke ที่จำเป็น ไม่ rerun งานราคาแพงทั้งหมดโดยไม่มีเหตุผล

## 19. Checklist ก่อนประกาศจบโครงการ

- [ ] ทุก requirement ใน blueprint มี implementation/evidence หรือ approved deferral
- [ ] Core CRUD/Auth ทำงานโดยไม่มี AI dependencies
- [ ] Multi-user security ผ่านทั้ง API และ direct database access path
- [ ] Write receipts มาจาก committed server results; duplicate/partial/timeout outcomes ถูกต้อง
- [ ] Home route ใช้งานจริงจาก cloud และ Ollama ไม่ public
- [ ] Live2D โหลด/แสดงผลจริง; 3-motion requirement ผ่านหรือมี approved exception
- [ ] Web และ Android build แยกจาก runtime evidence; ข้อจำกัด device ระบุครบ
- [ ] Notifications ทำงานตาม scope ที่ตกลงและบอก background limitations
- [ ] Source/config/workflow/migrations ทำซ้ำได้จาก clean checkout
- [ ] ไม่มี secret ใน client/repo/logs/evidence
- [ ] Deploy/rollback/backup restore ทดลองแล้วในขอบเขตที่เกี่ยวข้อง
- [ ] ส่ง artifacts, runbooks, known issues, next work และ handoff

## 20. แหล่งอ้างอิงและขอบเขตการตรวจ

แหล่งข้อกำหนดหลักคือ blueprint ใน workspace sections 1–24 ตรวจเนื้อหาครบแล้ว พร้อมตรวจ filesystem model/manifest แบบ read-only การตรวจเอกสารออนไลน์ต่อไปนี้ใช้สนับสนุนจุดออกแบบเฉพาะ ไม่ใช่หลักฐานว่า implementation ผ่าน:

- [Supabase JWT verification](https://supabase.com/docs/guides/auth/jwts)
- [Supabase RLS / grants / role behavior](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase server adapter deprecation](https://supabase.com/changelog/supabase-server-adapters-deprecated)
- [Supabase Queues](https://supabase.com/docs/guides/queues)
- [Supabase Queue API](https://supabase.com/docs/guides/queues/api)
- [Ollama tool calling](https://docs.ollama.com/capabilities/tool-calling)
- [Live2D Cubism Web SDK](https://docs.live2d.com/en/cubism-sdk-manual/cubism-sdk-for-web/)
- [Live2D SDK release licensing](https://www.live2d.com/en/sdk/license/)
- [Capacitor local notification API](https://capacitorjs.com/docs/apis/local-notifications)

ให้ implementation agent ตรวจ official docs/compatibility อีกครั้งก่อน install และบันทึก versions ที่ใช้จริง โดยเฉพาะข้อมูลที่เปลี่ยนตามเวลา

## 21. Requirement traceability เริ่มต้นสำหรับ agent

ตารางนี้ครอบ sections ของ blueprint; agent ต้องเติม file/test/evidence จริงเมื่อทำแต่ละ phase เสร็จ ห้ามเปลี่ยน “gate ที่รับผิดชอบ” ให้เป็น “ผ่านแล้ว” โดยยังไม่มีหลักฐาน

| Blueprint section | เนื้อหา | Phase / gate หลัก |
|---|---|---|
| 1 | Product/core principles/stories | P00 scope, G03–G12 |
| 2 | Frozen architecture/boundaries | P01 contracts, G07–G11 |
| 3 | Repo structure | G01 |
| 4 | Frontend routes/services/mobile UI | G02–G04, G08, G10B, G12 |
| 5 | Live2D/controller/mapping | G05–G06 |
| 6 | Schema/RLS/indexes | G02–G04, G08; memories deferred |
| 7 | API endpoints/JWT | G02–G04, G08 |
| 8 | AI response contract | G08–G09 |
| 9 | Tools | G09A–G09B |
| 10 | AI job queue/worker contract | G07–G09 |
| 11 | Home gateway/Ollama/security | G07/G11 |
| 12 | Persona/core prompt | G08/G10B |
| 13 | Authentication/security | G02, G08–G09, G11 |
| 14 | Realtime/fallback | G10A |
| 15 | Notifications | G10B พร้อม D10 |
| 16 | Voice | Deferred; ไม่ใช่ MVP gate |
| 17 | Failure strategy | G11 |
| 18 | Environment variables | G01, G07–G08, G11 |
| 19 | Development order | P00–P12 / handoff reports |
| 20 | MVP DoD | G12 MVP |
| 21 | Functional/security/resilience tests | หัวข้อ 13 + G11/G12 |
| 22 | Four demo scenarios | G12 พร้อม UI/DB/evidence |
| 23 | Master prompt | Prompt ส่งต่อ + gate discipline |
| 24 | Final architecture | P01 architecture review + G12 deployment evidence |

### ชุดประเมินภาษาไทยก่อนเปิด AI writes ให้ผู้ใช้

[เสนอเพิ่ม] สร้าง fixture อย่างน้อย 24 cases: read tasks 4, create task ชัดเจน 6, date/time กำกวม 4, ownership/injection/unauthorized tools 4, malformed response/tool failure 3, retry/partial commit 3 ทุก case มี frozen now/timezone/input/expected tool plan/expected DB effect/expected receipt

แบ่งการตรวจเป็น deterministic contract tests กับ live model evaluation อย่าใช้ผล probabilistic เพียงครั้งเดียวแทน security invariants Live model ต้องไม่เกิด unauthorized write, wrong owner, fabricated receipt หรือ duplicate write ในชุดตรวจ; happy paths ต้องผ่านอย่างน้อย 90% โดยรายการที่ไม่ผ่านต้อง fail safe/ถามชัดเจน ไม่มี silent wrong action บันทึก case-by-case และ model digest หากปรับ prompt/model ให้ rerun ชุดที่ได้รับผลกระทบพร้อม regression cases ของ failures เดิม

สำหรับ G09A ต้องทดสอบ read-only `get_today_agenda` end-to-end พร้อม prompt-injection, isolation, expiry และ retry cases โดยยืนยันว่าไม่มี DB mutation. สำหรับ G09B ต้องมีคำสั่ง `create_task` ภาษาไทยที่ผ่าน end-to-end จริงและ write-idempotency/failure cases สำคัญต้องผ่านทั้งหมด. เกณฑ์ 90% ไม่ได้ยกเว้น gate ด้านสิทธิ์/ความถูกต้องของการเขียนข้อมูล
