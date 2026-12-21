# AI Personal Secretary with Virtual Companion

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


> **Network direction amendment (2026-10-10):** ผู้ใช้แก้ D03/D04 ให้ Rev4 ใช้ client → private overlay → NestJS System API บน PC (ADR-0009). This supersedes Revision 3's no-inbound/Home-pull target wording; those statements remain historical for G07 only. Provider/configuration, application session/device policy, relay scope, and external acceptance are open. No public listener/Funnel or direct model/Core/Gateway/DB route is authorized. P08 remains on hold and R2 remains mandatory.

> **Core runtime decision (2026-10-10):** ผู้ใช้เลือก Node Gateway เป็น Core orchestrator เพียงตัวเดียว (D21). This is a runtime-direction decision only: R4-IPC, System↔Core integration, provider/auth/device rules and ADR-0007 remain open; P08 is still on hold.

## Complete Implementation Blueprint --- Hybrid Cloud Web/Mobile Application

> **Architecture reference — Revision 3 (2026-10-09).** ใช้ร่วมกับ execution plan,
> ADR และ evidence ปัจจุบันด้านล่าง ห้ามใช้ข้อความเก่าที่ขัดกับ decision register
> หรือเอกสารที่ระบุว่า Proposed เป็น authorization ให้เริ่ม implementation
>
> เป้าหมายที่ผู้ใช้เลือกคือ **PC-first, private, single-owner**: ตาม amendment
> D03/D04 มือถือเข้า NestJS System API บน PC ผ่าน private overlay; ไม่มี public
> listener และ client เข้า Core/model/DB/executor โดยตรงไม่ได้. **ก่อน R2** Supabase
> ยังเป็น source of truth ของข้อมูลธุรกิจ; **หลัง R2 cutover** SQLite บน PC เป็น
> source เดียวของ Profile/Tasks/Events/Notes, transcript, Memory และ local tool ledger.
> บทบาท Supabase Auth/control/queue และ D20 relay ต้อง reconcile กับเส้นทางใหม่นี้;
> G07 queue เป็น historical และยังไม่มี relay ที่อนุมัติ. ห้าม dual-write

> **ลำดับเอกสารที่มีอำนาจ:** ผู้ใช้ที่ยืนยันล่าสุด → `docs/decision-register.md` และ
> ADR ที่ Accepted → `AI_Secretary_Execution_Plan_TH.md` + phase contracts →
> evidence/status → blueprint นี้. ADR-0007/0008, D13/D19/D20 และขอบเขตรายละเอียดของ
> D12 ยังรอผู้ใช้รับรอง; ผู้ใช้รับทิศทาง PC-first ของ D12 แล้ว แต่ยังไม่ได้รับรอง R0
> scope หรือ ADR และการเห็นชอบทิศทางนี้ไม่ได้แปลว่าปลด P08 hold
> สถานะจริงให้อ่าน `docs/project-overview.md`, `docs/agent-handoff.md`
> และ `docs/evidence/P08/preflight.md`.

> **Revision 3 addendum (2026-10-09):** ระบุการเปลี่ยนผ่านข้อมูล R2, remote
> single-owner relay, Memory V1, model/VRAM evidence และขอบเขต P08 ใหม่ ส่วนตาราง
> schema/API/UI ในหัวข้อถัดไปที่อธิบาย P02–P07 ให้ถือเป็น **implementation baseline
> ก่อน R2** จนกว่า R2 จะผ่านและเอกสาร/implementation ถูกอัปเดตพร้อมกัน. รายละเอียด,
> acceptance และ blockers อยู่ใน [AI Assistant V2 integration plan](docs/plans/ai-assistant-v2-integration-plan-th.md),
> [ADR-0008](docs/adr/0008-pc-first-data-and-memory.md), [ADR-0007](docs/adr/0007-ai-run-execution-contract.md)
> และ [P08 preflight](docs/evidence/P08/preflight.md).

------------------------------------------------------------------------

## 1. Product Definition

พัฒนา AI Personal Secretary ที่ใช้งานได้ทั้ง Web และ Mobile (Android) มี Virtual
Companion เป็นส่วนติดต่อหลัก ผู้ใช้สามารถคุยด้วยภาษาธรรมชาติ (ไทย) และให้ AI
จัดการข้อมูลจริง เช่น Tasks, Calendar และ Notes

### Core Principles

-   Core application ต้องทำงานได้แม้ Home AI Server offline; หลัง R2 การทำ CRUD
    ผ่าน NestJS System บน PC อาจหยุดเมื่อ PC offline จึงต้องแสดงสถานะชัดเจน
-   AI เป็น intelligent layer ไม่ใช่ dependency ของ CRUD
-   LLM ห้ามมี database credential หรือรัน SQL; tool proposal ต้องผ่าน typed local
    executor ที่ตรวจ capability, owner, allow-list และ idempotency
-   NestJS ตรวจ JWT/owner, คุม run และออก capability; PC เป็นผู้ execute tool หลัง R2
-   G07 queue ที่มีอยู่เก็บ metadata/control ตามหลักฐาน P07; Rev4 client path ใช้
    private overlay เข้า NestJS System บน PC. Supabase queue/control และ D20 relay
    ยังต้อง reconcile; ห้ามถือว่า hosted relay ได้รับอนุมัติ
-   อนุญาต private-overlay ingress เฉพาะ NestJS System; ห้าม public listener/Funnel
    และ client ห้ามเข้าถึง model/Core/Gateway/DB/executor โดยตรง
-   Live2D แยกจาก AI ผ่าน `CharacterControllerService` + Behavior Planner
-   Ollama (`:11434`) และ Home AI Gateway (`:3002`) ห้ามเปิดออกนอก loopback

### Core User Stories

-   สมัคร / Login / Logout / Reset Password
-   Task CRUD, priority, due date, complete
-   Calendar Event CRUD
-   Notes CRUD และ search (ภาษาไทย)
-   P08: AI ตอบแชตหลายรอบและอ่านเฉพาะ agenda วันนี้ผ่าน
    `get_today_agenda` จาก SQLite หลัง R2; ไม่มี Notes tool หรือ business write
-   การสร้าง/แก้ข้อมูลผ่าน AI เป็นระยะถัดไป หลัง G09A และ write-safety gate
    (P09B); Reminder อยู่ P10B และ delete tool อยู่นอก scope ที่ตกลง
-   Character เปลี่ยน expression/motion ตาม AI response *(P08 ต่อยอดจาก G06)*
-   AI offline ต้องไม่ทำให้ client crash; ก่อน R2 CRUD ยังใช้ hosted baseline,
    หลัง R2 การอ่าน/เขียนผ่าน private overlay ไปยัง NestJS System บน PC อาจหยุดจน PC กลับมา

------------------------------------------------------------------------

## 2. Architecture — implemented baseline ก่อน R2 และ Rev4 target หลัง R2

ภาพแรกด้านล่างคือระบบปัจจุบันก่อน migration. ห้ามนำไปตีความว่า Supabase จะเป็น
business-data source หลัง R2.

``` text
[ Ionic + Angular + Capacitor ]                (DEVICE)
  |-- UI / Tasks / Calendar / Notes / Settings
  |-- Chat (P08 ยัง ON HOLD)
  |-- Live2D Runtime + CharacterController + Behavior Planner
  |-- AudioQueueService + LipSyncService
  |
  | HTTPS (current Supabase Auth / hosted NestJS baseline)
  v
[ NestJS API ]                                  (current hosted/dev baseline)
  |-- SupabaseAuthGuard: verify JWT, derive user_id
  |-- ปัจจุบันก่อน R2: CRUD ไป Supabase
  |-- Rev4 target moves the System API to the Home PC after gated R2
  |
  v
[ Supabase ]
  |-- current Auth / business data / G07 queue-control
  |
  ^ G07 outbound HTTPS poll (historical/current queue path)
  |
[ Home PC ] (หลัง R2 เป้าหมาย)
  |-- Node-RED worker: existing G07 bounded outbound polling/delivery
  |-- Node ESM Gateway (loopback :3002): single Core orchestrator (D21)
  |-- typed local executor: ตรวจ grant/owner/tool, อ่าน/เขียน SQLite
  |-- SQLite บน D:: Profile, Tasks, Events, Notes, transcript, Memory, ledger
  |-- local model runtime (backend/model ยังไม่ freeze)
```

**Rev4 target after R2 (not implemented; see ADR-0009):**

```text
Mobile --private overlay--> NestJS System API on Home PC
                                  | app auth/session/device checks
                                  +-- loopback IPC --> AI Core / model
                                  +-- typed executor --> SQLite on D:
                                  +-- response/status --> Mobile

G07 Supabase Queue + Node-RED remains until a separately accepted migration/rollback decision.
```

The overlay supplies network reachability only. Provider, TLS/routing/firewall,
application session/device policy, and remote acceptance are open. The user selected
Node Gateway as the single Core orchestrator (D21), but runtime integration is unverified.
No public listener/Funnel or direct Core/model/Gateway/database/executor access is allowed.

ผู้ใช้เลือก Node ESM Gateway `:3002` เป็น Core orchestrator เดียวแล้ว; FastAPI TTS draft
`:8090` ยังเป็น draft แยกจาก Core ไม่ได้อนุมัติ production. Fake System
`Rev4RunsService` ↔ Node Gateway stream cross-check ผ่าน 1/1 แล้ว แต่ real SystemPort
controller/executor/auth/DB integration และ C0 ยังไม่ผ่าน; ห้ามรัน orchestrator ซ้ำซ้อน.

### Boundary Rules

1.  Ionic/Client ห้ามมี Supabase Service Role Key (`SUPABASE_SECRET_KEY`
    อยู่ฝั่ง Server เท่านั้น)
2.  Ollama `:11434` และ Home AI Gateway `:3002` bind เฉพาะ `127.0.0.1`
    **ห้าม port-forward ออก Public Internet**
3.  G07 ใช้ Home Worker outbound-poll ตาม ADR-0006; Rev4 target ตาม ADR-0009
    อนุญาต private-overlay ingress เฉพาะ NestJS System บน PC. Overlay ไม่แทน
    application auth/owner/device checks; ห้าม public listener/Funnel
4.  หลัง R2, AI Tool Calls ต้องผ่าน typed local executor บน PC; Gateway/LLM
    ไม่มีสิทธิ์ฐานข้อมูลและ NestJS ไม่ execute local SQL
5.  `user_id` derive จาก verified JWT ที่ NestJS และต้องเทียบกับ
    `AI_SINGLE_OWNER_USER_ID` ฝั่ง server; local executor ตรวจ owner จาก grant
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
├─ AI_Personal_Secretary_Complete_Blueprint.md   # Architecture reference (มี revision/status)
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

## 6. Business data and Supabase control plane

ตาราง `profiles`, `tasks`, `events`, `notes` ด้านล่างคือ schema ที่ใช้อยู่บน
Supabase ใน **current/pre-R2 baseline**. R2 จะย้ายข้อมูลเหล่านี้อย่างควบคุมไปยัง
SQLite บน D:; หลัง cutover ห้ามให้ client เขียน Supabase business tables หรือ
เปิด dual-write. ดู field mapping และ migration gate ใน ADR-0008.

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

### Queue/control ที่ใช้อยู่และการเปลี่ยนหลัง P07

P07 ปัจจุบันใช้ hosted request queue และ NestJS finalize/status route สำหรับ
synthetic tool-free roundtrip. G07 ผ่านเฉพาะ slice นี้; result queue แบบเดิม
ไม่มี consumer และไม่ใช่เส้นทางผลลัพธ์ที่ต้องนำไปต่อยอด.

``` text
pgmq request queue             # metadata/control; PC polls outbound
NestJS run/status/finalize     # bounded status/receipt, ไม่เก็บ transcript
encrypted TTL relay object     # proposed; เนื้อหาอ่านได้เฉพาะ paired client/PC
```

-   Queue เก็บ ID, deadline, allow-list, capability และ opaque reference เท่านั้น;
    ห้ามเก็บ prompt/history/audio/plaintext result
-   Fixed RPC/worker-scoped access เท่านั้น; hosted relay เก็บ ciphertext ชั่วคราว
    และลบเมื่อหมดอายุหรือลบ run/conversation

### Local data ที่เสนอหลัง R2 / P08

``` text
SQLite บน D:: profiles/preferences, tasks, events, notes
local SQLite: conversations, messages, run context, typed-tool idempotency ledger
Memory V1: SQLite structured fields + FTS5; แยกจาก transcript
# schema และ migration/cutover ยังไม่เริ่ม; ADR-0008 Proposed
```

Memory บันทึกได้เมื่อผู้ใช้สั่ง “จำไว้” หรือยืนยัน candidate; เก็บ provenance,
ช่วงเวลา/validity และรองรับ review/edit/supersede/delete. Conversation deletion
ต้องลบ/invalidate Memory ที่อ้างอิงต้นทางด้วย. Embedding/graph ยังไม่อนุมัติจนกว่า
Thai retrieval evaluation จะแสดงประโยชน์.

### Hosted RLS ก่อน R2

Owned tables ทุกตารางใช้แนวคิด:

``` sql
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id)
```

Indexes หลักของ business tables (ติดตั้งแล้วบน Supabase ก่อน R2):

``` text
tasks(user_id, due_at), tasks(user_id, status)
events(user_id, start_at)
notes(user_id, updated_at)
```

P08 conversation/message index จะอยู่ใน local SQLite schema หลัง R2 ไม่ใช่ hosted
P08 table.

------------------------------------------------------------------------

## 7. NestJS API Contract (implement แล้ว + รอ P08)

ตารางนี้บันทึก **API ปัจจุบันก่อน R2**. หลัง R2 mobile CRUD ต้องเข้าผ่าน private
overlay ไปยัง NestJS System บน PC ตาม ADR-0009; provider,
auth/session/device policy และ external route ยังไม่ freeze. P08 run/status/relay
ownership ยังเป็นข้อเสนอและต้องผ่าน ADR/contract acceptance; ดู
`docs/contracts/p08-read-only-tool-contract.md`.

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
   POST     `/conversations/:id/messages`  Encrypted run enqueue (proposal)   ยังไม่ implement
   GET      `/ai-runs/:id`                 Owner-scoped safe status (proposal)  ยังไม่ implement

Protected endpoints รับ:

``` http
Authorization: Bearer <supabase-jwt>
```

NestJS ต้อง verify token, derive owner และตรวจ `AI_SINGLE_OWNER_USER_ID` ที่ตั้ง
ผ่าน server secret/config; ห้ามใส่ owner value/credential ใน source หรือ evidence.
P08 ที่เสนอเก็บข้อความและ tool receipt บน PC, ส่วน NestJS บันทึกเฉพาะ control
metadata/status และ encrypted relay. P08 นี้ไม่ได้เพิ่ม hosted transcript schema
หรือ NestJS Tool API สำหรับ local business mutation.

------------------------------------------------------------------------

## 8. AI Response Contract (proposal; ต้องเข้ารหัสก่อน relay)

รูปแบบด้านล่างเป็น **view ที่ client ถอดรหัสแล้ว** สำหรับ UI เท่านั้น ไม่ใช่ JSON
plaintext ที่ผ่าน NestJS/Supabase. ผลลัพธ์ relay ต้องเข้ารหัส end-to-end; API
status/finalize ส่งคืนเฉพาะ state/error code/receipt ที่จำเป็น.

``` json
{
  "message": "วันนี้มีงานที่กำหนดไว้ 2 รายการ",
  "emotion": "neutral",
  "motion": "idle",
  "tool_results": [
    {
      "tool": "get_today_agenda",
      "success": true,
      "receipt_id": "local-receipt-id"
    }
  ],
  "suggestions": ["ดูรายการงานวันนี้"]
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

### Rules

-   `emotion` ต้องอยู่ใน enum; unknown → `neutral`
-   Persona Engine **ห้ามคืนชื่อ motion/ชื่อไฟล์ตรง** --- ใช้
    emotion/intent/intensity แล้วให้ Behavior Planner + policy แมปเป็น
    motion เอง
-   unknown motion → `idle`
-   `tool_results` ต้องมาจาก receipt ที่ PC executor ทำจริงและ client ถอดรหัสได้
-   LLM ห้าม fabricate tool success
-   Tool error ต้องสะท้อนว่าไม่สำเร็จ
-   Date/time normalize เป็น ISO-8601, timezone จาก profile ของผู้ใช้
    (Asia/Bangkok)

------------------------------------------------------------------------

## 9. AI Tools (runtime catalog ไม่ใช่ permission)

รายการเดิมด้านล่างเป็น inventory ของ Gateway ก่อน P08 เท่านั้น ไม่ใช่ allow-list
ที่เปิดให้ model ใช้. สำหรับ P08 ต้องส่ง schema เพียง `get_today_agenda` และ
typed local executor ตรวจสิทธิ์/owner/arguments ซ้ำก่อน query SQLite.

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

-   P08 เปิดได้เฉพาะ `get_today_agenda` แบบ read-only: อ่าน Tasks/Events วันนี้
    จาก SQLite หลัง R2; ไม่มี Notes read, business writes, Reminder หรือ delete
-   หลัง R2 การ execute ทำโดย typed local executor บน PC หลังตรวจ signed run
    capability, local owner, active run, exact allow-list และ idempotency;
    NestJS ไม่เข้าถึง local database
-   Gateway/LLM ห้ามแตะฐานข้อมูลหรือรัน SQL; tool schema ไม่ใช่ authorization
-   Destructive tools เช่น delete **ยังไม่เปิด** และเมื่อเพิ่มต้องมี
    confirmation
-   P08 ไม่เปิด Deep Planner หรือ multi-step tool calls. Deep-agent phases
    เป็น roadmap หลัง P08/G09A โดยต้องจำกัด state/step budget, tool allow-list,
    timeout, idempotency และ approval ของ mutation แยกตาม phase

------------------------------------------------------------------------

## 10. AI Orchestration — current G07 กับ proposed P08

G07 ที่ผ่านแล้วเป็น hosted synthetic, tool-free queue roundtrip. Rev4 target
หลัง R2 เป็น client → private overlay → NestJS System บน PC ตาม ADR-0009;
provider, route, app session/device policy และ external proof ยังไม่ผ่าน.
P08 ยัง ON HOLD, R2 ยังเป็น gate บังคับ และ scope ของ D20 hosted relay
ต้อง reconcile แยกต่างหาก:

``` text
Mobile (application session/device authorization; policy open)
   ↓ private overlay (network reachability only)
NestJS System on Home PC: authenticate, derive owner, authorize, rate limit
   ↓ loopback IPC + run-bound grant
AI Core proposes response/tool (no DB access)
   ↓ authorized SystemPort operation
Typed local executor checks grant/owner/tool/idempotency → SQLite (D:)
   ↓ local transcript + receipt after R2
NestJS System streams bounded response/status to the client

G07 historical path remains: Home PC Node-RED outbound-polls Supabase Queue
```

Do not expose a public listener/Funnel or any model/Core/Gateway/DB/executor port.
Overlay membership is not app authentication or authorization. The G07 queue
rules remain for its historical path; do not retire that worker until a separate
cutover/rollback decision. Define content, logging, retention, and deletion rules
before P08; D20 hosted relay/key lifecycle is not yet reconciled to direct ingress.

กฎการ orchestrate:

-   CRUD route ไม่รอ worker/gateway/AI health แบบ blocking
-   Node-RED worker ทำ bounded outbound delivery สำหรับ G07 historical path; ไม่
    เป็น Rev4 client request path และยังไม่ retire จนมี cutover/rollback decision
-   n8n (`infra/n8n`, local `:5678`) ใช้ prototyping ได้ แต่ไม่ใช่
    dependency ของ production

------------------------------------------------------------------------

## 11. Home AI Server

Components:

``` text
Home PC
├─ Node-RED worker            (G07 outbound pull; P08 contract needs amendment)
├─ Current Node ESM Gateway   (implemented baseline :3002, loopback)
├─ Current Node ESM Gateway  (single Core orchestrator; loopback :3002; integration not verified)
├─ Typed local SQLite executor (proposed; no arbitrary SQL surface)
├─ Ollama/model candidates    (hardware inventory only; no P08 model selected)
└─ FastAPI TTS draft :8090    (separate draft; not a confirmed voice runtime)
```

No production model is selected for P08. D05 remains **BLOCKED; no model selected** because semantic/runtime qualification and stable-environment evidence remain open. The earlier benchmark and integration artifacts must be read with their recorded limits in `docs/evidence/D05/report.md`; they do not establish P08 model selection or full-system acceptance.

The user selected the current Node Gateway as the single Core orchestrator on
2026-10-10. The fake System `Rev4RunsService` ↔ Node Gateway stream cross-check passed
1/1; real SystemPort controller/executor/auth/DB integration remains unverified.
FastAPI TTS/STT remain draft and are not approved for production. Do not describe
Ollama 0.35.1, 0.40.1, or a named candidate as the chosen production backend based
only on inventory/benchmark runs.

### Current Gateway API inventory (not the accepted P08 boundary)

รายการนี้อธิบาย Node Gateway ปัจจุบัน ไม่ได้แปลว่า endpoint ทุกตัวเปิดใช้กับ P08.
P08 ต้องเปิดเฉพาะ agenda tool ที่กำหนด; embedding/Deep Planner/multi-tool APIs
ยังไม่เปิดเป็นสิทธิ์ของ user run.

  Endpoint                  Method   Auth          หน้าที่
  ------------------------- -------- ------------- ---------------------------------------
  `/health`                 GET      Public        สถานะ Gateway + Ollama
  `/v1/router/intent`       POST     Bearer Token  จำแนก intent (`conversation`/`tool`/`complex_tool`)
  `/v1/planner/plan`        POST     Bearer Token  Fast Tool Planner (temp 0.1, dynamic schemas)
  `/v1/deep-planner/plan`   POST     Bearer Token  Deep Planner หลายขั้นตอน
  `/v1/persona/speak`       POST     Bearer Token  สังเคราะห์คำตอบไทย + emotion/intent metadata
  `/v1/embeddings/embed`    POST     Bearer Token  legacy endpoint; Memory V1 ยังไม่ใช้ embedding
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
- Return allowed emotion/intent/intensity metadata; never return raw motion or asset names.
- Do not invent character states.

TOOLS:
- Use only tools in the active phase allow-list; P08 permits read-only `get_today_agenda` only.
- Do not modify Notes, Tasks, Events or Reminders before their write gate opens.
- Never fabricate tool results.
```

เพิ่มเติมจากสถาปัตยกรรมปัจจุบัน:

-   **Thai Persona Engine** (ใน Gateway) สังเคราะห์คำตอบภาษาไทยจาก
    verified tool result พร้อม metadata `emotion/intent/intensity/
    conversation_state` --- prompt ฝั่ง engine ห้ามให้ LLM คืนชื่อท่าทาง
    Live2D หรือชื่อไฟล์ตรง
-   ระหว่าง P08 อนุญาตเฉพาะ result จาก `get_today_agenda`; actions อื่นต้อง
    ปฏิเสธอย่างชัดเจนและห้ามสร้าง success claim
-   Persona "แฟนสาวเลขา" เป็น config แยกจาก Core Prompt เพื่อเปลี่ยน
    Persona อื่นได้ในอนาคต; persona selection is not a tool permission. P08
    uses fixed `secretary-v1` unless the accepted contract changes this.

------------------------------------------------------------------------

## 13. Authentication & Security

-   Supabase Auth (GoTrue) เป็น Identity Provider + session refresh +
    password reset (P02 ผ่าน)
-   NestJS verify JWT แล้ว derive `sub`; AI route ต้องเช็กกับ
    `AI_SINGLE_OWNER_USER_ID` ซึ่ง provision ทาง server config/secret เท่านั้น
-   Client/API public ingress ใช้ HTTPS, authentication, owner check, rate limit,
    request bounds และ safe error; single-user ไม่ได้ตัด requirement เหล่านี้
-   ก่อน R2: RLS บน Supabase owned tables (User A/B live test ผ่าน). หลัง R2:
    local executor บังคับ owner predicate ทุก query/mutation; hosted RLS ยังคุม
    Auth/control plane ตาม schema ที่รับรอง
-   `SUPABASE_SECRET_KEY` (service role) อยู่ฝั่ง Server เท่านั้น
-   Queue RPC จำกัดเฉพาะ worker (`app_metadata.ai_queue_worker`); ห้ามส่ง user
    JWT, prompt, transcript, audio, plaintext response หรือ tool result ผ่าน queue
-   Home Gateway + Worker: Bearer token timing-safe, credentials อยู่ใน
    secure local secret store เท่านั้น
-   G07 Home-worker path ใช้ outbound HTTPS ตาม ADR-0006; Rev4 อนุญาต private-overlay
    ingress เฉพาะ NestJS System บน PC ตาม ADR-0009. Ollama/FastAPI/Gateway/SQLite
    และ executor ยังคง local/loopback; ห้าม public listener/Funnel หรือเปิดพอร์ตอื่น
-   P08 เสนอ API-signed, short-lived run capability ที่ผูก run/owner/audience/
    tool allow-list; PC ตรวจด้วย public keyและตรวจ active run/owner ซ้ำ
-   D20 ยังต้อง reconcile หลังเปลี่ยนเป็น private-overlay ingress: hosted relay,
    E2E encryption, key escrow, pairing/recovery/rotation/revocation, expiry และ
    deletion ยังไม่ใช่ข้อสรุปหรือหลักฐานก่อน remote chat
-   จำกัด CORS (`ALLOWED_ORIGINS`), DTO/schema validation, bounded
    pagination
-   จำกัด context ที่ส่ง LLM, ห้าม log secret/token
-   กฎ D15: ห้ามเขียน/ติดตั้ง global package บน `C:`

------------------------------------------------------------------------

## 14. Realtime (P09 — ยังไม่เริ่ม; หลัง R2 ออกแบบใหม่)

``` text
User → AI write (หลัง G09A; P09B)
             ↓
       PC typed local executor → SQLite canonical store
             ↓
       NestJS/Supabase relay status or change notification
             ↓
          Ionic Store → Task UI
```

Realtime transport ยังต้องกำหนดหลัง R2; Supabase Realtime ไม่ใช่แหล่งข้อมูลธุรกิจ
canonical หลัง cutover. ถ้า push ใช้ไม่ได้ client refetch ผ่าน authenticated
NestJS relay. P08 ยังไม่มี write จึงไม่ต้องพึ่ง Realtime.

------------------------------------------------------------------------

## 15. Notifications (P10 --- ยังไม่เริ่ม)

V1:

-   Task due reminder
-   Upcoming Event reminder
-   Overdue indicator
-   Character reaction เมื่อเปิด notification

Notification ใช้ข้อมูล canonical บน PC หลัง R2 โดยไม่เรียก LLM ทุกครั้ง.
`create_reminder` ใน Gateway เป็นเพียง schema inventory; ยังไม่อนุญาต execute.
Reminder storage/write อยู่ P10B หลัง data cutover และต้องมี gate ของตัวเอง.

------------------------------------------------------------------------

## 16. Voice (roadmap; ยังไม่ใช่ runtime ที่ยืนยันแล้ว)

``` text
Push-to-talk (หลัง text chat ผ่าน gate)
  ↓
Speech-to-Text (ยังไม่เลือก/เริ่ม)
  ↓ encrypted remote chat relay
Local model + phase-allowed tools
  ↓ encrypted response relay
Text-to-Speech — infra/tts-service (draft, FastAPI :8090)
   └─ backend/model ยังไม่เลือก; CUDA/CPU ต้อง benchmark แยก
  ↓
AudioQueueService (FIFO + interrupt policy) — apps/client/src/app/audio/
  ↓
LipSyncService (mouthOpen smoothing 0.65/0.35, dead-zone < 0.05)
  ↓
Live2D speaking (โมเดลไม่มี LipSync IDs → ใช้ motion TalkSoft)
```

Voice เป็น roadmap feature หลัง text path; push-to-talk มาก่อน streaming.
Streaming, interruption/barge-in เป็น gate แยก. ก่อนบันทึกหรือประมวลผล audio ต้อง
มี consent, retention, size limit, end-to-end transport encryption และ delete
behavior ชัดเจน. Client AudioQueue/LipSync unit tests ยืนยันเฉพาะ client logic
ไม่ยืนยัน STT/TTS, remote audio relay หรือ GPU readiness.

------------------------------------------------------------------------

## 17. Failure Strategy

  Failure                   Expected Behavior
  ------------------------- -------------------------------------------------------
  Home PC off ก่อน R2       Supabase CRUD/Auth ยังทำงานตาม baseline
  Home PC off หลัง R2       Local business data ใช้จาก client ไม่ได้จน PC กลับมา; Auth/control ยังอยู่; run หมดอายุตาม deadline
  Worker/Gateway down       Bounded retry/expiry; AI offline; ห้าม plaintext/fallback writer
  Gateway busy              `429 BUSY` + `Retry-After: 3` (concurrency = 1)
  Ollama/provider error     `502 BAD_GATEWAY`; ห้ามอ้าง tool success. ไม่มี fallback model จน D05 และ fallback policy ผ่าน
  Supabase down             Remote Auth/relay/control ใช้ไม่ได้; local PC data ยังคงอยู่; ห้ามอ้าง Tool success
  Realtime down             HTTP refetch
  Unknown Live2D motion     Fallback `idle` (ผ่านการทดสอบ G05/G06)
  Live2D load fail          Placeholder avatar; App ยังใช้งานได้ (ผ่าน Android fallback/recovery แล้ว)

------------------------------------------------------------------------

## 18. Environment Variables

Env templates ด้านล่างคือ snapshot ของ implementation ปัจจุบันก่อน R2 ไม่ใช่
รายการ production config หลัง cutover. `API_BASE_URL=127.0.0.1` ใช้ dev เท่านั้น;
Rev4 remote mobile targets private-overlay access to NestJS System on PC. Provider,
TLS/routing/firewall and application session/device policy remain open. Before any
AI route, freeze owner derivation and authorization without writing real values to
repo/evidence. Model
และ backend ยังไม่ถูกเลือก; ห้ามใช้ชื่อ candidate ใน template เป็นการตัดสินใจ:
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
OLLAMA_MODEL=                  # ยังไม่มี production model ที่เลือก
OLLAMA_FALLBACK_MODELS=        # ห้าม fallback model จน D05 ผ่าน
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
| P07 / G07 | Gateway + Architecture v1 Model Layer + host-pull queue worker | ✅ PASSED สำหรับ synthetic hosted tool-free slice เท่านั้น |
| n8n Local | Local n8n เป็น optional prototyping tool | 🟡 OPTIONAL |
| R0 | Plan/ADR reconciliation, D12/D13/D19/D20, Memory and boundary proposal | 🟡เอกสารปรับแล้ว; ADR-0007/0008 ยัง Proposed |
| R1 / D05 | Model + VRAM qualification | ⛔ BLOCKED; no model selected. See current `docs/evidence/D05/report.md`; earlier structural/VRAM/TTS artifacts do not pass semantic/runtime qualification. |
| R2 | Backup/restore, migrate Profile/Tasks/Events/Notes, private-overlay mobile CRUD acceptance (D20 relay only if separately retained), rollback rehearsal/cutover | ⬜ NOT STARTED |
| P08 / G08 | Persisted multi-turn chat + status; only read-only `get_today_agenda` on PC SQLite | ⏸️ ON HOLD; G08 NOT PASSED |
| G09A | Read-only isolation/fault acceptance; no writes | ⬜ NOT STARTED |
| M01 | Opt-in local Memory V1, provenance, FTS5, user review/edit/delete; Thai retrieval/privacy gate | ⬜ NOT STARTED; may sequence before/after P09B once G09A passes |
| P09B / G09B | Notes/Calendar/Task writes with confirmation and idempotency | ⬜ NOT STARTED; requires G09A |
| V01 | Mobile push-to-talk after text path; bounded audio, consent, TTL/deletion; streaming is separate gate | ⬜ NOT STARTED |
| A01 | Deep Agent bounded DAG/state machine after tools + Memory qualify | ⬜ NOT STARTED |
| P10B | Reminder schema/behavior | ⬜ NOT STARTED |
| P09–P12 | Sync/notifications/resilience/production gates per current execution plan | ⬜ NOT STARTED |

G07 ไม่ใช่ blocker ที่เปิดค้างแล้ว. D05 ปัจจุบันยัง **BLOCKED / no model
selected**; R2 migration/security gates ยังไม่ผ่าน. ทำตาม `docs/plans/ai-assistant-v2-integration-plan-th.md`
และ ADR-0009: ผู้ใช้รับทิศทาง private-overlay ingress แล้ว แต่ยังไม่เลือก provider
หรือรับรอง route/auth policy. ทิศทาง PC-first/network ไม่ใช่การรับ ADR อื่นหรือยก P08 hold.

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
-   [x] G07 synthetic hosted queue → worker → gateway → NestJS status/receipt
    roundtrip (tool-free; ไม่ใช่ P08/G08 evidence)
-   [ ] R2 migrate/cutover + authenticated private-overlay WAN CRUD + restore/rollback evidence; close D20 relay scope if retained
-   [ ] Structured AI Response end-to-end (P08)
-   [ ] P08 อ่าน agenda วันนี้ด้วย `get_today_agenda` จาก local SQLite
-   [ ] Thai Memory V1 retrieval/retention/delete evaluation
-   [ ] P09B AI writes (หลัง G09A; ไม่ใช่ P08)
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
-   [ ] P08 อ่านเฉพาะ agenda วันนี้จาก local SQLite โดย owner/timezone scope ถูกต้อง
-   [ ] P08 ไม่มี business mutation, Notes tool, Reminder หรือ delete tool
-   [ ] PC executor ปฏิเสธ tool/owner/capability/argument/idempotency ที่ผิด
-   [ ] Client/PC decrypt relay ได้; hosted queue/log/status ไม่มี plaintext content
-   [ ] P09B AI writes (ภายหลัง G09A และ write-safety acceptance)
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

Flow เป้าหมาย P08 หลัง R2 (ยังไม่ implement):

``` text
Chat (P08; mobile after explicit release)
 ↓ private overlay (network reachability only)
NestJS System on PC authenticates and authorizes the app session/device
 ↓ loopback grant + IPC
AI Core proposes `get_today_agenda`
 ↓
typed PC executor validates grant → SQLite Tasks/Events (today only)
 ↓
local transcript + bounded response/status through NestJS System
 ↓
mobile displays answer
 ↓
Character = thinking → neutral/happy
```

P08 ไม่มี Notes access หรือ mutation. Demo นี้เริ่มได้หลัง R1/R2, contract
acceptance, encrypted device pairing และ P08 release.

### Demo 3 — Future write phase (not P08)

ผู้ใช้:

> เพิ่มงานเตรียมสไลด์วันนี้หนึ่งทุ่มให้หน่อย

Flow:

``` text
P09B after G09A + write-safety contract
 ↓
local model proposes create/update
 ↓
PC typed executor checks owner, capability, confirmation and idempotency
 ↓
local SQLite canonical store
 ↓
NestJS authenticated receipt/change relay → client refresh
 ↓
Character = happy + cheer/nod
```

ตัวอย่างนี้เป็น roadmap เท่านั้น; P08 ไม่มี `create_task` tool.

### Demo 4 --- Hybrid Cloud Failure Isolation

ปิด Home AI Server (worker + local orchestrator + model runtime)

ผลที่ต้องได้:

``` text
ก่อน R2: Login / Tasks / Calendar / Notes ผ่าน hosted baseline
หลัง R2: Auth/control plane ยังอยู่บน hosted service
หลัง R2: local queries และ business writes รอ PC หรือ cache ที่ client แสดงชัดว่า stale
AI Chat: offline/expired ตาม run deadline; ห้าม fallback เขียนข้อมูลขึ้น Supabase
```

------------------------------------------------------------------------

# 23. Master Prompt for Coding AI

``` text
Use this blueprint together with the current execution plan, decision register,
accepted ADRs, phase contracts, and evidence. This embedded prompt is project
guidance; it does not itself authorize implementation or release a held phase.

RULES:

1. Preserve Ionic + Angular + Capacitor, NestJS, Supabase Auth/control, and
   Live2D. n8n remains optional. The user selected the current Node Gateway as
   the single Core orchestrator (D21); do not introduce a second Core in FastAPI.
   FastAPI TTS/STT remain draft, not production-approved. Ollama/model selection
   and runtime integration evidence remain open.

2. Follow the user's PC-first and 2026-10-10 network directions: phone reaches
   the NestJS System API on PC through a private overlay (ADR-0009). The overlay
   is not app authorization; keep public listeners/Funnel and internal service
   ports closed. Supabase stays canonical only until R2; after a gated cutover, local
   SQLite on D: is the single durable source for Profile/Tasks/Events/Notes,
   transcript, Memory, and local tool ledger. No dual-write.

3. Never expose Supabase service-role credentials to the client.

4. Keep Ollama/FastAPI/Gateway loopback-only. Remote mobile must never call
   them or SQLite directly.

5. NestJS verifies JWT, single-owner config and run state, and issues a
   short-lived run-bound capability. After R2, only the typed PC executor may
   access SQLite; it verifies grant, owner, exact allow-list and idempotency.
   Models only propose tool calls. P08 permits only read-only `get_today_agenda`;
   writes are deferred until after G09A and a separate accepted gate.

6. Queue/control metadata and logs must not contain readable content. D20's
   hosted encrypted TTL relay and key lifecycle are proposals to reconcile under
   ADR-0009; do not assume relay is the Rev4 transport. Freeze transport security,
   retention, deletion, pairing and device revocation before remote chat; no
   plaintext fallback is allowed if hosted content relay is retained.

7. Keep durable Memory separate from transcript. V1 is local SQLite + FTS5,
   explicit remember/review, provenance and temporal validity, with user
   edit/delete and source-linked deletion. Do not add vector/graph memory until
   Thai evaluation supports it.

8. Keep Live2D behind CharacterControllerService + Behavior Planner.
   AI returns emotion/intent metadata, never raw motion names.

9. The Live2D model is already rigged.
   Do NOT attempt to re-rig, regenerate or modify the compiled .moc3.

10. Do not rename or move the Live2D runtime assets; bundling goes through
   scripts/prepare-live2d-assets.mjs from model/ into the client assets.

11. Follow `AI_Secretary_Execution_Plan_TH.md` and the V2 plan in gate order.
    G07 passed only for its synthetic hosted tool-free slice. R1/D05 remains
    blocked with no selected model; R2 migration/private-overlay/restore/rollback is not
    complete; P08 remains ON HOLD and G08 NOT PASSED. Do not start P08 until
    prerequisites pass, ADRs/contracts are accepted and the user explicitly
    releases the hold.

12. Do not implement later-phase features before the current gate passes.

13. At the end of every authorized development step:
    - run the relevant build
    - run tests
    - report files changed
    - report commands executed
    - report test/build results
    - report remaining blockers
    - commit and push only your own scoped files

14. Do not proceed past a failed gate without fixing it.
    Never claim integration success using mocks.

15. Keep contracts and docs in sync before writing feature code:
    - docs/contracts/ (API contracts)
    - packages/contracts (Zod schemas)
    - docs/evidence/<phase>/report.md
    - docs/agent-handoff.md

16. Never fabricate successful tool execution.

17. If an AI tool fails, return the real failure to the user.

18. State offline behavior by phase: before R2 hosted CRUD remains available;
    after R2 Auth/control remains hosted while PC-dependent data and AI may be
    unavailable. Never fall back to writing a second source of truth.

19. Storage rule D15: keep sources, caches, builds and temp files on D:;
    treat E:\AndroidSDK as read-only; never install global packages on C:.

Resume at the lowest authorized open gate in `docs/agent-handoff.md`. A plan,
blueprint, or embedded prompt does not override a user hold or proposed ADR.
```

------------------------------------------------------------------------

# 24. Architecture Summary (baseline and proposed target)

``` text
BEFORE R2 (implemented baseline)
├─ NestJS + Supabase Auth/RLS/business tables
└─ G07: synthetic tool-free queue/worker/Gateway/status path (PASSED)

AFTER R2 (proposed; not implemented or accepted yet)
├─ Client → private overlay → NestJS System on PC (ADR-0009 direction only)
├─ System: app auth/owner/device checks, typed execution, local status/response
├─ Home PC: Core/model on loopback; typed executor; G07 worker remains until separately retired
├─ SQLite on D:: Profile, Tasks, Events, Notes, transcript, Memory, tool ledger
└─ No public listener/Funnel; no direct client access to internal ports; no dual-write

DEVICE
├─ Ionic + Angular + Capacitor
├─ Live2D (Cubism Web SDK 5-r.5)
├─ CharacterControllerService + Behavior Planner
└─ AudioQueueService + LipSyncService
```

## Final Rule — Target, subject to ADR acceptance and gates

> **ก่อน R2:** Supabase ยังเป็น source of truth ของ Profile/Tasks/Events/Notes
>
> **หลัง R2:** PC/SQLite เป็น source เดียวของข้อมูลส่วนตัวและ Memory; Supabase คง
> hosted Auth/control/queue/relay roles ยังต้อง reconcile กับ private-overlay ingress
>
> **มือถือ = client ผ่าน private overlay ไปยัง NestJS System บน PC; app authorization แยกจาก overlay**

สถานะ ณ 2026-10-10: G07 ผ่านเฉพาะ synthetic tool-free hosted slice. ผู้ใช้ amend D03/D04
ให้ private-overlay ingress เป็น Rev4 target direction; provider/configuration/auth/device
policy และ external proof ยังไม่มี. D05 **BLOCKED / no model selected**. R2 migration,
production backup/restore/rollback ยังไม่ผ่าน; ADR-0007/0008, D13/D19/D20 และรายละเอียด
D12 ยัง Proposed. P08 ยังคง ON HOLD / G08 NOT PASSED.
อ่าน [execution plan](AI_Secretary_Execution_Plan_TH.md),
[V2 integration plan](docs/plans/ai-assistant-v2-integration-plan-th.md),
[P08 preflight](docs/evidence/P08/preflight.md) และ `docs/agent-handoff.md`
ก่อนทำ phase ถัดไป. ห้ามใช้ blueprint นี้ปลด hold หรืออนุมัติการใช้งานภายนอก.
