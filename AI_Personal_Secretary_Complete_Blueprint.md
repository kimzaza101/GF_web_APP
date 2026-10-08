# AI Personal Secretary with Virtual Companion

## Complete Implementation Blueprint --- Hybrid Cloud Web/Mobile Application

> **Source of truth สำหรับ Coding AI**
>
> ระบบใช้ **Ionic + Angular + Capacitor + NestJS + Supabase (+ Supabase Queues) +
> Home AI Queue Worker + Home AI Gateway + Ollama + Local LLM + Live2D** โดย Cloud
> ดูแล Application/Data, คอมที่บ้านเป็น AI Brain และอุปกรณ์ผู้ใช้เป็น UI/AI Body
> n8n เป็น **optional prototyping tool เท่านั้น** ไม่ใช่ dependency ของระบบ
> ตาม **ADR-0006**

> **สถานะเอกสาร (Revision 2 --- 2026-10-08):** ปรับปรุงจากฉบับ baseline ให้ตรงกับ
> สถาปัตยกรรมปัจจุบันและความคืบหน้าจริง อ้างอิงจาก `docs/project-overview.md`
> - Baseline ฉบับแรก: SHA-256 `9A0C33B34C0FA56D3FB6A9FFD72EF831FFAFD211404B4CCBDEE4205CE88ECD43`
> - การเปลี่ยนแปลงสำคัญ: n8n ถูกถอดจาก required runtime (ADR-0006), เส้นทาง AI
>   เปลี่ยนเป็น **Supabase Queues + Home Queue Worker (home-pull, ไม่มี tunnel
>   ขาเข้า)**, เพิ่ม Architecture v1 Model Layer ใน Home AI Gateway และอัปเดต
>   สถานะ Gate เป็น P00--P07 จริง
> - สถานะล่าสุดแบบ realtime ดูที่ `docs/project-overview.md` และ
>   `docs/agent-handoff.md` เสมอ

------------------------------------------------------------------------

## 1. Product Definition

พัฒนา AI Personal Secretary ที่ใช้งานได้ทั้ง Web และ Mobile (Android) มี Virtual
Companion เป็นส่วนติดต่อหลัก ผู้ใช้สามารถคุยด้วยภาษาธรรมชาติ (ไทย) และให้ AI
จัดการข้อมูลจริง เช่น Tasks, Calendar และ Notes

### Core Principles

-   Core application ต้องทำงานได้แม้ Home AI Server offline
-   AI เป็น intelligent layer ไม่ใช่ dependency ของ CRUD
-   LLM ห้ามเขียนฐานข้อมูลโดยตรง และห้ามมี database credential
-   AI write action ทุกชนิดต้องผ่าน validated NestJS Tool API
-   คำขอ AI เป็นแบบ **asynchronous** ผ่าน Supabase Queues โดย Home Worker
    pull งานด้วย outbound HTTPS (ไม่มี inbound tunnel --- ADR-0006)
-   Live2D แยกจาก AI ผ่าน `CharacterControllerService` + Behavior Planner
-   Ollama (`:11434`) และ Home AI Gateway (`:3002`) ห้ามเปิดออกนอก loopback

### Core User Stories

-   สมัคร / Login / Logout / Reset Password
-   Task CRUD, priority, due date, complete
-   Calendar Event CRUD
-   Notes CRUD และ search (ภาษาไทย)
-   AI อ่าน Tasks / Events / Notes *(P08)*
-   AI สร้างหรือแก้ข้อมูลผ่าน Tool Calling *(P08)*
-   Character เปลี่ยน expression/motion ตาม AI response *(P08 ต่อยอดจาก G06)*
-   เมื่อ Home AI offline ระบบหลักยังใช้งานได้

------------------------------------------------------------------------

## 2. Frozen Architecture (ตาม ADR-0006)

``` text
[ Ionic + Angular + Capacitor ]                (DEVICE)
  |-- UI / Tasks / Calendar / Notes / Settings
  |-- Chat (P08 placeholder ปัจจุบัน)
  |-- Live2D Runtime + CharacterController + Behavior Planner
  |-- AudioQueueService + LipSyncService
  |
  | HTTPS (Bearer JWT / user-scoped)
  v
[ NestJS Cloud API :3001 ]                     (CLOUD)
  |-- SupabaseAuthGuard: verify JWT, derive user_id
  |-- Business Logic / Validation
  |-- CRUD API (Tasks, Events, Notes, Profile)
  |-- AI Job Enqueue (คืน run_id ให้ client)
  |-- Tool API (สำหรับ AI callback แก้ไขข้อมูล)
  |
  v
[ Supabase ]
  |-- PostgreSQL 17 + RLS
  |-- GoTrue Auth + Realtime
  |-- pgmq Queues: assistant_ai_requests / assistant_ai_results
  ^
  | Outbound HTTPS Poll (home-pull; ไม่ต้องมี Public IP / Tunnel)
  |
[ Home AI Queue Worker ]                       (HOME PC)
  |-- Poll งานจาก Supabase Queues (outbound เท่านั้น)
  |-- ส่งงานเข้า Gateway ผ่าน loopback
  |-- Publish ผลกลับเข้าคิว / NestJS finalize API
  |
  v  loopback only
[ Home AI Gateway :3002 ]  -->  [ Ollama :11434 ]  -->  [ Local LLM ]
```

### Boundary Rules

1.  Ionic/Client ห้ามมี Supabase Service Role Key (`SUPABASE_SECRET_KEY`
    อยู่ฝั่ง Server เท่านั้น)
2.  Ollama `:11434` และ Home AI Gateway `:3002` bind เฉพาะ `127.0.0.1`
    **ห้าม port-forward ออก Public Internet**
3.  ไม่มี Inbound Tunnel ตาม ADR-0006 --- Home Worker ใช้ outbound HTTPS
    poll งานจาก Supabase Queues เท่านั้น
4.  AI Tool Calls ต้อง execute ผ่าน NestJS Tool API; Home Queue Worker
    ห้ามเขียน application tables โดยตรง
5.  `user_id` ต้อง derive จาก verified JWT บน NestJS เสมอ
6.  Client-supplied `user_id` หรือค่า `user_id` จาก LLM ห้ามใช้เป็น
    source of truth
7.  กฎ D15: source code, caches, build outputs, temp files, Docker
    volumes อยู่บนไดรฟ์ `D:` (Android SDK อ่านอย่างเดียวจาก `E:`)
    ห้ามติดตั้ง global package บน `C:`
8.  n8n เป็น optional local prototyping tool (`infra/n8n`) ไม่ได้อยู่ใน
    production path

------------------------------------------------------------------------

## 3. Repository Structure (โครงสร้างจริงปัจจุบัน)

``` text
D:\GF_web_APP\
├─ AI_Personal_Secretary_Complete_Blueprint.md   # ไฟล์นี้ (Frozen Specification)
├─ AI_Secretary_Execution_Plan_TH.md             # แผนงาน P00–P12 + Gate Acceptance
├─ AI_Secretary_Agent_Handoff_Prompt_TH.md       # Agent Handoff Guide
├─ Behavior_Planner_Implementation_Blueprint.md  # Blueprint ของ Behavior Planner
├─ Behavior_Planner_Execution_Plan_TH.md         # แผน BP01–BP03
├─ .env.example                                  # ชี้ไปยัง env templates ราย component
│
├─ apps/
│  ├─ client/                                    # Ionic 9 + Angular 22 + Capacitor 8
│  │  ├─ android/                                # Native Android shell (debug APK)
│  │  └─ src/app/
│  │     ├─ core/                                # AuthService, ApiClient, Route Guards
│  │     ├─ pages/                               # Login/Register/Forgot/Reset/Home/Tasks/Settings
│  │     ├─ tabs/                                # Tab shell (home, chat, tasks, calendar, notes, settings)
│  │     ├─ home/  tasks/  calendar/  notes/     # Feature implementations
│  │     ├─ chat/                                # Placeholder (รอ P08)
│  │     ├─ audio/                               # AudioQueueService, LipSyncService
│  │     └─ character/
│  │        ├─ character-controller.service.ts   # Core controller (G06)
│  │        ├─ character-controller.contract.ts  # Types + Emotion enum
│  │        ├─ character-controller.policy.mjs   # Motion/asset allow-list + fallback
│  │        ├─ behavior/                         # BehaviorPlannerService wrapper
│  │        └─ live2d/                           # Live2dDebugPage, WebGL renderer
│  │
│  └─ api/                                       # NestJS 12 (:3001)
│     └─ src/
│        ├─ health.controller.ts
│        ├─ auth/                                # Profile API + Supabase Auth Guard
│        ├─ tasks/                               # CRUD + version + idempotency
│        ├─ events/                              # CRUD + overlap range query
│        └─ notes/                               # CRUD + Thai ILIKE search
│
├─ packages/
│  ├─ contracts/                                 # @secretary/contracts (Zod)
│  └─ behavior-planner/                          # @secretary/behavior-planner (pure TS)
│
├─ infra/
│  ├─ supabase/migrations/                       # P02, P03, P04, P07 (queue)
│  ├─ home-ai-gateway/                           # Gateway :3002 + tests
│  ├─ home-ai-worker/                            # Host-pull queue worker + tests
│  ├─ n8n/                                       # Local n8n (optional tool)
│  ├─ tts-service/                               # Thai TTS draft (FastAPI :8090)
│  └─ docker/                                    # Docker compose assets
│
├─ model/                                        # Live2D "Sparks" assets (source of truth)
├─ scripts/                                      # Test suites + prepare-live2d-assets.mjs
├─ docs/                                         # ADR, contracts, evidence, registers
└─ third_party/live2d/cubism-web-sdk-r5/         # Cubism Web SDK 5-r.5 (vendored)
```

------------------------------------------------------------------------

## 4. Frontend --- Ionic + Angular

### Routes (จาก `apps/client/src/app/app.routes.ts`)

  Route              Purpose                        Auth
  ------------------ ------------------------------ -------
  `/login`           Login                          Public
  `/register`        Register                       Public
  `/forgot-password` ขอ reset password              Public
  `/reset-password`  ตั้งรหัสผ่านใหม่                Yes
  `/auth/callback`   Auth redirect callback         Public
  `/debug/live2d`    Live2D debug/diagnostics       Yes
  `/home` (tab)      Dashboard + Character          Yes
  `/chat` (tab)      AI Chat (placeholder รอ P08)   Yes
  `/tasks` (tab)     Task Manager                   Yes
  `/calendar` (tab)  Calendar (month + agenda)      Yes
  `/notes` (tab)     Notes + Search                 Yes
  `/settings` (tab)  Profile / Persona settings     Yes

Protected routes ใช้ `requireAuthGuard` / `publicOnlyGuard` ทั้งหมด
Mobile ใช้ Bottom Tabs ส่วน Desktop ใช้ Sidebar/Split Pane ได้ Character
canvas ต้อง responsive

### Angular Services (หลัก)

-   `AuthService` + Route Guards (`core/`)
-   `ApiClientService` (Bearer JWT, user-scoped)
-   Task / Event / Note API services (signals-based state)
-   `CharacterControllerService` + `BehaviorPlannerService`
-   `AudioQueueService` + `LipSyncService`
-   Profile/Settings API

------------------------------------------------------------------------

## 5. Live2D Integration (P05/G05 + P06/G06 --- ปิดแล้ว)

Runtime ใช้ **Cubism Web SDK 5-r.5** (vendored ที่
`third_party/live2d/cubism-web-sdk-r5/`) กับโมเดล **"Sparks"**:

-   `sparks.model3.json` (manifest)
-   `.moc3` (compiled --- **ห้ามแก้ไข** เพราะไม่มี authoring project)
-   `physics3.json`, `cdi3.json`, 2 texture files
-   `Expressions/` 12 ไฟล์, `Motions/` 9 motion groups

Source assets อยู่ที่ `model/` และถูก bundle ไปยัง runtime ด้วย:

``` bash
node scripts/prepare-live2d-assets.mjs
# -> apps/client/src/assets/live2d/model/sparks/
# -> apps/client/src/assets/live2d/shaders/WebGL/
```

**ห้าม rename/restructure asset ก่อนโหลด `.model3.json` สำเร็จ** เพราะ
manifest อ้าง relative paths

ข้อจำกัดของโมเดล: `LipSync Ids` ใน manifest **ว่าง** จึงไม่มีพารามิเตอร์
ปากสำหรับ lip sync โดยตรง --- สถานะ speaking จึงเล่น motion `TalkSoft`
แทน และ `LipSyncService` คำนวณ `mouthOpen` จาก audio amplitude (ถ้ามีเสียง)

### CharacterController (contract จริง: `character-controller.contract.ts`)

``` ts
export type Emotion =
  | 'neutral' | 'happy' | 'excited' | 'thinking' | 'worried'
  | 'annoyed' | 'shy' | 'sad' | 'sleepy' | 'surprised';

export type CharacterCommand = {
  emotion: Emotion;
  motion?: string;
  intensity?: number;
  speaking?: boolean;
};

export interface CharacterController {
  load(modelUrl: string): Promise<void>;
  setEmotion(emotion: Emotion): Promise<void>;
  playMotion(name: string, priority?: number): Promise<void>;
  setSpeaking(active: boolean): void;
  reset(): Promise<void>;
}
```

### Character Mapping (จริงจาก `character-controller.policy.mjs`)

Controller map อารมณ์ทั้ง 10 ลง **6 visual states** ผ่าน `EMOTION_VISUALS`
โดยใช้ alias `MOTION_GROUPS` และ fallback เป็น `idle` เสมอเมื่อค่าไม่รู้จัก:

``` json
{
  "EMOTION_VISUALS": {
    "neutral":  { "expression": null,      "motion": "idle",     "priority": 1 },
    "happy":    { "expression": null,      "motion": "cheer",    "priority": 2 },
    "excited":  { "expression": null,      "motion": "cheer",    "priority": 3 },
    "thinking": { "expression": null,      "motion": "thinking", "priority": 2 },
    "annoyed":  { "expression": "03_angry","motion": "idle",     "priority": 2 },
    "sleepy":   { "expression": null,      "motion": "sleep",    "priority": 2 }
  },
  "MOTION_GROUPS": {
    "idle": "Idle",       "talk": "TalkSoft",      "cheer": "HappyBounce",
    "thinking": "ThinkingChin", "sleep": "Sleep",  "nod": "Nod",
    "lookAway": "LookAway", "surprised": "Surprised"
  }
}
```

กฎของ policy: priority clamp `[1,3]`, intensity clamp `[0,1]`, unknown
emotion → `neutral`, unknown motion → `idle`, `setSpeaking(true)` →
`TalkSoft`, และมี lifecycle `runWithThinking(...)` สำหรับสถานะคิดงาน

### Live2D Gate (G05) --- ผ่านแล้ว 2026-10-08

-   [x] Model โหลดได้ (Web + Android)
-   [x] Texture แสดงถูก
-   [x] Physics ทำงาน
-   [x] Idle ทำงาน
-   [x] Debug expression ทำงาน (`/debug/live2d`, 12 expressions)
-   [x] Motion อย่างน้อย 3 แบบทำงาน (พบ 9 motion groups)
-   [x] Unknown motion fallback เป็น idle
-   [x] Character โหลดพลาดแล้ว App ไม่ crash (Android asset-failure
    fallback + recovery)

หลักฐาน: `docs/evidence/P05/report.md` (screenshot Web authenticated
route, WebGL cleanup/re-entry, Android fallback/recovery)

------------------------------------------------------------------------

## 6. Supabase Database

### ตารางที่ implement แล้ว (P02--P04)

### `profiles`

``` text
id uuid PK -> auth.users.id
display_name text
timezone text            # default Asia/Bangkok
persona_preferences jsonb
created_at timestamptz
updated_at timestamptz
```

### `tasks`

``` text
id uuid PK
user_id uuid FK
title text NOT NULL
description text
status text       # todo | doing | done  (check constraint)
priority text     # low | medium | high (check constraint)
due_at timestamptz
completed_at timestamptz   # invariant ผูกกับ status = 'done'
version int                # optimistic concurrency
created_at timestamptz
updated_at timestamptz
```

### `events`

``` text
id uuid PK
user_id uuid FK
title text NOT NULL
description text
start_at timestamptz NOT NULL
end_at timestamptz
location text
created_at timestamptz
updated_at timestamptz
```

### `notes`

``` text
id uuid PK
user_id uuid FK
title text
content text NOT NULL
created_at timestamptz
updated_at timestamptz
```

### คิวงาน AI (P07 --- ADR-0006)

ใช้ **pgmq (Supabase Queues)** สองคิว:

``` text
pgmq.q_assistant_ai_requests   # คำขอ AI จาก NestJS
pgmq.q_assistant_ai_results    # ผลประมวลผลจาก Home Worker
```

-   RLS บนคิวทั้งสอง: เข้าถึงได้เฉพาะ user ที่มี
    `app_metadata.ai_queue_worker = 'true'` (worker-scoped)
-   การส่ง/อ่าน payload ทำผ่าน fixed RPC functions เท่านั้น (pgmq schema
    ถูก revoke จาก public/anon/authenticated)

### ตารางที่รอ P08 (ON HOLD)

``` text
conversations, messages, personas, ai_runs
# schema จะออกแบบใน P08 เมื่อผู้ใช้ปลด hold
# memories (pgvector) เป็น Phase ถัดไปของ memory embedding
```

### RLS

Owned tables ทุกตารางใช้แนวคิด:

``` sql
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id)
```

Indexes หลัก (ติดตั้งแล้ว):

``` text
tasks(user_id, due_at), tasks(user_id, status)
events(user_id, start_at)
notes(user_id, updated_at)
messages(conversation_id, created_at)   # รอ P08
```

------------------------------------------------------------------------

## 7. NestJS API Contract (implement แล้ว + รอ P08)

  Method   Endpoint                Purpose                        สถานะ
  -------- ----------------------- ------------------------------ ---------
  GET      `/health`               API health                     ใช้งาน
  GET      `/auth/profile`         Profile ของผู้ใช้               ใช้งาน
  PATCH    `/auth/profile`         แก้ timezone/persona prefs     ใช้งาน
  GET      `/tasks`                List tasks (cursor pagination) ใช้งาน
  POST     `/tasks`                Create task (idempotency key)  ใช้งาน
  GET      `/tasks/:id`            Get task                       ใช้งาน
  PATCH    `/tasks/:id`            Update task (version check)    ใช้งาน
  DELETE   `/tasks/:id`            Delete task                    ใช้งาน
  POST     `/tasks/:id/complete`   Complete task                  ใช้งาน
  GET      `/events`               List events (overlap range)    ใช้งาน
  POST     `/events`               Create event                   ใช้งาน
  GET      `/events/:id`           Get event                      ใช้งาน
  PATCH    `/events/:id`           Update event                   ใช้งาน
  DELETE   `/events/:id`           Delete event                   ใช้งาน
  GET      `/notes`                List/search notes (Thai)       ใช้งาน
  POST     `/notes`                Create note                    ใช้งาน
  GET      `/notes/:id`            Get note                       ใช้งาน
  PATCH    `/notes/:id`            Update note                    ใช้งาน
  DELETE   `/notes/:id`            Delete note                    ใช้งาน
  POST     `/ai/...`               Enqueue AI run / Tool API      รอ P08

Protected endpoints รับ:

``` http
Authorization: Bearer <supabase-jwt>
```

NestJS ต้อง verify token และ derive user identity เอง
(Strict failsafe) เส้นทาง AI ของฝั่ง NestJS (enqueue คืน `run_id`, status
polling, finalize ผลจาก worker, Tool API สำหรับ AI callback) จะถูกสร้างใน
**P08** ตาม ADR-0006

------------------------------------------------------------------------

## 8. AI Response Contract (draft --- รอ P08)

รูปแบบเป้าหมายปลายทาง (NestJS → Client) คงเดิม:

``` json
{
  "message": "เพิ่มงานให้แล้วนะ พรุ่งนี้ 4 โมงเย็น",
  "emotion": "happy",
  "motion": "nod",
  "tool_results": [
    {
      "tool": "create_task",
      "success": true,
      "entity_id": "uuid"
    }
  ],
  "suggestions": ["ดูงานพรุ่งนี้", "เพิ่มการแจ้งเตือน"]
}
```

ส่วนของ Home AI Gateway (implement แล้ว) ผลลัพธ์จาก
`POST /v1/persona/speak` เป็น metadata ที่แมปต่อเข้า CharacterController
ได้ทันที:

``` json
{
  "text": "...ข้อความภาษาไทย...",
  "emotion": "happy",
  "intent": "confirm",
  "intensity": 0.8,
  "conversation_state": "normal"
}
```

### Rules (คงเดิม)

-   `emotion` ต้องอยู่ใน enum; unknown → `neutral`
-   Persona Engine **ห้ามคืนชื่อ motion/ชื่อไฟล์ตรง** --- ใช้
    emotion/intent/intensity แล้วให้ Behavior Planner + policy แมปเป็น
    motion เอง
-   unknown motion → `idle`
-   `tool_results` ต้องมาจาก server result
-   LLM ห้าม fabricate tool success
-   Tool error ต้องสะท้อนว่าไม่สำเร็จ
-   Date/time normalize เป็น ISO-8601, timezone จาก profile ของผู้ใช้
    (Asia/Bangkok)

------------------------------------------------------------------------

## 9. AI Tools (Dynamic Tool Schemas ใน Home AI Gateway)

Gateway สร้าง tool schema แบบ granular ตาม domain
(`tasks`, `calendar`, `notes`, `reminders`) จาก
`infra/home-ai-gateway/src/tools-registry.mjs`:

  Tool              Domain        Result
  ----------------- ------------- ----------
  `get_tasks`       tasks         `Task[]`
  `list_tasks`      tasks         `Task[]`
  `create_task`     tasks         `Task`
  `update_task`     tasks         `Task`
  `complete_task`   tasks         `Task`
  `get_events`      calendar      `Event[]`
  `list_events`     calendar      `Event[]`
  `create_event`    calendar      `Event`
  `create_note`     notes         `Note`
  `search_notes`    notes         `Note[]`
  `create_reminder` reminders     `Reminder`

หมายเหตุ:

-   Execution ของ tool ทั้งหมดต้องผ่าน **NestJS Tool API** (เชื่อมจริงใน
    P08) --- Gateway/LLM ห้ามแตะฐานข้อมูล
-   Destructive tools เช่น delete **ยังไม่เปิด** และเมื่อเพิ่มต้องมี
    confirmation
-   คำสั่งซับซ้อน (หลายขั้นตอน/มีเงื่อนไข) เข้า Deep Planner
    (`/v1/deep-planner/plan`) ก่อนออกเป็น sequential tool calls

------------------------------------------------------------------------

## 10. AI Orchestration --- Supabase Queues + Home Worker (แทนที่ n8n Workflow)

ตาม **ADR-0006** เส้นทาง AI เป็นแบบ asynchronous home-pull ทั้งหมด
(ไม่มี n8n ใน production path):

``` text
User (Chat, P08)
   ↓
NestJS /ai/* : verify JWT + enqueue ลง pgmq.q_assistant_ai_requests
   ↓
คืน run_id ให้ Client ทันที (ไม่บล็อกรอ LLM)
   ↓
Supabase Queues (durable, RLS worker-scoped)
   ↑ Outbound HTTPS poll (POLL_INTERVAL_MS, visibility timeout,
   |  MAX_ATTEMPTS=3) — ไม่ต้องเปิดพอร์ต/ไม่ต้องมี Public IP
[ Home AI Queue Worker ]
   ↓ loopback
Home AI Gateway :3002
   |-- Intent Router → conversation | tool | complex_tool
   |-- Fast Tool Planner (temp 0.1) / Deep Planner (multi-step)
   |-- Ollama (loopback :11434)
   |-- Thai Persona Engine (text + emotion/intent/intensity)
   ↓
Publish ผลลง pgmq.q_assistant_ai_results
   ↓
NestJS finalize API (P08) → validate → persist assistant message
   ↓
Client poll status/run_id → แสดงผล + สั่ง Character ผ่าน Behavior Planner
```

กฎการ orchestrate:

-   CRUD route ไม่รอ worker/gateway/AI health แบบ blocking
-   Worker ไม่เขียน application tables ตรง --- ส่งผลผ่าน NestJS API
-   n8n (`infra/n8n`, local `:5678`) ใช้ prototyping ได้ แต่ไม่ใช่
    dependency ของ production

------------------------------------------------------------------------

## 11. Home AI Server

Components:

``` text
Home PC
├─ Home AI Queue Worker      (outbound poll Supabase Queues)
├─ Home AI Gateway :3002     (loopback only, zero-dependency Node ESM)
├─ Ollama 0.35.1 :11434      (loopback only, RTX 5060 Ti 16GB + CPU fallback)
├─ Local LLM models (D:\OllamaModels)
│   ├─ qwen2.5-coder:7b  (Primary Tool Calling)
│   ├─ qwen3.5:9b        (Deep Planner & Persona Brain)
│   ├─ qwen3:4b          (Fast Tool Planner)
│   └─ nomic-embed-text  (768-dim embeddings)
└─ Local TTS draft :8090     (FastAPI --- F5-TTS Thai / Vachana)
```

### Gateway API (Architecture v1 --- `docs/contracts/home-ai-gateway-api.md`)

  Endpoint                  Method   Auth          หน้าที่
  ------------------------- -------- ------------- ---------------------------------------
  `/health`                 GET      Public        สถานะ Gateway + Ollama
  `/v1/router/intent`       POST     Bearer Token  จำแนก intent (`conversation`/`tool`/`complex_tool`)
  `/v1/planner/plan`        POST     Bearer Token  Fast Tool Planner (temp 0.1, dynamic schemas)
  `/v1/deep-planner/plan`   POST     Bearer Token  Deep Planner หลายขั้นตอน
  `/v1/persona/speak`       POST     Bearer Token  สังเคราะห์คำตอบไทย + emotion/intent metadata
  `/v1/embeddings/embed`    POST     Bearer Token  768-dim embeddings (nomic-embed-text)
  `/v1/assistant/chat`      POST     Bearer Token  Unified pipeline (router → tool → persona)
  `/v1/chat`                POST     Bearer Token  Proxy ตรงสู่ Ollama + concurrency guard

### Security

``` text
Supabase Queues
   ↑ outbound HTTPS poll
Home AI Worker
   ↓ loopback
Home AI Gateway :3002
   ↓ loopback
Ollama 127.0.0.1:11434
```

-   Bearer token ตรวจแบบ timing-safe (`crypto.timingSafeEqual`)
-   Concurrency `MAX_CONCURRENT_REQUESTS = 1` --- งานทับกันได้ `429 BUSY`
    + `Retry-After: 3`
-   Body limit `MAX_BODY_BYTES` (256 KB) เกินคืน `413`
-   Timeout ผ่าน `REQUEST_TIMEOUT_MS` (90s ใน env template) คืน `504`
-   Error format มาตรฐาน `{ "error": { "code", "message" } }`

**ห้าม port-forward Ollama 11434 และ Gateway 3002 ออก Public Internet
ทั้งคู่**

------------------------------------------------------------------------

## 12. Persona

Core prompt (คงเดิม):

``` text
ROLE:
You are a personal AI secretary represented by a virtual companion.

BEHAVIOR:
- Friendly, concise, proactive but not intrusive.
- Help manage tasks, events and notes.
- Never claim an action succeeded until a tool result confirms success.
- Ask for clarification only when a required field cannot be safely inferred.
- Use locale/timezone supplied by the server.

CHARACTER:
- Return only allowed emotion/motion names.
- Do not invent character states.

TOOLS:
- Use tools when application data must be read or modified.
- Never fabricate tool results.
```

เพิ่มเติมจากสถาปัตยกรรมปัจจุบัน:

-   **Thai Persona Engine** (ใน Gateway) สังเคราะห์คำตอบภาษาไทยจาก
    verified tool result พร้อม metadata `emotion/intent/intensity/
    conversation_state` --- prompt ฝั่ง engine ห้ามให้ LLM คืนชื่อท่าทาง
    Live2D หรือชื่อไฟล์ตรง
-   Persona "แฟนสาวเลขา" เป็น config แยกจาก Core Prompt เพื่อเปลี่ยน
    Persona อื่นได้ในอนาคต (ตาราง `personas` รอ P08)

------------------------------------------------------------------------

## 13. Authentication & Security

-   Supabase Auth (GoTrue) เป็น Identity Provider + session refresh +
    password reset (P02 ผ่าน)
-   NestJS `SupabaseAuthGuard` verify JWT (strict failsafe) แล้ว derive
    `user_id` เอง
-   RLS ทุก owned table (ทดสอบ User A/B isolation แล้ว)
-   `SUPABASE_SECRET_KEY` (service role) อยู่ฝั่ง Server เท่านั้น
-   pgmq queues: RLS จำกัดเฉพาะ worker (`app_metadata.ai_queue_worker`)
-   Home Gateway + Worker: Bearer token timing-safe, credentials อยู่ใน
    secure local secret store เท่านั้น
-   **ไม่มี Inbound Tunnel** (ADR-0006) --- ทุกการเชื่อมเข้า Home เป็น
    outbound จาก Worker
-   จำกัด CORS (`ALLOWED_ORIGINS`), DTO/schema validation, bounded
    pagination
-   จำกัด context ที่ส่ง LLM, ห้าม log secret/token
-   กฎ D15: ห้ามเขียน/ติดตั้ง global package บน `C:`

------------------------------------------------------------------------

## 14. Realtime (P09 --- ยังไม่เริ่ม)

``` text
User → AI → create_task
             ↓
          NestJS (Tool API)
             ↓
          Supabase
             ↓
      Realtime Event
             ↓
        Ionic Store
             ↓
         Task UI
```

ถ้า Realtime ใช้ไม่ได้ ให้ HTTP refetch หลัง tool success
(ระหว่างรอ P09 จะใช้ HTTP refetch เป็นพื้นฐานก่อน)

------------------------------------------------------------------------

## 15. Notifications (P10 --- ยังไม่เริ่ม)

V1:

-   Task due reminder
-   Upcoming Event reminder
-   Overdue indicator
-   Character reaction เมื่อเปิด notification

Notification ใช้ `due_at` / `start_at` โดยตรง ไม่ต้องเรียก LLM ทุกครั้ง
(Tool schema `create_reminder` เตรียมไว้ใน Gateway แล้ว แต่ execution
จะเปิดหลัง P08)

------------------------------------------------------------------------

## 16. Voice --- Optional Phase (บางส่วนเตรียมแล้ว)

``` text
Microphone
  ↓
Speech-to-Text (ยังไม่เริ่ม)
  ↓
/ai/chat (P08)
  ↓
LLM + Tools
  ↓
Text-to-Speech — infra/tts-service (draft, FastAPI :8090)
   ├─ F5-TTS Thai (GPU CUDA)
   └─ Vachana (CPU fallback)
  ↓
AudioQueueService (FIFO + interrupt policy) — apps/client/src/app/audio/
  ↓
LipSyncService (mouthOpen smoothing 0.65/0.35, dead-zone < 0.05)
  ↓
Live2D speaking (โมเดลไม่มี LipSync IDs → ใช้ motion TalkSoft)
```

Voice ไม่ใช่ MVP gate แต่ audio pipeline ฝั่ง client มี unit tests
แล้ว (`scripts/audio-queue-lipsync.test.mjs`)

------------------------------------------------------------------------

## 17. Failure Strategy

  Failure                   Expected Behavior
  ------------------------- -------------------------------------------------------
  Home PC off               งาน AI ค้างในคิว worker กลับมาทำต่อได้; CRUD/Auth ปกติ
  Worker/Gateway down       Jobs รอตาม visibility timeout + MAX_ATTEMPTS=3; AI offline แต่ Core App ทำงาน
  Gateway busy              `429 BUSY` + `Retry-After: 3` (concurrency = 1)
  Ollama error              Fallback models + `502 BAD_GATEWAY`; ห้ามอ้าง tool success
  Supabase down             Data error และ AI ห้ามอ้าง Tool success
  Realtime down             HTTP refetch
  Unknown Live2D motion     Fallback `idle` (ผ่านการทดสอบ G05/G06)
  Live2D load fail          Placeholder avatar; App ยังใช้งานได้ (ผ่าน Android fallback/recovery แล้ว)

------------------------------------------------------------------------

## 18. Environment Variables

Env templates แยกตาม component (root `.env.example` เป็น index ชี้ไปหา):
`apps/client/.env.example`, `apps/api/.env.example`,
`infra/n8n/.env.example`, `infra/home-ai-gateway/.env.example`,
`infra/home-ai-worker/.env.example`

``` env
# CLIENT (apps/client) — public config เท่านั้น ห้ามมี secret
API_BASE_URL=http://127.0.0.1:3001
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_PUBLISHABLE_KEY=
AUTH_REDIRECT_URL=http://127.0.0.1:4200/auth/callback
NATIVE_AUTH_REDIRECT_URL=app.gfweb.secretary://auth/callback

# CLOUD API (apps/api)
HOST=127.0.0.1
PORT=3001
ALLOWED_ORIGINS=http://localhost:4200,...
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=            # server-only
N8N_AI_WEBHOOK_URL=             # optional (n8n path เท่านั้น)
N8N_SHARED_SECRET=              # optional

# HOME AI GATEWAY (infra/home-ai-gateway)
PORT=3002
HOST=127.0.0.1
GATEWAY_TOKEN=
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen2.5-coder:7b
OLLAMA_FALLBACK_MODELS=qwen3.5:9b,qwen3:4b,qwen2.5-coder:1.5b
OLLAMA_NUM_GPU=0
REQUEST_TIMEOUT_MS=90000
MAX_BODY_BYTES=262144
MAX_CONCURRENT_REQUESTS=1

# HOME AI WORKER (infra/home-ai-worker)
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_PUBLISHABLE_KEY=
SUPABASE_WORKER_EMAIL=
SUPABASE_WORKER_PASSWORD=       # เก็บใน secure local secret store
GATEWAY_URL=http://127.0.0.1:3002
GATEWAY_TOKEN=
GATEWAY_TIMEOUT_MS=90000
QUEUE_VISIBILITY_SECONDS=180
POLL_INTERVAL_MS=2000
MAX_ATTEMPTS=3
```

ห้าม commit secret จริง --- templates มีแต่ blank/local placeholder

------------------------------------------------------------------------

## 19. Development Order --- สถานะ Gate จริง (P00--P12)

รายละเอียด acceptance อยู่ใน `AI_Secretary_Execution_Plan_TH.md`
หลักฐานทั้งหมดอยู่ใน `docs/evidence/`

| Phase / Gate | ขอบเขต | สถานะ |
| --- | --- | --- |
| P00 / G00 | Inventory, SHA-256 baseline, ADRs | ✅ PASSED |
| P01 / G01 | Bootstrap: npm workspaces, Angular/Ionic shell, NestJS health, CI, Android shell | ✅ PASSED |
| P02 / G02 | Supabase Auth: profiles, RLS User A/B, reset password, Android smoke | ✅ PASSED |
| P03 / G03 | Tasks CRUD: pagination, idempotency, optimistic concurrency, Android UI | ✅ PASSED |
| P04 / G04 | Calendar & Notes: overlap query, Thai search, month/agenda UI, timezone DST | ✅ PASSED |
| BP01–BP03 | (Parallel) Behavior Planner `@secretary/behavior-planner` (pure TS, 37 tests) | ✅ PASSED |
| P05 / G05 | Live2D Loader: Cubism 5-r.5, Sparks model, WebGL, fallback | ✅ PASSED (2026-10-08) |
| P06 / G06 | CharacterController: 6 visual states, motion allowlist, lifecycle | ✅ PASSED (CI 79/79) |
| P07 / G07 | Gateway + Architecture v1 Model Layer + host-pull queue worker | 🟡 LOCAL PASS — hosted roundtrip ยังไม่ยืนยัน |
| n8n Local | Local n8n เป็น optional prototyping tool | 🟡 OPTIONAL |
| P08 / G08 | AI Chat multi-turn, conversation schema, AI enqueue/status/finalize | ⏸️ ON HOLD (รอคำสั่งผู้ใช้) |
| P09–P12 | Realtime Sync, Proactive Reminders, Resilience, Production Packaging | ⬜ NOT STARTED |

ขั้นต่อไป: ปิด G07 (hosted Supabase queue roundtrip) และ/หรือเริ่ม P08
เมื่อผู้ใช้ปลด hold

------------------------------------------------------------------------

## 20. MVP Definition of Done --- สถานะปัจจุบัน

-   [x] Web build ได้ (`npm run ci` / production build)
-   [x] Android build ได้ (debug APK ติดตั้งบนเครื่องจริง `DNP_NX9`)
-   [x] Register/Login/Logout (+ reset password, session restore)
-   [x] Task CRUD
-   [x] Calendar
-   [x] Notes
-   [x] Supabase RLS (User A/B isolation ผ่าน live test)
-   [x] Live2D model โหลดได้ (G05)
-   [x] Character มี 4--6 states (6 visual states, G06)
-   [ ] NestJS → Queue → Worker → Gateway → Ollama ครบวงจร (local
    ผ่านทั้งหมด; **รอ hosted roundtrip ปิด G07**)
-   [ ] Structured AI Response end-to-end (P08)
-   [ ] AI อ่าน Tasks (P08)
-   [ ] AI สร้าง Task ภาษาไทย (P08)
-   [ ] Realtime/Refetch sync UI (P09)
-   [ ] Home AI offline แล้ว Core App ไม่ล่ม (ออกแบบตามหลักนี้แล้ว;
    fault-injection test รอ G11)
-   [x] ไม่มี privileged secret ใน Client (env templates เป็น
    placeholder ทั้งหมด)

------------------------------------------------------------------------

## 21. Test Checklist

### Functional

-   [x] User A ไม่เห็นข้อมูล User B (live RLS test ผ่าน)
-   [x] Task/Event/Note CRUD จาก UI + HTTP live test
-   [ ] AI อ่าน Tasks (P08)
-   [ ] AI สร้าง Task ภาษาไทย (P08)
-   [ ] AI ไม่ fabricate success (P08)
-   [x] Character emotion ถูกต้อง (Android 6-state visual matrix, G06)
-   [x] Character motion ถูกต้อง (allow-list + fallback, G06)

### Security

-   [x] Protected API ไม่มี Token → `401`
-   [x] ปลอม `user_id` ไม่ได้ (server-derived identity)
-   [x] RLS block cross-user
-   [x] Home Gateway ไม่มี Credential → Reject (timing-safe guard)
-   [x] Client ไม่มี Service Role Key
-   [x] Client ไม่มี Home Gateway Token

### Resilience

-   [ ] ปิด Ollama/Worker แล้ว Task ใช้ได้ (ยึดหลักไว้แล้ว; fault
    injection รอ G11)
-   [x] Motion ไม่พบ → Idle
-   [x] Character load fail → App ไม่ crash (Android evidence)
-   [ ] Gateway `429 BUSY` ภายใต้งานทับกัน (unit test ผ่าน; live รอ P08+)

------------------------------------------------------------------------

## 22. Demo Scenario

### Demo 1

Login → Dashboard → Live2D → Task Manager → สร้าง Task ด้วย UI
*(พร้อม demo แล้วในระดับ smoke บน Web + Android)*

### Demo 2

ผู้ใช้:

> วันนี้มีอะไรต้องทำบ้าง

Flow (ตาม ADR-0006):

``` text
Chat (P08)
 ↓
NestJS enqueue → run_id
 ↓
Supabase Queue → Home Worker (outbound poll)
 ↓
Gateway: Intent Router → Fast Planner → get_tasks tool
 ↓
NestJS Tool API → Supabase
 ↓
Persona Engine → AI Response
 ↓
Character = thinking → neutral/happy
```

### Demo 3

ผู้ใช้:

> เพิ่มงานเตรียมสไลด์วันนี้หนึ่งทุ่มให้หน่อย

Flow:

``` text
Chat (P08)
 ↓
NestJS enqueue → Worker → Gateway (create_task tool call)
 ↓
NestJS Tool API → Supabase
 ↓
Realtime / HTTP refetch (P09)
 ↓
Task UI updated
 ↓
Character = happy + cheer/nod
```

### Demo 4 --- Hybrid Cloud Failure Isolation

ปิด Home AI Server (Worker + Gateway + Ollama)

ผลที่ต้องได้:

``` text
Login       ✅
Tasks       ✅
Calendar    ✅
Notes       ✅
Supabase    ✅
Character   ✅

AI Chat     ⚠️ Offline (คำขอค้างในคิว ทำต่อได้เมื่อ Home กลับมา)
```

------------------------------------------------------------------------

# 23. Master Prompt for Coding AI

``` text
Implement this project strictly according to this blueprint and
AI_Secretary_Execution_Plan_TH.md.

RULES:

1. Do not replace Ionic + Angular + Capacitor, NestJS, Supabase,
   Home AI Gateway, or Ollama. n8n is an OPTIONAL tool only (ADR-0006)
   and must never become a runtime dependency.

2. Preserve the Hybrid Cloud architecture per ADR-0006:
   Cloud = Application + Data (NestJS + Supabase incl. pgmq Queues)
   Home PC = AI Brain (Queue Worker + Gateway + Ollama, home-pull only)
   Device = UI + AI Character
   No inbound tunnel to the home machine. Worker polls outbound HTTPS.

3. Never expose Supabase service-role credentials to the client.

4. Never expose Ollama (11434) or the Home AI Gateway (3002) outside
   loopback / the public Internet.

5. All AI write actions must pass through validated NestJS Tool endpoints.
   The Home Queue Worker must never write application tables directly.

6. Keep Live2D behind CharacterControllerService + Behavior Planner.
   AI returns emotion/intent metadata, never raw motion names.

7. The Live2D model is already rigged.
   Do NOT attempt to re-rig, regenerate or modify the compiled .moc3.

8. Do not rename or move the Live2D runtime assets; bundling goes through
   scripts/prepare-live2d-assets.mjs from model/ into the client assets.

9. Development follows the phase/gate order in AI_Secretary_Execution_Plan_TH.md.
   Current status (2026-10-08): P00–P06 closed, G07 local-pass awaiting
   hosted roundtrip, P08 ON HOLD by user instruction.
   Resume only at the lowest open gate. Do NOT start P08 until the user
   lifts the hold.

10. Do not implement optional features before the current gate passes.

11. At the end of every development step:
    - run the relevant build
    - run tests
    - report files changed
    - report commands executed
    - report test/build results
    - report remaining blockers
    - commit and push only your own scoped files

12. Do not proceed past a failed gate without fixing it.
    Never claim integration success using mocks.

13. Keep contracts and docs in sync before writing large feature code:
    - docs/contracts/ (API contracts)
    - packages/contracts (Zod schemas)
    - docs/evidence/<phase>/report.md
    - docs/agent-handoff.md

14. Never fabricate successful tool execution.

15. If an AI tool fails, return the real failure to the user.

16. Keep the Core Application usable when the Home AI Server is offline.

17. Storage rule D15: keep sources, caches, builds and temp files on D:;
    treat E:\AndroidSDK as read-only; never install global packages on C:.

RESUME at the lowest open gate per docs/agent-handoff.md.
Complete its gate before continuing.
```

------------------------------------------------------------------------

# 24. Frozen Final Architecture (ตาม ADR-0006)

``` text
CLOUD
├─ NestJS API (:3001)
│   ├─ Auth verification + CRUD
│   ├─ AI Job Enqueue (run_id)
│   └─ Tool API (AI callback)
├─ Supabase
│  ├─ PostgreSQL 17 (+ RLS)
│  ├─ GoTrue Auth + Realtime
│  └─ pgmq Queues (assistant_ai_requests / assistant_ai_results)
└─ (n8n — optional local prototyping only)

HOME PC
├─ Home AI Queue Worker (outbound poll)
├─ Secure AI Gateway (:3002, loopback)
├─ Ollama (:11434, loopback) + Local LLM
└─ Local TTS Service draft (:8090)

DEVICE
├─ Ionic + Angular + Capacitor
├─ Live2D (Cubism Web SDK 5-r.5)
├─ CharacterControllerService + Behavior Planner
└─ AudioQueueService + LipSyncService
```

## Final Rule

> **Cloud = ระบบและข้อมูล**
>
> **Home PC = สมอง AI** (home-pull ผ่าน Supabase Queues --- ไม่มี tunnel)
>
> **Device = หน้าตาและร่างกายของ AI**

สถานะปัจจุบัน (2026-10-08): Core application (Auth, Tasks, Calendar,
Notes), Live2D (G05) และ CharacterController (G06) **ปิดแล้ว** พร้อม
Behavior Planner และ audio pipeline ขั้นถัดไปคือ **ปิด G07** (hosted
Supabase queue roundtrip) และ **P08 (AI Chat)** เมื่อผู้ใช้ปลด hold
โดยยังคงทำงานตาม Gate ทีละขั้นตาม `AI_Secretary_Execution_Plan_TH.md`
และ `docs/agent-handoff.md`
