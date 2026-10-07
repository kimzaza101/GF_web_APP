# AI Personal Secretary with Virtual Companion

## Complete Implementation Blueprint --- Hybrid Cloud Web/Mobile Application

> **Source of truth สำหรับ Coding AI**
>
> ระบบใช้ **Ionic + Angular + Capacitor + NestJS + Supabase + n8n +
> Ollama + Local LLM + Live2D** โดย Cloud ดูแล Application/Data,
> คอมที่บ้านเป็น AI Brain และอุปกรณ์ผู้ใช้เป็น UI/AI Body

------------------------------------------------------------------------

## 1. Product Definition

พัฒนา AI Personal Secretary ที่ใช้งานได้ทั้ง Web และ Mobile มี Virtual Companion
เป็นส่วนติดต่อหลัก ผู้ใช้สามารถคุยด้วยภาษาธรรมชาติและให้ AI จัดการข้อมูลจริง เช่น Tasks,
Calendar และ Notes

### Core Principles

-   Core application ต้องทำงานได้แม้ Home AI Server offline
-   AI เป็น intelligent layer ไม่ใช่ dependency ของ CRUD
-   LLM ห้ามเขียนฐานข้อมูลโดยตรง
-   AI write action ทุกชนิดต้องผ่าน validated NestJS Tool API
-   Live2D แยกจาก AI ผ่าน `CharacterController`
-   ห้าม expose Ollama ตรงสู่ Public Internet

### Core User Stories

-   สมัคร / Login / Logout
-   Task CRUD, priority, due date, complete
-   Calendar Event CRUD
-   Notes CRUD และ search
-   AI อ่าน Tasks / Events / Notes
-   AI สร้างหรือแก้ข้อมูลผ่าน Tool Calling
-   Character เปลี่ยน expression/motion ตาม AI response
-   เมื่อ Home AI offline ระบบหลักยังใช้งานได้

------------------------------------------------------------------------

## 2. Frozen Architecture

``` text
[ Ionic + Angular + Capacitor ]
  |-- UI / Chat / Tasks / Calendar / Notes
  |-- Live2D Runtime
  |-- CharacterController
  |
  | HTTPS
  v
[ NestJS Cloud API ]
  |-- Auth Verification
  |-- Business Logic
  |-- Validation
  |-- Tool API
  |-- AI Gateway
  |
  +--------------------> [ Supabase ]
  |                       PostgreSQL
  |                       Auth
  |                       Storage
  |                       Realtime
  |
  +--------------------> [ n8n ]
                           |
                           | Secure authenticated connection
                           v
                      [ Home AI Gateway ]
                           |
                           v
                        [ Ollama ]
                           |
                           v
                       [ Local LLM ]
```

### Boundary Rules

1.  Ionic ห้ามมี Supabase Service Role Key
2.  Ollama `:11434` ห้ามเปิดตรงสู่ Internet
3.  n8n ไม่ควรเขียนฐานข้อมูลแทนผู้ใช้โดยตรง
4.  AI Tool Calls ต้องผ่าน NestJS
5.  `user_id` ต้อง derive จาก verified token
6.  Client-supplied `user_id` ห้ามใช้เป็น source of truth

------------------------------------------------------------------------

## 3. Repository Structure

``` text
ai-secretary/
├─ apps/
│  ├─ client/
│  │  ├─ src/app/
│  │  │  ├─ core/
│  │  │  ├─ shared/
│  │  │  ├─ features/auth/
│  │  │  ├─ features/home/
│  │  │  ├─ features/chat/
│  │  │  ├─ features/tasks/
│  │  │  ├─ features/calendar/
│  │  │  ├─ features/notes/
│  │  │  ├─ features/settings/
│  │  │  └─ character/
│  │  └─ src/assets/live2d/model/
│  │
│  └─ api/
│     └─ src/
│        ├─ auth/
│        ├─ users/
│        ├─ tasks/
│        ├─ events/
│        ├─ notes/
│        ├─ conversations/
│        ├─ ai/
│        ├─ tools/
│        └─ health/
│
├─ infra/
│  ├─ n8n/
│  ├─ supabase/migrations/
│  ├─ docker/
│  └─ home-ai-gateway/
│
├─ docs/
├─ .env.example
└─ README.md
```

------------------------------------------------------------------------

## 4. Frontend --- Ionic + Angular

### Routes

  Route         Purpose                  Auth
  ------------- ------------------------ ------
  `/login`      Login                    No
  `/register`   Register                 No
  `/home`       Dashboard + Character    Yes
  `/chat`       AI Chat                  Yes
  `/tasks`      Task Manager             Yes
  `/calendar`   Calendar                 Yes
  `/notes`      Notes                    Yes
  `/settings`   Persona / App Settings   Yes

### Angular Services

-   `AuthService`
-   `ApiService`
-   `TaskService`
-   `EventService`
-   `NoteService`
-   `ChatService`
-   `CharacterService`
-   `ConnectivityService`
-   `NotificationService`

Mobile ใช้ Bottom Tabs ส่วน Desktop ใช้ Sidebar/Split Pane ได้ Character
canvas ต้อง responsive

------------------------------------------------------------------------

## 5. Live2D Integration

โมเดลปัจจุบันถือว่า **Ready for Integration** จากไฟล์ที่มี:

-   `.moc3`
-   `.model3.json`
-   `.physics3.json`
-   `.cdi3.json`
-   `Expressions/`
-   `Motions/`
-   Texture folder
-   VTube Studio / VBridger config อื่น ๆ

คัดลอก runtime model ทั้งโฟลเดอร์ไปที่:

``` text
apps/client/src/assets/live2d/model/
```

**ห้าม rename/restructure asset ก่อนโหลด `.model3.json` สำเร็จ** เพราะ
manifest อ้าง relative paths

### CharacterController

``` ts
export type Emotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'thinking'
  | 'worried'
  | 'annoyed'
  | 'shy'
  | 'sad'
  | 'sleepy'
  | 'surprised';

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

### Character Mapping

``` json
{
  "emotions": {
    "neutral": "default",
    "happy": "smile",
    "thinking": "think",
    "worried": "worry"
  },
  "motions": {
    "idle": "Idle",
    "talk": "Talk",
    "cheer": "Happy",
    "thinking": "Thinking"
  }
}
```

ชื่อด้านขวาต้องเปลี่ยนตาม expression/motion จริงในโมเดล

### Live2D Gate

ก่อนเชื่อม AI ต้องทำให้ผ่าน:

-   [ ] Model โหลดได้
-   [ ] Texture แสดงถูก
-   [ ] Physics ทำงาน
-   [ ] Idle ทำงาน
-   [ ] Debug expression ทำงาน
-   [ ] Motion อย่างน้อย 3 แบบทำงาน
-   [ ] Unknown motion fallback เป็น idle
-   [ ] Character โหลดพลาดแล้ว App ไม่ crash

------------------------------------------------------------------------

## 6. Supabase Database

### `profiles`

``` text
id uuid PK -> auth.users.id
display_name text
avatar_url text
created_at timestamptz
```

### `tasks`

``` text
id uuid PK
user_id uuid FK
title text NOT NULL
description text
status text       # todo | doing | done
priority text     # low | medium | high
due_at timestamptz
completed_at timestamptz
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

### `conversations`

``` text
id uuid PK
user_id uuid FK
title text
created_at timestamptz
```

### `messages`

``` text
id uuid PK
conversation_id uuid FK
role text
content text
metadata jsonb
created_at timestamptz
```

### `personas`

``` text
id uuid PK
user_id uuid FK
name text
personality jsonb
system_prompt text
character_config jsonb
created_at timestamptz
updated_at timestamptz
```

### `memories` --- Phase 2

``` text
id uuid PK
user_id uuid FK
content text
category text
importance smallint
embedding vector(...)
created_at timestamptz
```

### RLS

Owned tables ต้องใช้แนวคิด:

``` sql
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id)
```

Indexes ขั้นต่ำ:

``` text
tasks(user_id, due_at)
events(user_id, start_at)
notes(user_id, updated_at)
messages(conversation_id, created_at)
```

------------------------------------------------------------------------

## 7. NestJS API Contract

  Method   Endpoint                Purpose
  -------- ----------------------- -----------------------
  GET      `/health`               API health
  GET      `/ai/health`            AI/Home Server health
  POST     `/ai/chat`              AI Chat
  GET      `/tasks`                List tasks
  POST     `/tasks`                Create task
  PATCH    `/tasks/:id`            Update task
  DELETE   `/tasks/:id`            Delete task
  POST     `/tasks/:id/complete`   Complete task
  GET      `/events`               List events
  POST     `/events`               Create event
  PATCH    `/events/:id`           Update event
  DELETE   `/events/:id`           Delete event
  GET      `/notes`                List/search notes
  POST     `/notes`                Create note
  PATCH    `/notes/:id`            Update note
  DELETE   `/notes/:id`            Delete note

Protected endpoints รับ:

``` http
Authorization: Bearer <supabase-jwt>
```

NestJS ต้อง verify token และ derive user identity เอง

------------------------------------------------------------------------

## 8. AI Response Contract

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
  "suggestions": [
    "ดูงานพรุ่งนี้",
    "เพิ่มการแจ้งเตือน"
  ]
}
```

### Rules

-   `emotion` ต้องอยู่ใน enum
-   `motion` ต้องอยู่ใน allow-list
-   unknown motion -\> `idle`
-   `tool_results` ต้องมาจาก server result
-   LLM ห้าม fabricate tool success
-   Tool error ต้องสะท้อนว่าไม่สำเร็จ
-   Date/time normalize เป็น ISO-8601
-   ใช้ timezone ของผู้ใช้ที่ server ส่งให้

------------------------------------------------------------------------

## 9. AI Tools

  Tool              Arguments                  Result
  ----------------- -------------------------- -----------
  `get_tasks`       date/status optional       `Task[]`
  `create_task`     title, due_at?             `Task`
  `update_task`     id + fields                `Task`
  `complete_task`   id                         `Task`
  `get_events`      start/end                  `Event[]`
  `create_event`    title, start_at, end_at?   `Event`
  `update_event`    id + fields                `Event`
  `get_notes`       query?                     `Note[]`
  `create_note`     content, title?            `Note`
  `search_notes`    query                      `Note[]`

Destructive AI tools เช่น delete ให้เพิ่มภายหลังและควรมี confirmation

------------------------------------------------------------------------

## 10. n8n Workflow

``` text
AI Request
   ↓
Verify Request
   ↓
Load Persona + Conversation Context
   ↓
Prepare System Prompt + Tool Definitions
   ↓
Home AI Gateway
   ↓
Ollama / Local LLM
   ↓
 ┌────────────────────┐
 │                    │
Final Answer       Tool Call
 │                    ↓
 │              NestJS Tool API
 │                    ↓
 │                Supabase
 │                    ↓
 │               Tool Result
 └──────────┬─────────┘
            ↓
Validate Structured Output
            ↓
Persist Assistant Message
            ↓
Return to NestJS
            ↓
Ionic
```

n8n ไม่เขียน Supabase โดยตรงใน V1

------------------------------------------------------------------------

## 11. Home AI Server

Components:

``` text
Home PC
├─ Secure AI Gateway
├─ Ollama
└─ Local LLM
```

### Gateway API

``` http
GET /health
POST /v1/chat
```

ตัวอย่าง request:

``` json
{
  "messages": [],
  "tools": [],
  "response_schema": {},
  "temperature": 0.4
}
```

### Security

``` text
Cloud n8n
   ↓
HTTPS / authenticated secure route
   ↓
Home AI Gateway
   ↓
127.0.0.1:11434
   ↓
Ollama
```

**ห้าม port-forward Ollama 11434 ออก Public Internet**

------------------------------------------------------------------------

## 12. Persona

Core prompt:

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

Persona "แฟนสาวเลขา" ต้องเป็น config แยกจาก Core Prompt เพื่อเปลี่ยนเป็น
Persona อื่นได้ในอนาคต

------------------------------------------------------------------------

## 13. Authentication & Security

-   Supabase Auth เป็น Identity Provider
-   NestJS verify JWT
-   RLS ทุก owned table
-   Service Role Key อยู่ Server เท่านั้น
-   n8n credentials อยู่ Server
-   Home Gateway มี authentication
-   จำกัด CORS
-   DTO/schema validation
-   Rate limiting
-   Audit log สำหรับ AI actions
-   จำกัด context ที่ส่ง LLM
-   ห้าม log secret/token

------------------------------------------------------------------------

## 14. Realtime

``` text
User → AI → create_task
             ↓
          NestJS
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

------------------------------------------------------------------------

## 15. Notifications

V1:

-   Task due reminder
-   Upcoming Event reminder
-   Overdue indicator
-   Character reaction เมื่อเปิด notification

Notification ใช้ `due_at` / `start_at` โดยตรง ไม่ต้องเรียก LLM ทุกครั้ง

------------------------------------------------------------------------

## 16. Voice --- Optional Phase

``` text
Microphone
  ↓
Speech-to-Text
  ↓
/ai/chat
  ↓
LLM + Tools
  ↓
Text-to-Speech
  ↓
Audio
  ↓
Live2D speaking / lip sync
```

Voice ไม่ใช่ MVP gate

------------------------------------------------------------------------

## 17. Failure Strategy

  Failure                 Expected Behavior
  ----------------------- ---------------------------------------
  Home PC off             AI offline แต่ CRUD/Auth ทำงาน
  Ollama error            Retry/Offline state
  n8n down                AI offline แต่ Core App ทำงาน
  Supabase down           Data error และ AI ห้ามอ้าง Tool success
  Realtime down           HTTP refetch
  Unknown Live2D motion   Fallback `idle`
  Live2D load fail        Placeholder avatar; App ยังใช้งานได้

------------------------------------------------------------------------

## 18. Environment Variables

``` env
# CLIENT
SUPABASE_URL=
SUPABASE_ANON_KEY=
API_BASE_URL=

# CLOUD API
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
N8N_AI_WEBHOOK_URL=
N8N_SHARED_SECRET=
ALLOWED_ORIGINS=

# N8N
HOME_AI_GATEWAY_URL=
HOME_AI_GATEWAY_TOKEN=
NEST_TOOL_API_URL=
NEST_TOOL_API_SECRET=

# HOME AI GATEWAY
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
GATEWAY_TOKEN=
```

`.env.example` มีเฉพาะชื่อ Key ห้าม commit secret จริง

------------------------------------------------------------------------

## 19. Development Order

### Step 1 --- Bootstrap

-   [ ] Ionic + Angular
-   [ ] NestJS
-   [ ] Supabase project
-   [ ] Repository structure
-   [ ] `.env.example`
-   [ ] README
-   [ ] Build ผ่าน

### Step 2 --- Authentication

-   [ ] Register
-   [ ] Login
-   [ ] Logout
-   [ ] Route Guard
-   [ ] JWT verification
-   [ ] Session restore

**Gate:** Login/Logout ผ่าน

### Step 3 --- Task System

-   [ ] Migration
-   [ ] RLS
-   [ ] NestJS endpoints
-   [ ] Ionic UI
-   [ ] CRUD
-   [ ] Complete
-   [ ] Priority
-   [ ] Due date

**Gate:** Task CRUD + RLS ผ่าน

### Step 4 --- Calendar + Notes

-   [ ] Event CRUD
-   [ ] Calendar UI
-   [ ] Notes CRUD
-   [ ] Search

**Gate:** CRUD ผ่าน

### Step 5 --- Live2D Loader

-   [ ] Copy existing model
-   [ ] Load `.model3.json`
-   [ ] Texture
-   [ ] Physics
-   [ ] Idle
-   [ ] Expression debug
-   [ ] Motion debug

**Gate:** โมเดลทำงานโดยไม่ใช้ AI

### Step 6 --- CharacterController

-   [ ] Emotion abstraction
-   [ ] Motion abstraction
-   [ ] Mapping config
-   [ ] Fallback
-   [ ] Speaking state

### Step 7 --- Home AI

-   [ ] Ollama
-   [ ] Local LLM
-   [ ] Home Gateway
-   [ ] Authentication
-   [ ] `/health`
-   [ ] `/v1/chat`
-   [ ] Secure Cloud → Home route

**Gate:** Cloud เรียก Local LLM ได้

### Step 8 --- AI Chat

-   [ ] NestJS `/ai/chat`
-   [ ] n8n workflow
-   [ ] Persona
-   [ ] Conversation storage
-   [ ] Structured output
-   [ ] Schema validation

### Step 9 --- Tool Calling

เริ่มแค่:

-   [ ] `get_tasks`
-   [ ] `create_task`

**Gate:** พิมพ์ภาษาไทยใน Chat แล้ว AI สร้าง Task ใน Supabase ได้จริง

หลังผ่านจึงเพิ่ม:

-   [ ] `update_task`
-   [ ] `complete_task`
-   [ ] Event tools
-   [ ] Note tools

### Step 10 --- Realtime

-   [ ] Subscribe
-   [ ] AI-created Task แสดงทันที
-   [ ] HTTP fallback

### Step 11 --- Resilience

-   [ ] Home PC offline
-   [ ] Ollama offline
-   [ ] n8n offline
-   [ ] Live2D load error
-   [ ] Network timeout

### Step 12 --- Polish

-   [ ] Responsive UI
-   [ ] Loading states
-   [ ] Error states
-   [ ] Character transitions
-   [ ] Tests
-   [ ] Production build
-   [ ] Demo

------------------------------------------------------------------------

## 20. MVP Definition of Done

-   [ ] Web build ได้
-   [ ] Android build ได้
-   [ ] Register/Login/Logout
-   [ ] Task CRUD
-   [ ] Calendar
-   [ ] Notes
-   [ ] Supabase RLS
-   [ ] Live2D model โหลดได้
-   [ ] Character มี 4--6 states
-   [ ] NestJS → n8n
-   [ ] n8n → Home Gateway
-   [ ] Home Gateway → Ollama
-   [ ] Structured AI Response
-   [ ] AI อ่าน Tasks
-   [ ] AI สร้าง Task
-   [ ] Realtime/Refetch sync UI
-   [ ] Home AI offline แล้ว Core App ไม่ล่ม
-   [ ] ไม่มี privileged secret ใน Client

------------------------------------------------------------------------

## 21. Test Checklist

### Functional

-   [ ] User A ไม่เห็นข้อมูล User B
-   [ ] Task CRUD จาก UI
-   [ ] AI อ่าน Tasks
-   [ ] AI สร้าง Task ภาษาไทย
-   [ ] AI ไม่ fabricate success
-   [ ] Character emotion ถูกต้อง
-   [ ] Character motion ถูกต้อง

### Security

-   [ ] Protected API ไม่มี Token → `401`
-   [ ] ปลอม `user_id` ไม่ได้
-   [ ] RLS block cross-user
-   [ ] Home Gateway ไม่มี Credential → Reject
-   [ ] Client ไม่มี Service Role Key
-   [ ] Client ไม่มี Home Gateway Token

### Resilience

-   [ ] ปิด Ollama แล้ว Task ใช้ได้
-   [ ] ปิด n8n แล้ว Notes/Calendar ใช้ได้
-   [ ] Motion ไม่พบ → Idle
-   [ ] Character load fail → App ไม่ crash

------------------------------------------------------------------------

## 22. Demo Scenario

### Demo 1

Login → Dashboard → Live2D → Task Manager → สร้าง Task ด้วย UI

### Demo 2

ผู้ใช้:

> วันนี้มีอะไรต้องทำบ้าง

Flow:

``` text
Chat
 ↓
AI
 ↓
Character = thinking
 ↓
get_tasks()
 ↓
Supabase
 ↓
AI Response
 ↓
Character = neutral/happy
```

### Demo 3

ผู้ใช้:

> เพิ่มงานเตรียมสไลด์วันนี้หนึ่งทุ่มให้หน่อย

Flow:

``` text
AI
 ↓
create_task()
 ↓
NestJS
 ↓
Supabase
 ↓
Realtime
 ↓
Task UI updated
 ↓
Character = happy + nod
```

### Demo 4 --- Hybrid Cloud Failure Isolation

ปิด Home AI Server

ผลที่ต้องได้:

``` text
Login       ✅
Tasks       ✅
Calendar    ✅
Notes       ✅
Supabase    ✅
Character   ✅

AI Chat     ⚠️ Offline
```

------------------------------------------------------------------------

# 23. Master Prompt for Coding AI

``` text
Implement this project strictly according to this blueprint.

RULES:

1. Do not replace Ionic + Angular, NestJS, Supabase, n8n or Ollama.

2. Preserve the Hybrid Cloud architecture:
   Cloud = Application + Data
   Home PC = AI Brain
   Device = UI + AI Character

3. Never expose Supabase service-role credentials to the client.

4. Never expose Ollama directly to the public Internet.

5. All AI write actions must pass through validated NestJS Tool endpoints.

6. Keep Live2D behind a CharacterController abstraction.

7. The Live2D model is already rigged.
   Do NOT attempt to re-rig, regenerate or restructure the model.

8. Do not rename or move the provided Live2D runtime assets until the
   existing model3.json loads successfully with its original relative paths.

9. Implement the project in the Development Order defined in this blueprint.

10. Do not implement optional features before the current gate passes.

11. At the end of every development step:
    - run the relevant build
    - run tests
    - report files changed
    - report commands executed
    - report test/build results
    - report remaining blockers

12. Do not proceed past a failed gate without fixing it.

13. Before writing large amounts of feature code, create:
    - README.md
    - .env.example
    - repository structure
    - Supabase migrations
    - API contracts
    - shared TypeScript types

14. Never fabricate successful tool execution.

15. If an AI tool fails, return the real failure to the user.

16. Keep the Core Application usable when the Home AI Server is offline.

START WITH STEP 1 ONLY.
Complete its gate before continuing.
```

------------------------------------------------------------------------

# 24. Frozen Final Architecture

``` text
CLOUD
├─ NestJS
├─ Supabase
│  ├─ PostgreSQL
│  ├─ Auth
│  ├─ Storage
│  └─ Realtime
└─ n8n

HOME PC
├─ Secure AI Gateway
├─ Ollama
└─ Local LLM

DEVICE
├─ Ionic
├─ Angular
├─ Capacitor
├─ Live2D
└─ CharacterController
```

## Final Rule

> **Cloud = ระบบและข้อมูล**
>
> **Home PC = สมอง AI**
>
> **Device = หน้าตาและร่างกายของ AI**

โมเดล Live2D ปัจจุบันถือว่า **พร้อมสำหรับ Integration** แล้ว ขั้นตอนถัดไปคือให้
Coding AI เริ่ม **Development Step 1** และทำตาม Gate ทีละขั้น
