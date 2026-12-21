# สรุปภาพรวมสถาปัตยกรรมระบบ: AI Personal Secretary

> **Archived 2 November 2026:** This is the preserved pre-refresh overview. Use [the current overview](../../project-overview.md) and [master plan](../../../AI_Secretary_Master_Plan_Latest_TH.md) for current status.

> **สถานะเอกสาร:** อัปเดตล่าสุด 2026-10-12 (Asia/Bangkok) • **Workspace:** `D:\GF_web_APP` • **Active Branch:** `codex/rev4-ai-core`
> **วัตถุประสงค์:** เอกสารหลักสำหรับทีมพัฒนาและ Coding Agents เพื่อใช้อ้างอิงภาพรวมสถาปัตยกรรมทั้งระบบ (End-to-End System Architecture), การเชื่อมต่อระหว่าง Component, ความคืบหน้าของแต่ละ Phase/Gate, การตัดสินใจสำคัญทางสถาปัตยกรรม (ADRs) และข้อกำหนด Boundary Rules

---

## 1. ภาพรวมสถาปัตยกรรมทั้งระบบ (End-to-End Architecture)

โครงการ **AI Personal Secretary with Virtual Companion** เป็นระบบเลขานุการ AI ส่วนบุคคลแบบ Local-first & Hybrid Cloud ใช้งานได้ทั้งบน **Web Browser** และ **Mobile (Android APK)** มีตัวละครเสมือน Live2D ทำหน้าที่เป็นผู้ช่วยโต้ตอบ จัดการข้อมูลจริงของผู้ใช้ (Tasks, Calendar Events, Notes) ด้วยภาษาไทยผ่าน Tool Calling ที่มีการตรวจสอบสิทธิ์และข้อมูลอย่างรัดกุม

**Current user-selected direction (2026-10-12):** the Home PC remains the AI/runtime host and local data plane. Web/PWA/mobile traffic uses Vercel HTTPS + Supabase Auth/encrypted relay + outbound PC polling to the NestJS System and local SQLite (ADR-0010); this supersedes Tailscale as app ingress. Node Gateway remains the single Core orchestrator (D21). The authenticated Production Web read-only relay route passed once after Owner pairing. Production was last checked at 10:50 ICT and still served the older Client bundle; publication approval and fresh Owner pairing/reload acceptance remain pending. The local Client/PWA candidate builds; latest root `npm run ci` passes **386/386 tests**, format, lint, typechecks, production Client/API builds, and health/readiness smoke. Current live diagnostics show API/Gateway responding, SQLCipher/storage healthy, four fresh backups, and private overlay online. D05/M01 remain blocked by **4.50 GiB available RAM**, below the 8 GiB start reserve; no production model is selected. The live Gateway context is standard 8192, Router 2048, Memory extraction 4096. Read-only Calendar, Gmail metadata, Drive metadata, and Moodle connectors are implemented behind explicit signed owner-bound grants and remain disabled by default; integration evidence uses synthetic/mock provider responses. C0/P08/G08–G12/R2 are not accepted. Physical Android and independent recovery custody remain open. Keep PC API, Core/Gateway, Ollama, database, and executor private; Tailscale is operator connectivity only. See [ADR-0007](../../adr/0007-ai-run-execution-contract.md), [ADR-0008](../../adr/0008-pc-first-data-and-memory.md), [ADR-0010](../../adr/0010-vercel-supabase-pc-relay.md), [current System evidence](../../evidence/REV4/system/c0-draft-status.md), [current AI Core evidence](../../evidence/REV4/ai-core/c0-draft-status.md), and the [Memory V1 contract](../../contracts/personal-memory-v1.md).

The architecture diagram below records the existing P04/P07 implementation baseline, including its historical G07 Home-pull queue. Rev4's current target path is Vercel HTTPS/Supabase encrypted relay → outbound PC worker → NestJS System → local SQLite. The read-only Production Web route has passed once; this does not close session continuity, mobile, write, or recovery gates. Do not read the P04/P07 diagram as proof of the complete Rev4 deployment.

### 1.1 แนวคิดการแบ่งเลเยอร์ (P04/P07 baseline และ Rev4 target)

รายละเอียด Cloud/Home-pull ด้านล่างคือ implementation baseline ของ P04/P07. Rev4 ใช้ Vercel HTTPS + Supabase encrypted relay และให้ PC poll outbound ไปยัง NestJS System ตาม ADR-0010; G07 queue evidence ยังคงเป็นผลเฉพาะ P07:

1. **User Edge Device Layer (อุปกรณ์ผู้ใช้):** ทำหน้าที่เป็นหน้าตา ร่างกาย และเสียงของ AI
   - UI Shell: Ionic 9 + Angular 22 + Capacitor 8
   - Character Controller: ควบคุมอารมณ์ 6 รูปแบบ, เล่น Motion, สลับสถานะ (Thinking/Speaking/Idle)
   - Behavior Planner: Pipeline คำนวณพฤติกรรมและการตอบสนองแบบ Pure-TypeScript
   - Live2D Engine: Cubism Web SDK 5-r.5 แสดงผลโมเดล "Sparks" (9 motions, 12 expressions)
   - Audio & Lip Sync: AudioQueueService (FIFO Queue) + LipSyncService (คำนวณการขยับปากจากสัญญาณเสียง)
2. **Cloud Application & Data Layer (คลาวด์):** ดูแลเรื่องระบบ ข้อมูล และความปลอดภัย
   - NestJS API Server (:3001 ใน Dev): ปัจจุบันตรวจ JWT และจัดการ Core CRUD กับ Supabase; Rev4 target ย้าย System API ไป PC และรับ client เฉพาะผ่าน private overlay (ADR-0009)
   - Supabase Stack (PostgreSQL 17, GoTrue Auth, Realtime): ปัจจุบันเก็บ business rows ด้วย RLS; Auth/queue/control/relay roles หลัง D03/D04 amendment ยังต้อง reconcile
   - Supabase Queues (ADR-0006): G07 implementation ใช้ Home PC poll งานผ่าน outbound HTTPS; คงหลักฐานนี้เป็น P07 history จนมี cutover decision แยก ไม่ใช่ Rev4 client request path
3. **Home AI Server Layer (คอมพิวเตอร์ที่บ้าน):** ทำหน้าที่เป็นสมอง AI ประมวลผล Local LLM บน GPU
   - Home Queue Worker: Node-RED ดึง Job จาก Supabase Queues ผ่าน HTTPS ขาออกสำหรับ G07; Rev4 target ให้ NestJS System รับ client ผ่าน private overlay โดยไม่ expose Core/model/DB/executor
   - Home AI Gateway (:3002): Standalone Node.js ESM Gateway ตรวจสอบความปลอดภัย ควบคุม Concurrency (1 งานต่อครั้ง) และรัน Dual-Model Architecture v1
   - Local LLM Runner (Ollama บน :11434, loopback): D05 ยืนยัน Vulkan GPU inference แยกบนพอร์ต `11435` เท่านั้น; ตอน benchmark service เดิม `11434` รายงานโมเดลที่โหลดอยู่เป็น CPU placement. CUDA runner ยังล้มบน sm_120; candidate/profile ยังไม่ถูกเลือก เพราะ D05 ไม่มีรุ่นผ่าน fixture ดู `docs/evidence/D05/report.md`
   - Local TTS Service Draft (:8090): FastAPI สำหรับสร้างเสียงภาษาไทย (F5-TTS Thai / Vachana)

---

### 1.2 แผนภาพสถาปัตยกรรมระบบ (System Architecture Diagram)

```text
+---------------------------------------------------------------------------------------------------+
|                                      USER EDGE DEVICE LAYER                                       |
|  [ Ionic 9 + Angular 22 + Capacitor 8 ]                                                           |
|    |-- Feature Pages: Tasks (CRUD/Filters), Calendar (Month/Agenda), Notes (Search), Settings     |
|    |-- Live2D Engine: Cubism Web SDK 5-r.5 ("Sparks" Model: 9 motions, 12 expressions)           |
|    |-- CharacterControllerService: 6 Mapped Emotional States, Motion Allow-list, Lifecycle        |
|    |-- @secretary/behavior-planner: Pure-TS Pipeline (Normalize -> Blend -> Latency Profile)      |
|    |-- Audio & Voice Layer: AudioQueueService (FIFO) + LipSyncService (MouthOpen Smoothing)      |
+---------------------------------------------------------------------------------------------------+
                                         |  HTTPS (Bearer JWT / user-scoped)
                                         v
+---------------------------------------------------------------------------------------------------+
|                                      CLOUD APPLICATION LAYER                                      |
|  [ NestJS API Server ] (:3001)                                                                    |
|    |-- SupabaseAuthGuard: Verify Bearer JWT (Strict failsafe, user_id derived on server)          |
|    |-- TaskController: Bounded Cursor Pagination, Optimistic Concurrency, Idempotency Keys       |
|    |-- EventController: Half-open Overlap Range Query [start_at, end_at), Timezone Handling       |
|    |-- NoteController: Case-insensitive Thai Fulltext/ILIKE Search                                |
|    |-- ProfileController: User Settings, Timezone (Asia/Bangkok), Persona Preferences             |
|    |-- Tool API Gateway: Standardized, validated endpoints for AI write/read actions              |
|    +-- AI Job Enqueue: ตรวจสอบสิทธิ์และใส่ Request ลงคิว พร้อมคืน run_id ให้ Client                  |
|                                                                                                   |
|  [ Supabase Cloud / Local Stack ] (:54321)                                                        |
|    |-- PostgreSQL 17: Tables (profiles, tasks, events, notes), Functions, Triggers               |
|    |-- Row Level Security (RLS): Strict User A/B Isolation on all tables                         |
|    |-- GoTrue Auth & Mailpit: Email/Password signup, Session Refresh, Reset Password              |
|    +-- Supabase Queues (ADR-0006): Durable Postgres-backed Job Queue                             |
+---------------------------------------------------------------------------------------------------+
                                         ^
                                         |  Outbound HTTPS Poll (ADR-0006: Home-Pull, No Inbound Tunnel)
                                         |
+---------------------------------------------------------------------------------------------------+
|                                       HOME AI SERVER LAYER                                        |
|  [ Home AI Worker ]                                                                               |
|    |-- รันบนเครื่องที่บ้าน Poll งานจาก Supabase Queues ผ่าน HTTPS ขาออก                              |
|    |-- ส่ง Prompt เข้าประมวลผลที่ Home AI Gateway (127.0.0.1:3002)                                |
|    |-- รับผลลัพธ์แล้ว Publish สถานะและคำตอบกลับไปยัง Supabase Queues                               |
|                                                                                                   |
|  [ Home AI Gateway ] (:3002, Loopback Only)                                                       |
|    |-- Security: Timing-safe Bearer Token Auth Guard, Max Body Size (256 KB), Timeout (60s)       |
|    |-- Concurrency Guard: MAX_CONCURRENT_REQUESTS = 1 (Immediate 429 BUSY with Retry-After: 3)   |
|    |-- Architecture v1 Model Layer:                                                               |
|    |     |-- Intent Router: Classify into 'conversation', 'tool', 'complex_tool'                  |
|    |     |-- Dynamic Tool Schemas: Granular schemas (tasks, calendar, notes, reminders)           |
|    |     |-- Fast Tool Planner: Deterministic JSON tool calls (Temperature 0.1)                   |
|    |     |-- Deep Planner: Multi-step sequential reasoning engine                                 |
|    |     |-- Thai Persona Engine: Grounded response synthesis with emotion/intent metadata        |
|    |     |-- Memory Embedding Client: 768-dim vector embeddings (nomic-embed-text)                |
|    |     +-- Assistant Pipeline: Unified end-to-end chat endpoint (/v1/assistant/chat)            |
|                                                                                                   |
|  [ Local Inference Runner (Ollama 0.40.1) ] (:11434, Loopback Only)                               |
|    |-- Hardware: NVIDIA RTX 5060 Ti 16GB; Vulkan GPU verified; explicit CPU fallback available    |
|    |-- Models in Storage (D:\OllamaModels):                                                       |
|          * qwen2.5-coder:7b (Primary Tool Calling & Coding - Q4_K_M)                              |
|          * qwen3.5:9b (Deep Planner & Persona Brain - Q4_K_M)                                     |
|          * qwen3:4b (Fast Tool Planner - Q4_K_M)                                                  |
|          * nomic-embed-text (768-dimensional Vector Embeddings)                                   |
|                                                                                                   |
|  [ Local TTS Service Draft ] (:8090)                                                              |
|    |-- FastAPI + F5-TTS Thai (CUDA) / Vachana (CPU Fallback)                                      |
+---------------------------------------------------------------------------------------------------+
```

---

## 2. กฎเหล็กของสถาปัตยกรรม (Boundary Rules)

1. **AI Offline Independence:** ฟังก์ชันหลักของระบบ (Login, Task CRUD, Calendar, Notes) **ต้องทำงานได้ 100% แม้ Home AI Server หรือ Ollama จะ Offline หรือดับอยู่** AI เป็นเพียง Intelligent Layer ไม่ใช่ Dependency ของ Core CRUD
2. **ห้าม LLM เขียนฐานข้อมูลตรง:** LLM/Home Gateway ห้ามมีสิทธิ์ต่อเข้า Database โดยตรง การกระทำที่เป็นการอ่านหรือเขียนข้อมูล (Write/Read) ทุกอย่างต้องผ่าน NestJS Tool API ที่มีการ Validate เสมอ
3. **Server-derived Identity:** `user_id` ต้องถูกแปลงมาจาก Verified JWT Token บน NestJS Backend เสมอ ห้ามเชื่อ `user_id` ที่ส่งมาจาก Client Body หรือ LLM Parameter โดยเด็ดขาด
4. **ความปลอดภัยของ Secrets และ Network:**
   - Client (Web/Android) ห้ามบรรจุ Supabase Service Role Key เป็นอันขาด
   - Ollama (`:11434`) และ Home AI Gateway (`:3002`) ต้อง Bind เฉพาะ Loopback `127.0.0.1` ภายในเครื่อง ห้ามเปิดพอร์ตสู่ภายนอก
   - G07 เป็นหลักฐาน Home-pull queue ของ P07 เท่านั้น; Rev4 ใช้ Vercel HTTPS + Supabase encrypted relay และ outbound PC poll ตาม ADR-0010. ต้องตรวจ Auth/Owner/device/session และ key lifecycle; ห้าม public PC listener/Funnel และห้ามเปิด Ollama, Core/Gateway, DB หรือ executor port
5. **Decoupled Character Control:** ตัวละคร Live2D ต้องแยกตัวออกจาก AI ผ่าน `CharacterControllerService` และ `BehaviorIntent` ห้ามสั่งชื่อ Motion ตรงๆ จาก AI
6. **กฎการจัดเก็บไฟล์ (D15 Rule):** Source code, Caches, Build outputs, Temp files, Docker volumes, Gradle และ Android SDK ต้องอยู่บนไดรฟ์ `D:` (หรือ `E:` สำหรับ SDK แบบ Read-only) **ห้ามเขียนหรือติดตั้ง Global Package บน `C:`**

---

## 3. สถาปัตยกรรม Model Layer (Architecture v1)

ตามแผน `docs/ai_assistant_architecture_v1.md` และการพัฒนาจริงใน `infra/home-ai-gateway/` ระบบจะไม่นำข้อความทุกประเภทไปประมวลผลด้วย LLM ขนาดใหญ่ตัวเดียว แต่จะแยกหน้าที่ตาม **Architecture v1**:

```text
User Message
     |
     v
[ Intent Router ] ------------------------------------------------+
     |                                                            |
     +---- 'conversation' (พูดคุยทั่วไป)                           |
     |          |                                                 |
     |          v                                                 |
     |     [ Thai Persona Engine ]                                |
     |          |                                                 |
     +---- 'tool' (คำสั่งจัดการข้อมูลทั่วไป เช่น "สร้างงาน...")       |
     |          |                                                 v
     |          v                                        [ Dynamic Tool Schemas ]
     |     [ Fast Tool Planner (4B/7B) ]                 (โหลดเฉพาะ domain ที่ตรง)
     |          |                                                 |
     +---- 'complex_tool' (งานหลายขั้นตอน/มีเงื่อนไข)               |
                |                                                 |
                v                                                 |
           [ Deep Planner (9B) ] <--------------------------------+
                |
                v
       (Structured Tool Call)
                |
                v
       [ NestJS Tool API ] (Execute & Verify)
                |
                v
       (Verified Tool Result)
                |
                v
       [ Thai Persona Engine ] (สร้างคำพูดภาษาไทย + emotion/intent)
                |
                v
       [ Behavior Planner & CharacterController ] (แสดงสีหน้า/ท่าทาง)
```

### รายละเอียด Endpoint ของ Home AI Gateway (`:3002`)

| Endpoint                | Method | การป้องกัน   | หน้าที่                                                                                                                |
| ----------------------- | ------ | ------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `/health`               | `GET`  | Public       | ตรวจสถานะ Gateway, Concurrency และการเชื่อมต่อ Ollama                                                                  |
| `/v1/router/intent`     | `POST` | Bearer Token | จำแนกเจตนาคำสั่ง: `conversation`, `tool`, หรือ `complex_tool` แบบ Deterministic                                        |
| `/v1/planner/plan`      | `POST` | Bearer Token | แปลงคำสั่งเป็น Tool Call และ JSON Schema (Temperature 0.1, Fast)                                                       |
| `/v1/deep-planner/plan` | `POST` | Bearer Token | วางแผนงานซับซ้อนแบบหลายขั้นตอน (Sequential steps)                                                                      |
| `/v1/persona/speak`     | `POST` | Bearer Token | สังเคราะห์คำตอบภาษาไทยจาก Verified Tool Result พร้อม metadata (`emotion`, `intent`, `intensity`, `conversation_state`) |
| `/v1/embeddings/embed`  | `POST` | Bearer Token | สร้างเวกเตอร์ขนาด 768 มิติ ด้วย `nomic-embed-text` สำหรับ Long-term Memory                                             |
| `/v1/assistant/chat`    | `POST` | Bearer Token | Unified Pipeline ประมวลผลครบวงจร (Router -> Tool -> Persona) ในรอบเดียว                                                |
| `/v1/chat`              | `POST` | Bearer Token | Proxy ตรงสู่ Ollama พร้อม Concurrency Guard และ Error Normalization                                                    |

---

## 4. วิวัฒนาการและการตัดสินใจสำคัญ (ADR Registers)

| ADR          | เรื่อง                                           | สถานะ                     | สาระสำคัญ                                                                                                                                                                      |
| ------------ | ------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **ADR-0001** | Workspace & Architecture Root                    | Accepted                  | ตั้ง root ที่ `D:\GF_web_APP`, จัดโครงสร้างเป็น Monorepo ด้วย npm workspaces                                                                                                   |
| **ADR-0002** | Pinned Toolchain                                 | Accepted                  | ล็อกเวอร์ชันเป๊ะ Node 24.18, Angular 22.2, Ionic 9.0, Capacitor 8.5, NestJS 12.1, TS 6.0                                                                                       |
| **ADR-0003** | Supabase Local Layout                            | Accepted                  | รัน Supabase CLI ผ่าน `--workdir infra`, Docker volumes อยู่บนไดรฟ์ D:                                                                                                         |
| **ADR-0004** | Calendar & Notes Interaction                     | Accepted                  | Calendar ใช้ Monday-first พร้อม Agenda รายวัน, Notes แสดง Markdown เป็น Escaped text                                                                                           |
| **ADR-0005** | Home AI Gateway & Local Loopback                 | Superseded บางส่วน        | ตั้ง Loopback Gateway ด้านหน้า Ollama (การต่อคลาวด์เดิมใช้ Tunnel ถูกแทนที่โดย ADR-0006)                                                                                       |
| **ADR-0006** | Home-pull AI jobs through Supabase Queues        | **Accepted (2026-10-08)** | **ยกเลิก Inbound Tunnel** ใช้ Node-RED local flow ดึง Job ผ่าน Outbound HTTPS; n8n เป็น optional fallback                                                                      |
| **ADR-0007** | AI run identity, delivery, and tool safety       | Proposed                  | ร่าง run capability, retry/idempotency, expiry, finalize path; AI writes remain gated; user-created reminders have a separate local API/UI slice but are not G10 acceptance    |
| **ADR-0008** | PC-first data plane and private assistant memory | Proposed                  | เสนอ R2 cutover ไป SQLite บน D: และ Memory V1; hosted E2E relay ยังต้อง reconcile กับ D20 หลัง private-overlay amendment; migration/cutover และ acceptance evidence ยังไม่ผ่าน |

---

## 5. สถานะความคืบหน้าของแต่ละ Gate (Gate Progress Matrix)

| Phase / Gate       | รายละเอียดขอบเขต                                                                        | สถานะ                                                                   | หลักฐานและการทดสอบ                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P00 / G00**      | Inventory เครื่องมือ, เช็กโมเดล, SHA-256 baseline, ADRs, Traceability                   | ✅ **PASSED**                                                           | `docs/evidence/P00/summary.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **P01 / G01**      | Bootstrap: npm workspaces, Angular/Ionic shell, NestJS health, CI, Android shell        | ✅ **PASSED**                                                           | `docs/evidence/P01/report.md`, Android Debug APK build ผ่าน                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **P02 / G02**      | Supabase Auth: profiles migration, RLS User A/B, Password Reset, Android Smoke          | ✅ **PASSED**                                                           | `docs/evidence/P02/report.md`, ทดสอบบนเครื่องจริง `DNP_NX9` ผ่าน                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **P03 / G03**      | Tasks CRUD: bounded pagination, idempotency keys, optimistic concurrency, Android UI    | ✅ **PASSED**                                                           | `docs/evidence/P03/report.md`, ทดสอบ Web + Android `DNP_NX9` ผ่าน                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **P04 / G04**      | Calendar & Notes: overlap query, Thai search, month/agenda UI, timezone DST             | ✅ **PASSED**                                                           | `docs/evidence/P04/report.md`, Live HTTP/DB tests ผ่าน                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **BP01–BP03**      | (Parallel) Behavior Planner: pure-TS package `@secretary/behavior-planner`              | ✅ **PASSED**                                                           | `docs/evidence/BP/report.md`, 37 unit tests, latency ~0.007ms                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **P05 / G05**      | Live2D Loader: Cubism Web SDK 5-r.5, Sparks model (9 motions, 12 expressions)           | ✅ **PASSED**                                                           | `docs/evidence/P05/report.md`, Web authenticated screenshot, WebGL cleanup/re-entry, และ Android fallback/recovery ผ่านครบ                                                                                                                                                                                                                                                                                                                                                                                           |
| **P06 / G06**      | CharacterController: 6 visual states, motion allowlist, route lifecycle, hide character | ✅ **PASSED**                                                           | `docs/evidence/P06/report.md`, Android visual matrix ผ่าน 6 อารมณ์, CI 79/79 ผ่าน                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **P07 / G07**      | Gateway, model layer, and host-pull queue flow                                          | ✅ **G07 PASSED — hosted synthetic roundtrip + lifecycle fault checks** | `docs/evidence/P07/hosted-roundtrip.md`; one result path through NestJS finalize; P08 still held                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Node-RED Local** | Node-RED `5.0.7` ใน `infra/node-red`, editor `127.0.0.1:1880`                           | ✅ **HOSTED QUEUE WORKER VERIFIED**                                     | local worker identity and loopback Gateway completed hosted requests; credentials stay in ignored local env                                                                                                                                                                                                                                                                                                                                                                                                          |
| **n8n Local**      | ติดตั้ง n8n v2.42.4 ใน `infra/n8n`                                                      | 🟡 **OPTIONAL FALLBACK / STOPPED**                                      | เก็บ package/runtime state ไว้ แต่หยุด process แล้วตามการเลือก Node-RED                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **P08 / G08**      | Multi-turn AI Chat, persisted conversation/run/status, first read-only tool slice       | 🟡 **IN PROGRESS; G08 NOT PASSED**                                      | Login/Settings pairing, route guards, chat/run/event backend, Angular chat UI, local data routes, and Core→System signed connector receipts have local integrated/synthetic evidence. Read-only Calendar/Gmail/Drive/Moodle paths pass mocked integration; live provider accounts, production data/recovery, hosted reload, and physical mobile acceptance remain open; see `docs/evidence/P08/report.md` and `docs/evidence/REV4/system/c0-draft-status.md` |
| **P09 / G09**      | Local tool executor and write-safety work                                               | 🟡 **LOCAL TESTS; G09 NOT PASSED**                                      | Signed read-only agenda/task/event plus explicit external Calendar/Gmail/Drive/Moodle tools have source and synthetic end-to-end coverage. Real provider credentials/accounts, write confirmation/idempotency acceptance, and integrated G09 evidence remain open                                                                                                                                                                                                                                                                   |
| **P10 / G10**      | Reminder and realtime/notification behavior                                             | 🟡 **LOCAL SCHEDULING IMPLEMENTED; G10 NOT PASSED**                     | Authenticated reminder API/settings and due banner; paired mobile app schedules generic local notifications with OS permission and inexact alarms. Physical delivery/timing and realtime sync remain unverified/unimplemented; web remains foreground-only; [P10 evidence](../../evidence/REV4/system/p10-native-notifications-20261010.md)                                                                                                                                                                                |
| **P11 / G11**      | SQLite and system resilience                                                            | 🟡 **LOCAL DB STRESS VERIFIED; G11 NOT PASSED**                         | WAL and 8-connection concurrent-write checks pass; service/overlay/recovery failure gates remain open                                                                                                                                                                                                                                                                                                                                                                                                                |
| **P12 / G12**      | Production packaging and integrated acceptance                                          | 🟡 **BUILD/SMOKE PASS; G12 NOT PASSED**                                 | Production build, 145 root tests, 50 System tests, health smoke, Android sync and debug assembly pass; global lint/format and physical-device/production gates remain open                                                                                                                                                                                                                                                                                                                                           |

---

## 6. Character, Live2D และ Audio Pipeline

```text
[ AI Persona / App Event ]
        |
        v
[ @secretary/behavior-planner ]
  - State Machine: idle, listening, thinking, speaking, success, error, offline
  - 10 Emotion Profiles (logical parameters: headX, eyeOpen, mouthForm, blush...)
  - Latency Profiles: 400ms (light), 2s (normal), 5s (extended)
  - Zero runtime dependency, pure TypeScript
        |
        v  (BehaviorIntent)
[ CharacterControllerService ]
  - 6 Mapped Visual States: neutral, happy, excited, thinking, annoyed, sleepy
  - Motion Allow-list: Idle, HappyBounce, ThinkingChin, 03_angry, Sleep, TalkSoft
  - Speaking Control: setSpeaking(true) -> TalkSoft; candidate `mouthOpen` -> `ParamMouthOpenY` wiring is in the current working tree and awaits visual verification
  - Thinking Lifecycle: runWithThinking(promise)
  - Lifecycle Cleanup: WebGL context teardown, singleton preservation for Android re-entry
        |
        v
[ Live2D Cubism Web SDK 5-r.5 ] --> Canvas Rendering
```

### ส่วนงานเสียงและ Lip-Sync (`apps/client/src/app/audio/`)

- **`AudioQueueService`:** ควบคุมการเล่นเสียงแบบ Strict FIFO Queue, รองรับ Pause/Resume, Error recovery, และ Interrupt Policy (ล้างคิวทันทีเมื่อผู้ใช้พูดแทรก)
- **`LipSyncService`:** คำนวณ `mouthOpen` จาก Audio Amplitude:
  $$\text{mouthOpen} = (\text{previous} \times 0.65) + (\text{current} \times 0.35)$$
  มี Dead-zone threshold ($< 0.05 \rightarrow 0.0$) และ Clamping ช่วง $[0.0, 1.0]$
- **`infra/tts-service/` (Draft):** โครงร่าง Text-to-Speech ภาษาไทยบน FastAPI (พอร์ต 8090) รองรับ F5-TTS Thai (GPU CUDA) และ Vachana (CPU Fallback)

---

## 7. โครงสร้าง Repository ปัจจุบัน (Directory Layout)

```text
D:\GF_web_APP\
├─ AI_Personal_Secretary_Complete_Blueprint.md   # Frozen Specification (SHA-256 Baseline)
├─ AI_Secretary_Execution_Plan_TH.md             # แผนงาน P00–P12 + Gate Acceptance Criteria
├─ AI_Secretary_Agent_Handoff_Prompt_TH.md       # Operational Agent Handoff Guide
├─ Behavior_Planner_Implementation_Blueprint.md  # Blueprint สำหรับ Behavior Planner
├─ Behavior_Planner_Execution_Plan_TH.md         # แผน BP01–BP03
├─ README.md                                     # รายละเอียดคำสั่งและ Environment setup
│
├─ apps/
│  ├─ client/                                    # Ionic 9 + Angular 22 + Capacitor 8
│  │  ├─ android/                                # Native Android Shell (Gradle 8.14.3, Debug APK)
│  │  ├─ capacitor.config.ts                     # appId: app.gfweb.secretary
│  │  └─ src/app/
│  │     ├─ core/                                # AuthService, ApiClientService, Route Guards
│  │     ├─ pages/                               # Login, Register, Forgot/Reset Password
│  │     ├─ tabs/                                # Tab Navigation Shell
│  │     ├─ home/                                # Home Dashboard (Summary Tasks/Events/Notes)
│  │     ├─ tasks/                               # Tasks Feature (TaskApiService, Signals State)
│  │     ├─ calendar/                            # Calendar Feature (Month grid Monday-first, Agenda)
│  │     ├─ notes/                               # Notes Feature (Search, Thai text support)
│  │     ├─ chat/                                # Chat Shell (P01 Placeholder, รอ P08)
│  │     ├─ audio/                               # AudioQueueService, LipSyncService, AudioTypes
│  │     └─ character/                           # Character Integration
│  │        ├─ character-controller.service.ts   # Core Controller (6 Emotion States, Motions)
│  │        ├─ character-controller.contract.ts  # Interfaces & Emotion/Command Enums
│  │        ├─ character-controller.policy.mjs   # Strict Motion/Asset allow-list & fallbacks
│  │        ├─ behavior/                         # BehaviorPlannerService (Angular wrapper)
│  │        └─ live2d/                           # Live2dDebugPageComponent, WebGL renderer
│  │
│  └─ api/                                       # NestJS 12 API Server (:3001)
│     └─ src/
│        ├─ main.ts, app.module.ts, health.controller.ts, api-exception.filter.ts
│        ├─ auth/                                # Profiles Controller, Supabase Auth Guard
│        ├─ tasks/                               # TaskController (CRUD, Version, Idempotency)
│        ├─ events/                              # EventController (CRUD, Range Overlap)
│        └─ notes/                               # NoteController (CRUD, Thai ILIKE Search)
│
├─ packages/
│  ├─ contracts/                                 # @secretary/contracts (Zod Schemas + TS Types)
│  └─ behavior-planner/                          # @secretary/behavior-planner (Pure TypeScript)
│
├─ infra/
│  ├─ supabase/                                  # Supabase Local Stack Config & Migrations
│  │  ├─ config.toml, seed.sql
│  │  └─ migrations/                             # P02 (Auth), P03 (Tasks), P04 (Calendar/Notes), P07 (AI Queue)
│  ├─ home-ai-gateway/                           # Home AI Gateway Server (:3002)
│  │  ├─ src/                                    # Router, Planner, Persona, Embeddings, Ollama Client
│  │  └─ test/                                   # Unit & Live Ollama Integration Test Suites
│  ├─ node-red/                                  # Node-RED 5.0.7 local P07 consumer (:1880, loopback)
│  │  ├─ flows/p07-supabase-queue-worker.json    # Supabase Queue → local Gateway flow
│  │  ├─ settings.js, start-local.ps1, stop-local.ps1
│  ├─ home-ai-worker/                            # Earlier worker reference implementation (6 unit tests)
│  │  ├─ src/                                    # Queue auth, polling, gateway call, result publish/ack
│  │  └─ test/                                   # Worker unit tests
│  ├─ n8n/                                       # Local n8n 2.42.4 (optional fallback)
│  │  ├─ package.json, start-local.ps1, README.md
│  └─ tts-service/                               # Thai TTS Engine Draft (:8090, FastAPI)
│
├─ model/                                        # Live2D "Sparks" Asset Files
│  ├─ sparks.model3.json, *.moc3, physics3.json, cdi3.json, 2 Textures
│  ├─ Expressions/                               # 12 Expression files
│  └─ Motions/                                   # 9 Motion groups
│
├─ scripts/                                      # Automated Test & Utility Scripts
│  ├─ contracts.test.mjs                         # Zod contract validation suite
│  ├─ auth.test.mjs, tasks.test.mjs              # Auth & Tasks logic test suites
│  ├─ calendar-notes.test.mjs                    # Calendar & Notes test suite
│  ├─ behavior-planner.test.mjs                  # Behavior Planner test suite
│  ├─ audio-queue-lipsync.test.mjs               # Audio Queue & LipSync math test suite
│  ├─ character-controller.test.mjs              # Character Controller state machine suite
│  ├─ test-live-g02/g03/g04*.mjs                 # Live Supabase DB & HTTP verification suites
│  └─ prepare-live2d-assets.mjs                  # Assets bundler
│
├─ docs/                                         # Project Documentation & Architecture Registers
│  ├─ project-overview.md                        # ไฟล์นี้ (ภาพรวมสถาปัตยกรรมและสถานะโปรเจค)
│  ├─ agent-handoff.md                           # บันทึกสถานะส่งต่องานระหว่าง Agent
│  ├─ ai_assistant_architecture_v1.md            # รายละเอียด Architecture v1 (Model Layer)
│  ├─ decision-register.md                       # บันทึกการตัดสินใจ D01–D17
│  ├─ requirements-traceability.md               # แผนผังตรวจสอบความสอดคล้องกับ Blueprint
│  ├─ risk-register.md                           # ทะเบียนความเสี่ยง R01–R07
│  ├─ contracts/                                 # API Contracts (Client, NestJS, Home Gateway)
│  ├─ adr/                                       # Architecture Decision Records (ADR-0001 ถึง 0008; ADR-0007/0008 proposed)
│  └─ evidence/                                  # รายงานหลักฐานผลการทดสอบ P00–P08, BP
└─ third_party/live2d/cubism-web-sdk-r5/         # Live2D Cubism Web SDK Framework vendored
```

---

## 8. Tech Stack และเวอร์ชันที่กำหนด (Pinned Toolchain)

| หมวดหมู่                 | เครื่องมือ / ไลบรารี      | เวอร์ชันที่กำหนด              | รายละเอียด                                           |
| ------------------------ | ------------------------- | ----------------------------- | ---------------------------------------------------- |
| **Runtime & Package**    | Node.js / npm             | `24.18.0` / `11.12.1`         | Exact pin ตาม ADR-0002                               |
| **Frontend Framework**   | Angular / Angular CLI     | `22.2.1` (TypeScript `6.0.3`) | Standalone Components, Signals                       |
| **Mobile & UI**          | Ionic Angular / Capacitor | `9.0.6` / `8.5.2`             | Android Debug Shell, `DNP_NX9` Verified              |
| **Backend API**          | NestJS                    | `12.1.2`                      | Class-validator, Class-transformer                   |
| **Database & Auth**      | Supabase CLI / PostgreSQL | `2.109.0` / `PostgreSQL 17`   | Local Docker stack บน D:                             |
| **Validation Contracts** | Zod                       | `4.6.5`                       | Shared `@secretary/contracts`                        |
| **Linter / Formatter**   | ESLint / Prettier         | `10.12.0` / `3.9.9`           | Flat config `eslint.config.mjs`                      |
| **Live2D Runtime**       | Cubism Web SDK            | `5-r.5`                       | User-supplied, Core binary ignored                   |
| **AI Gateway Runtime**   | Standalone Node.js ESM    | Pure ESM (`24.18.0`)          | Zero runtime dependency                              |
| **Local LLM Runner**     | Ollama                    | `0.40.1`                      | Loopback `127.0.0.1:11434`                           |
| **Local Queue Flow**     | Node-RED                  | `5.0.7`                       | D:; authenticated editor bound to `127.0.0.1:1880`   |
| **Optional Fallback**    | n8n                       | `2.42.4`                      | Retained under `infra/n8n`; not the selected runtime |

---

## 9. คำสั่งที่ใช้ในการทดสอบและการทำงานจริง

```powershell
# 1. รัน Full CI Suite ของ Workspace (Lint, Typecheck, Build, 81 Tests, Health Smoke)
npm run ci

# 2. รันเฉพาะ Test Suites หลัก (81/81 ผ่าน: Contracts, Auth, Tasks, Calendar, Behavior, Audio, Controller)
npm test

# 3. รัน Unit & Live Tests ของ Home AI Gateway (15/15 ผ่าน - รันกับ live Ollama 0.40.1)
npm test --prefix infra/home-ai-gateway

# 4. ทดสอบ Live Supabase Database & HTTP Endpoints (ต้องเปิด Local Supabase Stack ก่อน)
npm run test:live
npm run test:live:http

# 5. ตรวจสอบสถานะ Supabase Stack ภายใน infra
supabase --workdir infra status

# 6. รัน Client ในโหมด Web Development
npm --workspace @secretary/client start

# 7. ซิงค์โค้ดไปยัง Android Capacitor Project
npm --workspace @secretary/client run cap:sync:android

# 8. สตาร์ท / หยุด Node-RED Local Queue Flow
powershell -ExecutionPolicy Bypass -File infra/node-red/start-local.ps1
powershell -ExecutionPolicy Bypass -File infra/node-red/stop-local.ps1
```

---

## 10. สรุปประเด็นคั่งค้างและลำดับงานถัดไป (Blockers & Next Steps)

1. **Gate G05 (P05 - Live2D):** **PASSED**; authenticated Web screenshot, WebGL release/re-entry, Android asset-failure fallback/recovery มีหลักฐานครบ ดู `docs/evidence/P05/report.md`.
2. **Gate G07 (P07 - Home AI Gateway):** **PASSED** สำหรับ synthetic tool-free hosted queue slice; migration, worker roundtrip, expiry, retry exhaustion, redelivery, retention และ user-visible failure มีหลักฐานใน `docs/evidence/P07/hosted-roundtrip.md`. NestJS smoke API ยังเป็น loopback local จึงไม่มีหลักฐาน public HTTPS hosting/Android reachability.
3. **Phase P08 (AI Chat Integration):** ผู้ใช้ปลด implementation hold เมื่อ 2026-10-10; P08 กำลังพัฒนาและ G08 ยัง **NOT PASSED**. งานต่อเนื่องประกอบด้วย:
   - Current bounded implementation: NestJS local-session/chat/run/event API persists conversation data in local SQLite and dispatches to the selected loopback Node Gateway; the Angular client validates persisted messages and streamed events, resumes SSE, and can cancel a run.
   - This implementation uses fresh synthetic SQLite test DBs and a mock Node Gateway. The older Home Worker/FastAPI/encrypted-relay bullets in the prior draft are not the current request path; revise the remaining ADR/transport contract before production use.
   - R2 still must migrate profile/preferences and Tasks/Events/Notes to PC-local SQLite with protected export, restore, reconciliation, rollback, and at-rest evidence. The current API local repositories are not yet the canonical production CRUD path.
   - P09 agenda and write executors have local tests; AI writes remain disabled until G09A and confirmation/idempotency acceptance. Reminders now have a separate P10 local API/UI slice, but are not in the AI run allow-list. Delete tools remain out of scope.
4. **License Review (D08):** ก่อนจะ Release สู่ Public ต้องตรวจสอบสิทธิ์และ License ของ Live2D Model Sparks และ Cubism SDK ให้ชัดเจน
