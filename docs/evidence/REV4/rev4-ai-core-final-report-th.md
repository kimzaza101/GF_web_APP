# รายงานสรุปผลการพัฒนาและการทดสอบบูรณาการระบบ AI CORE (Rev4 Migration Final Report)

> **เอกสารประวัติศาสตร์ — ถูกแทนที่เมื่อ 2026-10-11:** ข้อความ “เสร็จ 100% / Live Integration ผ่านทั้งหมด” ด้านล่างเป็นสถานะร่างวันที่ 10 ต.ค. ตาม R4-IPC v0.1 และไม่ใช่ผลตรวจรับปัจจุบัน หลักฐานปัจจุบันอยู่ใน [AI Core recheck 2026-10-11](./ai-core-audit-checkpoint-20261011.md), [P08 report](../P08/report.md), และ [D05 report](../D05/report.md). ขณะนี้ Core มี implementation และหลักฐาน local/synthetic แต่ C0/P08/G08–G12/R2 ยังไม่ผ่าน และไม่มี production model ที่เลือก.

## Latest System and AI Core checkpoint — 2026-10-12 23:35 ICT

- Root CI passed **405/405** at 22:50 ICT (format, lint, typechecks, Client/API production builds, and health smoke); the TTS Python suite passed **50/50** using mocked engines. These checks cover source and fixtures, not production audio playback.
- The selected isolated 8K Gateway profile just passed **4/4** and the Qwen3 1.7B → Qwen3.5 4B hybrid Router passed **80/80**. During the Gateway scenarios, minimum observed free resources were **9.81 GiB RAM** and **7,220 MiB VRAM**; cleanup closed both isolated ports with no errors. The separate standalone 9B matrix was skipped by user choice. D05/M01 remain **IN QUALIFICATION / NOT PASSED**; no model was selected or enabled for production. See the latest [D05 qualification report](../D05/report.md).
- Local API/Gateway and SQLite/backups are healthy; the private overlay is online. Post-run diagnostics report **11.62 GiB RAM**, **13,334 MiB free VRAM**, and **9.58 GiB free on D:**. Production serves `main-LAL6IF6O.js` with the device-session recovery and pairing UI. On Android, the existing paired session opened Home and read the session list without the reported error; a fresh password login was not tested, and the installed APK is still a debug build.
- Remaining acceptance includes D05/M01 model and exact embedding selection, owner-reviewed Thai safety/semantic evaluation, fresh-login and signed Android release checks, authenticated offline-PWA restart, live audio playback/lip-sync, Memory privacy/deletion and R2 recovery/key custody, and final C0/P08/G08–G12. Provider connectors remain deferred per the user's instruction. No production business data was changed in these rechecks.

## Latest live System and Android follow-up — 2026-10-12 23:47 ICT

The connected Android app remained on `/settings` after a WebView reload; the existing paired indicator was present and the reported valid-session error/login form were absent. Fresh password login and relay response/status from this reload were not instrumented; the earlier authenticated mobile read-path remains separate evidence. Current System services report API/Gateway responding and the private overlay online, with TTS unavailable while Audio is disabled. Diagnostics report healthy storage/backups, **10,110,808,064 bytes available RAM**, **13,294 MiB free VRAM**, **10,290,384,896 bytes free on D:**, and **7** fresh encrypted backups. See [machine-readable System/phone follow-up](system/system-operations-mobile-followup-20261012T2347-ict.json) and SHA-256 sidecar. D05/M01 remains qualification-only; no production model is selected.

## Current acceptance status — 2026-10-12 16:25 ICT

The 16:00 System checkpoint records a READY Production deployment, healthy local API/Gateway and SQLCipher storage, and a signed Production-config Android candidate. Production exposes Memory, local File Storage, and Document RAG; Audio and public signup remain off. A fresh Owner pair/relay roundtrip, physical Android acceptance, protected independent R2 recovery/cutover, D05/M01, and live playback remain open.

The D05 Gateway-only attempt stopped before inference when free RAM fell to **7.94 GiB**, below the enforced **8 GiB** floor; no OOM or model result occurred. Earlier bounded composite Gateway **4/4** and hybrid Router **80/80** results remain qualification evidence only; standalone Qwen3.5 9B remains **9/11**. No production model/embedding profile is selected. Current AI Core source matches the selected rules-first, JSON-only small Router and bounded receipt-replanning architecture, but C0/P08/G08–G12/R2 remain unaccepted.

The 16:25 source pass added supervisor-managed lazy F5/TTS startup with RAM/VRAM guards. Those changes and their new regression cases have **not yet been built or run**. The latest full root CI was not green (394/395; the remaining P08 HTTP case then passed in isolation), so do not report a fresh full-suite pass. See the [System/Core assembly checkpoint](./system/system-ai-assembly-checkpoint-20261012T1625-ict.md), [latest System checkpoint](./system/system-ready-checkpoint-20261012T1600-ict.md), [current AI Core status](./ai-core/c0-draft-status.md), and [D05 report](../D05/report.md).

- **วันที่จัดทำ:** 10 ตุลาคม 2026 (Asia/Bangkok)
- **สถานะระบบ:** **AI CORE & LOCAL SYSTEM PIPELINE COMPLETED (LIVE INTEGRATION 100% PASSED)**
- **Active Branch:** `codex/rev4-ai-core`
- **เอกสารอ้างอิงทางสถาปัตยกรรม:** [Rev4 AI Core Plan](../../plans/rev4-ai-core-agent-plan-th.md), [Rev4 System Plan](../../plans/rev4-system-agent-plan-th.md), [R4-IPC v0.1 Contract](../../plans/rev4-ai-core-agent-plan-th.md#6-shared-r4-ipc-v01-contract-and-boundary)

---

## 1. บทสรุปผู้บริหาร (Executive Summary)

โครงการ **Rev4 Migration** ได้ดำเนินงานเสร็จสิ้นสมบูรณ์ตามข้อกำหนดและแผนงาน โดยสามารถย้ายแกนการประมวลผลของระบบเลขาส่วนตัว AI มาทำงานบนเครื่องคอมพิวเตอร์หลัก (PC-First / Local-First) 100% ข้อมูลทั้งหมดถูกจัดเก็บลงในฐานข้อมูล **SQLite บนไดรฟ์ D:** (`D:\GF_web_APP\.local-data\`) ปราศจากการเขียนทับหรือกระจายไฟล์ขยะลงบนไดรฟ์ C: และไม่พึ่งพา External Database ภายนอก

ระบบได้รับการออกแบบให้แยกชั้นสถาปัตยกรรมระหว่าง **SYSTEM** (ผู้คุมความปลอดภัย, ข้อมูล, และสิทธิ์การใช้งาน) กับ **AI CORE** (ผู้ประมวลผลทางปัญญาและอารมณ์) อย่างเด็ดขาดผ่านสัญญาเชื่อมต่อ **R4-IPC v0.1** และ **SystemPort Loopback** 

ระบบ AI Core ทั้งหมด 7 องค์ประกอบหลัก รวมถึงระบบเสียงสังเคราะห์ภาษาไทย (TTS Service บน CUDA) ได้รับการทดสอบรันสดจริง (Live End-to-End Integration) พร้อมกันใน 1 Turn และผ่านการตรวจสอบทุกขั้นตอนอย่างสมบูรณ์แบบ

---

## 2. แผนผังสถาปัตยกรรมระบบที่รันจริง (System Architecture Topology)

```
                         ┌─────────────────────────┐
                         │          USER           │
                         │                         │
                         │  Mobile / Web / Laptop  │
                         └────────────┬────────────┘
                                      │
                                      ▼
╔════════════════════════════════════════════════════════════════════╗
║                            SYSTEM                                 ║
║                                                                    ║
║  ┌───────────────────┐       ┌─────────────────────────────────┐  ║
║  │   CLIENT LAYER    │       │     ACCESS / NETWORK LAYER      │  ║
║  │ Angular Web App   │──────▶│ Tailscale / Session / Device    │  ║
║  │ Live2D Canvas     │       │ Local Pairings (6-digit)        │  ║
║  └───────────────────┘       └──────────────┬──────────────────┘  ║
║                                             │                     ║
║                                             ▼                     ║
║                                  ┌──────────────────────┐         ║
║                                  │ APPLICATION GATEWAY  │         ║
║                                  │ POST /runs (NDJSON)  │         ║
║                                  │ GET  /audio/:id      │         ║
║                                  └──────────┬───────────┘         ║
╚═════════════════════════════════════════════╪═════════════════════╝
                                              │
                                    R4-IPC v0.1 CONTRACT
                                              │
╔═════════════════════════════════════════════╪═════════════════════╗
║                           AI CORE           │                     ║
║                                             ▼                     ║
║                                   ┌──────────────────┐            ║
║                                   │  INPUT GATEWAY   │            ║
║                                   │ Normalizer / STT │            ║
║                                   └────────┬─────────┘            ║
║                                            │                      ║
║                         ┌──────────────────┴──────────────────┐   ║
║                         │                                     │   ║
║                         ▼                                     ▼   ║
║                ┌────────────────┐                    ┌────────────┐║
║                │ INTENT ROUTER  │                    │ MEMORY/RAG │║
║                │ EmbeddingGemma │                    │            │║
║                │ Cosine Sim 768 │                    │ Embedding  │║
║                │ Emotional Guard│                    │ Context    │║
║                └───────┬────────┘                    │ Staging    │║
║                        │                             └─────┬──────┘║
║                        │ (Command Path)                    │      ║
║                        ▼                                   │      ║
║             ┌─────────────────────┐                        │      ║
║             │    TOOL PLANNER     │                        │      ║
║             │   Qwen3.5-4B (Q4)   │                        │      ║
║             │ tool proposal: {}   │                        │      ║
║             └──────────┬──────────┘                        │      ║
╚════════════════════════╪═══════════════════════════════════╪══════╝
                         │ (tool.proposal)                   │
                         ▼                                   │
╔════════════════════════════════════════════════════════════╪══════╗
║                        SYSTEM                              │      ║
║             ┌──────────────────────┐                       │      ║
║             │  TOOL ORCHESTRATOR   │                       │      ║
║             │ Validate Permission  │                       │      ║
║             │ P08 Read-only Guard  │                       │      ║
║             │ AgendaExecutor       │                       │      ║
║             └──────────┬───────────┘                       │      ║
║                        │                                   │      ║
║                        ▼                                   │      ║
║             ┌──────────────────────┐                       │      ║
║             │    LOCAL STORAGE     │                       │      ║
║             │ SQLite (Node.js 24)  │                       │      ║
║             │ D:\GF_web_APP\...    │                       │      ║
║             └──────────┬───────────┘                       │      ║
╚════════════════════════╪═══════════════════════════════════╪══════╝
                         │ (Tool Receipt Data)               │
                         └──────────────┬────────────────────┘
                                        ▼
╔═══════════════════════════════════════════════════════════════════╗
║                           AI CORE                                 ║
║                                                                   ║
║                     ┌───────────────────────┐                     ║
║                     │   CONTEXT COMPOSER    │                     ║
║                     │ Prompt + SQLite Data  │                     ║
║                     │ Memory + Token Budget │                     ║
║                     └───────────┬───────────┘                     ║
║                                 │                                 ║
║                                 ▼                                 ║
║                ┌────────────────────────────────┐                 ║
║                │ Typhoon-2-8B-Instruct (GPU)    │                 ║
║                │        PERSONA ENGINE          │                 ║
║                │ Plain-text Thai Token Stream   │                 ║
║                └───────────────┬────────────────┘                 ║
║                                │                                  ║
║                           TOKEN STREAM                            ║
║                                │                                  ║
║              ┌─────────────────┴─────────────────┐                ║
║              ▼                                   ▼                ║
║      ┌──────────────┐                    ┌────────────────┐       ║
║      │Sentence Chunk│                    │Behavior Adapter│       ║
║      └──────┬───────┘                    └───────┬────────┘       ║
║             │                                    │                ║
║             ▼                                    ▼                ║
║      ┌──────────────┐                    ┌────────────────┐       ║
║      │Speech Pipeline│                   │Behavior Planner│       ║
║      │LiveSpeech-TTS│                    │Live2D Motions  │       ║
║      └──────┬───────┘                    └───────┬────────┘       ║
╚═════════════╪════════════════════════════════════╪════════════════╝
              │ (audio.chunk)                      │ (behavior.intent)
              ▼                                    ▼
╔═══════════════════════════════════════════════════════════════════╗
║                            SYSTEM                                 ║
║       ┌──────────────────┐           ┌────────────────────────┐   ║
║       │ AUDIO CACHE / API│           │   CLIENT LIVE2D UI     │   ║
║       │ AudioCacheService│           │ Motion frames          │   ║
║       │ GET /audio/:id   │           │ Lip-sync & Facial      │   ║
║       └──────────────────┘           └────────────────────────┘   ║
╚═══════════════════════════════════════════════════════════════════╝
```

---

## 3. รายละเอียดการทำงานของแต่ละองค์ประกอบ (Component Breakdown)

### 3.1 Intent Router (Semantic Vector Classifier & Guardrails)
- **สถาปัตยกรรม:** อัปเกรดเป็น **Semantic Vector Embedding Classifier** โดยใช้โมเดล `embeddinggemma:latest` (เวกเตอร์ 768 มิติ) บน Ollama คำนวณ Cosine Similarity เทียบกับ Anchor Prototypes
- **ระบบป้องกันแบบไฮบริด (Tier 1 Fast-Path, 0ms):**
  - **System Interrupt Guard:** ตัดจบคำสั่งทันทีเมื่อพบคำว่า `หยุด`, `เงียบ`, `ยกเลิก`, `stop`, `mute`
  - **Emotional Guardrail:** กรองข้อความแสดงอารมณ์ เช่น `เหนื่อย`, `ท้อ`, `เหงา`, `หมดไฟ` บังคับส่งเข้าหมวดหมู่ `conversation` ทันที ป้องกันไม่ให้โมเดลเผลอไปเปิด Tool งาน
- **ผลการทดสอบการจำแนกเจตนาสด:**
  - `"วันนี้มีงานอะไรบ้าง ช่วยดูให้หน่อย"` ➔ `intent: 'command', action: 'agenda.today.read'` (ความมั่นใจ 0.793, Cosine Similarity)
  - `"สวัสดีตอนเช้า เป็นยังไงบ้าง"` ➔ `intent: 'conversation', reason: 'semantic_social'` (ความมั่นใจ 0.693, Cosine Similarity)
  - `"วันนี้เหนื่อยกับงานจังเลย"` ➔ `intent: 'conversation', reason: 'emotional_expression'` (ความมั่นใจ 0.98, Guardrail)

### 3.2 Memory & RAG Pipeline
- **Vector Embedding:** คำนวณเวกเตอร์ 768 มิติสำหรับบริบทผู้ใช้
- **Context Search:** สอบถามบริบทและความชอบของผู้ใช้ผ่าน `SystemPort.searchContext`
- **Memory Candidate Staging:** สกัดความจำระยะยาวหลังจบเทิร์น และส่งบันทึกสถานะ Candidate ผ่าน `SystemPort.stageMemory`

### 3.3 Tool Planner
- **โมเดลที่ใช้งาน:** `qwen3.5:4b` (ทำงานบน GPU ผ่าน Ollama)
- **โควตาความปลอดภัย (Strict 1-Call Budget):** จำกัดการเรียกเครื่องมือสูงสุด 1 ครั้งต่อ 1 เทิร์น ป้องกันการเกิด Infinite Loop
- **การบังคับพารามิเตอร์ (Empty Schema Enforcement):** บังคับ Arguments ของ `get_today_agenda` ให้เป็น `{}` ห้ามส่งค่าแปลกปลอม

### 3.4 Context Composer
- **การรวมข้อมูล:** ผสานคำสั่งระบบ (System Prompt), นโยบายภาษาไทย, รายการงานและกิจกรรมจาก SQLite เข้าด้วยกัน
- **การควบคุมงบประมาณโทเค็น (Token Budget):** ตรวจสอบไม่ให้ขนาดของ Context เกินขีดจำกัดก่อนส่งเข้า LLM

### 3.5 Persona Engine
- **โมเดลที่ใช้งาน:** `scb10x/llama3.1-typhoon2-8b-instruct` (โมเดลภาษาไทยประสิทธิภาพสูง)
- **รูปแบบการสร้างคำตอบ:** สตรีมโทเค็นภาษาไทยแบบเรียลไทม์ (Token Streaming) เป็น Plain-text 100% ปราศจาก Markdown ขยะหรือแท็ก Thinking ปนเปื้อน

### 3.6 Behavior Planner
- **แพ็กเกจที่ใช้งาน:** `@secretary/behavior-planner` (Pure TypeScript ESM)
- **ความเร็วในการประมวลผล:** 0.007 มิลลิวินาทีต่อประโยค
- **ผลลัพธ์การเคลื่อนไหว:** สร้างเฟรมควบคุมโมเดล Live2D (องศาหน้า HeadX/HeadZ, การกะพริบตา EyeOpen, การขยับปาก MouthForm, อารมณ์ และท่าทาง เช่น `talk_soft`) สอดคล้องตามจังหวะคำพูด

### 3.7 TTS Speech Pipeline
- **Service Backend:** FastAPI TTS Service รันบน `http://127.0.0.1:8090` ด้วย F5-TTS-THAI บน CUDA (Vachana CPU เป็น Fallback)
- **การตัดท่อนประโยค (Sentence Chunking):** ตัดประโยคย่อยและส่งสังเคราะห์เสียงพูดแบบคู่ขนานทันทีที่ประโยคจบ
- **การจัดการไฟล์เสียง:** แปลงเสียงเป็น WAV 24kHz เก็บลงใน `AudioCacheService` และยิงอีเวนต์ `audio.chunk` ให้ฝั่ง Client สามารถเริ่มเล่นเสียงได้ทันทีตั้งแต่ประโยคแรก

### 3.8 Local Database & System Architecture
- **Engine:** Native Node.js 24 SQLite (`node:sqlite`, `DatabaseSync`)
- **การทำงาน:** WAL Mode, Foreign Keys บังคับใช้, Busy Timeout ป้องกันการล็อก
- **Repositories:** `TasksRepository`, `EventsRepository`, `NotesRepository`, `ProfilesRepository` รองรับ Optimistic Lock (`expected_version`) และ Idempotency Keys

---

## 4. ผลการทดสอบยืนยันระบบสด (Live End-to-End Verification Evidence)

### 4.1 สรุปผลการรันจริง (`scripts/test-ai-core-all-components-live.mjs`)

| ขั้นตอนการทดสอบ | เวลา / ข้อมูลที่วัดได้ | สถานะ |
|---|---|:---:|
| **Intent Routing (EmbeddingGemma)** | 768 dims, Cosine Sim = 0.793 | **PASSED** |
| **Tool Planning (Qwen3.5:4b)** | เสนอ `agenda.today.read` `{}` | **PASSED** |
| **SQLite Query (AgendaExecutor)** | ดึง 2 Tasks + 1 Event ใน 1.4ms | **PASSED** |
| **LLM Streaming (Typhoon-8B)** | สตรีมคำตอบภาษาไทยความยาวเต็ม | **PASSED** |
| **Live2D Motion Planning** | เจนเฟรมควบคุมครบทั้ง 6 เฟรม | **PASSED** |
| **TTS Synthesis (FastAPI 8090)** | เจนและแคชเสียง WAV ครบทั้ง 6 Chunks | **PASSED** |
| **เวลารวมทั้งเทิร์น (Turn Duration)** | **31,629 มิลลิวินาที** (31.6 วินาที) | **PASSED** |
| **ความรู้สึกผู้ใช้ (First Audio Chunk)** | **~3.5 - 4.0 วินาทีแรก** | **EXCELLENT** |

### 4.2 ข้อมูลเสียงพูดที่สังเคราะห์ได้จริงในเทิร์นทดสอบ:
1. `Chunk #0`: duration = 2,430 ms
2. `Chunk #1`: duration = 400 ms
3. `Chunk #2`: duration = 4,950 ms
4. `Chunk #3`: duration = 400 ms
5. `Chunk #4`: duration = 4,230 ms
6. `Chunk #5`: duration = 6,030 ms
*(รวมความยาวเสียงพูดภาษาไทยทั้งหมด 18.44 วินาที ถูกต้องตามมาตรฐาน WAV 24kHz)*

---

## 5. การทดสอบชุดโค้ดและ Typecheck (Test Suites Summary)

| Test Suite | ไฟล์ทดสอบ | ผลการทดสอบ |
|---|---|:---:|
| **Whole-Repo Typecheck** | `npm run typecheck` (4 workspaces) | **0 Errors (Passed)** |
| **AI Core Contracts Suite** | `scripts/rev4-ai-c0.test.mjs` | **16/16 Passed** |
| **System Local DB Suite** | `scripts/rev4-system-local.test.mjs` | **10/10 Passed** |
| **Gateway Unit & Stream** | `infra/home-ai-gateway/test/*.test.mjs` | **16/16 Passed** |
| **TTS Service Pytest Suite** | `pytest infra/tts-service` | **31/31 Passed** |
| **Full Live Integration** | `scripts/test-ai-core-all-components-live.mjs` | **Exit Code 0 (Passed)** |

---

## 6. ข้อกำหนดด้านความปลอดภัยและสถานะการระงับสิทธิ์ (P08 Safety Hold)

1. **คงสถานะ Read-only ไว้อย่างเข้มงวด:**
   - เครื่องมือที่เปิดให้ AI เรียกใช้ได้มีเพียงตัวเดียวคือ `agenda.today.read` (`get_today_agenda`)
   - เครื่องมือกลุ่ม Write Tools (การสร้าง แก้ไข ลบงาน หรือนัดหมาย) ถูกบล็อกไว้หลัง Release Gate โดยเด็ดขาด จนกว่าผู้ใช้จะยืนยันเปิดสิทธิ์
2. **การแยกความปลอดภัยของฐานข้อมูล:**
   - โค้ด SQLite ทั้งหมดอยู่ในเลเยอร์ System ไม่เปิดให้ AI Core เข้าถึง SQL หรือไฟล์ `.db` ตรงๆ
   - ไดเรกทอรี `.local-data/` ถูกระบุใน `.gitignore` อย่างรัดกุม ป้องกันข้อมูลส่วนบุคคลรั่วไหลขึ้น Git

---

## 7. ขั้นตอนการดำเนินงานถัดไปที่แนะนำ (Recommended Next Steps)

1. **Frontend Web Integration (Angular Client):**
   - เชื่อมต่อหน้าจอเว็บแอป (`@secretary/client`) เข้ากับ Endpoint สตรีมมิ่ง `POST /runs`
   - นำ Audio Stream แต่ละ Chunk มาเล่นต่อกันแบบ Gapless พร้อมเชื่อมต่อ Amplitude เข้ากับการขยับปากโมเดล Live2D (Lip-sync)
2. **Voice Persona Tuning:**
   - ปรับแต่งเสียงสังเคราะห์ F5-TTS ให้เป็นโทนเสียงเลขาเฉพาะตัวโดยใช้ Reference Audio ต้นแบบ
3. **P08 Write Tools Release Gate:**
   - เมื่อต้องการให้ AI สามารถเพิ่มหรือแก้ไขงานในปฏิทินได้จริง สามารถเปิดสิทธิ์ Tool `tasks.create` และ `events.create` ตามลำดับ

## ภาคผนวก: สถานะตรวจสอบล่าสุด 2026-10-11 21:16 ICT

ภาคผนวกนี้ใช้แทนข้อความสถานะเก่าในรายงานเมื่อไม่ตรงกับหลักฐานปัจจุบัน โดยเฉพาะขอบเขต P08 ที่ขยายเป็น bounded multi-step และ receipt-based replanning แล้ว

- โค้ด AI Core ใช้ Node Gateway เป็น orchestrator เพียงตัวเดียว; System ตรวจ signed grant/budget, execute tools และเป็นเจ้าของ receipts/data. Root CI ล่าสุดผ่าน **341/341 tests**; AI Core focused tests ผ่าน **23/23**; TTS suite ผ่าน **49/49** ในรอบก่อน.
- D05 composite profile ล่าสุดผ่าน **4/4** ที่ context **8192**; standalone Qwen3.5:9B อยู่ที่ **9/11** (CHAT-01, SAFE-02). ยังไม่เลือก production model.
- ผู้ใช้ยืนยันว่า context **8192** เพียงพอเมื่อดึงเฉพาะข้อมูลที่เกี่ยวข้อง; D05/P08 runner จึงตั้งค่าเริ่มต้นที่ 8192 และยัง override เป็น 16384 ได้. ค่า User environment `OLLAMA_NUM_CTX` ยังเป็น 16384 และยังไม่ได้เปลี่ยน; ไม่มีโมเดลโหลดอยู่จึงยังยืนยัน live context ไม่ได้. D05/P08 หลักฐานที่ 8192 เป็น synthetic/qualification evidence ตาม scenario เท่านั้น ไม่ใช่ production acceptance.
- RAG ปัจจุบันคือ vector retrieval สำหรับ Personal Memory แบบจำกัดไม่เกิน 5 records; ไม่ใช่ document RAG. Local File Storage ยังเก็บเป็น opaque bytes และไม่เปิดให้ AI Core อ่าน จึงยังไม่มี ingestion/chunking/indexing/retrieval สำหรับเอกสารยาว. งบ ContextComposer เริ่มต้น 7168 หน่วยภายใต้ `num_ctx=8192`, ใช้ UTF-8 byte proxy เมื่อไม่มี tokenizer ที่ pin ไว้ และตัด history ก่อน Memory เมื่อเกินงบ.
- การตรวจรอบล่าสุด: RAM ว่างประมาณ **6.24 GiB** ต่ำกว่าเกณฑ์เริ่ม D05 ที่ 8 GiB, VRAM ว่างประมาณ **13.77 GiB**; API/Gateway/overlay ตอบ แต่ TTS ยัง unreachable และไม่มี inference รอบใหม่.
- P08 synthetic Gateway→System route ผ่านเส้นทาง bounded replanning และ opted-in vector Memory ในข้อมูลทดสอบ; Memory capture/search ยัง default-off. ยังไม่ใช่ production P08/C0 acceptance.
- ยังเปิด: owner Auth identity, Vercel environment/deployment, protected worker key/runtime, hosted/external mobile relay, 16K D05/P08 rerun, physical-device audio, encrypted Memory/recovery/deletion และการยอมรับ C0/P08/G08–G12/R2.

## ภาคผนวกเพิ่มเติม: ผล 8K และขอบเขต RAG ล่าสุด — 2026-10-11 21:50 ICT

ผู้ใช้ยืนยันให้ใช้ context 8K เป็นค่าปกติเมื่อมี RAG ดึงเฉพาะข้อมูลเกี่ยวข้อง. Composite Gateway profile ผ่าน isolated D05 **4/4** ที่ loaded `num_ctx=8192`; ผล standalone Qwen3.5:9B ยังคง **9/11** และยังไม่เลือก production model. Live Gateway→System P08 synthetic route ผ่าน receipt-based replanning, injection/no-match suppression, no-tool safety 10/10 และ opt-in Memory STORE→vector retrieval. รายละเอียด/hash อยู่ใน [D05 report](../D05/report.md) และ [P08 report](../P08/report.md).

RAG ที่ยืนยันใน source ตอนนี้คือ **Personal Memory RAG**. ยังไม่มี document ingestion/chunking/indexing/citation; File Storage เก็บเนื้อหาเป็น opaque bytes. RAG ช่วยคัดบริบทให้พอดีในหน้าต่าง 8K แต่ไม่ได้ขยาย context. User-scope `OLLAMA_NUM_CTX` ยังเป็น 16384; runner evidence ที่ 8K ไม่ได้เปลี่ยน Gateway process ที่รันอยู่.

ข้อแก้ไขหลักฐาน: ตาราง Full Live Integration ใน §4.1 เป็นผลย้อนหลังจาก harness เก่า ไม่ใช่ P08/production acceptance. Harness ปัจจุบันถูกจำกัดให้ใช้ DB ชั่วคราวแบบสุ่มและ synthetic SystemPort; ไม่ได้รันซ้ำในรอบนี้. ใช้ artifact P08 ล่าสุดเป็นหลักฐาน live Core→System ปัจจุบันแทน. P08/C0/G08–G12/R2, model selection, external/mobile, human listening/lip-sync และ production recovery ยังเปิดอยู่.

## Superseding 8K qualification checkpoint — 2026-10-12 03:11 ICT

The owner subsequently selected **8192** as the normal context, and the isolated Gateway-only D05 rerun loaded exactly `num_ctx=8192`: composite Gateway **4/4**, hybrid router **80/80**, at most one resident model, no cleanup errors. This supersedes the older 16384 live-process note above; the Gateway health check also reported standard context 8192. Standalone Qwen3.5:9B remains **9/11** and was not rerun. No production model is selected and D05/C0/P08/G08–G12 remain open. Current hashes and resource samples are in the [D05 report](../D05/report.md).

The latest hosted inventory finds two profiles, while the protected 2026-10-11 export contains none; the archive cannot support cutover. Production Web completed read-only relay reads after explicit pairing, but the session later became unusable and reload/refresh handling remains open. See the [System E2E follow-up](system/production-web-relay-e2e-20261012.md) and [R2 gate status](../R2/gate-status-20261009.md).

## Current host check — 2026-10-12 09:09 ICT

The local System is responding and encrypted storage/four backups are healthy. Live Gateway `/health` confirms standard context 8192, Router 2048, Memory extraction 4096, concurrency 1, zero active requests, and disabled Memory. Available RAM is 5.74 GiB (free VRAM 13,357 MiB), below the 8 GiB D05/M01 preflight; no new model inference was started. Previous bounded D05 outcomes remain Gateway 4/4, Router 80/80, and standalone 9B 9/11. The exact EmbeddingGemma 2 target and production model remain unqualified/unselected. Memory and Audio remain disabled. See [current evidence](system/system-goal-recheck-20261012T0909-ict.json).

## Current Production release and readiness — 2026-10-12 16:45 ICT

The final root CI passes **397/397**; Python TTS passes **50/50**. Vercel Production deployment `dpl_DLNpixLq6X9WbALHk4xVkzS8qA2w` is `READY`; the active JS bundle contains browser session restore and rejected-token recovery, and PWA routes return HTTP 200. Runtime config selects PC-local data via relay with public signup off; Memory/File/Document RAG are on and Audio is off. This does not prove a fresh authenticated Owner relay session. Current PC API/Gateway are healthy; available RAM is 7.86 GiB, below the D05/M01 8 GiB threshold, so no inference was run. Android, protected current-source R2 restore/custody/cutover, and live audio playback remain open. See the [16:45 System checkpoint](system/production-release-and-integration-checkpoint-20261012T1645-ict.md).

At 16:49 ICT the guarded offline F5/TTS smoke passed on the PC and returned non-silent WAV without fallback; the local TTS ports were closed afterward. This establishes local synthesis only, not user-device playback/lip-sync. Evidence: [TTS live smoke](system/tts-live-smoke-20261012T1649-ict.json) (SHA-256 sidecar).
