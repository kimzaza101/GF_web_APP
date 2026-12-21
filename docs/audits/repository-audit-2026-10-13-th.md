# วิเคราะห์สถานะ Repository: AI Personal Secretary

ตรวจวันที่ 13 ตุลาคม 2026 เวลา 11:52 ICT เป็นต้นไป • Workspace `D:\GF_web_APP`

## 1. ข้อสรุป

Repo นี้มีระบบเลขานุการส่วนตัวที่พัฒนาไปถึง **ต้นแบบ Rev4 ที่รวม Client, System, AI Core และ encrypted relay ได้แล้ว** มีการทดสอบโมเดลจริงร่วมกับ System บนข้อมูลจำลอง และมีหลักฐานการอ่านข้อมูลผ่าน Production Web/Android บางเส้นทาง แต่ยังไม่ผ่านการตรวจรับทั้งระบบสำหรับข้อมูลเจ้าของจริงหรือ release สุดท้าย

จุดแข็งคือแยก System ซึ่งคุมข้อมูลและสิทธิ์ ออกจาก AI Core ซึ่งเสนอแผนและสร้างคำตอบได้ชัดเจน งาน CRUD ไม่จำเป็นต้องรอ AI ระบบมีฐานข้อมูลเข้ารหัส, device sessions, execution ledger, receipt, cancellation และ tests จำนวนมากแล้ว งานที่เหลือส่วนใหญ่เป็นการปิดวงจรใช้งานจริง การกู้คืนข้อมูล และการรับรองคุณภาพ/ความปลอดภัย มากกว่าการเริ่มสร้างโครงใหม่

มีข้อบกพร่องที่ทำซ้ำได้: เมื่อเปิด Audio ให้ Gateway การสร้างแอปล้มด้วย `ReferenceError: LiveSpeechProvider is not defined` แม้ root CI ผ่านทั้งหมด นอกจากนี้เอกสารสถานะบางแห่งยังบอก G08–G12 ผ่านหรือ P08 ถูกพัก ทั้งที่หลักฐานล่าสุดบอก P08 กำลังดำเนินงานและ gates เหล่านี้ยังไม่ผ่าน

ไม่ให้เปอร์เซ็นต์ความสำเร็จรวม เพราะแผนเก่า, Rev4, production acceptance และงานเสริมมีขอบเขตต่างกัน การนับจำนวนไฟล์หรือจำนวน tests ไม่ใช่สัดส่วนความพร้อมใช้งาน

## 2. ขอบเขตและวิธีอ่านผล

ตรวจ working tree ปัจจุบันทั้ง tracked/untracked source, root scripts, Client routes, API registration, SQLite schema, grants/executor, Gateway pipeline, relay, TTS, contracts, ADR และรายงานหลักฐานล่าสุด ไม่ได้ยึด HEAD หรือ README เพียงอย่างเดียว

การตรวจครั้งนี้ทำสิ่งต่อไปนี้จริง:

- รัน `npm run ci`: format, lint, typecheck, builds, tests **422/422**, health/readiness/SQLite smoke ผ่าน
- รัน Gateway unit/Rev4 endpoint/legacy worker tests เพิ่มเติม **14/14** ผ่าน
- รัน safe TTS suite **41/41** ผ่าน โดยใช้ mocks/synthetic fixtures และไม่รัน STT ที่อ่าน voice dataset
- ตรวจ service/storage/backup metadata ปัจจุบันแบบอ่านอย่างเดียว
- ตรวจ public Production login shell/runtime flags/bundle โดยไม่ sign in หรืออ่าน owner records
- ตรวจ SHA-256 sidecar ของหลักฐานล่าสุด 6 ไฟล์ ทุกไฟล์ตรงกัน
- ทำซ้ำ Audio startup failure โดยไม่เรียก TTS, Ollama หรือใช้ข้อมูลจริง

ไม่ได้รัน live model benchmark ใหม่ ไม่ทดสอบ authenticated UI/physical handset ใหม่ ไม่ทำ migration/cutover/restore กับฐานข้อมูลเจ้าของ ไม่แก้ application source และไม่ commit/push การ build สร้างเฉพาะ generated outputs ตาม scripts ของ repo

ใช้คำสถานะในรายงานนี้ดังนี้:

| คำ | ความหมาย |
|---|---|
| ทำแล้วและมีหลักฐานตามขอบเขต | มี implementation และหลักฐานสำหรับเส้นทางที่ระบุ |
| มีโค้ด / ผ่าน automated หรือ synthetic | มี implementation แต่ยังขาด owner-data/device/production acceptance |
| เปิดบางสภาพแวดล้อม | flag เปิดหรือมี deployment ไม่เท่ากับผ่านการตรวจรับ |
| ยังไม่ครบ | ขาด integration, policy, runtime หรือ acceptance evidence ที่จำเป็น |
| deferred | ผู้ใช้เลื่อนไปช่วงท้าย ไม่ใช่ลืมทำ |

## 3. ภาพ Git และขนาด source

Snapshot ก่อนเพิ่มรายงานนี้: branch `codex/rev4-ai-core`, HEAD `1cce67b0de1af450183b9ec0fbea69512e3cfaa7` วันที่ commit ล่าสุด 10 ต.ค. 2026 มี tracked files 650 ไฟล์ และ working tree **185 modified + 849 untracked files** เมื่อใช้ `--untracked-files=all` จำนวน untracked 658 ไฟล์อยู่ใน `docs/evidence` ส่วนที่เหลือมี source, scripts, migrations และ configuration จริง

ดังนั้น clone เฉพาะ commit ปัจจุบันจะไม่ได้ทุกความสามารถที่ตรวจในเครื่องนี้ รายงานนี้ไม่รับรองว่าทั้ง working tree ถูกส่งขึ้น remote แล้ว

| พื้นที่ | ไฟล์ source ที่นับ | บรรทัดโดยประมาณ | หน้าที่ |
|---|---:|---:|---|
| `apps/api/src` | 60 | 15,723 | NestJS System, local auth/data/runtime/executor |
| `apps/client/src/app` | 56 | 12,619 | Angular/Ionic pages/services, Audio/Live2D |
| `packages/contracts/src` | 13 | 2,370 | Zod/types/shared contracts |
| `packages/behavior-planner/src` | 13 | 1,108 | Pure TypeScript behavior planning |
| `infra/home-ai-gateway/src` | 36 | 9,185 | Node Gateway, model routing/planning/context/response |
| `infra/home-ai-worker/src` | 4 | 1,272 | encrypted relay worker และ legacy queue worker |
| `infra/tts-service/app` | 30 | 3,364 | Python TTS/STT/adapters รวม test files |
| `api` | 4 | 607 | Vercel serverless relay handlers |
| `scripts` | 122 | 35,789 | verification, tests, operations, migration/benchmark tooling |

นับเฉพาะ `.ts/.mjs/.js/.py/.ps1` ในพื้นที่เหล่านี้ รวม comments/blank lines ไม่รวม SDK, models, node_modules, outputs หรือทุก test directory ตัวเลขนี้เป็นขนาด source ไม่ใช่คะแนนคุณภาพ

Toolchain ที่ประกาศใน source: Angular 22.2.1, Ionic 9.0.6, Capacitor 8, NestJS 12.1.2, TypeScript 6.0.3, `better-sqlite3-multiple-ciphers` 13.0.3, `@supabase/supabase-js` 2.117.2 และ `@hpke/core` 1.9.0

## 4. แผนผังโครงสร้างปัจจุบัน

เส้นทางที่เลือกสำหรับแอปคือ **Vercel HTTPS + Supabase Auth/encrypted relay + outbound PC polling + local SQLCipher** ตาม ADR-0010 ส่วน direct loopback ใช้พัฒนาในเครื่องได้

```mermaid
flowchart TB
  U["ผู้ใช้: Web / PWA / Android"] --> C["Angular + Ionic + Capacitor<br/>UI และ device session"]
  C -->|"ยืนยันตัวตน"| AUTH["Supabase Auth"]
  C -->|"HTTPS + HPKE ciphertext"| V["Vercel relay API"]
  V --> Q["Supabase encrypted relay jobs<br/>TTL / lease / retry / owner scope"]
  W["PC outbound relay worker"] -->|"poll / complete"| Q
  W -->|"ถอดรหัส + ตรวจ path"| S["NestJS System<br/>สิทธิ์ / sessions / runs / executor"]
  C -.->|"direct local development"| S
  S --> DB[("SQLCipher SQLite บน D:<br/>ธุรกิจ / chat / receipts / Memory / files")]
  S -->|"R4-IPC v0.2 + signed grant"| CORE["Node Gateway: AI Core"]
  CORE -->|"proposal / search / receipt"| S
  CORE --> O["Ollama: โมเดล local<br/>ครั้งละหนึ่งโมเดล"]
  DB --> B["Encrypted backup / DPAPI<br/>independent recovery ยังไม่ครบ"]
  CORE -.-> T["TTS / Audio<br/>ปิดอยู่; startup bug พบแล้ว"]
  C --> L["Behavior + Live2D<br/>debug ผ่าน; Chat ใหม่รอตรวจภาพจริง"]
  S -.-> P["Calendar / Gmail / Drive / Moodle<br/>มี read-only adapters; accounts deferred"]
```

- PC เป็นผู้ถือข้อมูลธุรกิจถาวรและผู้อนุญาตการกระทำ AI Core ไม่เปิดฐานข้อมูลโดยตรง
- Supabase ยังเป็น dependency สำหรับ Auth และ remote relay จึงไม่ใช่ระบบที่ทำงานออฟไลน์ครบทั้งแอป
- ciphertext กับ metadata ของ queue อยู่บน cloud; อย่าตีความว่าไม่มีข้อมูลใดออกจากเครื่อง
- Tailscale ยังมีใน diagnostics/operations แต่ไม่ใช่ app ingress หลักของเส้นทางที่เลือกแล้ว
- Node-RED/PGMQ/n8n เป็นโครงและหลักฐานจากเส้นทาง P07 เดิม ไม่ใช่ orchestrator หลักของ Rev4

โครงโฟลเดอร์ที่ควรใช้เป็นแผนที่อ่าน repo:

```text
D:\GF_web_APP
├─ apps/client             Client Web/PWA/Android + Live2D + AudioQueue
├─ apps/api                System: สิทธิ์ ข้อมูล sessions runs executor
├─ api/relay               Vercel Auth/HPKE relay handlers
├─ packages/contracts      R4-IPC v0.2 / data / events / audio schemas
├─ packages/behavior-planner  state/emotion/gesture policy แบบ TypeScript
├─ infra/home-ai-gateway    AI Core + Ollama provider + planners
├─ infra/home-ai-worker     outbound encrypted relay + legacy worker
├─ infra/tts-service        TTS/STT/F5 service และ tests
├─ infra/supabase           config + SQL migrations 11 ไฟล์
├─ infra/node-red, n8n      เส้นทางเดิม/ทางเลือก
├─ scripts                 CI tests, diagnostics, backup, migration, benchmarks
├─ model, third_party      Sparks assets / Live2D SDK
├─ docs                    ADR / contracts / plans / evidence / audit
├─ .local-data             ข้อมูล local เข้ารหัส (ไม่เปิดเนื้อหาใน audit)
└─ .cache                  generated outputs / test fixtures / logs
```

## 5. ทำอะไรแล้ว และอะไรยังไม่ครบ

| ระบบ | ทำแล้ว | หลักฐานและขอบเขต | งานที่เหลือ |
|---|---|---|---|
| Workspace/CI | npm workspaces 4 packages, lockfile, build/typecheck/lint/format, GitHub workflow | CI ใหม่ 422/422 ในเครื่องนี้ | บันทึก working tree ให้ clone/release ทำซ้ำได้; ไม่ได้ตรวจผล GitHub Actions สด |
| Auth/Profile | Supabase Auth, login/reset, public-signup gate, profile timezone/locale | G02 เดิม + current source/tests | fresh Owner login/expiry/rotation ครบเส้นทาง Rev4 |
| Tasks | create/list/update/complete/delete, optimistic version, idempotency, local+legacy backend routing | G03 เดิม + local API tests | owner-data remote write/retry/reload acceptance |
| Calendar/Notes | calendar/timezone/date semantics, event CRUD, Notes CRUD/search | G04 + current source/tests | remote writes, network switch และ source-to-local migration ที่ไม่ว่าง |
| Local System DB | schema **v7**, SQLCipher, WAL, foreign keys, secure_delete, transactional migration; FTS5 | encryption/schema/HTTP tests + healthy live metadata | independent recovery, reviewed deletion/restore replay, full R2 |
| Device pairing | 6-digit one-time pairing, owner/device binding, refresh rotation/replay refusal, revoke/list sessions | local integration + prior paired Web/phone read path | fresh physical login/pairing, key lifecycle/custody และ release acceptance |
| Chat/run persistence | conversations/messages/runs/events/receipts, idempotent submission, history selection, cancel, SSE cursor/resume | local System/Gateway tests + latest synthetic model route | full Owner remote multi-turn/interrupt/reconnect; C0/G08 |
| AI Core | rules-first hybrid intent router, fast/deep planner, receipt-based replan, context budget, Thai persona, policy guard | live synthetic P08; Router 80/80; composite 4/4 | D05/model selection, Owner-reviewed Thai semantics/safety |
| Read-only tools | today's agenda/tasks/events, exact capability/arguments, per-run budget and durable ledger | signed System HTTP execution + local/synthetic tests | final G09A/production negative-case acceptance |
| AI business writes | `WriteToolExecutor` supports tasks/events/notes; confirmation action hash helpers | isolated executor/confirmation tests | **ยังไม่ต่อเข้าวงจร Chat→grant→System write**; review/confirm UI + persisted confirm/execute workflow; G09B |
| Memory | SQLCipher items/FTS/vectors, owner opt-in search/capture, STORE/UPDATE/IGNORE, source binding, expiry/deletion | latest synthetic 512D M01: Recall@5 19/19, top-1 17/17, empty negatives 4/4 | Owner semantic/privacy/deletion/restore acceptance; M01/D19 ยังไม่ผ่าน |
| Files/Document RAG | encrypted BLOBs, bounded 32 KiB relay upload chunks, hashes/quotas/TTL; text/PDF extraction, chunks, FTS5, bounded citations | source + synthetic System/Gateway tests; production UI flags เปิด | remote binary download, long real-document/citation acceptance, OCR, malware scanning, recovery/deletion policy |
| Live2D | Sparks loader, 9 motion groups/12 expressions, cleanup/fallback, CharacterController, pure TS Behavior Planner | G05/G06/GBP reports; latest Chat source/build/tests | Chat opt-in stage ใหม่ยังไม่มี authenticated visual acceptance; actual streamed audio lip-sync; distribution rights |
| Reminders | paired local API, create/listDue/fired/cancel, foreground notice, native scheduled notifications | local/frozen-time/native-wrapper source tests | physical notification delivery, background/reboot/time/permission cases; AI reminder tool ยังไม่อยู่ใน grant |
| Audio/TTS | FastAPI/F5 adapters, sentence chunks, cache, audio publishing/download chunks, playback queue/RMS mouth control | safe TTS 41/41 ใหม่; Core/audio fixtures | Gateway Audio startup bug, live integrated browser/phone playback, interruption/lip-sync and resource acceptance |
| STT | Python Whisper engine/studio/transcription tooling | source exists | ไม่พบ Client microphone/STT input workflow ที่ต่อกับ Chat; safe audit ไม่รัน owner voice samples |
| Provider plugins | Calendar read, Gmail/Drive metadata, Moodle assignments, gated owner/provider config, async receipt ledger | mocks + synthetic upstream checks | real accounts/credentials/E2E **deferred โดยผู้ใช้**; connector write operations ไม่มี |
| Resilience/Ops | readiness separate from AI, supervisor, restart/cancel/resource guards, storage/backup/ACL tooling | automated tests + current services/storage/backups | production soak/fault/recovery/network/power-loss acceptance; G11 |
| Release/Android/PWA | static Vercel app, SW/manifest build, debug APK, unsigned release build + optional signing wiring | public shell/config 200; historical SW 52/52; prior scoped phone reads | owner-held signed release, fresh device acceptance, authenticated offline restart, licenses; G12 |

### UI ที่มีจริงใน source

`/home`, `/chat`, `/tasks`, `/calendar`, `/notes`, `/memory`, `/files`, `/settings` พร้อม Auth routes และ `/debug/live2d` เป็น components จริง ไม่พบ route ที่ใช้ `page-placeholder.component.ts` แล้ว แม้ไฟล์ placeholder ยังอยู่

Home แสดงนัดหมายใกล้ถึงและบันทึกล่าสุด; Chat มีเลือกบทสนทนา/บทสนทนาใหม่/ลบ/interrupt และตัวละครแบบ opt-in; Settings มี profile/device pairing/session administration ส่วน Memory/File UI ขึ้นกับ config การอ่าน template นี้ไม่ใช่ screenshot หรือ visual acceptance ใหม่

## 6. แผนผังการทำงาน AI Core

```mermaid
flowchart TB
  I["ข้อความ + history + owner/device context"] --> S["System: validate / persist / ออก signed RunGrant"]
  S --> N["InputNormalizer"]
  N --> R["Rules + Qwen3 1.7B Router<br/>ไม่มีอำนาจ execute tool"]
  R -->|"คุยทั่วไป"| C["ContextComposer + policy/affect"]
  R -->|"อ่านข้อมูล"| F["Qwen3.5 4B Fast Planner"]
  R -->|"หลายขั้น/เงื่อนไข"| D["Qwen3.5 9B DeepPlanner"]
  F --> P["Typed ToolProposal"]
  D --> P
  P --> E["System executor<br/>ตรวจ grant / scope / budget / owner / retry"]
  E --> T["System-authored ToolReceipt"]
  T -->|"replan ตาม receipt ที่สำเร็จ"| D
  T --> C
  M["Memory / Document snippets<br/>opt-in + signed scope + untrusted text"] --> C
  C --> PE["Typhoon2 8B Persona<br/>plain-text response / deterministic read reply"]
  PE --> EV["typed text.delta / behavior.intent / completed events"]
  EV --> UI["System persists → Client"]
  EV -.-> A["sentence TTS → AudioQueue → mouth amplitude<br/>ปิดอยู่และยังไม่ตรวจรับ"]
  EV -.-> MM["หลัง response.completed:<br/>policy-gated Memory candidate/store"]
```

โมเดลนี้เป็น profile ที่ใช้ qualification ปัจจุบัน ไม่ใช่ production model ที่รับรองแล้ว Standard context 8192, Router 2048, Memory extraction 4096 และจำกัดโมเดล/inference ทีละหนึ่ง มี RAM/VRAM guards แยกตอนโหลดและตอน resident inference

คำสั่ง business write จาก AI ยังถูกกันออกจาก grants ปัจจุบัน ถึงแม้ manual UI CRUD และ `WriteToolExecutor` ทำได้แล้ว ไม่มีหลักฐานว่า “เพิ่มงานด้วยแชต” ครบวงจรผ่าน confirmation และบันทึกจริง

## 7. แผนผังสถานะ phases/gates

```mermaid
flowchart TB
  A["P00–P06 / G00–G06<br/>ปิดตามหลักฐานของแต่ละ phase"] --> B["P07 / G07<br/>ผ่านเฉพาะ hosted synthetic tool-free queue เดิม"]
  B --> C["P08: IN PROGRESS<br/>chat + live model/System บน synthetic data ผ่าน<br/>G08 ยัง NOT PASSED"]
  C --> R["R2 / C0 / D05 / M01<br/>กู้คืนข้อมูล + contract + model/Memory acceptance ยังเปิด"]
  R --> T["P09A/B<br/>read path/executor มีแล้ว<br/>AI write + confirmation E2E ยังไม่ครบ"]
  T --> N["P10A/B<br/>run SSE + reminders/notifications มี code<br/>business realtime + physical delivery ยังไม่รับรอง"]
  N --> Q["P11<br/>resilience/security tests มีแล้ว<br/>full production acceptance ยังไม่ครบ"]
  Q --> Z["P12<br/>build/deploy/debug APK มีแล้ว<br/>signed release/offline/license/final gates ยังไม่ครบ"]
```

ลูกศรนี้แสดงลำดับตรวจรับตามแผน ไม่ได้หมายความว่า downstream code ยังไม่มี หรือห้ามอ่าน source ของ phases หลัง P08 ตัวเลข G08–G12 ที่ผ่านในแผนเดิมขัดกับหลักฐาน Rev4 ล่าสุด จึงไม่ใช้เป็น current acceptance

## 8. ประเด็นที่พบจากการตรวจ

### F01 — Audio เปิดแล้ว Gateway เริ่มไม่ได้ (ความสำคัญสูงสำหรับ Audio)

ที่ [Gateway app](D:/GF_web_APP/infra/home-ai-gateway/src/app.mjs:94) ใช้ `new LiveSpeechProvider(...)` แต่ไม่มี import หรือ declaration ของชื่อนี้ในไฟล์ การเรียก `createGatewayApp(loadConfig({ LOCAL_AUDIO_ENABLED: 'true', LOCAL_TTS_AUTH_TOKEN: 'synthetic-test-token' }))` ทำให้เกิด `ReferenceError: LiveSpeechProvider is not defined` ก่อนมี network call

มี `LiveSpeechProvider` implementation จริงแยกไฟล์อยู่ แต่การ wiring ใน Gateway ขาด import ปัจจุบัน Audio=false จึงไม่กระทบ text-only branch หลักที่ตรวจ การแก้ควรเพิ่ม import ที่ถูกต้องแล้วทดสอบ factory ใน Audio-on mode พร้อม synthetic TTS/authorization/cancellation ไม่ใช่เพียงทดสอบ class แยก

พบอีก fallback reference ที่ไม่ประกาศคือ `MEMORY_EMBEDDING_DIMENSIONS` ใน `app.mjs:75` แต่ config ปกติบังคับ model key ให้มีขนาดที่ resolve ได้อยู่แล้ว จึงไม่รายงานว่าเป็น crash ในเส้นทางที่ยืนยันปัจจุบัน ควรแก้หรือปฏิเสธ invalid config อย่างชัดเจนในการ cleanup เดียวกัน

### F02 — CI ขอบเขตไม่ครอบคลุมทั้ง runtime

root `lint` ตรวจ `api`, Client/API/contracts/behavior และ scripts แต่ไม่ครอบคลุม `infra/home-ai-gateway/src`, worker source หรือ Python TTS root `format:check` ตรวจเฉพาะ worker files บางไฟล์ ไม่ตรวจ Gateway source ทั้งหมด root tests เลือก 62 files โดยมี Gateway suites 4 ไฟล์ไม่อยู่ในรายการ ได้แก่ `gateway-unit`, `rev4-gateway`, `models-layer`, `gateway-live`

audit นี้รันสอง suite แรกและ legacy worker เพิ่มได้ 14/14 ไม่รัน live suite ที่เรียก shared models และไม่รัน `models-layer` เพิ่ม TTS มี command แยกและไม่อยู่ใน root CI การผ่าน 422/422 จึงครอบคลุมชุดที่เลือกไว้ ไม่พิสูจน์ทุก combination ของ feature flags โดยเฉพาะ Audio-on startup

### F03 — สถานะเอกสารขัดกันและค้นหาคำว่า PASSED แล้วสรุปผิดได้

- [แผนหลัก](D:/GF_web_APP/AI_Secretary_Execution_Plan_TH.md:5) ยังบอก private overlay/P08 hold ทั้งที่ทิศทางถูกเปลี่ยนและ implementation ถูกปล่อยแล้ว
- แผนหลักบรรทัด 511, 527, 537, 553, 563, 579, 599 ยังประกาศ G08/G09A/G09B/G10A/G10B/G11/G12 ผ่านจาก checks บางส่วน
- `docs/evidence/P08/report.md` ยังมี inventory เก่าที่บอกไม่มี persisted chat/API และ Chat เป็น placeholder ทั้งที่ source ปัจจุบันมีครบ
- README ตอนต้นยังยึด checkpoint 12 ต.ค. 19:56 ทั้งที่ handoff มีหลักฐานถึง 13 ต.ค. 11:42
- “final report / 100%” เก่ายังอยู่ แม้มี supersession banner และข้อจำกัดเพิ่มแล้ว

ควรมี current-state index เดียวที่ระบุ implementation, verification, acceptance และ artifact ล่าสุดเป็นคนละช่อง แยกรายงานประวัติศาสตร์จาก current status แทนการต่อท้าย checkpoint จำนวนมากในไฟล์เดิม

### F04 — Remote relay ยัง buffer SSE; อย่าเหมารวมว่า token stream ถึงมือถือแล้ว

direct local path ส่ง SSE และ Client มี parser/resume จริง แต่ [relay worker](D:/GF_web_APP/infra/home-ai-worker/src/relay-protocol.mjs:244) รอ `readTextBounded(response, ...)` จนได้ body แล้วจึงส่ง encrypted result ส่วน [Client relay](D:/GF_web_APP/apps/client/src/app/core/relay-network.service.ts:207) รอ job=`succeeded` และสร้าง `Response(result.body)` ที่บรรทัด 245

จึงมี streaming ภายใน Core→System/direct Client แต่ remote client รับชุดผลลัพธ์ที่ buffer แล้ว ไม่มีหลักฐานจาก implementation นี้ว่าทุก token มาถึงมือถือทันที ควรออกแบบ bounded event batches/cursor หรือ transport ที่เหมาะกับ streaming แล้ววัด first-token latency/interrupt บน remote จริงโดยรักษา encryption และ idempotency

### F05 — AI writes เป็น primitives ยังไม่ใช่ความสามารถของ Chat

`WriteToolExecutor` ถูก register ใน AppModule แต่ source references ที่พบไม่มีการเรียกใช้จาก `Rev4SystemPortController` หรือ run pipeline grants ปัจจุบันให้เฉพาะ reads/Memory/documents/audio และ provider reads ที่ผ่าน gate `write-confirmation-hash.ts` มี helpers/tests แต่ไม่ได้เป็น persisted approval workflow หรือ review UI สำหรับ business writes

manual Tasks/Events/Notes CRUD เป็นความสามารถคนละเส้นทาง ควรทำ confirmation lifecycle, exact payload/version binding, run-step idempotency, partial success และ real Thai date/time parsing/evaluation ก่อนประกาศ G09B

### F06 — Working tree กับ Production build เป็นคนละ snapshot

public Production fetch เวลา 11:51 ICT ได้ `main-O7FQKGJK.js` (1,968,085 bytes, SHA-256 `2723f38bf781f9e984a4e2eeb8a8da1f232a3bf34fe75d9fd9f15d5abd450d4a`) ส่วน fresh local CI build ได้ `main-5ZKTD5Y4.js` Public bundle ไม่พบ literal ปุ่ม Chat Live2D ใหม่ การไม่พบ string เพียงอย่างเดียวไม่พิสูจน์ทุกพฤติกรรม UI แต่ยืนยันว่าบันเดิลไม่ใช่ byte-identical snapshot เดียวกัน

Production flags ตรวจสด: local data, relay=true, Memory/files/document RAG=true, Audio=false, public signup=false ส่วน local build ที่สร้างจาก config ในเครื่องมี relay/Memory/files/RAG/Audio=false ทั้งหมด ห้ามนำผลทดสอบ config หนึ่งไปอ้างว่าอีก environment เปิดหรือพร้อมใช้แล้ว

### F07 — Offline, recovery และ release เป็นช่องว่างสำคัญ

Client แสดง offline banner และบอกว่า request ที่ล้มเหลวไม่ถูกเก็บคิวในเครื่อง เป็นการแสดง degraded state ไม่ใช่ offline-first write queue ระบบยังต้องพึ่ง PC สำหรับข้อมูลและ inference หลัก มี Service Worker assets/hash evidence แต่ authenticated offline restart และ network switch จริงยังเปิด

DPAPI backups กู้คืนใน Windows account เดิมได้ตามหลักฐานบางส่วน แต่ไม่ใช่ independent key custody เมื่อเครื่อง/account เดิมเสีย R2 ล่าสุดย้ายเฉพาะ Owner profile 1 แถว ไม่มี Tasks/Events/Notes ให้พิสูจน์ non-empty migration การ restore/replay deletion ต้องตรวจ schema ปัจจุบันและข้อมูลรูปแบบ production อีกครั้ง

### F08 — Performance/maintenance ที่ควรวางแผน

fresh build initial JS/CSS raw รวม **2.09 MB** (estimated transfer 391.43 kB), main 1.97 MB routes import page components แบบ eager แม้ Live2D SDK/model loading จะ lazy อยู่แล้ว ควรวัดบน handset/network จริงก่อนเลือกแบ่ง route chunks

Memory vector retrieval เป็น bounded exact cosine scan ใน SQLCipher (จำกัด 5,000 items/owner) และ Document RAG ใช้ FTS5 จึงยังไม่มี vector index สำหรับ corpus เอกสารใหญ่ นี่เป็น prototype design ที่ชัดเจน ควรวัด latency/quality ตามขนาดเป้าหมายก่อนเพิ่มฐานข้อมูลหรือ vector engine

มี non-fatal `MODULE_TYPELESS_PACKAGE_JSON` warning ใน Node tests และ Starlette/httpx deprecation warning ใน safe TTS suite ไม่ทำให้การตรวจครั้งนี้ fail

## 9. หลักฐานสำคัญ

| หลักฐาน | ผลที่ยืนยัน | สิ่งที่ไม่ยืนยัน |
|---|---|---|
| Fresh root CI ของ audit | 422/422, format/lint/types/build/health passed | physical UI, live model quality, deployment equivalence |
| Extra Gateway/worker suite | 14/14 mocks/synthetic endpoint/lifecycle | shared live Ollama หรือ full production relay |
| Safe Python TTS suite | 41/41 | เสียงจริง/quality/listening/phone playback/STT dataset |
| P08 artifact 13 ต.ค. 11:31–11:35 | real models + isolated synthetic SQLCipher/System, read/replan/no-tool 10/10, automatic Memory/vector/injection path | Owner production workflow หรือ G08 acceptance |
| D05 artifacts 13 ต.ค. 11:35–11:37 | composite Gateway 4/4, Router 80/80, automatic GPU placement, one model at a time | production model selection; standalone 9B rerun |
| M01 active 512D threshold .35 | synthetic Recall@5 19/19, positive top-1 17/17, empty negatives 4/4 | Owner Thai semantic/privacy acceptance; planned alternate embedding target |
| Live metadata 11:49 ICT | API/Gateway respond, overlay online, storage ok, 8 fresh backups; RAM 14.00 GiB, VRAM 12,676 MiB, D: 8.95 GiB | DB content correctness, rollback, owner key custody |
| Public Production check 11:51 ICT | shell/config/bundle HTTP 200 และ flags ที่ระบุ | sign-in, pairing, business writes, SW install/offline |
| Prior Android read-only relay | existing paired debug app read/reload และ simulated offline/online recovery ตาม report | fresh password login, signed release, real network switch, full offline restart |
| Prior R2 profile merge/restore | owner-profile-only mechanics, integrity/FK/session/conversation preservation | non-empty business cutover, independent recovery/deletion replay |

SHA-256 sidecar ตรงกันทั้ง 6 artifacts ที่เลือก เป็นการตรวจความสอดคล้องไฟล์ ไม่ใช่การทำซ้ำ benchmark หรือรับรองความครบของ test design

หลักฐานอ่านต่อ:

- [Current handoff](D:/GF_web_APP/docs/agent-handoff.md)
- [P08 report](D:/GF_web_APP/docs/evidence/P08/report.md)
- [D05 report](D:/GF_web_APP/docs/evidence/D05/report.md)
- [R2 gate status](D:/GF_web_APP/docs/evidence/R2/gate-status-20261009.md)
- [C0 System checklist](D:/GF_web_APP/docs/evidence/REV4/system/c0-draft-status.md)
- [ADR-0010 relay architecture](D:/GF_web_APP/docs/adr/0010-vercel-supabase-pc-relay.md)
- [Normal Chat Live2D integration evidence](D:/GF_web_APP/docs/evidence/REV4/system/system-chat-live2d-integration-20261013T1120-ict.md)

## 10. งานที่ควรทำต่อเป็นลำดับ

1. **ทำ source/status snapshot ที่ทำซ้ำได้**: review working tree แยก source/evidence/secrets แล้ว commit เฉพาะไฟล์ที่ตั้งใจ; รวม current implementation/acceptance index และแก้ข้อความ gate ที่ขัดกัน ต้องมี commit/build/config/artifact mapping ไม่ใช่เพียง commit hash ของโครงเก่า
2. **แก้ Audio startup และขยายตรวจ runtime wiring**: factory Audio-on/Audio-off, calibrated vector profile, TTS unavailable/cancel/error paths; ตรวจ Gateway/worker/TTS ใน CI ที่แยก live tests ออกชัดเจน
3. **ปิด C0 และ R2**: freeze v0.2 contract/event/limits/key policy; recovery ใน environment แยกพร้อมกุญแจที่ไม่พึ่ง account เดิม; non-empty reconciliation, rollback, deletion replay และไม่ dual-write
4. **ตรวจ Owner flow จริง**: fresh Web/physical Android login→pair→read→chat→cancel→reload→token expiry/revoke→network switch; แยก auth, relay, data, AI, visual และ hardware evidence
5. **ตรวจคุณภาพ AI/Memory**: Owner-reviewed Thai cases, exact model/digest/profile, injection/wrong-owner/false success, real retrieved context; รับรอง D05/M01 ก่อนเรียก production-qualified
6. **ปิด Audio/Live2D และ offline/release**: เสียงจริงบนอุปกรณ์, mouth sync/interrupt/resource ceilings, authenticated SW restart, release signing/key custody/config และ model/SDK distribution terms
7. **ต่อ AI write อย่างมี confirmation**: UI review + explicit approval + persisted exact action binding + idempotent System executor + version conflicts/fault/partial success; เปิดเฉพาะ tool ที่ผ่าน G09B
8. **เชื่อม provider accounts ในช่วงท้ายตามลำดับที่ผู้ใช้กำหนด**: Calendar/Moodle/Gmail/Drive read-only account E2E แล้วรับรอง notification/background และ production soak/release gates

ควรเก็บ Angular/Ionic/Capacitor, domain/date contracts, local encrypted System, paired auth, shared schemas, signed read executor, receipts, Node Core, pure Behavior Planner และ asset lifecycle ที่มีหลักฐานแล้ว สิ่งที่ควรเปลี่ยนคือ runtime wiring ที่เสีย, status/CI coverage, remote streaming transport, confirmation integration และ recovery/release workflow การ rewrite ทั้งโครงการยังไม่มีเหตุผลจากหลักฐานที่ตรวจ

## 11. ไฟล์ประกอบ audit

- [Machine-readable snapshot](D:/GF_web_APP/docs/audits/repository-audit-2026-10-13-snapshot.json)
- [Raw CI log](D:/GF_web_APP/.cache/repo-audit-20261013/ci.log)
- [Extra Gateway/worker log](D:/GF_web_APP/.cache/repo-audit-20261013/gateway-worker-extra.log)
- [Safe TTS log](D:/GF_web_APP/.cache/repo-audit-20261013/tts.log)

Raw logs อยู่ใน ignored `.cache` snapshot ที่แนบใน `docs/audits` เก็บผลและ hashes โดยไม่มี secrets/Owner content รายงานนี้เป็น audit ไม่ได้ปลด gate, deploy หรืออนุมัติ migration/production data use
