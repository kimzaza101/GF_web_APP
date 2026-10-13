# AI Personal Secretary — แผนหลักล่าสุดของ System Core และ AI Core

**เอกสารหลักเพียงฉบับเดียวสำหรับสถานะ ขอบเขต และลำดับงานของ repo นี้**

| รายการ                      | ค่า                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Revision                    | 1.12                                                                                                                        |
| วันที่จัดทำ                 | 13 ตุลาคม 2026, Asia/Bangkok                                                                                               |
| ช่วงตรวจข้อมูล              | W00 clean checkout + build/config hash verification; W01/W02/W03 candidate full CI และ W03 targeted C0 suite/full CI และ supervised production cutover ผ่านถึง 14:56 ICT, 13 ตุลาคม 2026; runtime snapshots อยู่ใน E01–E13 และ E17 |
| Workspace                   | `D:\GF_web_APP`                                                                                                            |
| Branch / source commit      | `codex/rev4-ai-core` / W03 C0 candidate `1be73126203ac966ade2cc199db765d873bd9cf4`                                           |
| ฐานการตรวจ                  | W00–W03 source commits, targeted/full CI logs, JSON evidence, Owner-frozen C0, CurrentUser DPAPI key custody, isolated startup fixtures และ supervised production API/Gateway cutover; downstream Owner/device/recovery/release gates remain open |
| ข้อกำหนดใหม่ที่ผู้ใช้ยืนยัน | ต้องจับคู่อุปกรณ์ก่อนใช้ข้อมูลและ Chat; Supabase JWT ไม่เป็น fallback สำหรับสิทธิ์ business/Chat ใน System                 |
| ขอบเขตเสียงที่ผู้ใช้ยืนยัน  | STT ถูกตัดออกจากแผนและเกณฑ์จบเมื่อ 13 ตุลาคม 2026; รับ input เป็นข้อความ; คง TTS output/playback/Live2D lip-sync           |
| สถานะรวม                    | W00–W03 implementation/fixture exits ปิด; W03 C0 profile frozen and supervised API/Gateway cutover verified after 42/42 targeted and 457/457 CI; Owner approved key custody and crash/retention; live Owner/device, playback, independent recovery และ release acceptance ยังเปิด |

## 0. อำนาจของไฟล์นี้และกติกาป้องกันสถานะผิด

ผู้ใช้สั่งให้ไฟล์นี้เป็นแผนล่าสุดที่ใช้ตัดสินงานได้โดยไม่ต้องเชื่อข้อความในแผนอื่น **เมื่อ Markdown/README/blueprint/handoff เก่าขัดกับไฟล์นี้ ให้ใช้สถานะ ขอบเขต และลำดับงานในไฟล์นี้** เอกสารอื่นเป็นข้อมูลประวัติศาสตร์หรือหลักฐานประกอบ ไม่ใช่อำนาจเปลี่ยน gate หรือขยาย scope

คำสั่งใหม่จากผู้ใช้ยังมีอำนาจเหนือไฟล์นี้ ส่วนข้อเท็จจริงต้องตรงกับ source/runtime/ผลทดสอบที่ตรวจได้เสมอ หากพบหลักฐานใหม่ที่ขัดกับ snapshot นี้ ให้ระบุความต่างและอัปเดต revision ของไฟล์นี้ ห้ามยึดข้อความเก่าจนขัดกับระบบจริง และห้ามเปลี่ยนสถานะโดยอ้างเพียง Markdown อีกฉบับ

ไฟล์นี้อธิบายระบบและแผนงานครบในตัวเอง ลิงก์ไป source/JSON/logs มีไว้ตรวจสอบหลักฐาน ไม่จำเป็นต้องอ่านแผนเก่าเพื่อรู้ว่าต้องทำอะไรต่อ การสร้างไฟล์นี้ **ไม่ได้แก้ application source, เปิด Audio, เปลี่ยน policy ใน runtime, รับรองโมเดล หรือทำ data cutover**

กติกาบังคับสำหรับ agent ที่รับงานต่อ:

1. แยก **มีโค้ด**, **ผ่าน tests**, **ผ่านโมเดลจริงบนข้อมูลจำลอง**, **ผ่าน Owner/device จริง**, และ **ตรวจรับแล้ว** ทุกครั้ง
2. `health=ok`, flag=true, build ผ่าน, APK มีไฟล์ หรือ hash ตรง ไม่เท่ากับ feature ใช้งานครบวงจร
3. ไม่มีเปอร์เซ็นต์เสร็จรวม เพราะไม่มี denominator ที่ครอบคลุม code, recovery, privacy, hardware และ release อย่างเป็นธรรม
4. ไม่ประกาศ C0/G08–G12/R2/D05/M01 ผ่านจาก unit/mock/synthetic เพียงอย่างเดียว
5. ไม่ใช้ความสามารถของ manual CRUD มาสรุปว่า AI ทำ mutation ได้
6. ไม่อ่าน credential fields, tokens, pairing codes หรือ Owner content เพื่อทำ status check; ใช้ metadata/fixtures ที่เหมาะกับการตรวจ
7. ไม่ขยาย business tools, provider writes, AI delete, arbitrary SQL/file access หรือเปลี่ยนโมเดล/embedding profile โดยเงียบ ๆ
8. เก็บ source/dependencies/caches/temp/logs/builds/data บน D:; `E:\AndroidSDK` ใช้อ่านและเรียกเครื่องมือเดิมเท่านั้น ไม่มี global install หรือการตั้ง persistent environment ในแผนนี้
9. เริ่มงาน implementation เมื่อได้รับมอบหมายงานนั้น ห้ามถือว่าการอ่านแผนคือคำสั่ง deploy, cutover, revoke session หรือทำลายข้อมูล
10. **STT-01 — USER-EXCLUDED:** ผู้ใช้ตัด STT ออกจาก scope แล้ว ไม่ต้องพัฒนา เชื่อมต่อ ทดสอบ หรือตรวจรับ STT/Whisper/microphone/voice input เพื่อปิด W00–W10 หรือ final gates; TTS output, playback และ Live2D lip-sync ยังอยู่ใน scope การแก้แผนนี้ไม่ได้ลบ STT source เดิม

### 0.1 ความหมายของสถานะในไฟล์นี้

| สถานะ                | ใช้เมื่อ                                                                      |
| -------------------- | ----------------------------------------------------------------------------- |
| `IMPLEMENTED`        | พบ source และ registration/wiring ที่เกี่ยวข้อง                               |
| `USER-EXCLUDED`      | ผู้ใช้ตัดความสามารถนี้ออกจาก scope; ไม่เป็นงานค้างหรือเงื่อนไขก่อนจบงาน       |
| `TESTED-FIXTURE`     | ผ่าน automated checks บน fixtures/mocks; อาจมี HTTP/DB จริงใน environment แยก |
| `LIVE-SYNTHETIC`     | ใช้โมเดลหรือ services จริง แต่ business data/device sessions เป็นข้อมูลจำลอง  |
| `PARTIAL-REAL`       | มีหลักฐานเส้นทางจริงบางส่วน เช่น existing paired phone อ่านข้อมูลได้          |
| `ACCEPTANCE-OPEN`    | ยังขาดเกณฑ์รับรอง Owner/production/recovery/device ที่ระบุ                    |
| `IMPLEMENTATION-GAP` | ยังไม่มีวงจรหรือ wiring ที่ต้องใช้                                            |
| `REPRODUCED-BUG`     | ทำซ้ำความผิดพลาดได้และระบุ trigger ได้                                        |
| `DEFERRED`           | งานถูกเลื่อนไปภายหลังตามขอบเขตที่บันทึกไว้                                    |
| `DECISION-REQUIRED`  | ต้องถามผู้ใช้ก่อนเลือกนโยบายหรือขยายขอบเขต; ห้ามเติมคำตอบเอง                  |

## 1. เป้าหมายและขอบเขตของระบบ

ระบบเป็นเลขานุการส่วนตัวของ Owner หนึ่งคน ใช้ Web/PWA/Android จัดการ Tasks, Events, Notes, Chat, Reminders, Memory และ Files โดย Home PC เก็บข้อมูลธุรกิจถาวรและรัน local AI

### 1.1 ทิศทางที่ใช้ต่อ

- Client: **Angular + Ionic + Capacitor**
- System Core: **NestJS**, local sessions, business repositories, run persistence, typed executor และ policy
- Canonical local database: **SQLCipher SQLite บน D:**; schema ปัจจุบัน **v7**
- Remote access: **Vercel HTTPS → Supabase Auth/encrypted relay → outbound PC worker → NestJS**
- AI Core: **Node ESM Gateway ตัวเดียว**, ต่อ Ollama ผ่าน loopback
- FastAPI ใน scope นี้ทำ TTS; มี STT source เดิมที่อยู่นอก scope; **ไม่ได้เป็น AI Core orchestrator ตัวที่สอง**
- Shared contract: **R4-IPC v0.2 implementation draft**; C0 ยังไม่ freeze/accept
- Behavior Planner: pure TypeScript package; Live2D/Audio rendering อยู่ที่ Client
- Node-RED/PGMQ/n8n เป็นเส้นทาง/เครื่องมือจาก P07 เดิม ไม่ใช่ Client request path หรือ Core หลักของ Rev4
- Tailscale มีใน operations/diagnostics แต่ **ไม่ใช่ app ingress หลัก** ของ architecture ที่เลือกแล้ว

### 1.2 ขอบเขตที่ยังไม่เปิดหรือยังไม่ครบ

- AI business writes ยังไม่เข้า Chat execution grant/pipeline
- AI Reminders และ AI delete ยังไม่เป็น tools ใน grant ปัจจุบัน
- AI business reads ปัจจุบันเป็นข้อมูล **วันนี้**; การอ่านวันอื่นและ `search_notes` ไม่มี approved tool ใน run catalog ปัจจุบัน
- Provider accounts จริงถูกเลื่อนไปช่วงท้าย; source ของ read-only adapters มีแล้ว
- Audio output ปิดอยู่; W00/W02 ตรวจ Gateway factory, failure/cancel และ late-chunk fixtures แล้ว; W08 ยังต้องตรวจ playback จริงและคุณภาพเสียง; STT ถูกตัดออก ใช้ text-only input
- ไม่มี remote binary file download ใน Client relay mode
- OCR/malware scanning และ document vector index ยังไม่มี implementation
- ไม่ได้มี offline-first business-write queue ใน Client
- Production model/embedding acceptance, independent recovery และ signed Android release ยังไม่ครบ

## 2. ภาพระบบทั้งหมดและเจ้าของความรับผิดชอบ

```mermaid
flowchart TB
  U["Owner: Web / PWA / Android"] --> C["Angular + Ionic + Capacitor<br/>UI / Auth / paired session / playback / Live2D"]
  C --> AUTH["Supabase Auth<br/>cloud identity"]
  C -->|"HTTPS + HPKE ciphertext"| V["Vercel serverless relay handlers"]
  V --> Q["Supabase encrypted relay jobs<br/>owner/device/key binding + TTL/lease/retry"]
  W["Home PC outbound relay worker"] -->|"claim / renew / complete"| Q
  W -->|"decrypt + allowed dispatch"| S["NestJS System Core<br/>sessions / business APIs / runs / executor / policy"]
  C -.->|"direct loopback development"| S
  S --> DB[("SQLCipher SQLite schema v7<br/>business / chat / events / receipts / Memory / files")]
  DB --> B["Encrypted backup + DPAPI<br/>independent recovery ยังเปิด"]
  S -->|"CoreInput + signed RunGrant / NDJSON"| A["Node Gateway AI Core"]
  A -->|"typed SystemPort request"| S
  A --> O["Ollama local models<br/>serialized / RAM-VRAM guards"]
  S -.-> P["System-owned provider adapters<br/>Calendar / Gmail / Drive / Moodle"]
  A -.-> T["TTS 8090 → F5 warm service 8092<br/>factory wiring ผ่าน fixture; Audio ปิดจน W08"]
  T -.-> S
  C --> L["AudioQueue → RMS LipSync → CharacterController<br/>BehaviorPlanner / Live2D"]
```

| พื้นที่         | หน้าที่                                                                           | สิ่งที่ไม่มีอำนาจทำ                                                                           |
| --------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Client          | ส่ง input, แสดง state, pairing UI, playback, render character                     | กำหนด Owner ให้ server เชื่อ, สร้าง trusted receipt, ยืนยันว่า DB เปลี่ยนโดยไม่มีผลจาก System |
| Vercel relay    | verify cloud identity/origin/body/key/TTL; ส่ง ciphertext ผ่าน RPC                | ถอดรหัส business body, execute local tool, แจก business permission แทน System                 |
| Supabase relay  | เก็บ ciphertext/metadata, leases, retries, results, cleanup                       | เป็น canonical business DB ของ Rev4 หรืออนุญาต tool เพราะเข้าคิวได้                           |
| PC relay worker | dedicated worker Auth, decrypt, validate path/body, forward loopback, seal result | เปิด arbitrary URLs/internal executor ให้ Client, ใช้ service-role key เป็น worker identity   |
| System Core     | ออก/ตรวจสิทธิ์, DB, grants, execution, receipts, retention, Memory policy         | เชื่อ claims จาก prompt/LLM/client โดยไม่ validate                                            |
| AI Core         | normalize/route/plan/replan/retrieve through System/compose/respond               | เปิด DB ตรง, ใช้ raw SQL, สร้าง success receipt เอง หรือเพิ่มสิทธิ์จากข้อความผู้ใช้           |
| Ollama/TTS      | ประมวลผลโมเดล/เสียงผ่าน local adapters                                            | เข้าถึง business database โดยอิสระ                                                            |

**Local-first ไม่ได้หมายถึงทุกอย่างอยู่ใน PC หรือใช้ offline ได้ทั้งหมด:** remote route ยังต้องใช้ cloud Auth/relay; queue เก็บ ciphertext และ metadata บน cloud; การจัดการข้อมูลและ inference ต้องมี PC ที่พร้อมใช้งาน

## 3. รายการความสามารถและสถานะที่ยืนยันได้

| ID  | ส่วน                                  | สถานะปัจจุบัน                                        | สิ่งที่ยังไม่ครบ                                                          | หลักฐาน                                                          |
| --- | ------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| S01 | workspace/toolchain/CI                | IMPLEMENTED + TESTED-FIXTURE                         | clone/release จาก tracked snapshot เดียว; CI ยังไม่ครอบคลุม infra ทั้งหมด | E01, source `package.json`                                       |
| S02 | Auth/Profile                          | IMPLEMENTED + TESTED-FIXTURE; AUTH-01 local policy enforced | fresh real Owner login/pairing/reload/revoke acceptance              | E15, `local-session.guard.ts`, Client Auth sources               |
| S03 | Tasks/Events/Notes                    | IMPLEMENTED + TESTED-FIXTURE; historical live CRUD   | remote Owner writes/retry/reload; non-empty migration                     | E01, `system-data.controller.ts`/repositories                    |
| S04 | SQLCipher/WAL/FTS5                    | IMPLEMENTED + TESTED-FIXTURE; runtime ready          | full independent recovery/cutover/deletion replay                         | E04, E10                                                         |
| S05 | device pairing/refresh/revoke         | IMPLEMENTED + TESTED-FIXTURE + PARTIAL-REAL          | final physical fresh login/expiry/revoke/key lifecycle                    | E01, E09                                                         |
| S06 | conversations/messages/runs/SSE       | IMPLEMENTED + TESTED-FIXTURE + LIVE-SYNTHETIC        | Owner multi-turn/interrupt/reconnect acceptance                           | E01, E05                                                         |
| S07 | signed read executor/ledger           | IMPLEMENTED + LIVE-SYNTHETIC                         | C0 freeze, final read-only/revoke/cancel acceptance                       | E05, shared contracts                                            |
| S08 | business WriteToolExecutor            | TESTED-FIXTURE primitive                             | Chat→proposal→confirmation→System mutation integration ไม่มี              | `write-tool-executor.ts`, confirmation tests                     |
| S09 | encrypted remote relay                | IMPLEMENTED + TESTED-FIXTURE + PARTIAL-REAL          | remote writes, real network switch/key/restart cases; streaming transport | E01, E09, relay sources                                          |
| S10 | Memory policy/store/vector search     | IMPLEMENTED + LIVE-SYNTHETIC; flags เปิด             | Owner privacy/semantic/deletion/recovery acceptance                       | E05, E08                                                         |
| S11 | local files/document indexing/RAG     | IMPLEMENTED + TESTED-FIXTURE; UI flags เปิด          | real documents/citations/recovery; remote download/OCR/scanning           | E01, document/file sources                                       |
| S12 | reminders/native scheduling           | IMPLEMENTED + TESTED-FIXTURE                         | physical delivery/background/reboot/permission cases                      | E01, reminders sources                                           |
| S13 | supervisor/diagnostics/backups/ACL    | IMPLEMENTED + current metadata evidence              | recovery independence/soak/full fault acceptance                          | E01, E04, E10                                                    |
| S14 | provider adapters                     | IMPLEMENTED + TESTED-FIXTURE, real accounts DEFERRED | account credentials/consent/E2E                                           | provider/registry sources                                        |
| S15 | Web/PWA/Android outputs               | hosted shell/config + APK outputs exist              | signed release/isolated offline/browser + physical acceptance             | E03, E09, E11                                                    |
| A01 | input/rules+small-LLM Router          | IMPLEMENTED + LIVE-SYNTHETIC                         | Owner-reviewed ambiguous Thai evaluation                                  | E05, E07                                                         |
| A02 | Fast Planner                          | IMPLEMENTED + LIVE-SYNTHETIC                         | production model/profile acceptance                                       | E05, E06                                                         |
| A03 | DeepPlanner/receipt replan            | IMPLEMENTED + LIVE-SYNTHETIC                         | final bounds/failure/Owner semantic acceptance                            | E05, E06                                                         |
| A04 | ContextComposer/Persona/policy guards | IMPLEMENTED + LIVE-SYNTHETIC                         | context/tokenizer and Owner response-quality acceptance                   | E05, source pipeline                                             |
| A05 | Memory extractor/retrievers           | IMPLEMENTED + LIVE-SYNTHETIC                         | exact-route M01 + Owner privacy/quality acceptance                        | E05, E08                                                         |
| A06 | Behavior Planner/CharacterController  | IMPLEMENTED; G05/G06/GBP historical passes           | normal Chat stage ใหม่ + real playback mouth sync                         | E12, Client source                                               |
| A07 | Audio/TTS                             | Gateway factory wiring fixed + W02 TESTED-FIXTURE; Audio disabled | actual integrated playback, Thai listening quality, and lip-sync | E02, E13, E14, E16                                                |
| A08 | STT                                   | USER-EXCLUDED; Studio/Whisper source เดิมยังอยู่     | ไม่มีงาน STT ที่ต้องปิดก่อนจบหรือ release; ใช้ text-only input            | STT-01: คำสั่งผู้ใช้ 2026-10-13; run service rejects voice input |

`IMPLEMENTED` ไม่ได้ทำให้ `ACCEPTANCE-OPEN` หายไป ห้ามใช้ rows เหล่านี้รวมคะแนนเป็น production readiness

## 4. System Core โดยละเอียด

### 4.1 Application registration และ data routes

`apps/api/src/app.module.ts` register local DB/repositories, System business controller, local sessions, conversation/run controllers, SystemPort, Memory, Files, Audio, Reminders และ read-only plugin registry

มี legacy Supabase-backed Profile/Tasks/Events/Notes และ P07 AI-run controllers อยู่ร่วมด้วย จึงต้องรักษาการแบ่ง backend ให้ชัดเจน Client เลือกผ่าน `systemDataBackend` และ `requestBusinessData()` ไม่ใช่ dual-write อัตโนมัติ

| API family ที่ register แล้ว                                               | ความสามารถ                                                            |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `/health`, `/ready`                                                        | process liveness; readiness ตรวจ local DB ด้วย `SELECT 1`             |
| `/device-sessions/*`                                                       | pairing code, pair, refresh, revoke, session administration           |
| `/system-data/v1/profile`                                                  | local profile                                                         |
| `/system-data/v1/tasks`, `/system-data/v1/events`, `/system-data/v1/notes` | local business CRUD ที่กรอง Owner                                     |
| `/conversations`, `/conversations/:id/messages`                            | create/list/delete conversation และ persisted messages/submission     |
| `/runs/:id`, `/runs/:id/events`, `/runs/:id/cancel`                        | owner-scoped state, SSE replay/resume, cancel                         |
| `/reminders/*`                                                             | create/list/due/fired/cancel                                          |
| `/system-data/v1/memory/*`                                                 | preferences/items/search/review/delete ตาม controller                 |
| `/system-data/v1/files/*`                                                  | bounded upload/list/download/index/search/delete                      |
| `/system-data/v1/plugins/*`                                                | provider catalog/read; ต้องผ่าน owner/device/provider gates           |
| `/audio/*`                                                                 | optional synthesis, owner/session audio objects และ JSON relay chunks |
| `/internal/rev4/*`                                                         | authenticated SystemPort execute/search/stage/store/publish           |

`Rev4RunsController` ที่รับ raw `/runs` NDJSON ในไฟล์แยก **ไม่ใช่ controller ที่ AppModule register** เส้นทาง Client จริงสร้าง run ด้วย `POST /conversations/:id/messages` แล้วอ่าน events/status ต้องดู registration ไม่ใช่เห็นไฟล์ controller แล้วสรุปว่า endpoint เปิด

API bind host ถูกบังคับ loopback ใน `server-host.ts` ค่า default port 3001; Core/Gateway default 3002; Ollama 11434; TTS 8090; F5 warm 8092 ตัว supervisor/isolated tests ตั้ง ports แยกได้ ต้องตรวจค่า runtime ไม่ hard-code ว่าทุก environment เหมือนกัน

### 4.2 Identity และ AUTH-01 — ข้อกำหนดใหม่ที่ยืนยันแล้ว

**AUTH-01: ACCEPTED BY USER วันที่ 13 ต.ค. 2026**

เป้าหมาย: System ต้องอนุญาตข้อมูลและ Chat จาก **valid paired device session ของ Owner ที่ผูกกับ PC เท่านั้น** Supabase JWT ใช้เพื่อ login/initial owner binding/start pairing ไม่เป็น business/Chat bearer fallback

ขอบเขตคำว่า JWT ใน AUTH-01 คือ **สิทธิ์งานที่ NestJS System**: Vercel relay ยังต้อง verify Supabase JWT ชั้นนอกเพื่อทราบ cloud Owner และคุม queue ตัว JWT ชั้นนอกไม่ได้อนุญาต business operation; payload ที่ถอดรหัสแล้วต้องมี device session และผ่าน System policy ต่างหาก

สิ่งที่พบก่อน W01 และแก้แล้ว: `LocalSessionGuard` เคย fallback จาก device token ไป verified Supabase JWT พร้อม placeholder device/session identity; local-mode legacy Tasks/Events/Notes/Profile/AI-run routes ยังใช้ `SupabaseAuthGuard`; run grants เดิมไม่ถูกผูกกับ active device session ตลอดอายุ run.

ผลหลัง W01: `LocalSessionGuard` รับเฉพาะ token ที่ `LocalSessionService` ยืนยันเป็น paired device session; Supabase JWT ใช้ได้เฉพาะ `/device-sessions/pairing-code` และ `/device-sessions/pair` สำหรับ owner binding/start pairing; legacy Supabase business/AI-run routes ปิดใน default/local backend; Client local routes บังคับ pairing และหน้า Settings ซ่อน Profile/Reminders/Live2D จน restore session สำเร็จ; SystemPort ตรวจ active run, owner/device/epoch และ session ใน DB พร้อม cancel active runs เมื่อ session ถูก revoke หรือ refresh token ถูก replay. E15 ผ่าน AppModule/isolated SQLite และ fake Auth fixtures; live Owner flow ยังไม่ตรวจรับ.

session mechanics ที่มีจริง: access TTL 15 นาที, refresh TTL 30 วัน, pairing TTL 10 นาที; code one-time; source rate window 15 นาที/10 attempts; code attempts 5; token hashes เก็บใน DB; consumed refresh replay ถูกปฏิเสธและ revoke session

Client native ใช้ OS secure storage; Web device session/device ID อยู่ใน `sessionStorage` ต่อแท็บ ส่วน Web HPKE private key อยู่ใน memory ของ service ไม่ใช่ persistent storage เดียวกัน ต้องทดสอบ refresh/reload/tab loss/key regeneration แยกกัน

### 4.3 Database และ domain semantics

driver จริงคือ `better-sqlite3-multiple-ciphers` ใช้ SQLCipher; schema version 7; `WAL`, `foreign_keys=ON`, `busy_timeout=5000`, `secure_delete=ON`; initialization ทำใน transaction และปฏิเสธ existing unversioned/newer-than-supported DB

ข้อมูลกลุ่มหลัก:

- business: `profiles`, `tasks`, `events`, `notes`, `notes_fts`, `reminders`
- identity: owner binding, pairings/rate limits, device sessions, consumed refresh hashes
- chat: `rev4_conversations`, `rev4_messages`, `rev4_runs`, `rev4_run_events`, `rev4_tool_receipts`
- Memory: items, FTS, model-keyed embeddings, preferences, deletion audit
- files: encrypted BLOB records, uploads/chunks, document chunks/FTS

Tasks มี date-only/instant semantics และ optimistic version/idempotency; Events ใช้ instants/timezone conversion; Notes CRUD/search มีแยกจาก AI tool catalog Repository business เดิมใช้ชื่อ `user_id` ขณะที่ run/Memory ใช้ `owner_id` ทั้งสองต้องมาจาก verified System principal ไม่รับจาก prompt/body เพื่อเลือกเจ้าของ

non-test database ต้องมี key; production ไม่รับ raw key env; key file ใช้ Windows current-user DPAPI; encrypted header/open checks ปฏิเสธ plaintext database ที่จะเปิดเป็น encrypted DB ห้ามเปิดของเดิมแล้วอ้างว่าได้ migration สำเร็จ

### 4.4 Conversation/run/event lifecycle

```mermaid
sequenceDiagram
  participant C as Paired Client
  participant S as NestJS System
  participant DB as SQLCipher
  participant A as Node AI Core
  C->>S: POST conversation/messages + Idempotency-Key
  S->>DB: persist user message / accepted run / input hash
  S-->>C: runId + messageId + state
  S->>A: CoreInput + signed grant
  A-->>S: validated NDJSON CoreEvent
  S->>DB: append ordered events / persist text.final
  C->>S: GET events + Last-Event-ID
  S-->>C: SSE events/status
  C->>S: cancel active run
  S->>DB: terminal cancellation
  S->>A: abort/cancel
```

- input text สูงสุด 8 KiB; Client submission body รับ `text`/optional `enableAudio` ไม่รับ principal/tool result
- idempotency key ผูก owner/conversation/input hash; same key ต่าง payload reject
- DB มี unique active run ต่อ owner/conversation; message unique `(run_id, role)`
- event envelope: `contractVersion`, `runId`, `epoch`, `seq`, `timestamp`, `type`, `data`
- System NDJSON validator ตรวจ schema/run/epoch/sequence/lifecycle/capabilities; persisted journal สูงสุด 2 MiB ต่อ run
- `text.final` ทำให้มี assistant message; `response.completed` เป็น milestone ของคำตอบ; `run.state=completed` เป็น terminal ของ run หลัง optional Memory work
- ไม่สร้าง message จากแต่ละ `text.delta`; event replay ไม่เพิ่ม assistant message ซ้ำ
- SSE มี cursor/reconnect และ recheck session ทุก 5 วินาที; terminal run ไม่รับ late event เพิ่ม
- cancel/mute เป็น client control path ที่แยกจาก LLM planning ไม่ใช้คำใน prompt เพื่อสั่ง cross-run side effect

ยังต้องพิสูจน์ invariant ว่า revoke/cancel หลังออก grant แล้วปิดทุก System operation ตาม policy: `execute-tool` ที่ตรวจพบเน้น signature/lifetime/scope/budget ไม่มี explicit session recheck ใน method นั้น ห้ามถือว่า SSE recheck อย่างเดียวพิสูจน์การ revoke grant ทั้งหมดแล้ว

### 4.5 SystemPort, grants และ execution ledger

R4-IPC v0.2 ใช้ CoreInput/RunGrant/ToolProposal/ToolReceipt/CoreEvent จาก shared Zod และ JSON schema

RunGrant ผูก issuer/audience/version, run/request/owner/device/epoch, exact tools+service Scopes, tool Budget, issued/expires, jti, key Id และ signature อายุสูงสุด 10 นาที; clock skew 30 วินาที; budget/catalog ไม่เกิน 8 ตาม contract

System sign/verify Ed25519 โดย domain **`gf-web-app/rev4/run-grant/ed25519/v2`** และ fixed-position canonical array; keyring overlap รองรับสูงสุด 8public keys Private signing key อยู่ฝั่ง System ไม่ส่งให้ Core/Client

Core ตรวจ schema/identity/scope/temporal fields ของ grant; **cryptographic verification ก่อน execution อยู่ที่ System** ไม่อ้างว่า `validateRunGrant()` ของ Core ตรวจ Ed25519 เอง Internal transport มี bearer token แยกอย่างน้อย 32bytes; transport token ไม่ทดแทน signed per-run capability

ledger keyed โดย `jti` พร้อม per-step request binding/budget/state; exact retries replay receipts; changed grant/proposal reject; async provider steps มี reservation เพื่อไม่ทำ upstream I/O ซ้ำ Receipt ต้องสร้างโดย System; failed HTTP ไม่ถูกแปลงเป็น success receipt

| public tool                    | executor key                  | สถานะ                                             |
| ------------------------------ | ----------------------------- | ------------------------------------------------- |
| `get_today_agenda`             | `agenda.today.read`           | implemented/live synthetic                        |
| `get_today_tasks`              | `tasks.today.read`            | implemented/live synthetic                        |
| `get_today_events`             | `events.today.read`           | implemented/live synthetic                        |
| `get_google_calendar_events`   | `plugin.google-calendar.read` | configured-owner/provider gate; accounts deferred |
| `search_gmail_metadata`        | `plugin.gmail.read`           | accounts deferred                                 |
| `search_google_drive_metadata` | `plugin.google-drive.read`    | accounts deferred                                 |
| `get_moodle_assignments`       | `plugin.moodle.read`          | accounts deferred                                 |

System service capabilities แยก: `memory.search`, `memory.stage`, `memory.auto-store`, `documents.search`, `audio.publish` ต้องอยู่ใน tools และ service Scopes พร้อมกันและผ่าน flags/Owner policy ไม่ใช่ generic business tools ที่ Planner เรียกตามใจ

agenda ใช้ profile timezone; public receipt ไม่มี record IDs; tasks/events สูงสุด 100 ต่อประเภทและบอก truncated; serialization limit 16 KiB ห้ามตอบว่าเป็นรายการครบถ้วนเมื่อ truncated

### 4.6 Manual CRUD เทียบกับ AI writes

manual local UI/API ทำ Tasks/Events/Notes CRUD ได้แล้ว `WriteToolExecutor` มี `tasks.create/update/complete`, `events.create/update`, `notes.create/update` พร้อม aliases, schema/allowed-key checks, create-idempotency/expected-version ตาม operation

`write-confirmation-hash.ts` bind owner/run/tool/exact args/version/expiry ได้และมี tests แต่:

- ไม่มี business write key ใน RunGrant/ToolProposal catalog ปัจจุบัน
- ไม่พบ invocation ของ WriteToolExecutor จาก current Chat SystemPort pipeline
- ยังไม่มี persisted confirmation lifecycle + review/approve UI สำหรับ AI business writes
- confirmation hash ไม่ใช่ approval record และไม่ใช่ write ledger ที่ครบวงจร

จึงยังไม่เปิด “เพิ่มงาน/แก้ปฏิทินผ่าน Chat” และ AI delete ยังอยู่นอกขอบเขต

### 4.7 Relay transport และ cloud boundary

Vercel handlers verify Supabase `/auth/v1/user`, derive Owner ฝั่ง server, validate origin/method/body/TTL/key/envelope แล้วใช้ server-only RPC Worker ใช้ dedicated Auth `app_metadata.ai_relay_worker` และ worker-only RPC claim/renew/complete ไม่รับ user JWT/service role เพื่อ execute business tools

HPKE suite จริง: DHKEM(X25519,HKDF-SHA256) + HKDF-SHA256 + AES-256-GCM, base mode Context ผูก request/owner/direction/expiry/recipient device/key ผ่าน `info`/A A D

implemented relay limits: request TTL 10 นาที; attempts สูงสุด 3; worker claimlease180 วินาที/renew ทุก 40 วินาที; RPC รับ lease30–300 วินาทีและ cap ตาม expiry; successful result TTL 24 ชั่วโมง; terminal rows cleanup หลัง 7 วัน

Client/worker normal JSON body limit 80 KiB; Vercel enqueue body 128 KiB/ciphertext 120 KiB chars; Audio JSON chunk มี response cap 720 KiB และ poll caps แยก ไม่ใช้ binary ทั่วไปหลบขีดจำกัด

**ข้อจำกัดจริง:** worker อ่าน SSE body ให้จบก่อน seal result แล้ว Client รอ job=succeeded จึงสร้าง Response จาก body ทั้งหมด ดังนั้น Core→System/direct loopback streaming มีแล้ว แต่ remote route ยัง buffer ไม่ใช่ token streaming ตลอดทาง ปิด gap ผ่าน bounded event-batch/cursor หรือ transport ที่ออกแบบชัดเจนก่อนอ้าง remote first-token/audio latency

### 4.8 Memory, Files, retention และ recovery

Memory แยกจาก chat history และ System เป็นผู้ถือ policy/store Global feature availability และ Owner search/capture เป็นคนละชั้น Preferences ของ Owner มี default false เมื่อยังไม่มี row; รอบตรวจนี้ไม่ได้อ่านค่าจริงของ Owner

Implementation มี active/pending/superseded states, source conversation/message/run binding, structured/FTS lookup และ model-keyed vectors, Owner/time filtering, STORE/UPDATE/IGNORE, history supersession และ source deletion

Retention ที่ source ใช้จริง:

- conversations เก็บจน Owner ลบ
- terminal run events/tool receipts เก็บ 30 วัน; active runsไม่ถูก purge แบบเดียวกัน
- preferences เก็บจน Owner ลบ
- project facts เก็บ 180 วันแล้ว purge
- automatic profile facts ยังไม่เปิด
- RetentionService รันเมื่อ boot และทุก 24 ชั่วโมง; expired upload cleanup ทุก 5 นาที

secure_delete ไม่พิสูจน์ว่าไม่มีข้อมูลเดิมใน WAL หรือ backups จึงต้องตรวจ deletion/restore replay แยก

| File/document limit ที่ implement | ค่า                                    |
| --------------------------------- | -------------------------------------- |
| File bytes                        | 4 MiB ต่อไฟล์                          |
| Owner quota                       | 100 files / 128 MiB                    |
| Upload chunks                     | 32 KiB                                 |
| Active uploads                    | 5 ต่อ Owner                            |
| Upload TTL                        | 30 นาที                                |
| Extracted text                    | สูงสุด 250,000 characters ต่อ document |
| Document chunks                   | 1,200 characters / overlap 120         |
| Indexed Owner quota               | 20,000 chunks / 10 million characters  |
| Document search                   | สูงสุด 5 excerpts                      |

Files เก็บเป็น SQLCipher BLOBs พร้อม generated ID และ sanitized basename Upload ตรวจ hashes และ identical retries Index รองรับ UTF-8 text extensions .txt/.md/.markdown/.csv/.json/.log และ PDF ผ่าน pdftotext ไม่มี OCR, malware scanner หรือ document vector index

Remote upload มี source/testsแล้ว ส่วน remote binary downloadถูกปิดใน Client relay mode Local downloadต้องผ่าน Owner/device/session policy

Recovery ปัจจุบันใช้ encrypted SQLCipher snapshot และ current-user DPAPI wrapper Restore ไป pathใหม่และไม่ overwriteฐานข้อมูลเดิม มี integrity/FK checks, restricted ACL และ scheduled backups Latest R2 ทำ Owner profile-only merge และ schema v7 restore rehearsal แล้ว แต่ยังไม่ผ่าน independent key custody, non-empty business reconciliation, production rollback/deletion replay และ R2 acceptance การกู้คืนที่ยังพึ่ง Windows account เดิมไม่ใช่ independent disaster recovery

### 4.9 Reminders, providers และ operations

Reminders มี create/listDue/markFired/cancel, foreground banner และ Capacitor Local Notifications scheduling ความสามารถนี้ไม่ใช่ AI create_reminder tool และไม่พิสูจน์ว่า notificationถึงอุปกรณ์จริงหลัง reboot

Provider registry มี Google Calendar read-only, Gmail read-only metadata, Drive metadata และ Moodle assignments ต้องมี flags, configured Owner, credentials และ explicit matching read request Core ถือ provider textเป็น untrusted data; async ledgerคุม retry บัญชีจริงยัง DEFERRED และการอ่านแผนนี้ไม่สั่งเชื่อม OAuth หรือเปลี่ยนบัญชี

Supervisor จัดการ API/Gateway และ optional TTS/F5 บน loopback พร้อม lifecycle/restart/health/resource checks Diagnostics รายงาน metadataเท่านั้น Readinessตรวจ DB แต่ไม่พิสูจน์ model responseหรือ Owner workflow จึงต้องแยก System readinessออกจาก AI/TTS degraded state

## 5. AI Core โดยละเอียด

Production Gateway factory สร้าง LiveModelProvider และ HttpSystemPort ให้ CoreRunner ส่วน FakeModelProvider/FakeSystemPort ใช้ได้ใน isolated fixtures และ dependency injection เท่านั้น การพบ fake defaults ใน constructor ของ CoreRunner ไม่ใช่หลักฐานว่า production route ใช้ fake model ต้องตรวจ factory และ runtime profile ประกอบตาม E04–E07

### 5.1 Active runtime/profile ที่ตรวจสดเวลา 12:05 ICT

| บทบาท                                 | model/profile                          | runtime observation                                 |
| ------------------------------------- | -------------------------------------- | --------------------------------------------------- |
| Persona                               | `scb10x/llama3.1-typhoon2-8b-instruct` | Gateway config มี; production qualification ยังเปิด |
| small Router                          | `qwen3:1.7b`                           | context 2048; classify เท่านั้น                     |
| FastPlanner/Memory project extraction | `qwen3.5:4b`                           | standard 8192 / extraction 4096                     |
| DeepPlanner                           | `qwen3.5:9b`                           | standard 8192; bounded next-step planning           |
| embedding                             | `embeddinggemma:latest`                | active 512D profile; M01 measured-not-accepted      |
| Ollama                                | `0.40.1`, loopback 11434               | connected; loaded models 0 ตอนตรวจ                  |
| concurrency                           | max concurrent 1                       | active inferences 0 ตอนตรวจ                         |
| Audio                                 | disabled                               | Gateway health audio_enabled=false                  |

Pinned embedding digest ที่ตรวจ: `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`

Active profile key: `embeddinggemma:latest@82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e/eg-ollama-rqd-v2-d512`

Schema ยังรับ legacy 768D แต่ต้องใช้ exact model-key/dimension ที่ตรงกัน ไม่ mix vectors หรือประกาศว่าเป็น planned alternate weights ไม่เปลี่ยน tag/digest/profile/threshold/context เพื่อให้ test ดูผ่านโดยไม่ requalify

### 5.2 วงจรจริงของ CoreRunner

```mermaid
flowchart TB
  I["System-authored CoreInput + RunGrant"] --> N["InputNormalizer + validation"]
  N --> R["Rules-first Router + Qwen3 small classifier"]
  R -->|"CHAT"| C["Affect + ContextComposer"]
  R -->|"TOOL"| F["Deterministic path / FastPlanner"]
  R -->|"COMPLEX_TOOL"| D["DeepPlanner: one next proposal"]
  F --> P["ToolProposal"]
  D --> P
  P --> S["System executor: verify + budget + ledger"]
  S --> RC["System ToolReceipt"]
  RC -->|"conditional replan"| D
  RC --> C
  M["Signed optional Memory/document retrieval"] --> C
  C --> T["Deterministic receipt reply / Persona stream"]
  T --> E["text.delta + behavior.intent<br/>text.final + response.completed"]
  E --> MM["Optional source-bound Memory policy<br/>stage or auto STORE/UPDATE/IGNORE"]
  MM --> DONE["run.state completed"]
  E -.-> A["optional sentence TTS + audio.chunk"]
```

### 5.3 Input, intent และ affect

Normalizer ตรวจ contract, IDs, timezone, history และ input ก่อน normalize ข้อความ System run service รับ text เท่านั้น; voice input และ audioObjectId ถูกปฏิเสธใน scope ปัจจุบัน

Router ใช้กฎ safety และกรณีที่มั่นใจก่อนเรียก small LLM ตัว classifier เห็นข้อความแบบ untrusted และคืน intent JSON เท่านั้น ไม่มี tool definitions หรือ execution authority หาก classifier ไม่พร้อมหรือคืนค่าผิดรูปแบบ จะกลับไปใช้ rules โดยไม่โหลด embedding model มาแทน

Conversation/emotional, cross-owner, writes, reminders, dates และ integrations ที่ไม่อยู่ใน scope มี guards ก่อน planning Capability overview ตอบจาก signed catalog; document query ที่มี scope จะเข้า retrieval branch โดยเฉพาะ AffectDetector เป็นเพียง tone hint ไม่เพิ่มสิทธิ์ และไม่เป็นหลักฐานว่า Owner รู้สึกหรือเกิดเหตุการณ์ใดที่ไม่ได้พูด

### 5.4 Planning, execution และ receipt-conditioned replanning

Fast Planner เสนอ typed ToolProposal ได้เฉพาะ tools ที่ System ให้ บาง agenda requests ใช้ deterministic path DeepPlanner มีหน้าที่วางแผนและ validate arguments ผ่าน Ajv; ไม่เปิด DB หรือ execute System operation เอง

CoreRunner ขอไม่เกินหนึ่ง next proposal ต่อ replan ส่ง proposal ไป System แล้วตรวจ receipt identity/status ใช้ successful receipt เท่านั้นตัดสิน step ถัดไป ไม่เรียก executor+arguments pair ที่ทำเสร็จแล้วซ้ำ และ reserve budget สำหรับ optional Memory/document operations เมื่อ budget หมดต้องหยุด

กรณี conditional task→event จะอ่าน Events ต่อเมื่อ successful Task receipt ตรงเงื่อนไขจริง No-match หรือข้อความแทรกคำสั่งใน Task title ต้องไม่ทำให้เรียกขั้นต่อไป หลักฐาน E05 ตรวจกรณีนี้ด้วยโมเดลจริงบนข้อมูลจำลอง; ยังไม่ใช่ generic agent loop ที่ทำธุรกิจได้ไม่จำกัด

### 5.5 Memory retrieval และ extraction

Core สร้าง query embedding ด้วย query-purpose profile แล้วส่ง vector/model key ผ่าน SystemPort System ทำ bounded exact cosine scan ใน SQLCipher โดยจำกัด Memory 5,000 items ต่อ Owner Core ตรวจ active state, Owner, validity time และ embedding profile อีกชั้น แล้วเลือก top-K ที่ Gateway ตั้งไว้ 5 ค่า Similarity เป็นความเกี่ยวข้องของข้อความ ไม่ใช่ความมั่นใจว่าข้อเท็จจริงถูกต้อง

Manual request “จำว่า...” สร้าง pending candidate/embedding หลัง response.completed ผ่าน signed memory.stage ก่อน Owner approve จะยังค้น candidate นั้นไม่ได้ Automatic capture ต้องผ่าน global flag, per-owner opt-in และ signed memory.auto-store

Automatic candidate มาจาก preference ที่ตรวจด้วยกฎ หรือ project fact ที่ผู้ใช้ระบุชัดว่าเป็นของตน สูงสุดหนึ่ง candidate ต่อ run ต้องใช้ exact contiguous user quote ไม่เกิน 200 characters; assistant text ไม่เป็น evidence Sensitive/profile facts, third-party statements และ temporary mood ถูกกัน System ตรวจ source conversation/message/run และเป็นผู้ตัดสิน STORE/UPDATE/IGNORE

การ stage/store เป็น best-effort หลังคำตอบ complete การล้มเหลวของ Memory ไม่ย้อนเปลี่ยนคำตอบนั้น ต้องมี observability ที่ไม่เก็บเนื้อหา และไม่อ้างว่าจำสำเร็จเมื่อไม่มี System result รองรับ

### 5.6 Documents, context และ persona

DocumentRetriever เรียก System documents.search เมื่อ scope และ query ตรง จำกัด query 512 characters และผลไม่เกิน 5 excerpts ตรวจ file/chunk/content shape ไม่อ่าน arbitrary filesystem path และไม่ให้โมเดลเลือกเปิดไฟล์เอง

ContextComposer ใช้ default budget 7168 และ history ไม่เกิน 20 messages ตัด history เก่าก่อน ตามด้วย Memory/documents ท้ายรายการ และเพิ่ม coverage notice หาก essential context ยังเกิน budget จะ fail ด้วย CONTEXT_LIMIT โดยไม่ตัด policy เงียบ ๆ Default counter เป็น UTF-8 byte proxy พร้อม framing เมื่อไม่ได้ inject tokenizer; จึงไม่ใช่ model token count ที่วัดจริง

Persona ตอบแบบ plain-text stream กรอง think blocks และไม่ใช้ planning JSON เป็นคำตอบ Branches ที่รองรับ structured-read reply/capability overview สร้างคำตอบ deterministic จาก successful receipts และ signed catalog คำถามทั่วไปหรือเอกสารยังใช้ generation และต้องตรวจ Thai quality/grounding จริง

Task titles, provider text, Memory, documents และ history เป็น untrusted data ทั้งหมด ไม่เปลี่ยน policy หรือสิทธิ์ Citation ต้องมาจาก filename/chunk ที่ System ส่งจริง และห้ามอ้างว่าค้นครบทุกไฟล์เมื่อ retrieval ถูกจำกัด

### 5.7 Behavior และ Live2D

Pure TypeScript package behavior-planner มี state/emotion blending, gesture, variation และ profile/policy ไม่มี SDK, network หรือ model dependency Core BehaviorAdapter แปลง semantic input เป็น logical behavior.intent พร้อม utterance/chunk correlation

Client CharacterController คุม SDK/model, emotion/motion, fallback และ resource cleanup Model Sparks มี 9 motion groups/12 expressionsตาม asset evidence Normal Chat เพิ่งเพิ่ม opt-in stage ซึ่ง hidden by default โหลดเมื่อผู้ใช้เปิด และ unload เมื่อซ่อน/ออกจากหน้า/destroy

Speaking ต้อง sync กับ AudioQueue ที่กำลังเล่นจริง LipSync ใช้ audio amplitude/RMS ส่ง mouthOpen ไม่ใช้ text.delta หรือ emotion แทนเสียง การผ่าน G05/G06 ใน debug route เดิมไม่พิสูจน์ authenticated Chat stage ใหม่หรือ streamed audio mouth sync บนอุปกรณ์

### 5.8 Audio และ TTS output

Source มี Audio output สองวงจร: optional Core sentence TTS→System publish→audio.chunk และ System audio/synthesize สำหรับ completed assistant message Client ตรวจ WAV/metadata/hash/correlation และประกอบ bounded JSON relay chunks ก่อนเล่น AudioQueue Stop/mute/cancel ต้องล้าง queue และหยุด mouth movement; late chunks จาก run/epoch เก่าต้องถูกทิ้ง

Core สังเคราะห์เสียงตามลำดับประโยคและจำกัดไม่เกิน 20 sentence chunksในวงจรนี้ Audio publication มี correlation/run/session checks ของตัวเอง ไม่ใช่ generic Planner ToolProposal และห้ามเหมารวมว่าใช้ budget/receipt lifecycle แบบเดียวกับทุก Memory service operation

F5-TTS-THAI ใช้ authenticated loopback warm service; engine ไม่พร้อมต้องแสดง degraded/error โดยไม่แทนคำพูดด้วย test tone Vachana เป็น placeholder ที่ disabled Cold-load guard ใช้ RAM free 5 GiB/VRAM free 8 GiB; resident synthesis ใช้ 3 GiB/2 GiB ตาม source

BUG-AUDIO-01: Gateway app.mjs เรียก new LiveSpeechProvider แต่ไม่มี import ทำให้ Audio-on factory ล้มด้วย ReferenceError ก่อน network call Class implementation มีแล้วแต่ wiring ขาด ส่วน MEMORY_EMBEDDING_DIMENSIONS เป็น fallback symbol ที่ไม่ได้ declareในไฟล์เดียวกัน ต้องแก้หรือ validate invalid configให้ชัด Audio-off route ปัจจุบันไม่ triggerข้อแรก

**STT-01 — USER-EXCLUDED:** ผู้ใช้ตัด STT ออกจากงานเมื่อ 13 ตุลาคม 2026 จึงใช้ข้อความเป็น Chat input และไม่มีงาน Client microphone→STT→run, Whisper setup, STT dataset tests หรือ STT acceptance ที่ต้องทำก่อนจบ W00–W10/G12 ส่วน TTS output, playback, stop/mute/cancel และ Live2D lip-sync ยังคงเป็นงาน W08 ตามเดิม

ข้อเท็จจริงจาก source: STT Studio/Whisper/cache/dataset tooling เดิมยังอยู่ใน Python service แต่ไม่ได้เชื่อม Chat และ run service ปฏิเสธ voice input/audioObjectId การตัด scope ในแผนนี้ไม่ได้ลบหรือแก้ source เหล่านั้น จะเพิ่ม STT กลับได้เมื่อมีคำสั่งใหม่จากผู้ใช้และอัปเดต scope ในไฟล์นี้

### 5.9 Resource guards และ error contract

| Operation                                  | RAM free minimum | VRAM free minimum |
| ------------------------------------------ | ---------------: | ----------------: |
| โหลดโมเดลใหม่สำหรับ standard roles         |            8 GiB |         4,096 MiB |
| โหลด DeepPlanner ใหม่ / full P08 preflight |           10 GiB |         4,096 MiB |
| inference ของโมเดลที่ resident แล้ว        |          3.5 GiB |         2,048 MiB |
| F5 cold load                               |            5 GiB |             8 GiB |
| F5 resident synthesis                      |            3 GiB |             2 GiB |

RuntimeResourceGuard serialize model calls และตรวจ Ollama ps/host/GPU ก่อน operation GPU placement automatic เป็น default; num_gpu=0 ใช้เฉพาะ intentional CPU-only mode ไม่ใช้ผล CPU พิสูจน์ GPU และไม่ลด guards เพื่อให้ benchmark ผ่าน

Shared error codes: UNAUTHORIZED, DEVICE_REVOKED, RUN_EXPIRED, RUN_CANCELLED, RUN_INTERRUPTED, CONTRACT_MISMATCH, TOOL_NOT_ALLOWED, INVALID_ARGUMENTS, VERSION_CONFLICT, CONFIRMATION_REQUIRED, MODEL_UNAVAILABLE, CONTEXT_LIMIT, AUDIO_UNAVAILABLE, MEMORY_UNAVAILABLE, DOCUMENTS_UNAVAILABLE, CONNECTOR_UNAVAILABLE, CONNECTOR_FAILED และ TOOL_BUDGET_EXCEEDED

MODEL_UNAVAILABLE ไม่ได้พิสูจน์ว่าเป็น OOM ต้องตรวจ stage, runtime และ resource cause แยกกัน

## 6. Evidence ledger ที่ใช้เป็นฐาน

| ID  | สิ่งที่ตรวจได้                                                                                                                                                                                                                                  | ขอบเขตและข้อจำกัด                                                                                                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| E01 | [CI log](D:/GF_web_APP/.cache/repo-audit-20261013/ci.log), จบ 11:48 ICT:422pass/0fail + format/lint/types/Client-API build/health-readySQLite                                                                                                   | synthetic checks ตามรายการใน rootscripts; ไม่ใช่ model/physical/release acceptance                                                                                                                                                                 |
| E02 | [ExtraGateway-worker log](D:/GF_web_APP/.cache/repo-audit-20261013/gateway-worker-extra.log):14/14; [safeTTSlog](D:/GF_web_APP/.cache/repo-audit-20261013/tts.log):41/41                                                                        | mocks/synthetic; STT Owner-datasettests ไม่รัน                                                                                                                                                                                                     |
| E03 | public Production config GET สด 12:05 ICT:local backend,relay/Memory/files/RAG=true,Audio/signup=false,HTTP 200                                                                                                                                 | UI availability ไม่ใช่ Ownerconsent หรือ feature acceptance                                                                                                                                                                                        |
| E04 | local host API health/ready200; DBprobeok; Gateway connected/idle; Ollama models 0 เวลา 12:05                                                                                                                                                   | liveness/config เท่านั้น ไม่ใช่ fresh inference/Owner data health                                                                                                                                                                                  |
| E05 | [P08 live JSON](D:/GF_web_APP/docs/evidence/P08/ai-core-live-memory-route-20261013T043503791Z.json):PASS,8192ctx; System HTTP+real models+synthetic SQLite; 10 no-toolfixtures; conditional read/replan; Memory STORE/search/injection branches | 92resource samples,max loaded 1,min free RAM 6.09GiB/VRAM 6,899MiB; sampled ไม่ใช่ instantaneous peak; ไม่ accept G08/D05/Owner production                                                                                                         |
| E06 | [Composite Gateway JSON](D:/GF_web_APP/docs/evidence/D05/gateway-qualification-20261013T113651951.json):status passed,4 scenarios,issues=[]; [wrapper](D:/GF_web_APP/docs/evidence/D05/d05-isolated-run-20261013T113537739.json)                | bounded synthetic qualification; latest run ไม่รัน standalone9B matrix; ไม่เลือก production model                                                                                                                                                  |
| E07 | [Hybrid Router JSON](D:/GF_web_APP/docs/evidence/D05/hybrid-intent-qualification-20261013T043719619Z.json):80/80,smoke 20/holdout 60; System smoke passed                                                                                       | small Router→FastPlanner→FakeSystemPort ของ suite นี้ต้องแยกจาก E05 real System route                                                                                                                                                              |
| E08 | [M01 JSON](D:/GF_web_APP/docs/evidence/R2/memory-m01-active-512d-th035-20261013T061350+0700.json):21synthetic fixtures,Recall@5=19/19,top 1_accuracy1.0,empty negative 4/4,ownerleak/stale/wrongqueries0,status measured-not-accepted           | 512D threshold 0.35; artifact expected_model_digest=null; exact observed digest ต้อง validate แยก; llm_injection_behavior_tested=false ใน evaluation นี้; E05 มี กรณี injection ที่ทดสอบด้วยโมเดลจริงเฉพาะจุด แต่ไม่แทน M01 quality review ทั้งหมด |
| E09 | [Physical read/offline-emulationJSON](D:/GF_web_APP/docs/evidence/REV4/system/android-mobile-local-read-offline-recovery-20261013T0034-ict.json)                                                                                                | existing paired debug phone/read-onlyroute; ไม่ fresh login/signed release/real network switch/fulloffline; ในรอบสร้างแผนนี้ A DB เห็นเฉพาะ emulator                                                                                               |
| E10 | [Profile merge JSON](D:/GF_web_APP/docs/evidence/R2/owner-profile-merge-20261012T1836-ict.json), [v7 restore rehearsal JSON](D:/GF_web_APP/docs/evidence/R2/r2-profile-merge-restore-rehearsal-20261012T1850-ict.json)                          | Owner profile 1,Tasks/Events/Notes0 ใน source ที่ merge; DPAPI account เดิม; ไม่ independent recovery/nonempty cutover                                                                                                                             |
| E11 | current APK files ตรวจ existence:debug 17,038,304bytes เวลา 06:42; unsigned release 15,821,773bytes เวลา 02:10; optional release signing code exists                                                                                            | ไม่ตรวจ signer ใหม่/ไม่ install/ไม่ Owner login ในรอบนี้; เก่ากว่า Chat stage change 11:19                                                                                                                                                         |
| E12 | [Chat Live2D JSON](D:/GF_web_APP/docs/evidence/REV4/system/system-chat-live2d-integration-20261013T1120-ict.json) +current Client source                                                                                                        | source/build/fixture coverage; actual authenticated Chat visual/streamedlip-sync ยังไม่มี                                                                                                                                                          |
| E13 | Audio-on factory regression ที่พบก่อนแก้: `LiveSpeechProvider is not defined`; แก้ import/wiring ใน W00 source snapshot และตรวจซ้ำด้วย factory fixtures + clean CI (E14)                                                                      | reproduction ใช้ synthetic token/no TTS model; ไม่ได้ listen บริการหรือเปลี่ยน Audio flag                                                                                                                                                          |
| E14 | [W00 source manifest](D:/GF_web_APP/docs/evidence/W00/w00-source-manifest-20261013.json) (`schemaVersion: 2`): curated source snapshot `499016a` (329 staged paths) + portable format fix `f802ea5` (snapshot tree รวม 834 tracked paths); clean detached checkout `npm ci` + `npm run ci` ผ่าน; Gateway 123/123, worker 16/16; บันทึก `configHashes` (31 ไฟล์) และ `buildHashes` (directory manifests + key artifacts, [sidecar 385 รายการ](D:/GF_web_APP/.cache/repo-audit-20261013/w00-clone-build-config-hashes.sha256)) ผูกกับ snapshot `f802ea5` | แยกสิ่งที่ไม่ได้เพิ่มใน commit W00 ออกจากสิ่งที่ไม่มีใน snapshot (snapshot `f802ea5` ยังมีไฟล์จากประวัติเดิม `1cce67b` ได้แก่ `infra/tts-service/*` 96 paths รวม `.pyc` 24 ไฟล์และไฟล์เสียง `.wav` 35 + `.m4a` 3 = 38 ไฟล์ และ `docs/evidence/*` เดิม 99 paths; ส่วน runtime `.env`/credentials, `dist`/`node_modules`/`.cache`, `.apk`/`.pdf`/`.db` ไม่มีใน snapshot tree); CI รวม 440 passed, 0 failed, 2 skipped; build มี Live2D SDK fallback; ไม่มี Android/physical/live-model/Owner acceptance |
| E15 | [W01 auth manifest](D:/GF_web_APP/docs/evidence/W01/w01-auth-policy-20261013.json), [full CI log](D:/GF_web_APP/.cache/repo-audit-20261013/w01-full-ci.log): 306 root + 123 Gateway + 16 worker tests ผ่าน; production Client/API builds, typecheck และ health smoke ผ่าน | actual Nest AppModule/isolated SQLite/real LocalSessionService with fake Supabase Auth และ fake Gateway; ไม่มีบัญชี Owner จริงหรือ physical device flow; live Owner acceptance ยังคงเปิด |
| E17 | [W03 C0 candidate manifest](D:/GF_web_APP/docs/evidence/W03/w03-c0-candidate-20261013.json): text-only contract + `RUN_INTERRUPTED`; Owner froze C0; targeted C0 42/42; full CI root 314/314 + Gateway 127/127 + worker 16/16, รวม 457/457 | CurrentUser DPAPI sign/verify + temp rotation/revoke passed; valid/missing-store production child fixtures passed; live supervisor restarted API/Gateway on the current build and the API loaded the real D: key store before bind. See production cutover evidence; no Owner/device, independent restore, audio or release acceptance is claimed |

ก่อน W00 source อยู่ใน working tree ที่มี 185 modified และ 851 untracked paths ตาม snapshot เดิม; curated commit `499016ad6fc08dd819b0e938b3bcf0002ed0d0e4` เลือก stage เฉพาะ 329 explicit source/config/test paths โดยไม่ได้เพิ่ม working-tree changes/untracked ของ `infra/tts-service` หรือ `docs/evidence` เข้าใน commit W00 (ทั้งนี้ git tree ของ snapshot `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9` รวม 834 tracked paths ยังคงมีไฟล์ที่ tracked จากประวัติเดิม `1cce67b` ได้แก่ `infra/tts-service/*` 96 paths ซึ่งรวม `.pyc` 24 ไฟล์และไฟล์เสียง `.wav` 35 + `.m4a` 3 = 38 ไฟล์ และ `docs/evidence/*` เดิม 99 paths โดยไม่ได้ลบออก ส่วน runtime `.env`/credentials, generated `dist`/`node_modules`/`.cache`, `.apk`, `.pdf`, `.db`/`.sqlite` และ untracked evidence ใหม่ไม่มีอยู่ใน snapshot tree) การสร้าง detached clean checkout จาก source commit บวก portability fix `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9` แล้ว `npm ci` และ `npm run ci` ผ่านพร้อมบันทึก build/config hashes ตาม E14

### 6.1 SHA-256 ของหลักฐานที่ตรวจตรง sidecar แล้ว

| หลักฐาน                   | SHA-256                                                            |
| ------------------------- | ------------------------------------------------------------------ |
| E01 CI log (คำนวณตรงไฟล์) | `f1a95c81ea802ab83964b0471368072c28da0cd0eafb43e3d5807b69c9602bd0` |
| E05 P08                   | `b0d2c6a5a1284ff10fecd860a4c623930a281821596ef8f6e4db53de1cb1b518` |
| E06wrapper                | `11f2d73cae9a26cdec7fca93e8369fcb92d03c536bc0ef668c6679a1fb07574f` |
| E06 Gateway               | `1de97d61f661c0bed506d8c83a3e273361fdaf2b2c5e1d901b8d3dced5bf43b8` |
| E07 Router                | `ad3ed18dcc767d0a99b27902ba2f190676d28f917a222273e8082bd847b3468b` |
| E08 M01                   | `911bc0c5d4bad9c09ac583b537e178ba3ed9266a593ed24cdec00a8dba15eb30` |
| E14 clean CI log           | `288cb8c19b63c3ead69874f6e206c4412ea27273f646dc5914c9508485bc80ae` |
| E14 npm ci log             | `c982bdd084661879b2440bf60e42ff54d68f03647a5b678272601978c2881021` |
| E14 build/config sidecar   | `a986f10795acefe39b3eee0ff1de01fd47ffd8cddfde8b480c94bc67d47ab065` |
| E14 source manifest        | `b3db7476e76f1172d92e588b7bbc13f915516055b92fbb83079108e90d3c8b72` |
| E15 W01 full CI log         | `419d122fa85d5b5041e4558074ee16543a4e696cd6fc8dea5f809c463a0af66f` |
| E15 W01 manifest            | `bb1401bf946d49254322ee6b9d9982d22d88d44ec5515f89f7b102b321c46a69` |
| E17 W03 manifest             | `b1ee55853485456a9677bd619162be6835b00bc23818b87a782b3fd42ce60194` |
| E17 W03 targeted C0 log      | `8151c92a1a6597b06685cbf170320384f4efa56a4d571853ccfed827e0877548` |
| E17 W03 full CI log          | `e47c594d1c5592dad85c2930f8031472d22ccaa6d9dfcaf7b1f9a82d2a0cc02b` |
| E17 R4-IPC v0.2 schema        | `bbb6ee2e7f4f10daabe2f8853d7d061742a3a89fd5b5d91d28be47b168708571` |

Hash match พิสูจน์ file consistency ไม่พิสูจน์ว่าทดสอบออกแบบครบหรือได้ rerun แล้ว; E15 บันทึก full CI ที่ rerun หลัง W01 source changes แต่ไม่ได้ rerun live-model benchmarks หรือ real Owner/device acceptance.

## 7. Gate verdict ปัจจุบัน

| Gate        | Verdict ที่ใช้ต่อ                                 | เหตุผล                                                                                                 |
| ----------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| W00         | CLOSED                                            | curated 329-path W00 commit (`499016a` + `f802ea5`, snapshot tree 834 tracked paths); clean `npm ci` + full safe CI passed และบันทึก build/config hashes ที่ผูกกับ `f802ea5` ครบตาม Exit (E14) |
| W01         | CLOSED FOR IMPLEMENTATION / OWNER ACCEPTANCE OPEN | local paired-only System policy and fake-Auth/isolated-DB CI passed (E15); real Owner/device flow open |
| G00–G06/GBP | historical closed ตาม scope ของแต่ละ phase        | ไม่ย้อนใช้ ข้อความ G05 BLOCKED เก่า; ไม่ขยาย pass ไป Chat-audio ใหม่                                   |
| G07         | passed เฉพาะ old hosted synthetic tool-free queue | ไม่ใช่ Rev4relay/G08/AI tools acceptance                                                               |
| P08         | IN PROGRESS                                       | implementation ได้รับ release แล้ว; local/live-synthetic route มีจริง                                  |
| C0          | NOT ACCEPTED                                      | v0.2freeze/key/session/revoke/limit/integrated acceptance ยังเปิด                                      |
| G08         | NOT PASSED                                        | Owner remote chat/pairing/recovery/model/full acceptance ยังไม่ครบ                                     |
| G09A        | NOT ACCEPTED เป็น final gate                      | signed today-read มี live-synthetic แต่ finalfault/Owner acceptance ยังเปิด                            |
| G09B        | IMPLEMENTATION-GAP / NOT PASSED                   | executor primitives ไม่ใช่ Chat write-confirmation E2E                                                 |
| G10A        | NOT PASSED                                        | run SSE ไม่พิสูจน์ business-write UI real time/dedupe/fallback                                         |
| G10B        | NOT PASSED                                        | reminder scheduling tests ไม่พิสูจน์ physical delivery/background                                      |
| G11         | NOT PASSED เป็น final gate                        | manysecurity/resilience tests มีแล้ว; full system/production fault acceptance ยังเปิด                  |
| G12         | NOT PASSED                                        | build/deploy/debugAPK ไม่เท่ากับ signed release/offline/recovery/license acceptance                    |
| D05         | IN QUALIFICATION; ไม่เลือก production model       | E05–E07 เป็น qualification จำลองที่ใช้ models จริง                                                     |
| M01/D19     | MEASURED / ACCEPTANCE-OPEN                        | active profile มี metrics แต่ Owner privacy/semantics/recovery ยังไม่ accept                           |
| R2          | PARTIAL / NOT PASSED                              | profile-only merge และ same-account restore มี; independent recovery/nonempty reconciliation ยังไม่ครบ |
| AUTH-01     | IMPLEMENTED / TESTED-FIXTURE / OWNER-ACCEPTANCE-OPEN | paired-only local System policy และ post-revoke grant checks ผ่าน E15; real Owner/device flow ยังเปิด |

## 8. แผนดำเนินงานจากฐานที่มีแล้ว

ใช้ W00–W10 ด้านล่างเป็นลำดับงานล่าสุดแทนข้อความ phase passed/hold จากเอกสารเก่า ทุกงานมี owner,entry,actions,exit และ evidence ห้ามเริ่มใหม่ทั้ง repo หรือ rewrite component ที่พิสูจน์แล้วโดยไม่มีเหตุผลจาก issue

```mermaid
flowchart TB
  W0["W00: reproducible snapshot / CI scope"] --> W1["W01: paired-only System policy"]
  W0 --> W2["W02: Audio factory wiring"]
  W1 --> W3["W03: C0 contract/lifecycle freeze"]
  W3 --> W4["W04: independent recovery / R2"]
  W3 --> W5["W05: remote events / Owner flow"]
  W4 --> W6["W06: D05/M01 Owner qualification"]
  W5 --> W6
  W6 --> W7["W07: AI writes + confirmation + business refresh"]
  W2 --> W8["W08: real Audio/Live2D/PWA/Android acceptance"]
  W3 --> W8
  W4 --> W8
  W7 --> W9["W09: deferred provider accounts / reminders"]
  W8 --> W10["W10: resilience / signed release / final acceptance"]
  W9 --> W10
```

ลูกศรคือ dependency สำหรับการปิดงาน ไม่ใช่คำสั่งให้ spawn agents หรือทำ hosted/Owner operations ทันที งาน local ที่ไม่พึ่ง decision/resource/Owner access ทำได้เมื่อได้รับมอบหมาย โดยไม่แอบ accept gate อื่น

### Progress ledger — implementation run เริ่ม 13 ตุลาคม 2026

| Work package | สถานะ | หลักฐาน/งานค้าง |
| --- | --- | --- |
| W00 | CLOSED | Source snapshot `499016a` + line-ending portable CI fix `f802ea5`; clean detached checkout `npm ci`/`npm run ci` ผ่าน; บันทึก `ci.sha256` 64 ตัวอักษรตรงไฟล์, `configHashes`/`buildHashes` ผูกกับ `f802ea5`, และแยก `excludedCategories` ครบตาม Exit (E14) |
| W01 | CLOSED (implementation + fixture exit); OWNER-ACCEPTANCE-OPEN | `50668a1`; E15: paired-only guards, local Settings gating, refresh/revoke/cancel behavior; fake Supabase Auth/isolated DB; fresh real Owner/device flow ยังต้องตรวจแยก |
| W02 | CLOSED (implementation + fixture exit); PHYSICAL-PLAYBACK-OPEN | `3d17afd`; E16: direct Memory profile validation, Audio factory matrix, TTS unavailable/cancel/late-chunk fixtures; full CI ผ่าน |
| W03 | CLOSED (C0 frozen; implementation and supervised startup cutover evidence complete) | Commits `1ebe37d` + `bc67843` + `7c868f2` + `19fa622` + `1be7312`; E17: Zod/JSON/Gateway/System/Client agree on text-only profile; startup recovery never replays providers; CurrentUser DPAPI, 10m30s overlap and immediate revocation approved; valid-key and missing-key production startup fixtures; targeted 42/42, full CI 457/457; Owner froze scope and the supervised API/Gateway were restarted on the current build, API readiness passed using the real D: store. W04–W10 remain queued for their own dependency and Owner gates |
| W04–W10 | QUEUED | ทำตาม dependency diagram และ Entry/Exit/Evidence ของแต่ละ work package; ห้ามสรุปจาก W00–W03 candidate CI แทน integration/Owner/device/recovery gates |

### W00 — ทำ source snapshot และชุดตรวจให้ทำซ้ำได้

**Owner:** ผู้ดูแล System; ผู้ดูแล Core ตรวจ coverage ของ infra ร่วมกัน

**Entry:** ตรวจ working tree, source และ config ปัจจุบันก่อนจัดชุดไฟล์ ไม่ stage งานที่ไม่เกี่ยวข้อง

**Actions:** แยก source, evidence, generated outputs และ secrets; บันทึกว่า commit/build/config/deployment/APK ใดเป็นชุดเดียวกัน เพิ่ม lint/format และ safe unit suites สำหรับ Gateway/worker ใน CI แยก live model, TTS และ physical tests ออกจาก ordinary CI และรักษาเวอร์ชันที่ล็อกไว้

**Exit:** ได้ source snapshot ที่ clone แล้ว build/test ได้ ชุดตรวจครอบคลุม runtime factories และ Audio on/off รวมถึง config ที่ไม่ถูกต้อง Test ต้องจับ missing import ใน Audio branch ได้ และบันทึก build/config hashes

**ผลปิด W00 — CLOSED (13 ตุลาคม 2026):** commit `499016ad6fc08dd819b0e938b3bcf0002ed0d0e4` เลือก stage source/config/tests 329 paths จาก working tree โดยไม่ได้เพิ่ม working-tree modifications/untracked ของ `infra/tts-service/*` หรือ `docs/evidence/*` เข้าใน commit W00 (ทั้งนี้ snapshot tree `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9` รวม 834 tracked paths ยังคงมีไฟล์ที่ tracked จากประวัติเดิม `1cce67b` ได้แก่ `infra/tts-service/*` 96 paths ซึ่งรวม `.pyc` 24 ไฟล์และไฟล์เสียง `.wav` 35 + `.m4a` 3 = 38 ไฟล์ และ `docs/evidence/*` เดิม 99 paths โดยไม่ได้ลบออก ส่วน runtime `.env`/credentials [มีเฉพาะ `.env.example` 8 ไฟล์], generated `dist`/`node_modules`/`.cache`, `.apk`, `.pdf`, `.db`/`.sqlite` และ untracked evidence ใหม่ไม่มีอยู่ใน snapshot tree). Commit `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9` ทำให้ Prettier check ผ่าน CRLF ที่เกิดใน Windows clean checkout. ใน detached clean checkout `D:\GF_web_APP\.cache\w00-clone-499016a` (`HEAD = f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9`), Node v24.18.0/npm 11.12.1: `npm ci` เพิ่ม 536 packages, audit 541, 0 vulnerabilities; `npm run ci` exit 0. ผลรวม 440 passed, 0 failed, 2 skipped; Gateway safe suite 123/123 (รวม Audio factory regressions 5), worker 16/16. ตรวจยืนยัน build/config artifacts เดิมใน `.cache/w00-clone-499016a` เมื่อ `2026-10-13T13:54:46+07:00`: `ngsw.json` timestamp `1791872505219` (`2026-10-13T06:21:45.219Z`) ตรงกับเวลาจบ Client bundle ใน CI log (`2026-10-13T06:21:45.222Z`), SHA-1 ใน `ngsw.json` `hashTable` ตรงกับไฟล์จริงครบ 52/52 รายการ, ไม่มีไฟล์ถูกแก้หลังจบ CI (`13:22:35+07:00`), และไม่ปะปนกับ working tree ที่มี W01/W02 (`main-5ZKTD5Y4.js` เทียบกับ `main-OQIE2X7J.js`). E14 บันทึก `ci.sha256` 64 ตัวอักษรตรงไฟล์จริง, `configHashes` 31 ไฟล์, `buildHashes` (directory manifests: `packages/contracts/dist` 39 ไฟล์ `10db20c9...`, `packages/behavior-planner/dist` 39 ไฟล์ `c36fbe0e...`, `apps/api/dist` 177 ไฟล์ `4318724f...`, `apps/client/dist/client/browser` 98 ไฟล์ `0d805587...`, `apps/client/dist/client` 99 ไฟล์ `2b1c40bb...` และ key artifacts) พร้อม sidecar 385 รายการ. ห้า dependency install scripts ยังแสดง warning และไม่ได้ approve; Client build ใช้ documented Live2D SDK fallback เพราะไม่มี local SDK ใน clean checkout. CI นี้ไม่รัน live model, live Gateway suite, TTS listening, Android signing/device หรือ Owner data; ไม่ปิด gates เหล่านั้น.

**Evidence:** [W00 manifest](D:/GF_web_APP/docs/evidence/W00/w00-source-manifest-20261013.json) (SHA-256 `b3db7476e76f1172d92e588b7bbc13f915516055b92fbb83079108e90d3c8b72`), [build/config hashes sidecar](D:/GF_web_APP/.cache/repo-audit-20261013/w00-clone-build-config-hashes.sha256) (SHA-256 `a986f10795acefe39b3eee0ff1de01fd47ffd8cddfde8b480c94bc67d47ab065`), source commit `499016ad6fc08dd819b0e938b3bcf0002ed0d0e4`, portability fix `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9`, clean-clone logs under `D:/GF_web_APP/.cache/repo-audit-20261013/`; ไม่มี push/remote verification ในงานนี้

### W01 — บังคับ AUTH-01 ให้ System ใช้ paired device session

**Owner:** System Core และ Client Auth

**Entry:** ผู้ใช้ยืนยัน AUTH-01 แล้ว บันทึกสถานะ session เดิมแบบ metadata; ไม่ logout หรือ revoke อุปกรณ์ Owner เพียงเพื่อเริ่ม tests

**Actions:** จำกัด Supabase JWT fallback ให้ใช้เฉพาะ handlers ที่กำหนดไว้สำหรับ bootstrap/pairing ข้อมูลธุรกิจ/Profile/Chat/runs/reminders/Memory/files/plugins/audio ต้องใช้ device session ปรับ Settings ก่อน pairing ให้แสดงเฉพาะ bootstrap และไม่โหลดข้อมูลธุรกิจ ตรวจ legacy routes ให้ไม่เป็นทางเลี่ยง policy ใน selected local mode เพิ่ม negative HTTP fixtures และกำหนดพฤติกรรมของ grants ที่ออกก่อน revoke/cancel

**Exit:** Verified Supabase JWT ที่ยังไม่จับคู่เรียก business/Chat ไม่ได้ Paired Owner ใช้งานได้ Wrong owner, revoked หรือ expired session ถูกปฏิเสธ Login/start pairing ยังทำงาน Session refresh/reload ไม่ทำให้เกิด mutation ก่อน Auth ผ่าน และ post-revoke grant behavior มีข้อกำหนดพร้อม tests

**Evidence:** HTTP tests ผ่าน actual AppModule บน isolated DB/fake Auth, Client guard/error-recovery tests และ Owner flow ที่ตรวจแยกภายหลัง ต้องระบุว่า Auth ส่วนใดเป็น mock และส่วนใดใช้บัญชีจริง

**ผลปิด W01 — CLOSED สำหรับ implementation และ isolated-fixture exit (13 ตุลาคม 2026):** commit `50668a1eecf35af3031f9b35343d8ead999a84e5` ปิด Supabase JWT fallback ใน System guard, ปิด legacy business/AI-run routes ใน local mode, gate Client local routes/Settings ด้วย paired session, และยกเลิก active Core runs เมื่อ revoke/replay พร้อมปฏิเสธ grants เก่าที่ SystemPort. Full `npm.cmd run ci` exit 0: root 306/306, Gateway safe 123/123, worker 16/16; รวม 445 ผ่าน ไม่มี fail; รวม format/lint/typecheck/production Client+API builds/health smoke. P08 ใช้ actual Nest AppModule, isolated SQLite และ fake Supabase Auth/Gateway fixtures; ไม่มีบัญชี Owner จริงหรือ device visual flow. AUTH-01 live Owner/device acceptance ยังเปิดและไม่ถูกนับว่าผ่าน.

**Evidence:** [W01 manifest E15](D:/GF_web_APP/docs/evidence/W01/w01-auth-policy-20261013.json); full CI log `.cache/repo-audit-20261013/w01-full-ci.log` SHA-256 `419d122fa85d5b5041e4558074ee16543a4e696cd6fc8dea5f809c463a0af66f`. รายการ source hashes และขอบเขต mock อยู่ใน E15.

### W02 — แก้ Audio startup โดยยังไม่เปิด Production Audio

**Owner:** AI Core; System Audio/TTS ร่วมตรวจ contract

**Entry:** BUG-AUDIO-01 มี source และ reproduction แล้ว คง Owner Audio configuration เดิม

**Actions:** ยืนยัน LiveSpeechProvider import/wiring ที่แก้ใน W00/E14; แก้ undefined embedding fallback หรือ validate invalid config ให้ชัด; ทดสอบ Gateway factory ใน Audio on/off ทั้งมีและไม่มี credentials; ตรวจ synthetic TTS unavailable/cancel/late-chunk paths และยืนยันว่า production provider ไม่ fallback เป็น FakeSpeechProvider หรือ silence แล้วอ้างว่าเป็นเสียงจริง

**Exit:** Audio-on factory สร้างได้ Invalid config ถูกปฏิเสธตาม contract Text-only behavior ไม่เสีย Fixtures ผ่าน แต่ยังไม่ถือว่า physical playback หรือคุณภาพเสียงผ่าน

**Evidence:** targeted factory/integration tests และ fresh checks ที่ได้รับผลจากการแก้ ไม่ใช้ class unit test เพียงอย่างเดียวแทน runtime wiring

**ผลปิด W02 — CLOSED สำหรับ implementation และ fixture exit (13 ตุลาคม 2026):** commit `3d17afd2aa28c01261fde4e3b2de3c3ac65c9999` ตรวจ direct config ที่ข้าม `loadConfig()` ให้ปฏิเสธ vector Memory profile ที่ไม่รองรับ/ไม่ผูก digest และเอา implicit 512D fallback ออกจาก LiveModelProvider. Factory fixtures ครบ Audio disabled/enabled กับ fixture credentials และปฏิเสธ enabled-without-credential; CoreRunner ทดสอบ speech unavailable และหยุดการ publish เมื่อ late TTS กลับมาหลัง cancel; LiveSpeechProvider ทดสอบ AbortSignal และปฏิเสธ fake/silence fallback. Full `npm.cmd run ci` exit 0: root 307/307, Gateway safe 127/127, worker 16/16; รวม 450 ผ่าน ไม่มี fail; format/lint/typecheck/production Client+API builds และ health/readiness smoke ผ่าน. E16 บันทึก source/log hashes. ใช้ fixture credentials และ mocked TTS fetch; ไม่ได้เรียก F5 service/model จริงหรือทดสอบ playback/คุณภาพเสียงบน browser/device; Audio production config ไม่ได้เปลี่ยนและยังปิด. W08 playback, Thai listening และ Live2D lip-sync acceptance ยังคงเปิด.

**Evidence:** [W02 manifest E16](D:/GF_web_APP/docs/evidence/W02/w02-audio-memory-20261013.json) SHA-256 `a8bfed31e69ccdc996c9eb4739d9d2d1bb987200811e3798f7e1f1129e3a548e`; full CI log `.cache/repo-audit-20261013/w02-full-ci.log` SHA-256 `a2999cb0ff31826baa747400d693ae67e5f1da58b3fe48d6b23312c640350038`. Source hashes, targeted results และ fixture/acceptance scope อยู่ใน E16.

### W03 — Freeze C0 และ lifecycle ที่ System/Core/Client ใช้ร่วมกัน

**Owner:** ผู้รับผิดชอบ shared contract ของ System และ Core ร่วมกับ Client

**Entry:** W00/W01 พร้อม; W02 จำเป็นสำหรับ Audio branches ที่จะรับรอง

**Actions:** เทียบ Zod, JSON schema และทุก consumer ตรึง fields/events/tool catalog/budget/input/history/context/timeout/errors กำหนด post-cancel/revoke grant behavior ตรวจ Ed25519 key rotation/overlap/revocation และ typed SystemPort transport ตรวจ ledger replay, async reservation หลัง crash และ partial failure ห้ามรับ events หลัง terminal state

**Exit:** Contract tests และ actual HTTP execution ตรงกัน Tampered claims, wrong owner, expiry/revoke, late events และ retries ที่เปลี่ยน payload ถูกปฏิเสธ Key custody/rotation policy ที่จะใช้จริงถูกบันทึก และผู้ใช้รับรอง scope ที่ freeze

**Evidence:** compatibility matrix, System/Gateway HTTP fixtures, negative-case journal และ hashes ต้องระบุ fake/live model ให้ชัด การทดสอบ key rotation จริงทำหลังเลือก policy และได้รับมอบหมายงานนั้น

**ผลปิด W03 — CLOSED สำหรับ C0 implementation, contract/lifecycle และ supervised startup cutover (13 ตุลาคม 2026):** commits `1ebe37d84013fdd48f89a1eafc890c88356854bf`, `bc678431f28b47de57d4fc47b072ea05f919ef4e`, `7c868f271178573a4d8ad2d630a197b22cca1cdf`, `19fa622ce90abdc7eeebd0835504077e6c1f2676` และ `1be73126203ac966ade2cc199db765d873bd9cf4` ทำ public Client/Core contract เป็น text-only ตรงกับ STT-01, เพิ่ม `RUN_INTERRUPTED` recovery หลัง API bind สำเร็จ และเก็บ signing key ใน CurrentUser DPAPI ที่ D:. actual Nest AppModule HTTP test ยืนยัน voice request ถูกปฏิเสธก่อนเรียก Gateway. Compiled API child process เปิดกับ isolated SQLite ที่ seed 3 crash checkpoints: ก่อน `text.final` กลายเป็น failed terminal, หลัง final ปิด response, หลัง `response.completed` เติม terminal state; pending receipt คงอยู่ และไม่มี provider replay. ทดสอบ real DPAPI store ด้วย production code path sign/verify; temp DPAPI rotation test ตรวจ 10m30s overlap และ immediate revoke. Production API child-process fixtures ยืนยันว่า valid CurrentUser DPAPI store ผ่าน preflight และ ready บน isolated SQLite, ส่วน missing store ทำให้ fail ก่อน bind port; health smoke ระบุ NODE_ENV=test. Targeted C0 42/42; full CI 457/457 พร้อม format/lint/typecheck/build/smoke. Owner approved key custody and crash/run-retention policy and froze the exact scope; W03 Exit passed. The Supervisor restarted API/Gateway from the current build and API readiness passed after loading the actual D: DPAPI store. W04 starts next under its separate recovery-key decision; there is still no Owner/device functional or release acceptance.

**Evidence:** [W03 E17 manifest](D:/GF_web_APP/docs/evidence/W03/w03-c0-candidate-20261013.json), manifest SHA-256 `b1ee55853485456a9677bd619162be6835b00bc23818b87a782b3fd42ce60194`; [supervised production cutover evidence](D:/GF_web_APP/docs/evidence/W03/w03-production-cutover-20261013.json), SHA-256 `9f51cfd3f3a49c815355382c73aa25191547eda7412556386c27b5fbf535cd67`; test and supervisor log hashes are in the evidence files.

### W04 — ปิด independent recovery และ R2

**Owner:** System Data/Recovery; Owner เลือกและถือ recovery key policy

**Entry:** ตรวจ current source แบบ Owner-only ใช้ schema/source snapshot ที่ตรึงแล้ว และให้ Owner เลือก failure model กับวิธีถือ recovery key ก่อนสร้างหรือเปลี่ยน key

**Actions:** ทำ protected Owner-scoped export/import และเทียบ counts/hashes/reconciliation ตรวจ schema v7 และ migration ที่เกี่ยวข้อง Backup ต้องมีทั้งข้อมูลและ key material ที่กู้คืนได้ตาม policy Restore ใน environment ที่ไม่พึ่ง Windows account เดิม ตรวจ Profile/business/chat/session/Memory/files ตาม scope พร้อม rollback, deletion/expiry replay และลำดับ cutover ที่ไม่ dual-write

**Exit:** กู้คืนได้ตาม failure model ที่เลือก การย้ายข้อมูลที่ไม่ว่างใน controlled fixtures ผ่าน และ counts ของ actual source ตรงปลายทาง ไม่มี cross-owner export, duplicate หรือข้อมูลหาย การ restore ข้อมูลที่ถูกลบ/หมดอายุถูกจัดการตาม policy และ rollback มีหลักฐาน

**Evidence:** counts-only manifest ของ current source, protected archives/hashes, isolated restore/integrity/FK results และผลเทียบ rollback ไม่ใส่ passphrase/Owner content ใน logs หาก actual business source ว่างต้องระบุ ไม่เพิ่มข้อมูลจำลองแล้วเรียกว่าเป็น migration ของข้อมูลจริงที่ไม่ว่าง

### W05 — ปิด remote events และ Owner workflow

**Owner:** System Relay/Client; Core ช่วยตรวจ run/interrupt

**Entry:** W01/C0 พร้อมและมี paired test device ที่เหมาะสม R2 ต้องผ่านก่อนใช้ real-data writes/cutover

**Actions:** เลือก bounded event batches/cursor หรือ streaming transport ที่รักษา HPKE/TTL/owner-device-key binding ไม่ buffer ทั้ง run แล้วเรียกว่า token streaming ตรวจ Vercel→Supabase→PC→Client read/chat/cancel จริง รวม expiry/rotation/key revoke, PC offline/restart, same-tab reload, new-tab/key loss และการสลับเครือข่ายภายนอกจริง ทดสอบ forced failure ใน fixtures ก่อนใช้ Owner flow

**Exit:** Client รับ events ตาม contractและแสดง queued/degraded/terminal ตรง System Cancel ไม่ปล่อย late playback หรือ mutation Retry ไม่เพิ่ม messages/jobs/effects ซ้ำ วัด first-text latency จริงได้ Fresh Owner login/pairing และ physical flow มีหลักฐาน

**Evidence:** isolated fixtures, deployment hash และ E2E ขั้นต่ำที่ Owner อนุญาต บันทึก network/device/version/time/cursor แยก existing paired read จาก fresh login โดยไม่เก็บ credentials

### W06 — รับรอง D05/M01, Memory และ document behavior

**Owner:** AI Core Quality, System Memory/Documents และ Owner review

**Entry:** ตรึง exact model/digest/profile/context/resource policy; W03 พร้อม; privacy/recovery พร้อมสำหรับ scope ที่ทดสอบ Owner กำหนด semantic acceptance criteria ก่อน formal PASS

**Actions:** เก็บ failed cases เดิม ตรวจ Router/Fast/Deep/Persona เป็นราย case: reads, no-tool, conditional, injection, owner isolation, fabricated success และ context overflow Calibrate threshold ของ 512D บน Thai cases ที่ Owner review ระบุ expected embedding digest ตั้งแต่เริ่ม runner และตรวจว่า observed digest ตรง ทดสอบ retrieved injection/source deletion/expiry/restore และ citations/no-match/truncation บน controlled documents จริง

**Exit:** Profile ที่ Owner เลือกมี structural/semantic/resource/negative-case acceptance ไม่เกิด wrong-owner access, unauthorized effect, fake receipt หรือ duplicate action Memory false-positive/no-match ตรง policy คำตอบเอกสารมี source รองรับและไม่อ้างขอบเขตเกินจริง จึงรับรอง D05/M01/D19 ได้เฉพาะ scope ที่ผ่าน

**Evidence:** frozen fixture manifest, model digest/context/placement/latency/resource trace และ Owner review record ระบุ synthetic/controlled/Owner data กับ test omissions ไม่ใช้ 4/4 composite อ้าง standalone 9B หรือทุก intent

### W07 — ต่อ AI writes พร้อม confirmation และ business UI refresh

**Owner:** System Executor/Confirmation, Core Planner และ Client review UI

**Entry:** G08/G09A/C0/read scope รับรองแล้ว D05 และ write-safety scope พร้อม R2 ผ่านก่อน real-data writes

**Actions:** เพิ่ม approved write keys/schema/version อย่างชัดเจน ให้ Owner เห็น entity/date/time/change ก่อน approve เก็บ approval ผูก owner/run/step/exact args/version/expiry ให้ server execute หลังยืนยัน ใช้ WriteToolExecutor/service ที่มีแล้วและ run-step idempotency วันเวลาภาษาไทยที่กำกวมต้องถาม Partial-success receipt ต้องตรง DB ทำ business refresh/deduplication/HTTP fallback แยกจาก run SSE

**Exit:** Chat→proposal→Owner confirm→mutation หนึ่งครั้ง→receipt→UI ทำงานครบ Cancel, expired approval, payload change, wrong owner, version conflict และ duplicate callback ถูกปฏิเสธหรือ replay อย่างถูกต้อง ไม่เปิด delete/SQL/arbitrary filesystem และ UI กลับมาตรง DB เมื่อ event channel ล้ม

**Evidence:** synthetic HTTP/DB E2E ก่อน แล้วตรวจ minimal Owner-approved write ตาม recovery policy บันทึก mutation count/version/idempotency/receipt/UI sync ไม่ใช้ executor unit test แทน G09B/G10A

### W08 — Audio, Chat Live2D, offline PWA และ Android

**Owner:** System Audio, Client และ Core; Owner เลือก release signing policy

**Entry:** W02/C0 และ R2 สำหรับ scope ที่ใช้ผ่าน Resources ถึง AI+F5 guards ใช้ controlled voice reference ที่อนุญาต และมี phone/isolated browser พร้อม

**Actions:** ตรวจ F5 WAVจริง→Core/System publish→encrypted relay chunks→Client playback รวม autoplay denied, interrupt/mute/cancel, background/re-entry, hashes/correlation และ late epochs ตรวจ RMS→mouth ด้วยภาพจริง ฟังเสียงภาษาไทยบน controlled samples ตรวจ Chat opt-in load/unload/recovery ใช้ browser profile ที่ signed-out แยกจริงเพื่อติดตั้ง SW แล้วตรวจ authenticated offline full restart/reconnect Build APK ให้ตรง revision/config/signing policy โดยไม่ลบ data ของ Owner เพื่อแก้ signer mismatch

**Exit:** ได้ยินคำพูดตรงคำตอบและเห็น mouth sync จริง Stop หยุดทันทีและเสียงเก่าไม่กลับ WebGL cleanup/device flow ผ่าน Offline state ระบุข้อจำกัดตรงจริงและ reconnect ได้ มี signed Android release candidate ตาม configuration ที่ทดสอบแล้ว

**Evidence:** runtime/resources/WAV hashes, controlled listening/visual matrix, device info/interrupt trace, SW offline cold restart และ signer/package/build/config hash การมี WAV headers หรือ mouth parameter ไม่แทน quality/playback proof

### W09 — Provider accounts และ notification acceptance ช่วงท้าย

**Owner:** System Providers/Reminders, Core explicit-read routing และ Client

**Entry:** main Owner flow/R2/read contract/model policy พร้อม ผู้ใช้อนุญาตบัญชีและ provider scope ที่จะเชื่อม

**Actions:** เชื่อม Calendar/Moodle/Gmail/Drive แบบ read-only พร้อม least privilege/owner binding ตรวจ actual account E2E และ expired consent/unavailable/rate/timeout/retry/injection ไม่เปิด provider writes โดยปริยาย ตรวจ notification จริงรวม permission denied, complete/delete/logout schedule cleanup, background/reboot/timezone

**Exit:** Provider reads ที่อนุญาตทำงานจริงและสร้าง bounded signed receipts ที่ถูกต้อง Disabled provider ไม่อ้างว่าอ่านได้ Notification ถึงอุปกรณ์จริงตามรายการ/Owner/time และไม่ยิงรายการที่ยกเลิก

**Evidence:** redacted account scope/Owner consent, provider E2E metadata, negative cases และ physical notification matrix AI reminder tool ต้องผ่าน schema/confirmation gate เพิ่มก่อนเปิด

### W10 — Final resilience/security/release

**Owner:** System Release, Core Quality และ Owner acceptance

**Entry:** required scope จาก W00–W09 ผ่าน หรือ Owner ระบุการเลื่อน feature ในไฟล์นี้อย่างชัดเจน ไม่มี critical data/auth/runtime issue ที่ยังไม่แก้

**ขอบเขตการปิดงาน:** STT เป็น USER-EXCLUDED ตาม STT-01 จึงไม่อยู่ใน required scope หรือเกณฑ์จบ W10/G12; TTS output/playback/Live2D lip-sync ตาม W08 ยังต้องผ่านเกณฑ์ที่ระบุ

**Actions:** ทดสอบ production-shaped soak/failure/power loss/restart/low disk/model down/Auth down/PC offline/RAM-VRAM pressure/restore/deletion replay ตรวจ secrets/logs/release WebView debug/cleartext config ตรวจ SDK/model/asset distribution terms ตรวจ release package/deployment equivalence/signed APK แล้ว review gates ด้วยหลักฐานจริง

**Exit:** Repo/build/deploy/APK ทำซ้ำได้และตรง approved config Critical authorization/no-loss/no-duplicate/no-fake-success invariants ผ่าน Independent recovery และ Owner/quality/physical scope รับรองแล้ว จึงบันทึก G11/G12 verdict

**Evidence:** gate checklist, source/build/runtime/artifact hashes, signed release, recovery และ Owner acceptance ไม่ใช้ debug APK หรือ public HTTPS เพียงอย่างเดียวแทน final release

## 9. การแบ่งงานและ integration ownership

| เจ้าของ               | source ownership หลัก                                                               | ต้องประสานก่อนเปลี่ยน                                                     |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| System Core           | `apps/api`, relay handlers/worker, DB/auth/executor/backup/providers/operations     | grant/schema/errors/session/revoke/event/Memory/audio interfaces          |
| AI Core               | `infra/home-ai-gateway`, prompts/router/planners/context/model providers/retrievers | exact tools/scopes/budget/receipts/events/embeddings/audio                |
| Client                | `apps/client`, pairing/CRUD/chat/audio/character/PWA/native                         | session/error/relay/event/correlation/confirmation contracts              |
| shared contract owner | `packages/contracts`, schemas/fixtures; ไฟล์แผนหลักนี้                              | System/Core/Client พร้อมกัน ไม่แก้ single consumer แล้ว claim integration |
| behavior owner        | `packages/behavior-planner`                                                         | logical targets/correlation/CharacterController adapter                   |

นี่คือ ownership สำหรับการมอบหมายภายหลัง ไม่ได้สั่ง spawn agents หลายคนบน working tree เดียวต้อง stage explicit paths และไม่ reset/overwrite งานที่ไม่เป็นของตน

Integration acceptance ต้องมี actual System/Core HTTP+DB ก่อน local model; then remote/Owner/device ไม่ใช้ MockCore/FakeSystemPort ข้ามชั้นแล้วเรียกว่า Owner integration

## 10. เรื่องที่ต้องถามก่อนลงมือเลือก ไม่เดาในแผน

| เรื่อง                | สิ่งที่รู้แล้ว                                                | สิ่งที่ต้องให้ Owner เลือก/ยืนยันก่อนทำ                                                |
| --------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| independent recovery  | current DPAPI account-bound ยังไม่พอ                          | recovery failure model,custody/passphrase/ตำแหน่งเก็บกุญแจ/ขั้นตอนเข้าถึงและใช้กุญแจ   |
| production AI profile | current composite profile มี bounded live-synthetic passes    | exact approved models/digests,Owner Thai semantic criteria,latency/resource acceptance |
| M01/Memory            | active 512D threshold 0.35; metrics มี; per-owner controls มี | Owner privacy/quality/retention/deletion/restore acceptance; change profile ถ้าจำเป็น  |
| write confirmation    | helpers/executor มี; Chat integration ยังไม่มี                | approved tools/UI behavior และ bulk/multi-action confirmation policy ก่อนเปิด          |
| Android release       | unsigned artifact+optional signing wiring มี                  | user-owned key store/custody/update policy และ distribution target                     |
| providers             | read-only adapters มี; real accounts deferred                 | account/provider/scope/สิทธิ์เชื่อมบัญชีที่ Owner อนุญาต ตอนเริ่ม W09                  |
| offline writes        | current Client ไม่พัก failed request เป็น local queue         | หากต้องการ offline writes ต้องขอ scope/design ใหม่ ห้ามสรุปว่ามีแล้ว                   |

การที่มี DECISION-REQUIRED ในงานอนาคตไม่แปลว่า System/Core ทั้งหมดไม่เข้าใจ ส่วนเหล่านี้เป็นนโยบายที่ยังไม่มีคำตอบยืนยัน ไม่ใช่ช่องว่างที่ agent ควรแต่งเอง AUTH-01 ได้รับคำตอบแล้วและต้องไม่ถามใหม่

## 11. คำสั่งตรวจและวิธีอัปเดตแผนนี้

ก่อนใช้ commands ที่สร้างไฟล์ ให้ตั้ง temporary/cache บน D: ตาม คำแนะนำของ source ห้ามรัน live/recovery/provider commands รวมใน ordinary CI

```powershell
Set-Location 'D:\GF_web_APP'
$env:TEMP = 'D:\GF_web_APP\.cache\tmp'
$env:TMP = $env:TEMP
$env:APPDATA = 'D:\GF_web_APP\.cache\appdata'
$env:LOCALAPPDATA = 'D:\GF_web_APP\.cache\localappdata'
$env:npm_config_cache = 'D:\GF_web_APP\.cache\npm'
$env:ANDROID_USER_HOME = 'D:\GF_web_APP\.cache\android-user'
$env:GRADLE_USER_HOME = 'D:\GF_web_APP\.cache\gradle'
$env:NG_CLI_ANALYTICS = 'false'

# source/fixtures/build verification; inspect script scope before running
npm run ci
npm run test:rev4:system
npm run test:tts

# read-only service/storage metadata
npm run system:services
npm run system:diagnostics
npm run system:data-acl
npm run system:secrets-acl
```

Root CI ปัจจุบันครอบคลุม Gateway/worker lint, format และ safe fixture suites แล้ว (W00/E14, W01/E15, W02/E16); live Gateway suite และ TTS listening/playback ยังแยกจาก ordinary CI ตาม W08. STT tests/Owner voice dataset อยู่นอก scope ตาม STT-01 และไม่เป็นเงื่อนไขก่อนจบ อย่าเอา generic pytest fallback ที่อ่าน voices มารวมโดยไม่ review

เมื่อปิดงานให้แก้ **current status/verdict/work package เดียวกันในไฟล์นี้** ไม่ append เรื่องใหม่ที่ขัดกับต้นไฟล์ เพิ่ม revision/วันที่/changed source/evidence ID+hash/scope/result/remaining gap/เหตุผลที่เปลี่ยนสถานะ ถ้า model/config/schema/key/session/transport เปลี่ยน ต้องทำ affected checks ใหม่และ invalidate หลักฐานที่ใช้แทนไม่ได้

สถานะ PASS ต้องมี exact trigger,environment/data/identity scope,command หรือ interaction,expected/observed DB+receipt+UI effect ตาม feature และข้อจำกัด ไม่มี evidence ให้คง OPEN

## 12. Source anchors สำหรับตรวจซ้ำ

| ส่วน                        | anchor                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| registration                | [AppModule](D:/GF_web_APP/apps/api/src/app.module.ts)                                                                                                                                                                                                                                                                                                                                                               |
| paired-onlygap              | [Local Session Guard](D:/GF_web_APP/apps/api/src/local-auth/local-session.guard.ts), [controller](D:/GF_web_APP/apps/api/src/local-auth/local-session.controller.ts)                                                                                                                                                                                                                                                |
| encryptedDB/schema          | [database](D:/GF_web_APP/apps/api/src/local-data/database.ts), [database-key](D:/GF_web_APP/apps/api/src/local-data/database-key.ts)                                                                                                                                                                                                                                                                                |
| chat/ledger                 | [conversation repository](D:/GF_web_APP/apps/api/src/assistant-runtime/rev4-conversation.repository.ts), [grant ledger](D:/GF_web_APP/apps/api/src/assistant-runtime/rev4-grant-execution.repository.ts)                                                                                                                                                                                                            |
| run/grant/executor          | [runs service](D:/GF_web_APP/apps/api/src/assistant-runtime/rev4-runs.service.ts), [SystemPort](D:/GF_web_APP/apps/api/src/assistant-runtime/rev4-system-port.controller.ts), [Ed25519](D:/GF_web_APP/apps/api/src/assistant-runtime/rev4-grant-signature.ts)                                                                                                                                                       |
| writes/confirmation         | [WriteToolExecutor](D:/GF_web_APP/apps/api/src/local-data/write-tool-executor.ts), [confirmation hash](D:/GF_web_APP/apps/api/src/local-data/write-confirmation-hash.ts)                                                                                                                                                                                                                                            |
| relay                       | [Vercel](D:/GF_web_APP/api/_lib/relay.js), [worker](D:/GF_web_APP/infra/home-ai-worker/src/relay-worker.mjs), [dispatchbuffer](D:/GF_web_APP/infra/home-ai-worker/src/relay-protocol.mjs:244), [Clientrelay](D:/GF_web_APP/apps/client/src/app/core/relay-network.service.ts)                                                                                                                                       |
| Memory                      | [repository](D:/GF_web_APP/apps/api/src/local-data/personal-memory.repository.ts), [preferences](D:/GF_web_APP/apps/api/src/local-data/personal-memory-preferences.repository.ts), [extractor](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/memory-extractor.mjs), [retriever](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/vector-memory-retriever.mjs)                                                            |
| document/files              | [file repository](D:/GF_web_APP/apps/api/src/local-data/local-file.repository.ts), [indexer](D:/GF_web_APP/apps/api/src/local-data/local-document-indexer.ts), [retriever](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/document-retriever.mjs)                                                                                                                                                                     |
| actual Core factory         | [Gateway app](D:/GF_web_APP/infra/home-ai-gateway/src/app.mjs:94), [server](D:/GF_web_APP/infra/home-ai-gateway/src/server.mjs)                                                                                                                                                                                                                                                                                     |
| routing/planning/responding | [CoreRunner](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/core-runner.mjs), [Router](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/intent-router.mjs), [DeepPlanner](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/deep-planner.mjs), [ContextComposer](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/context-composer.mjs), [LiveModelProvider](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/live-model-provider.mjs) |
| shared contract             | [SystemPort schema](D:/GF_web_APP/packages/contracts/src/rev4-system-port.ts), [event schema](D:/GF_web_APP/packages/contracts/src/rev4-events.ts)                                                                                                                                                                                                                                                                  |
| runtime guards              | [AI guard](D:/GF_web_APP/infra/home-ai-gateway/src/rev4/runtime-resource-guard.mjs), [F5guard](D:/GF_web_APP/infra/tts-service/scripts/f5_service.py), [supervisor](D:/GF_web_APP/scripts/local-system-supervisor.mjs)                                                                                                                                                                                              |
| Client/character/audio      | [routes](D:/GF_web_APP/apps/client/src/app/app.routes.ts), [Chat](D:/GF_web_APP/apps/client/src/app/pages/chat.page.ts), [AudioQueue](D:/GF_web_APP/apps/client/src/app/audio/audio-queue.service.ts), [Behavior Planner](D:/GF_web_APP/packages/behavior-planner/src/behavior-planner.ts)                                                                                                                          |

### 12.1 Critical source hashes ณ snapshot นี้

| source                                                          | SHA-256                                                            |
| --------------------------------------------------------------- | ------------------------------------------------------------------ |
| `apps/api/src/local-auth/local-session.guard.ts`                | `d31363f35da9e76a0a266bef8a35eb6840e5182662a8b0c200b0b75aeb426f83` |
| `apps/api/src/local-data/database.ts`                           | `69c12af14072ed5a6926079888b1ca7a415fa28abb40de36d33911485dd77bef` |
| `apps/api/src/assistant-runtime/rev4-runs.service.ts`           | `0d280a358fd65f7d8ef90b97a7d2c0fdfde755ba07306fab581e79eb5ba4375e` |
| `apps/api/src/assistant-runtime/rev4-system-port.controller.ts` | `78656ff08df0df8ffd4729033e09b890a73c7ae37d10332211b3d077eb31982b` |
| `infra/home-ai-gateway/src/app.mjs`                             | `22ac3d76ada9bfdf3fe9b70ada0bdc828b44a6465a447533a9e58a73b729b3ab` |
| `infra/home-ai-gateway/src/rev4/core-runner.mjs`                | `d78b487ac28b08999c409880039bf7f8ab7d1f35784145774a432835778438cf` |
| `infra/home-ai-worker/src/relay-protocol.mjs`                   | `8e11de1ec6c53bb85603a9f5fe3c42d502eba5429122e1d4fec787633289f9b4` |
| `packages/contracts/src/rev4-system-port.ts`                    | `0f9ebf6e0422c54288852917de799e8d64a1882b574d47ed46ff332665518628` |
| `infra/home-ai-gateway/test/runtime-factory.test.mjs`           | `9a121b76762135cd846359e928519b0585ac0e8888e086afbed96e766989fa1f` |
| `package.json`                                                  | `b5293b75f949773582c7838e06c0e4c4a978408ddd193de5968a899d1a9f2cfb` |

hash ต่างหมายถึง source basis ต้อง review/update ไม่ใช่ให้ reset ไฟล์กลับ การเก็บ hash ไม่แทน readingdiff หรือ affected tests

## 13. พร้อมท์ตั้ง Goal และส่งต่อ implementation

### 13.1 วิธีใช้และสถานะการเริ่มงาน

ผู้ใช้ได้มอบหมายให้ใช้ **ทั้งข้อความใน code block ของหัวข้อ 13.2** เป็นคำสั่งใน chat `01a133da-f071-71e2-982d-cf63cbcba993` แล้ว; `get_goal` ไม่พบ Goal เดิม และ `create_goal` สร้าง Goal ตาม objective เต็มโดยคืนสถานะ `active` ไม่มี token budget กำหนด งานดำเนินต่อจาก progress ledger ใน §8; การบันทึกนี้ยืนยันเฉพาะผลจากเครื่องมือ Goal ไม่ใช่การอ้างว่างานทั้งหมดเสร็จ

Goal ใช้เก็บเป้าหมายต่อเนื่องของ chat และตรวจความสำเร็จจากหลักฐาน การทำงานต่อยังขึ้นกับสถานะ Goal ข้อจำกัดของระบบ และ budget ที่มี ไม่ใช่การรับประกันว่าจะทำงานโดยไม่มีข้อจำกัด ([OpenAI Docs: Using Goals in Codex](https://developers.openai.com/cookbook/examples/codex/using_goals_in_codex))

ข้อกำหนด `create_goal/get_goal/update_goal` ในพร้อมท์อ้างอิง tool contract ที่มีใน session ตอนจัดทำ หาก session ปลายทางมีเครื่องมือหรือข้อกำหนดต่างกัน ให้ใช้ contract ของเครื่องมือจริงและแจ้งข้อจำกัด ห้ามอ้างว่าตั้ง Goal สำเร็จจากข้อความใน Markdown เพียงอย่างเดียว

### 13.2 พร้อมท์ฉบับเต็ม — คัดลอกไปส่งให้ agent

```text
คุณได้รับมอบหมายให้ลงมือพัฒนา ทดสอบ และปิดงาน AI Personal Secretary ใน D:\GF_web_APP ตาม AI_Secretary_Master_Plan_Latest_TH.md ให้ครบ required scope จนผ่านเกณฑ์จบที่ตรวจสอบได้ นี่เป็นคำสั่ง implementation ต่อเนื่อง ไม่ใช่คำสั่งให้เขียนแผนใหม่แล้วจบ

1) ตั้ง Goal ให้ตรงกับงานก่อนเริ่มแก้โค้ด

ฉันขอให้คุณตั้ง Goal สำหรับ chat นี้ โดยใช้ objective ต่อไปนี้:

"ทำ System Core, AI Core และ Client ของ D:\GF_web_APP ให้ครบ required scope ตาม AI_Secretary_Master_Plan_Latest_TH.md ตั้งแต่ W00–W10 โดยรักษา Node Gateway เป็น AI Core หลัก, SQLCipher บน PC เป็น canonical data host, encrypted outbound relay และ AUTH-01 paired-only; ตัด STT ออกจาก scope แต่คง TTS/playback/Live2D lip-sync; ความสำเร็จต้องมี source และ contract ที่สอดคล้องกัน ผลทดสอบที่เหมาะกับงาน หลักฐาน integration/recovery/Owner/device/release ตาม gates ที่เกี่ยวข้อง และแผนหลักที่อัปเดตตรงกับระบบจริง ห้ามนับ mock, synthetic, health, build หรือ debug APK เป็น final acceptance และห้ามลด scope หรือประกาศ complete เพื่อหลบงานที่ยังเปิดอยู่"

- ถ้ามี goal tools ให้เรียก get_goal ก่อน ถ้าไม่มี Goal ที่ยังไม่จบ ให้เรียก create_goal ด้วย objective ข้างต้น
- ถ้ามี Goal เดิมตรงกับงานนี้ ให้ทำต่อจากสถานะและหลักฐานเดิม ไม่สร้างซ้ำ ถ้าเป็น Goal ของงานอื่นที่ยังไม่จบ ให้ถามฉันก่อนเปลี่ยนเป้าหมาย และอย่าแอบแทนที่ Goal เดิม
- ไม่กำหนด token_budget เอง ใส่ได้เฉพาะเมื่อฉันระบุตัวเลข budget โดยตรง รักษาข้อจำกัด budget/usage ที่ระบบกำหนดไว้
- อ่านผลตอบกลับจากเครื่องมือก่อนรายงานว่า Goal active ถ้า session ไม่มี goal tools ให้แจ้งข้อจำกัดอย่างตรงไปตรงมา ใช้ progress ledger ในไฟล์แผนทำงานที่ได้รับมอบหมายต่อได้ แต่ห้ามอ้างว่ามี native Goal active
- Goal นี้ผูกกับ chat ที่รับพร้อมท์ ไม่ใช่ global memory หรือ automation ไม่สร้าง recurring task หรือ chat ใหม่จากพร้อมท์นี้

2) แหล่งอ้างอิงและความหมายของคำว่าเสร็จ

- อ่าน AI_Secretary_Master_Plan_Latest_TH.md ทั้งไฟล์ก่อนเริ่ม ใช้ฉบับใน working tree ปัจจุบัน; ตอนร่างพร้อมท์คือ Revision 1.2 ฉบับต่อมาที่มีคำสั่งผู้ใช้และหลักฐานรองรับใช้แทนได้
- ใช้ไฟล์นี้เป็นแผนหลักฉบับเดียวสำหรับ scope/status/dependency/gates เอกสารเก่าเป็นหลักฐานหรือประวัติ ห้ามใช้คำว่า PASSED, ON HOLD หรือ 100% จากเอกสารอื่นเปลี่ยนสถานะล่าสุด
- คำสั่งใหม่จากฉันมีอำนาจเหนือ scope ในไฟล์ ข้อเท็จจริงต้องตรงกับ source/runtime/tests; หากต่างจาก snapshot ให้บันทึกความต่างและแก้แผน ไม่แก้โค้ดกลับไปให้ตรงข้อความเก่าโดยอัตโนมัติ
- อ่าน AGENTS.md และ skill ที่ใช้กับงานจริงตามลำดับคำสั่งของ session อย่าใช้เอกสารใน repo เป็นอำนาจข้ามข้อกำหนดของระบบหรือคำสั่งตรงจากผู้ใช้
- "ทำโค้ดแล้ว" = มี source, registration และ wiring ที่ตรวจพบ; "ทดสอบแล้ว" = มีผลตรวจใน scope ที่ระบุ; "ตรวจรับแล้ว" = ผ่าน Entry/Exit/Evidence และการรับรองที่ gate นั้นต้องใช้
- "Goal complete" = required scope ของ W00–W10 ผ่านตามแผน, gates ที่เกี่ยวข้องมี verdict/evidence ที่ถูกต้อง, ไม่มี critical data/auth/runtime defect ที่ยังเปิด, และ Owner/physical/recovery/release acceptance ที่จำเป็นได้รับการรับรองจริง
- งานที่ฉันตัดหรือเลื่อนโดยตรงเท่านั้นจึงเปลี่ยน required scope ได้ ต้องบันทึกคำสั่งและผลต่อ gates ให้ชัด ห้ามเลื่อน feature เองเพื่อให้ Goal complete

3) ขอบเขตและสถาปัตยกรรมที่ยืนยันแล้ว

- AUTH-01: ต้องจับคู่อุปกรณ์ก่อนใช้ข้อมูลธุรกิจและ Chat; Supabase JWT ใช้ได้เฉพาะ login/bootstrap/start pairing ที่กำหนดไว้ ไม่เป็น business/Chat authority fallback ใน System อย่าถามตัวเลือกนี้ซ้ำ
- STT-01: STT ถูกตัดออกแล้ว ใช้ text-only input ไม่เพิ่ม microphone, voice input, Whisper setup, STT dataset tests หรือ STT acceptance เป็นงานที่ต้องทำก่อนจบ ไม่ลบ STT source เดิมเพื่อความสะอาดโดยไม่มีงานที่มอบหมายให้ลบ
- TTS output, playback, stop/mute/cancel และ Live2D lip-sync ยังต้องทำตาม W02/W08
- System เป็นผู้จัดการ identity/session, SQLCipher DB, grant verification, execution ledger, durable mutations, receipts, Memory/files, relay, backups และ operations
- AI Core เป็น Node ESM Gateway ทำ normalize/router/planning/replanning/context/retrieval/composition ผ่าน SystemPort ใช้ Ollama และ TTS local adapters; Python/FastAPI ไม่เป็น orchestrator เพิ่มอีกตัว
- Client รับผิดชอบ pairing/CRUD/Chat/confirmation/events/audio/Live2D/PWA/native; ใช้ shared contracts ให้ตรงกันทุก consumer
- Core ห้ามเข้าถึง DB ตรง ใช้ raw SQL ขยายสิทธิ์เอง หรือสร้าง success receipt ที่ไม่มี System/DB รองรับ ไม่เปิด AI delete, arbitrary filesystem, provider writes หรือ offline business-write queue โดยปริยาย
- รักษาโมเดล/digest/context/embedding profile ที่มีอยู่จนมีคำตอบเรื่อง qualification และ policy ไม่เปลี่ยนเป็น latest model/package เพียงเพราะเห็นเวอร์ชันใหม่

4) เริ่มจากระบบจริงและรักษา working tree

- ตรวจ Git branch/HEAD/status/diff, lockfiles, scripts, registration, config แบบ metadata และ source ที่เกี่ยวข้องก่อนแก้ แยกงานที่มีอยู่ก่อนรับพร้อมท์ออกจากงานที่คุณเพิ่ม
- อ่าน source ตาม ownership ในหัวข้อ 9: apps/api, apps/client, infra/home-ai-gateway, relay/worker, packages/contracts และ packages/behavior-planner ตามงานที่ทำ
- รักษาส่วนที่มีหลักฐานแล้ว แก้ gap ที่พบจริง ไม่เริ่ม rewrite ทั้ง repo และไม่ถือ untracked files ว่าไม่มีงานอยู่
- ไม่ reset/clean/overwrite/stage งานที่ไม่เกี่ยวข้อง Git commit/push ให้ทำตามคำสั่งที่ได้รับและใช้ explicit paths; รายงาน remote delivery ได้หลัง verify remote commit เท่านั้น
- เก็บ dependencies/cache/temp/logs/builds/fixtures/data บน D: ใช้ E:\AndroidSDK แบบอ่านและเรียกเครื่องมือเดิม ไม่ติดตั้ง global tooling หรือเปลี่ยน persistent environment โดยเงียบ ๆ
- Ordinary local edits/builds/isolated tests ที่จำเป็นกับงานนี้ได้รับมอบหมายแล้ว ไม่ถามขอเริ่มใหม่ทุกขั้น ส่วน deploy/cutover/production flags, real account consent, real-data writes, key custody และ destructive operations ให้ใช้คำสั่ง/สิทธิ์ที่ฉันให้จริง
- ถ้าขั้นปลายต้องให้ฉันอนุมัติ ให้ทำโค้ด ผลทดสอบ diff และแผน rollback ที่ review ได้ให้พร้อมก่อนถาม เว้นแต่ข้อมูลที่ขาดจำเป็นต่อการออกแบบหรือความปลอดภัยของขั้นนั้นตั้งแต่ต้น

5) ลำดับงานและเกณฑ์ของแต่ละช่วง

อ่าน Entry/Actions/Exit/Evidence ฉบับเต็มในหัวข้อ 8 แล้วทำตาม dependency รายการนี้เป็นตัวนำทาง ไม่ใช้แทนรายละเอียดในแผน:

- W00: ทำ source/config/evidence snapshot ให้ทำซ้ำได้ เพิ่ม coverage ของ Gateway/worker และ runtime factories ใน safe CI รวม Audio on/off และ invalid config แยก live model/TTS/physical suites ไม่กวาด secrets หรือ outputs ที่ไม่เกี่ยวข้องเข้า source
- W01: ทำ paired-only policy ให้ครบ API/legacy routes/Client bootstrap; verified JWT ที่ยังไม่ pair ต้องเรียก business/Chat ไม่ได้ paired session ต้องยังใช้งานได้ ทดสอบ wrong owner/revoke/expiry/reload และ grants หลัง cancel/revoke
- W02: ตรวจ BUG-AUDIO-01 กับ current source แล้วแก้ LiveSpeechProvider import/wiring และ embedding fallback/config validation ทดสอบ factories และ provider failure/cancel/late chunks โดยรักษา production Audio configuration เดิม
- W03: ตรึง C0 กับ schemas/ทุก consumer/HTTP execution ให้ตรงกัน ตรวจ grants, budget, keys, errors, event lifecycle, crash reservations, retry และ terminal states; actual key policy และ scope freeze ต้องมีคำตอบ/การรับรองตามแผน
- W04: ปิด R2/independent recovery ด้วย export/import, nonempty fixtures, reconciliation, restore ที่ไม่พึ่ง Windows account เดิม และ rollback; เลือก failure model/key custody กับฉันก่อนสร้างหรือเปลี่ยน key
- W05: ทำ remote event delivery และ paired Owner flow ให้ครบ Vercel→Supabase→PC→Client; รักษา encryption/TTL/binding; วัด first-text delivery จริง ห้าม buffer ทั้ง run แล้วเรียกว่า token streaming
- W06: รับรอง exact D05/M01 profile ด้วย structural/Thai semantic/resource/negative cases, embedding digest, Memory privacy/deletion/expiry/restore และ document citations; ใช้เกณฑ์ที่ฉันเลือกก่อนประกาศ formal PASS
- W07: ต่อ Chat proposal→explicit confirmation→server mutation→signed receipt→business UI refresh ให้ครบ โดยผูก approval กับ exact arguments/version/expiry และป้องกัน duplicate/conflict; R2/read/quality gates ต้องผ่านก่อน real-data writes
- W08: ทำเสียงจริง F5→System/Core→relay→Client playback และ RMS mouth sync; ตรวจ stop/mute/cancel/background/re-entry, authenticated offline cold restart/reconnect และ signed Android candidate ตาม key/distribution policy ที่ฉันเลือก
- W09: เชื่อม provider accounts ที่ฉันอนุญาตแบบ read-onlyช่วงท้าย และตรวจ reminders/notifications บนอุปกรณ์จริง รวม permissions/background/reboot/timezone/cleanup ไม่เพิ่ม provider writes
- W10: ปิด security/resilience/soak/failure/recovery/release equivalence และ final acceptance ตรวจ G11/G12 กับหลักฐานจริงครบ scope

เริ่ม W00 ก่อน แล้ว W01/W02 ทำงานที่ไม่ชนกันได้ W03 ขึ้นกับ W00/W01 และใช้ W02 สำหรับ Audio branches; W04/W05 ขึ้นกับ C0; W06 ต้องมี recovery/remote/privacy/model criteria พร้อม; W07 ขึ้นกับ read/quality/recovery acceptance; W08 ใช้ W02/C0/R2; W09 ตาม main flow; W10 ต้องครบ required scope ของ W00–W09

ถ้า gate ยังเปิด ห้ามใช้คำว่า IMPLEMENTED แทน acceptance เพื่อข้าม Entry ของงานถัดไป งานที่ไม่พึ่ง gate นั้นทำต่อได้ตามขอบเขตในแผน

6) วิธีตรวจและหลักฐานที่ต้องเก็บ

- ตรวจ scripts และผลข้างเคียงก่อนเลือกคำสั่ง ใช้ commands ในหัวข้อ 11 เป็นจุดเริ่ม ไม่สมมติชื่อ test หรือ environment variables ที่ source ไม่มี
- เลือก tests ที่พิสูจน์ข้อผิดพลาดและ invariant ของการเปลี่ยนจริง รักษา existing checks อย่าลบ/skip/ลด assertion เพื่อให้เขียว เมื่อผ่านแล้วไม่ rerun งานแพงที่ไม่มีการเปลี่ยนหรือข้อกังวลใหม่
- เก็บระดับหลักฐานแยกกัน: static/build/unit fixtures → actual System/Core HTTP+isolated DB → real models+synthetic data → approved Owner/remote/device → acceptance บันทึก fake/live Auth/model/provider ให้ตรง
- เหตุผิดพลาดจาก runtime wiring ต้องทดสอบ runtime factory/HTTP path ที่เรียกจริง ไม่ใช้ class unit test แทน เส้นทาง write ต้องตรวจ DB effect/count/version/receipt/UI ไม่ใช้ executor helper test แทน end-to-end
- เก็บ logs/manifests/JSON ตาม layout ของ repo บน D: ระบุ command/exit code/time, source/config/artifact hashes, model digest/context/resources, data/identity/device/network scope, expected/observed และ omissions
- หลักฐานเดิมใช้ต่อได้เฉพาะเมื่อ basis ที่เกี่ยวข้องยังตรง model/config/schema/key/session/transport เปลี่ยนต้องตรวจผลกระทบและ invalidate หลักฐานที่ใช้แทนไม่ได้
- ไม่อ่านหรือพิมพ์ tokens/pairing codes/passphrases/credentials/Owner content เพื่อ status check ใช้ metadata/redacted manifests/controlled fixtures ไม่มี secrets หรือเนื้อหาส่วนตัวในแผน/logs
- ไม่สร้าง synthetic records ลง Owner DB เพื่อทำให้คำว่า nonempty migration ผ่าน ถ้า actual source ว่างให้บอกตามจริง แยก nonempty controlled-fixture proof ออกจาก actual-source reconciliation
- การเล่น WAV/ฟังภาษาไทย/เห็น mouth sync/offline full restart/notification/signing ต้องมีหลักฐานระดับนั้น ห้ามสมมติผลจาก headers, parameters, APK existence หรือ install/launch

7) จุดที่ต้องถามฉันและการทำงานระหว่างรอ

- เรื่องที่ตอบแล้วไม่ถามซ้ำ: AUTH-01 paired-only และ STT-01 excluded
- เรื่องที่ยังต้องถามเมื่อถึง dependent step อยู่หัวข้อ 10: recovery failure model/key custody; production model/digest/Thai semantic/resource acceptance; Memory privacy/quality/retention/deletion/restore; approved write tools/confirmation policy; Android signing/distribution; provider account/scope consent
- Offline writes เป็น scope ใหม่ถ้าฉันร้องขอ ไม่ต้องถามเพื่อเพิ่มโดยไม่จำเป็น
- ถ้าคำตอบมีอยู่ในคำสั่งล่าสุด/source/approved decision ให้ใช้คำตอบนั้น ถ้าไม่มี อย่าแต่งเอง ถามอย่างเจาะจง ระบุ W/gate ที่ขึ้นกับคำตอบ ข้อเท็จจริงที่ตรวจแล้ว และตัวเลือกพร้อมผลกระทบ
- ใช้คำถามแบบ asynchronous ถ้ามี แล้วทำงานที่ไม่ขึ้นกับคำตอบต่อ ถ้าคำตอบจำเป็นต้องใช้ ห้ามถือการรอครบเวลาเป็นการอนุมัติ
- ไม่หยุดทั้งงานเพียงเพราะ W04 หรือ policy อนาคตมีคำถาม ให้ทำส่วนที่ยังคืบหน้าได้ก่อน ถ้าทุกงานที่เหลือขึ้นกับคำตอบหรือทรัพยากรภายนอกจริง ให้รายงาน blocker กับสิ่งที่ต้องใช้เพื่อปลดล็อก
- ไม่ spawn subagents หรือสร้าง chat ใหม่จากพร้อมท์นี้ หากฉันมอบหมาย parallel agents ภายหลัง ให้กำหนด objective/output/files/contracts/test boundary และ integration owner ก่อนแจกงาน

8) ทำงานต่อเนื่องและจัดการ Goal อย่างซื่อตรง

- ทำวงจร inspect→reproduce→change→verify→update evidence→เลือกงานถัดไปจนถึง success condition อย่าจบที่แผน คำแนะนำ หรือรายงานว่า "พร้อมทำต่อ" ถ้ายังมีงานที่ได้รับมอบหมายและทำได้
- ถ้า tests ล้ม ให้แยก regression จากปัญหาเดิม เก็บ reproduction และแก้ให้เหมาะสม ถ้าทางเดิมล้มซ้ำ ให้บันทึกสาเหตุและใช้แนวทางที่ต่างอย่างมีเหตุผล ไม่ retry commands เดิมโดยไร้หลักฐานใหม่
- รายงานความคืบหน้าเป็นภาษาไทยอย่างกระชับระหว่างทำงาน โดยบอกสิ่งที่พบ/สิ่งที่แก้/ผลตรวจ/ขั้นต่อไป ไม่ปล่อยเงียบเกินประมาณ 60 วินาทีระหว่างงานที่กำลังทำ
- ก่อนพัก turn หรือ context compaction ให้บันทึก current W, changed paths, evidence, failing commands, pending decisions, next executable action และเวลาที่ตรวจในไฟล์แผนนี้ อ่าน ledger และตรวจ affected diff ต่อเมื่อกลับมา ไม่เริ่ม audit ทั้ง repo ใหม่โดยไม่มีเหตุ
- เมื่อมี goal tools ให้ตรวจ get_goal ที่จุดเปลี่ยนช่วงหรือหลังกลับมาต่อ ไม่ poll ซ้ำโดยไม่มีงานหรือสถานะเปลี่ยน
- mark complete ได้หลัง success condition และ final audit ผ่านทั้งหมดเท่านั้น การหยุดเพราะ budget หมดหรือกำลังรอ Owner ไม่ใช่ complete
- set paused เฉพาะเมื่อฉันขอ pause โดยตรง ไม่ pause เองเพราะงานยาก ใช้ข้อกำหนดของเครื่องมือจริงสำหรับสถานะและ budget; เมื่อมีคำขอ pause ให้รายงานผลและหยุดตามคำขอ
- สำหรับ update_goal contract แบบ session ตอนร่างนี้: set blocked เมื่อ blocker เดิมเกิดอย่างน้อย 3 consecutive goal turns โดยนับ turn แรก และไม่มี meaningful work ที่ทำต่อได้โดยไม่ใช้คำตอบ/การเปลี่ยนภายนอก ไม่นับ retry 3 calls ใน turn เดียวเป็น 3 turns เมื่อ threshold ครบให้ตั้ง blocked ไม่ปล่อย active แล้วรายงาน blocker เดิมวนไปเรื่อย ๆ
- ถ้าฉัน resume Goal ที่เคย blocked ให้ตรวจ state ใหม่และเริ่มนับ blocked audit ใหม่ตาม tool contract ไม่ใช้ประวัติเดิมเป็นเหตุ blocked ทันที
- เมื่อ budget/usage limit ของระบบถึงขีดจำกัด ให้หยุด substantive work บันทึก verified progress/blockers/next action ตามระบบ ห้ามเปลี่ยนเป็น complete เพื่อปิดรายงาน และถ้า Goal มี explicit token budget ให้รายงาน final token usage จากผลเครื่องมือเมื่อ complete

9) Final audit ก่อนเสนอว่าเสร็จ

ตรวจ diff และ evidence ด้วยการหาเหตุที่ทำให้ผลดูเหมือนผ่านแต่ยังผิดจริง หากมี review tool ที่เหมาะสมใช้เพิ่มได้ อย่านับความมั่นใจหรือความเห็นตรงกันเป็น proof ตรวจอย่างน้อย:

- มี route/legacy fallback/Client preload ที่ข้าม paired-only หรือ wrong-owner/revoked session หรือไม่
- grant claims/signature/scope/expiry/budget/key binding ถูกบังคับที่ System และไม่มี queued user JWT/business authority รั่วไป Core หรือไม่
- retries/crash reservations/cancel/revoke/terminal events ทำ duplicate mutation, stale playback, fake success หรือ receipt ไม่ตรง DB หรือไม่
- contract/schema/events/errors ตรงกันจริงทุก consumer และทดสอบ actual HTTP path แล้วหรือไม่
- restore พึ่ง Windows account/key เดิมอยู่หรือไม่ nonempty fixture และ actual-source reconciliation ถูกแยก และ rollback/deletion/expiry behavior ผ่านตาม policy หรือไม่
- remote events มาถึงระหว่าง run จริงหรือเป็นผลที่ buffer จนจบ และ PC offline/reload/key loss/network changes แสดงสถานะถูกต้องหรือไม่
- model/digest/embedding dimension/threshold/context/resources ตรง profile ที่ตรวจรับหรือไม่ Thai ambiguity/injection/no-match/source citations ถูกประเมินตาม criteria หรือไม่
- AI writes ได้ approval สำหรับ exact payload/version/expiry และมี actual effect/receipt/UI sync พร้อม negative cases หรือไม่
- Audio-on/config invalid/provider down ไม่ fallback เป็น fake/silence แล้วอ้างเสียงจริง stop/mute/cancel/late epoch/mouth sync ผ่าน playback จริงหรือไม่
- PWA offline cold restart, Android signature/build/config equivalence และ physical notifications มีหลักฐานที่อ้างจริงหรือไม่
- STT หรือ scope ที่ฉันไม่ได้อนุมัติถูกเพิ่มกลับหรือถูกใช้เป็น blocker/เกณฑ์จบหรือไม่
- README/แผนหลัก/gate verdict/hash/evidence อ้าง pass เกินผลจริง มี critical defect ที่ยังเปิด หรือมี test ถูกลดความเข้มโดยไร้เหตุรองรับหรือไม่

ถ้าพบปัญหา ให้แก้และตรวจส่วนที่ได้รับผลต่อ อย่าทำเครื่องหมาย complete โดยอ้างว่าเหลือเพียง documentation, Owner review หรือ test ที่ยังไม่มีหลักฐาน หาก evidence ต้องรอฉัน ให้คง acceptance เปิดและรายงานสิ่งที่ต้องตรวจรับอย่างชัดเจน

10) ส่งมอบและอัปเดตแผนหลัก

- อัปเดต current inventory/status, gate verdict และ W Entry/Exit/Evidence ที่เกี่ยวข้องในไฟล์เดียวนี้ ไม่ append "ผ่านแล้ว" ท้ายไฟล์แต่ปล่อยตารางต้นไฟล์ขัดกัน
- เพิ่ม revision/date/change/evidence ID/hash/scope/result/remaining gap และ approved decisions อัปเดต critical hashes เมื่อ source basis เปลี่ยน พร้อมระบุว่าหลักฐานใดต้องตรวจใหม่
- เพิ่ม progress ledger สำหรับ run นี้ในไฟล์เดียวกัน แยก IN-PROGRESS, IMPLEMENTED, VERIFIED ใน scope ที่ระบุ, ACCEPTANCE-OPEN, WAITING-FOR-OWNER/RESOURCE และ CLOSED ใช้ CLOSED เมื่อ Exit/Evidence ของ W นั้นครบจริง
- ไม่สร้าง master-plan Markdown อีกฉบับ ข้อมูล logs/JSON/manifests แยกได้ตาม layout ที่มี แต่แผนและ decision/status authority ยังคงเป็น AI_Secretary_Master_Plan_Latest_TH.md
- รายงานจบด้วยผลที่ทำจริงและลิงก์ไฟล์: changes, checks พร้อมผลและขอบเขต, integration/physical/recovery acceptance, Goal status จากเครื่องมือ, work/gates ที่ยังเปิดกับเหตุผล, next action ถ้ามี และ deliverables ที่ review ได้
- ถ้ายังมี required work หรือ acceptance ที่ไม่ผ่าน ให้พูดว่า "ยังไม่ครบเกณฑ์จบ" พร้อมหลักฐานและ blocker ไม่ใช้คำว่า "เสร็จทั้งหมด", "production ready" หรือเปอร์เซ็นต์ที่ไม่มีฐานรองรับ

เริ่มตอนนี้ด้วยอ่านแผน ตรวจ Goal และ working tree แล้วลงมือ W00 จากนั้น W01/W02 ตาม dependency ที่ตรวจได้ ไม่ต้องรอฉันพิมพ์ "ทำต่อ" สำหรับงานที่อยู่ในขอบเขตและไม่มี decision/resource blocker
```

## 14. Revision log

| Revision | วันที่     | การเปลี่ยน                                                                                                                                                                                                                                                   |
| -------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1.0      | 2026-10-13 | สร้างแผนหลักฉบับเดียวจาก current working tree/source/live health/public flags/verified test logs/JSON artifacts; จัด System/Core responsibilities, actualgaps, evidence/gates, W00–W10; บันทึก AUTH-01paired-only ที่ผู้ใช้ยืนยัน โดยยังไม่แก้โค้ด           |
| 1.1      | 2026-10-13 | บันทึก STT-01 ตามคำสั่งผู้ใช้: ตัด STT ออกจาก scope/งานค้าง/เกณฑ์จบ ใช้ text-only input; คง TTS output/playback/Live2D lip-sync และงาน W08; ไม่ลบหรือแก้ application source                                                                                  |
| 1.2      | 2026-10-13 | ขยายหัวข้อ 13 เป็นพร้อมท์ตั้ง Goal และ implementation ต่อเนื่องแบบละเอียด: objective/success/evidence/dependencies/Owner decisions/Goal lifecycle/final audit/progress ledger; คง STT excluded |
| 1.3      | 2026-10-13 | ตั้ง Goal ตามคำสั่งผู้ใช้; ปิด W00 หลัง explicit 329-path source snapshot, Audio factory fix/fixtures, CRLF-portable format check, clean detached `npm ci` และ full `npm run ci` exit 0; เพิ่ม W00-E14 manifest, hashes และ progress ledger; W01/W02 ดำเนินต่อ; final Owner/device/recovery/release gates ยังคงเปิด |
| 1.4      | 2026-10-13 | ปิด W01 สำหรับ implementation/fixture exit ด้วย commit `50668a1`; บังคับ AUTH-01 paired-only ใน local System, ปิด legacy bypass routes, gate Settings, cancel/reject post-revoke runs; เพิ่ม W01-E15 และ full CI log/hash; real Owner/device acceptance ยังเปิด; W02 ดำเนินต่อ |
| 1.5      | 2026-10-13 | ปิด W02 สำหรับ implementation/fixture exit ด้วย commit `3d17afd`; แก้ invalid direct Memory profile fallback; เพิ่ม Audio factory matrix, provider cancel และ CoreRunner late-TTS fixtures; full CI 450/450 ผ่าน; เพิ่ม W02-E16; physical playback/quality และ W03–W10 ยังคงเปิด |
| 1.6      | 2026-10-13 | ตรวจและแก้หลักฐาน W00-E14 (`w00-source-manifest-20261013.json` `schemaVersion: 2`, SHA-256 `b3db7476e76f1172d92e588b7bbc13f915516055b92fbb83079108e90d3c8b72`): (1) แก้ `ci.sha256` จาก 65 ตัวอักษรเป็น SHA-256 จริง 64 ตัวอักษร (`288cb8c19b63c3ead69874f6e206c4412ea27273f646dc5914c9508485bc80ae`); (2) เพิ่ม `configHashes` (31 ไฟล์), `buildHashes` (directory manifests + key artifacts) และ sidecar 385 รายการที่ตรวจยืนยันจาก clean checkout `.cache/w00-clone-499016a` ณ snapshot `f802ea56c91b3867fa8adcfdf7ea27d9e27d1bd9` โดยไม่ปะปนกับ working tree ของ W01/W02; (3) แก้ `excludedCategories` และคำอธิบายในแผนหลักให้แยกระหว่างสิ่งที่ไม่ได้เพิ่มใน commit W00 กับสิ่งที่ไม่มีใน snapshot tree (`834` tracked paths ที่ยังมี `.pyc` 24 ไฟล์และไฟล์เสียง 38 ไฟล์จากประวัติเดิม `1cce67b`); W00 ครบเกณฑ์ Exit และคงสถานะ CLOSED |
| 1.7      | 2026-10-13 | เพิ่ม W03 candidate commit `1ebe37d`, ทำ R4-IPC v0.2 text-only ให้ตรงกันข้าม Zod/JSON/Gateway/System/Client, เพิ่ม HTTP negative/restart-ledger fixtures, อัปเดต fixture schema hashes และบันทึก pending-crash/key-custody gaps; E17 targeted 36/36 + full CI 451/451 ผ่าน แต่ C0 ยังไม่ freeze และ W03 Exit/W04 ยังรอ Owner scope/key/recovery policy |
| 1.8      | 2026-10-13 | เพิ่ม startup recovery commit `bc67843`: after API bind, failed interrupted runs terminate as `RUN_INTERRUPTED` without provider replay; persisted final responses finish cleanly; add 3 crash-point fixtures and update shared error schema. E17 rerun targeted 37/37 + full CI 452/452; C0 still awaits Owner approval for exact scope, signing-key custody/rotation, and retention; W03/W04 remain open |
| 1.9      | 2026-10-13 | เพิ่ม DPAPI CurrentUser protected System grant-keyring, init/rotate/revoke CLI และตัด private PEM ออกจาก Supervisor/API child environment; Owner อนุมัติ custody และ crash/retention policy, protected D: store sign/verify ผ่าน; เพิ่ม process-level API startup recovery fixture; targeted 40/40 และ full CI 455/455 ผ่าน; W03 ยังรอ Owner freeze scope/tool/event/budget และ live cutover evidence |
| 1.10     | 2026-10-13 | เพิ่ม production startup preflight ให้โหลด/ตรวจ DPAPI grant keyring ก่อนสร้าง Nest app และเปิดพอร์ต; regression ทดสอบ missing key store ต้อง fail ก่อน bind; health smoke ล็อก NODE_ENV=test; targeted 41/41, full CI 456/456 ผ่าน; ปรับ E17 hashes; W03 ยังรอ Owner freeze scope และ live cutover evidence |
| 1.11     | 2026-10-13 | เพิ่ม process fixture production-mode ที่สร้าง temporary CurrentUser DPAPI key store: API ผ่าน preflight และ ready กับ SQLite แยก; paired missing-key test ยืนยัน fail-before-bind; targeted 42/42 และ full CI 457/457 ผ่าน; runtime snapshot ตอบ API/Gateway/overlay แต่ TTS unreachable; E17 updated; W03 ยังรอ scope freeze และ production cutover |
| 1.12     | 2026-10-13 | Owner อนุมัติ exact C0 profile (“โอเค ตามนั้น”); ปิด W03 หลังตรวจ contract/HTTP/lifecycle/DPAPI gates, restart supervisor-managed API/Gateway บน current build และยืนยัน production API ready ด้วย D: CurrentUser DPAPI store; เพิ่ม W03 cutover JSON/log/PID/hash evidence; W03 CLOSED, W04 เริ่มหลัง Owner เลือก recovery failure model และ key custody |
