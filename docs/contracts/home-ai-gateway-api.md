# Home AI Gateway API Contract (Model Layer & Local Inference)

> **Calendar read extension (2026-10-22):** Calendar range questions can use the typed, read-only `get_calendar_range` tool with signed `calendar.range.read` scope. Gateway resolves routing/arguments and formats the System receipt deterministically. See [Calendar range read](calendar-range-read.md) for time ranges, device coverage and missing-data semantics.

> **Architecture update (2026-10-10):** The one-tool `get_today_agenda` wording below is historical. The user selected bounded multi-step read-only planning and vector Memory; current source uses draft R4-IPC v0.2 and Node Gateway DeepPlanner/CoreRunner with signed per-run budgets and System-owned execution. Memory retrieval/staging is opt-in and requires separate signed capabilities. This updates implementation scope only; C0/G08/P08/D05/R2 remain open. See [`../evidence/P08/ai-core-followup-20261010.md`](../evidence/P08/ai-core-followup-20261010.md).

**Version:** 1.0.0  
**Phase:** P07 (Home AI Gateway) & Architecture v1  
**Target Consumers:** Home AI Queue Worker, NestJS API, Local Development Clients  
**Default Base URL:** `http://127.0.0.1:3002` (loopback only; no tunnel required)  
**Authentication:** HTTP Authorization header: `Bearer <GATEWAY_TOKEN>` (timing-safe verification)

---

## 1. Architectural Overview

The Home AI Gateway acts as a hardened, high-performance orchestration gateway in front of the local Ollama LLM runtime (`http://127.0.0.1:11434`). It isolates LLM inference, enforces single-concurrency queueing (`MAX_CONCURRENT_REQUESTS=1`), normalizes structured responses, and implements the **Dual-Model Architecture v1**:

1. **Intent Router (`POST /v1/router/intent`)**: Deterministic classification of user prompt into `conversation`, `tool`, or `complex_tool`.
2. **Fast Tool Planner (`POST /v1/planner/plan`)**: Uses deterministic temperature (`0.1`) and dynamic tool schemas (`tasks`, `calendar`, `notes`, `reminders`) to produce strict tool calls.
3. **Deep Multi-step Planner (`POST /v1/deep-planner/plan`)**: Handles complex, multi-stage tasks with structured reasoning steps.
4. **Thai Persona Engine (`POST /v1/persona/speak`)**: Synthesizes verified tool execution results into natural Thai speech with rich character visual tags (`emotion`, `intent`, `intensity`, `conversation_state`).
5. **Memory Embedding (`POST /v1/embeddings/embed`)**: Generates 768-dimensional vector embeddings (`nomic-embed-text`) for pgvector memory retrieval.
6. **Unified Assistant Pipeline (`POST /v1/assistant/chat`)**: End-to-end route handling router -> tool planner -> persona response in a single call.
7. **Direct Chat Proxy (`POST /v1/chat`)**: Raw message proxy with validation and concurrency protection.

### Historical P08 authorization boundary (superseded by Rev4 R4-IPC v0.2)

This section preserves the earlier one-call proposal. Its broad task/calendar/note/Reminder schemas do not grant permission to execute those operations. The current Rev4 implementation direction is bounded multi-step agenda/task/event reads under exact signed capabilities and a System-owned execution ledger; optional Memory uses separate signed capabilities. The Gateway and Node-RED do not access application tables or execute model-proposed tools. The P08 implementation hold has been released, but the proposal/ADR remain unaccepted and C0/G08/D05/R2 gates remain open. See `p08-read-only-tool-contract.md` and `docs/evidence/P08/ai-core-followup-20261010.md`.

For P08, the worker calls `/v1/planner/plan` with the current message, at most ten recent local conversation messages, the single schema supplied by the validated run policy, and a server-selected model from the Gateway allow-list. Use an 8,192-token total context window with at most 1,024 output tokens. The planner uses a fixed system prompt; caller-provided system prompts, user IDs, run capabilities, and direct tool results are not accepted. Add bounded history handling and a P08 response validator to this route. Its public P08 envelope is:

```json
{
  "request_id": "00000000-0000-4000-8000-000000000001",
  "tool_calls": [
    { "name": "get_today_agenda", "arguments": {} }
  ],
  "model_used": "<server-selected model>",
  "duration_ms": 1234
}
```

`tool_calls` is empty for ordinary conversation. The P08 envelope omits raw model content. The typed local executor validates and executes a permitted proposal against the local data store and returns a local receipt; only that receipt may be supplied to `/v1/persona/speak`. The PC commits transcript/tool content locally, encrypts the response for the requesting phone, and sends the ciphertext plus receipt/status metadata through the NestJS relay/finalize path. Gateway `tool_results` fields and worker-supplied success flags are never authoritative. Do not route P08 through `/v1/assistant/chat`, because that endpoint selects from the broader dynamic tool catalog.

---

## 2. Security & Guardrails

- **Zero Public Loopback Forwarding:** Ollama (`11434`) binds strictly to loopback (`127.0.0.1`). Only the Gateway communicates with Ollama.
- **Timing-Safe Auth Guard:** All protected routes validate Bearer tokens using constant-time `crypto.timingSafeEqual`.
- **Concurrency Limiting:** `MAX_CONCURRENT_REQUESTS=1`. If an inference is actively running, overlapping requests immediately receive HTTP `429 BUSY` with `Retry-After: 3`.
- **Payload Limits:** Request bodies are bounded by `MAX_BODY_BYTES` (default: 256 KB; `413 PAYLOAD_TOO_LARGE`).
- **Timeout Management:** Requests automatically cancel via AbortController after `TIMEOUT_MS` (default: 60s; `504 GATEWAY_TIMEOUT`).
- **Storage Compliance (Rule D15):** Ollama model weights reside exclusively in `D:\OllamaModels`.

---

## 3. Standard Error Format

All error responses return:
```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable description."
  }
}
```

Common status codes:
| HTTP Status | Code | Description |
|---|---|---|
| `400` | `BAD_REQUEST` / `INVALID_BODY` / `INVALID_MESSAGES` | Request validation failure |
| `401` | `UNAUTHORIZED` | Missing or invalid Authorization header format |
| `403` | `FORBIDDEN` | Incorrect Bearer token |
| `413` | `PAYLOAD_TOO_LARGE` | Body exceeds `MAX_BODY_BYTES` |
| `429` | `BUSY` | Gateway is currently processing another inference |
| `502` | `BAD_GATEWAY` | Ollama connection failure |
| `504` | `GATEWAY_TIMEOUT` | LLM inference exceeded timeout limit |

---

## 4. Endpoints Specification

### 4.1. Health Check
`GET /health` (Public)

**Response (200 OK or 503 Degraded):**
```json
{
  "status": "ok",
  "gateway": {
    "uptime_seconds": 120,
    "active_inferences": 0,
    "max_concurrent": 1,
    "default_model": "qwen2.5-coder:7b"
  },
  "ollama": {
    "ok": true,
    "version": "0.40.1",
    "installedModels": ["qwen2.5-coder:7b", "nomic-embed-text"]
  }
}
```

---

### 4.2. Intent Router
`POST /v1/router/intent` (Protected)

Classifies user messages deterministically without LLM hallucination.

**Request:**
```json
{
  "message": "ช่วยเตือนกินยาตอนบ่ายสองหน่อย"
}
```

**Response (200 OK):**
```json
{
  "intent": "tool",
  "domains": ["reminders"],
  "confidence": 1.0,
  "matched_keywords": ["เตือน"]
}
```
*Intent values:* `"conversation"` | `"tool"` | `"complex_tool"`  
*Domain values:* `"tasks"`, `"calendar"`, `"notes"`, `"reminders"`

---

### 4.3. Fast Tool Planner
`POST /v1/planner/plan` (Protected)

Produces deterministic tool calls using domain-filtered JSON schemas.

**Request:**
```json
{
  "message": "ช่วยสร้างงาน ส่งรายงานยอดขาย ด่วน high",
  "domains": ["tasks"],
  "model": "qwen2.5-coder:7b"
}
```

**Response (200 OK):**
```json
{
  "requires_tool_execution": true,
  "tool_calls": [
    {
      "function": {
        "name": "create_task",
        "arguments": {
          "title": "ส่งรายงานยอดขาย",
          "priority": "high"
        }
      }
    }
  ],
  "raw_content": ""
}
```

---

### 4.4. Deep Multi-Step Planner
`POST /v1/deep-planner/plan` (Protected)

For multi-step complex tasks requiring sequential breakdown.

**Request:**
```json
{
  "message": "จัดตารางเตรียมงานเปิดตัวสินค้าใหม่ พร้อมจดโน้ตสรุปขั้นตอนและสร้างงานให้ทีม",
  "domains": ["tasks", "calendar", "notes"],
  "model": "qwen2.5-coder:7b"
}
```

**Response (200 OK):**
```json
{
  "requires_tool_execution": true,
  "plan_type": "deep_multistep",
  "tool_calls": [
    {
      "function": {
        "name": "create_note",
        "arguments": {
          "title": "สรุปขั้นตอนเตรียมงานเปิดตัวสินค้าใหม่",
          "content": "1. กำหนดวันเวลา 2. มอบหมายงานทีม 3. ตรวจสอบความพร้อม"
        }
      }
    },
    {
      "function": {
        "name": "create_event",
        "arguments": {
          "title": "งานเปิดตัวสินค้าใหม่",
          "start_at": "2026-10-15T09:00:00Z"
        }
      }
    }
  ],
  "reasoning_steps": [
    "สร้างโน้ตบันทึกโครงสร้างงาน",
    "สร้างกำหนดการจัดงานในปฏิทิน"
  ]
}
```

---

### 4.5. Thai Persona Engine
`POST /v1/persona/speak` (Protected)

Generates Thai natural language replies conditioned on **verified tool execution results**. Output contains rich emotion and intent tags for Live2D/TTS driving.

**Request:**
```json
{
  "user_message": "ช่วยสร้างงาน ส่งรายงานยอดขาย ให้หน่อย",
  "tool_results": [
    {
      "tool": "create_task",
      "success": true,
      "data": {
        "id": "t-101",
        "title": "ส่งรายงานยอดขาย",
        "priority": "high",
        "status": "todo"
      }
    }
  ],
  "memories": [
    "ผู้ใช้ชอบให้รายงานความคืบหน้าแบบกระชับ"
  ],
  "conversation_history": []
}
```

**Response (200 OK):**
```json
{
  "assistant": {
    "text": "สร้างงาน 'ส่งรายงานยอดขาย' เรียบร้อยแล้วค่ะ ตั้งความสำคัญไว้ระดับ high ให้เรียบร้อยแล้วนะคะ",
    "emotion": "happy",
    "intent": "confirm",
    "intensity": 0.8,
    "conversation_state": "normal"
  }
}
```

*Canonical `emotion` values (aligned with `@secretary/behavior-planner` and CharacterController):*  
`"neutral"`, `"happy"`, `"excited"`, `"thinking"`, `"worried"`, `"annoyed"`, `"shy"`, `"sad"`, `"sleepy"`, `"surprised"`  
*(Synonyms like `"cheerful"`, `"caring"`, `"angry"`, `"relaxed"` are automatically normalized by the Schema Repair Layer AI04)*  
*Valid `intent` values:* `"greet"`, `"inform"`, `"confirm"`, `"question"`, `"encourage"`, `"tease"`, `"comfort"`, `"clarify"`, `"action"`  
*Intensity range:* `0.0` to `1.0` (strictly clamped)  
*Conversation states:* `"normal"`, `"casual"`, `"focused"`, `"playful"`

---

### 4.6. Memory Embedding Endpoint
`POST /v1/embeddings/embed` (Protected)

Vectorizes text into 768-dimensional embeddings via `nomic-embed-text`.

**Request:**
```json
{
  "input": "ความจำเรื่องงานนัดหมายสำคัญกับลูกค้า",
  "model": "nomic-embed-text"
}
```

**Response (200 OK):**
```json
{
  "model": "nomic-embed-text",
  "dimensions": 768,
  "embedding": [0.0124, -0.0451, 0.0892, "... 768 float numbers ..."]
}
```

---

### 4.7. Unified Assistant Chat Pipeline
`POST /v1/assistant/chat` (Protected)

Single endpoint coordinating Intent Routing, Tool Planning, or Persona Synthesis.

**Scenario A: User sends a conversational query**
**Request:**
```json
{
  "message": "สวัสดีจ้า วันนี้เหนื่อยจัง"
}
```
**Response (200 OK):**
```json
{
  "request_id": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "user_text": "สวัสดีจ้า วันนี้เหนื่อยจัง",
  "intent": "conversation",
  "requires_tool_execution": false,
  "tool_calls": [],
  "tool_results": [],
  "assistant": {
    "text": "สวัสดีค่ะ วันนี้ทำงานเหนื่อยมากไหมคะ พักดื่มน้ำสักนิดนะคะ มีอะไรให้หนูช่วยจัดการบอกได้เลยค่ะ",
    "emotion": "caring",
    "intent": "greet",
    "intensity": 0.7,
    "conversation_state": "casual"
  }
}
```

**Scenario B: User sends an action command**
**Request:**
```json
{
  "message": "ช่วยจดโน้ต สูตรกาแฟ อเมริกาโน่ไม่หวาน"
}
```
**Response (200 OK):**
```json
{
  "request_id": "a0248c82-8bc2-4889-b883-421f20fae62d",
  "user_text": "ช่วยจดโน้ต สูตรกาแฟ อเมริกาโน่ไม่หวาน",
  "intent": "tool",
  "requires_tool_execution": true,
  "tool_calls": [
    {
      "function": {
        "name": "create_note",
        "arguments": {
          "title": "สูตรกาแฟ",
          "content": "อเมริกาโน่ไม่หวาน"
        }
      }
    }
  ],
  "tool_results": [],
  "assistant": {
    "text": "กำลังดำเนินการตามคำขอของคุณ...",
    "emotion": "focused",
    "intent": "action",
    "intensity": 0.5,
    "conversation_state": "focused"
  }
}
```

**Scenario C: Queue worker or API feeds verified tool results back for synthesis**
**Request:**
```json
{
  "request_id": "a0248c82-8bc2-4889-b883-421f20fae62d",
  "message": "ช่วยจดโน้ต สูตรกาแฟ อเมริกาโน่ไม่หวาน",
  "tool_results": [
    {
      "tool": "create_note",
      "success": true,
      "data": { "id": "note-42", "title": "สูตรกาแฟ" }
    }
  ]
}
```
**Response (200 OK):**
```json
{
  "request_id": "a0248c82-8bc2-4889-b883-421f20fae62d",
  "user_text": "ช่วยจดโน้ต สูตรกาแฟ อเมริกาโน่ไม่หวาน",
  "intent": "tool_resolved",
  "requires_tool_execution": false,
  "tool_calls": [],
  "tool_results": [{ "tool": "create_note", "success": true, "data": { "id": "note-42", "title": "สูตรกาแฟ" } }],
  "assistant": {
    "text": "จดโน้ต 'สูตรกาแฟ' เรียบร้อยแล้วค่ะ!",
    "emotion": "cheerful",
    "intent": "confirm",
    "intensity": 0.7,
    "conversation_state": "normal"
  }
}
```

---

## 5. Tool Schemas Catalogue

Tools registered in `infra/home-ai-gateway/src/tools-registry.mjs`:

### Tasks Domain
- `create_task(title: string, priority?: "low"|"medium"|"high"|"urgent", due_date?: string)`
- `list_tasks(status?: "todo"|"in_progress"|"done", priority?: string, limit?: number)`
- `update_task(task_id: string, status?: string, title?: string, priority?: string)`

### Calendar Domain
- `create_event(title: string, start_at: string, end_at?: string, description?: string)`
- `list_events(start_at: string, end_at: string)`

### Notes Domain
- `create_note(title: string, content: string)`
- `search_notes(query: string, limit?: number)`

### Reminders Domain
- `create_reminder(message: string, remind_at: string, repeat?: "none"|"daily"|"weekly")`
