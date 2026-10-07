# AI Assistant Architecture Plan — VRAM 16GB

## เป้าหมาย
สร้าง AI ผู้ช่วยแบบ Local-first ที่ตอบภาษาไทยได้เป็นธรรมชาติ มี Persona ชัดเจน เรียกใช้ Tool ได้แม่น จำบริบทระยะยาวได้ และเชื่อมต่อกับ TTS + Live2D/Animation ได้ โดยออกแบบให้ทำงานจริงบน GPU VRAM 16GB

---

# 1. แนวคิดหลักของระบบ

แยกระบบออกเป็น 5 ส่วนหลัก

1. **Fast Tool Planner** — ตรวจว่าคำสั่งต้องใช้ Tool หรือไม่ และสร้าง Tool Call/JSON
2. **Main Brain / Deep Planner** — ใช้กับคำสั่งซับซ้อน การวางแผนหลายขั้นตอน และ reasoning
3. **Companion Persona** — แปลงผลลัพธ์จริงของระบบให้เป็นคำพูดธรรมชาติ พร้อม emotion/intent
4. **Memory System** — เก็บความทรงจำระยะยาวและดึงเฉพาะสิ่งที่เกี่ยวข้องกลับมา
5. **Behavior + Voice Layer** — เปลี่ยน emotion/intent เป็น motion, สีหน้า, animation และเสียงพูด

หลักการสำคัญ:

> Tool logic, Persona และ Memory ไม่ควรยัดรวมอยู่ใน Prompt เดียว เพราะจะทำให้ Context ใหญ่ ตอบช้าลง และ Tool Call ผิดง่ายขึ้น

---

# 2. โมเดลที่เลือก

## 2.1 Fast Tool Planner

**Model:** `Qwen3.5-4B Q4_K_M`

ใช้สำหรับ:
- ตรวจ Tool Intent
- เลือก Tool
- Extract Parameters
- สร้าง JSON / Structured Output
- งาน reasoning สั้น ๆ

ตั้งค่าแนะนำ:

```yaml
context: 8192-16384
thinking: false
temperature: 0.0-0.2
json_schema: true
```

เหตุผล:
- เร็ว
- Tool Calling ดี
- JSON ค่อนข้างนิ่ง
- ภาษาไทยใช้ได้ดี
- เบาพอที่จะ Resident อยู่ใน VRAM พร้อม Main Model

---

## 2.2 Main Brain / Deep Planner

**Model:** `Qwen3.5-9B Q4_K_M`

ใช้สำหรับ:
- คำสั่งหลายขั้นตอน
- วางแผนการใช้ Tool หลายตัว
- วิเคราะห์ข้อมูลซับซ้อน
- Vision (ถ้าต้องใช้)
- งาน reasoning ที่ Planner 4B ไม่มั่นใจ

ตั้งค่าแนะนำ:

```yaml
context: 16384-32768
thinking: dynamic
temperature: 0.1-0.4
```

เปิด reasoning เฉพาะเมื่อจำเป็น

ตัวอย่างงาน:

> "เช็กตารางพรุ่งนี้ ถ้าว่างหลังบ่ายสองให้นัดประชุม แต่ห้ามชนวิชาเรียน"

งานแบบนี้ส่งเข้า Deep Planner แทน 4B

---

## 2.3 Companion Persona

**Model:** ใช้ `Qwen3.5-9B Q4_K_M` ตัวเดียวกับ Main Brain

ไม่ต้องโหลด Model ซ้ำ

ให้แยกด้วย Session/System Prompt

ตัว Persona **ห้าม Call Tool โดยตรง**

Input ของ Persona ควรเป็นข้อมูลที่ Verify แล้ว เช่น:

```json
{
  "user_message": "พรุ่งนี้ฉันว่างไหม",
  "tool_result": {
    "free_slots": ["14:30-17:00"]
  },
  "memories": [
    "ผู้ใช้ไม่ชอบตารางแน่นเกินไป"
  ]
}
```

Output แนะนำ:

```json
{
  "text": "พรุ่งนี้หลังบ่ายสองครึ่งว่างนะ จะให้ฉันช่วยจัดอะไรต่อไหม~",
  "emotion": "cheerful",
  "intent": "inform",
  "intensity": 0.55,
  "conversation_state": "casual"
}
```

Persona ไม่ควรคืนชื่อ Motion โดยตรง

---

# 3. Model Routing

ระบบไม่ควรส่งทุกข้อความเข้า Tool Planner

ใช้ Router เบา ๆ ก่อน

```text
User Message
    |
    v
Intent Router
    |
    +---- Conversational ----------> Persona 9B
    |
    +---- Simple Tool Request -----> Planner 4B
    |
    +---- Complex Task ------------> Deep Planner 9B
```

ตัวอย่าง

### Conversational

```text
"วันนี้เหนื่อยว่ะ"
```

ส่ง Persona ตรง

### Simple Tool

```text
"เตือนฉันพรุ่งนี้ 8 โมงให้ส่งงาน"
```

ส่ง Planner 4B

### Complex Tool

```text
"ดูตารางฉันพรุ่งนี้ ถ้าว่างหลังบ่ายสองให้นัดทีม แต่ห้ามชนวิชาเรียน"
```

ส่ง Deep Planner 9B

---

# 4. Tool Planner Pipeline

```text
User
 |
 v
Intent Router
 |
 v
Tool Planner
 |
 v
Schema Validator
 |
 +-- invalid --> Repair JSON / Retry
 |
 v
Tool Executor
 |
 v
Verified Result
 |
 v
Persona
```

Tool Planner Prompt ควรสั้นที่สุด

```text
You are a deterministic tool planner.
Do not roleplay.
Do not produce conversational responses.
Select the minimum required tools.
Return only valid structured tool calls.
Never invent tool results.
```

Tool Schema ควรโหลดเฉพาะ Tool ที่เกี่ยวข้องกับ Intent

ตัวอย่าง:

อย่าส่ง 40 Tool Schema ทุกครั้ง

ถ้าผู้ใช้พูดถึง Calendar ให้โหลดเฉพาะ:

```text
calendar.list_events
calendar.create_event
calendar.update_event
calendar.delete_event
```

เรียกว่า **Dynamic Tool Schema Loading**

ช่วยลด Context และ Tool Hallucination ได้มาก

---

# 5. Long-Term Memory

## ห้ามใช้ Chat History เป็น Memory หลัก

Context Window ไม่เท่ากับ Long-Term Memory

ระบบ Memory แนะนำ:

```text
Conversation
   |
   v
Memory Extractor
   |
   v
Structured Memory
   |
   +---- SQLite/PostgreSQL
   |
   +---- Vector Database
```

---

## 5.1 Memory Embedding

**Model:** `Qwen3-Embedding-0.6B`

ใช้สำหรับ:
- Semantic Search
- Preference Retrieval
- Past Conversation Retrieval
- User Knowledge Retrieval

ตัวอย่าง Memory

```json
{
  "type": "preference",
  "key": "drink.preference",
  "value": "ชอบชาเขียวมากกว่ากาแฟ",
  "importance": 0.72,
  "confidence": 0.95,
  "timestamp": "2026-10-08T03:00:00+07:00"
}
```

---

## 5.2 Memory Reranker

**Model:** `Qwen3-Reranker-0.6B`

Flow:

```text
Current Message
      |
      v
Embedding Search
      |
      v
Top 20 Memories
      |
      v
Reranker
      |
      v
Top 4-8 Memories
      |
      v
Persona / Planner
```

อย่าโยน Memories 50-100 รายการเข้า LLM โดยตรง

---

# 6. Memory Types

แบ่ง Memory เป็นประเภท

```text
user_profile
preference
relationship
project
habit
schedule_pattern
important_fact
conversation_summary
temporary_state
```

ตัวอย่าง:

```json
{
  "type": "project",
  "name": "AI Assistant",
  "value": "กำลังพัฒนาระบบ Live2D + TTS + Tool Planner",
  "importance": 0.9
}
```

Memory ไม่ควรถูกสร้างจากทุกข้อความ

สร้างเฉพาะเมื่อผ่านเกณฑ์ เช่น:

```text
importance > 0.55
confidence > 0.75
```

---

# 7. Short-Term Context

ใช้ Sliding Context

```text
System Persona
Relevant Memories
Current State
Conversation Summary
Recent 10-30 Messages
Current User Message
```

ไม่ต้องโหลดบทสนทนาตั้งแต่วันแรกทุกครั้ง

Conversation เก่าควรถูก Compress เป็น Summary

ตัวอย่าง:

```json
{
  "summary": "ผู้ใช้กำลังสร้าง AI ผู้ช่วย Local ที่มี Live2D และ TTS ปัจจุบันออกแบบ Tool Planner และ Behavior Planner แล้ว",
  "important_entities": ["Live2D", "TTS", "Qwen3.5"],
  "open_tasks": ["เลือก TTS", "เชื่อม Memory"]
}
```

---

# 8. Behavior Planner

Persona ไม่ควรเลือก Animation เอง

Persona Output:

```json
{
  "emotion": "happy",
  "intent": "tease",
  "intensity": 0.7,
  "conversation_state": "playful"
}
```

Behavior Planner เป็นคน Mapping

```text
emotion=happy
intent=tease
intensity=0.7
        |
        v
Behavior Planner
        |
        +--> expression_smile_02
        +--> motion_head_tilt
        +--> blink_pattern_fast
        +--> body_sway_low
```

ข้อดี:
- เปลี่ยน Live2D Model ได้ง่าย
- Persona ไม่ต้องรู้ชื่อ Motion
- ป้องกัน LLM เรียก Motion ที่ไม่มีอยู่จริง
- Animation ดูต่อเนื่องกว่า

---

# 9. TTS Pipeline

```text
Persona Text
    |
    v
Text Preprocessor
    |
    +--> Pronunciation Fix
    +--> Emotion Tags
    +--> Pause / Prosody
    |
    v
TTS
    |
    v
Audio
    |
    +--> Lip Sync
    +--> Expression Sync
```

ควรส่ง Emotion ให้ TTS ด้วย

ตัวอย่าง:

```json
{
  "text": "เสร็จแล้วนะ~",
  "emotion": "happy",
  "intensity": 0.6,
  "speaking_style": "soft_playful"
}
```

---

# 10. Latency Optimization

เป้าหมายคือทำให้ผู้ใช้รู้สึกว่า AI ตอบทันที

Timeline แนะนำ:

```text
0 ms       User finished speaking
100 ms     STT final
150 ms     Intent Router
300 ms     Planner starts
500 ms     Thinking Animation starts
700 ms     Tool Call
1000 ms    Tool Result
1200 ms    Persona generation
1400 ms    Streaming TTS starts
```

ระหว่างรอ Tool/LLM ให้ Live2D เล่น Thinking Animation

เช่น:

```text
look_side
blink_slow
small_head_tilt
breathing
```

ผู้ใช้จะรู้สึกว่าตัวละคร "กำลังคิด" แทนที่จะรู้สึกว่าระบบค้าง

---

# 11. Streaming

ควร Streaming ทุกจุดที่ทำได้

```text
LLM Tokens
    |
    v
Sentence Buffer
    |
    v
TTS Chunk
    |
    v
Audio Playback
```

ไม่ควรรอ LLM สร้างคำตอบจบทั้งหมดแล้วค่อย TTS

ตัวอย่าง:

LLM:

```text
โอเค~ / เดี๋ยวฉันเช็กให้ก่อนนะ / พรุ่งนี้หลังบ่ายสอง...
```

ให้ TTS เริ่มจากประโยคแรกทันที

---

# 12. VRAM Budget

ประมาณการสำหรับ 16GB

```text
Qwen3.5-4B Q4           ~3.3 GB
Qwen3.5-9B Q4           ~6.6 GB
--------------------------------
Model weights            ~9.9 GB

Remaining                ~6.1 GB
```

พื้นที่ที่เหลือต้องเผื่อ:

```text
KV Cache
CUDA Runtime
Inference Buffers
Vision Encoder
TTS
Embedding Model
```

ดังนั้นไม่ควรใช้ Context 256K จริงในการใช้งานปกติ

---

# 13. Context Settings แนะนำ

## Planner 4B

```yaml
context: 8192
max_output: 512
temperature: 0.1
thinking: false
```

## Persona 9B

```yaml
context: 24576
max_output: 1024
temperature: 0.6
top_p: 0.9
thinking: false
```

## Deep Planner 9B

```yaml
context: 32768
max_output: 2048
temperature: 0.2
thinking: true
```

---

# 14. VRAM Optimization Strategy

ลำดับความสำคัญ

1. ใช้ Q4_K_M
2. จำกัด Context
3. ใช้ Flash Attention
4. KV Cache Quantization ถ้า Runtime รองรับ
5. โหลด Embedding/Reranker ลง RAM/CPU ได้
6. โหลด TTS เฉพาะเมื่อใช้ หรือใช้ GPU partial offload
7. ไม่โหลด Main 9B ซ้ำหลาย Instance

ถ้า VRAM ใกล้เต็ม:

```text
Planner 4B -> GPU
Main 9B    -> GPU
Embedding  -> CPU
Reranker   -> CPU
TTS        -> GPU/CPU hybrid
```

---

# 15. Scheduler / Model Manager

ควรมี Model Manager กลาง

```text
ModelManager
 |
 +-- qwen_planner_4b
 +-- qwen_main_9b
 +-- embedding_06b
 +-- reranker_06b
 +-- tts
```

Model Manager ดู:

```text
VRAM Usage
Active Requests
Model Priority
Idle Timeout
Load / Unload
```

Priority:

```text
1. Persona/Main
2. Planner
3. TTS
4. Embedding
5. Reranker
```

---

# 16. Confidence-Based Escalation

Planner 4B ไม่ต้องแก้ทุกปัญหา

Output:

```json
{
  "tool": "calendar.create_event",
  "arguments": {},
  "confidence": 0.91
}
```

ถ้า:

```text
confidence >= 0.80
```

Execute

ถ้า:

```text
confidence < 0.80
```

ส่ง Deep Planner 9B

Flow:

```text
Planner 4B
   |
   +-- >= 0.80 --> Execute
   |
   +-- < 0.80 ---> Planner 9B
```

ช่วยลด Latency ได้มาก

---

# 17. Tool Safety Layer

Tool Call ทุกตัวต้องผ่าน Validator

```text
LLM
 |
 v
JSON Schema Validation
 |
 v
Permission Check
 |
 v
Parameter Validation
 |
 v
Execute
```

ตัวอย่าง:

```json
{
  "tool": "delete_file",
  "arguments": {
    "path": "/important"
  }
}
```

ต้องมี Confirmation Layer ก่อน

Tool แบ่งระดับ:

```text
SAFE
READ_ONLY
WRITE
DESTRUCTIVE
PAYMENT
SECURITY_SENSITIVE
```

---

# 18. Hallucination Prevention

Persona ห้ามแต่ง Tool Result

System Rule:

```text
If tool_result is missing, never claim the action succeeded.
Only describe results present in verified_result.
```

Planner:

```text
Never invent parameter values.
Ask for missing required parameters when necessary.
```

---

# 19. Suggested Backend Structure

```text
assistant/
│
├── gateway/
│   ├── websocket.py
│   └── api.py
│
├── router/
│   ├── intent_router.py
│   └── complexity_router.py
│
├── llm/
│   ├── planner.py
│   ├── main_brain.py
│   ├── persona.py
│   └── model_manager.py
│
├── memory/
│   ├── extractor.py
│   ├── embedding.py
│   ├── reranker.py
│   ├── vector_store.py
│   └── memory_manager.py
│
├── tools/
│   ├── registry.py
│   ├── executor.py
│   ├── validator.py
│   └── tools/
│
├── behavior/
│   ├── planner.py
│   ├── motion_mapper.py
│   └── live2d_bridge.py
│
├── voice/
│   ├── stt.py
│   ├── tts.py
│   ├── prosody.py
│   └── lipsync.py
│
├── context/
│   ├── context_builder.py
│   ├── conversation_summary.py
│   └── session.py
│
└── config/
    ├── models.yaml
    ├── tools.yaml
    └── persona.yaml
```

---

# 20. Main Runtime Flow

```text
Microphone / Chat
       |
       v
      STT
       |
       v
Intent Router
       |
       +---------------- Conversational ----------------+
       |                                                |
       |                                                v
       |                                           Memory Search
       |                                                |
       |                                                v
       |                                            Persona 9B
       |                                                |
       |                                                v
       |                                           Behavior + TTS
       |
       +---------------- Tool Intent --------------------+
                                                        |
                                                        v
                                                   Planner 4B
                                                        |
                                          confidence low|
                                             +----------+
                                             v
                                        Deep Planner 9B
                                             |
                                             v
                                          Tool Call
                                             |
                                             v
                                      Tool Execution
                                             |
                                             v
                                      Verified Result
                                             |
                                             v
                                         Persona 9B
                                             |
                                    +--------+--------+
                                    v                 v
                                Behavior             TTS
                                    |                 |
                                    v                 v
                                  Live2D            Voice
```

---

# 21. Response Object กลาง

ระบบควรใช้ Object กลางระหว่าง Module

```json
{
  "request_id": "uuid",
  "user_text": "",
  "intent": "conversation | tool | complex_tool",
  "tool_calls": [],
  "tool_results": [],
  "memories": [],
  "assistant": {
    "text": "",
    "emotion": "neutral",
    "intent": "inform",
    "intensity": 0.5,
    "conversation_state": "normal"
  }
}
```

ทำให้ Debug ง่ายมาก

---

# 22. Logging

ควรเก็บ Log แยก:

```text
router.log
planner.log
tools.log
memory.log
persona.log
behavior.log
tts.log
performance.log
```

Performance Log:

```json
{
  "router_ms": 20,
  "planner_ms": 340,
  "tool_ms": 210,
  "persona_first_token_ms": 280,
  "tts_first_audio_ms": 190,
  "total_ms": 1040
}
```

---

# 23. Target Latency

เป้าหมายใช้งานจริง

### Conversation

```text
First token: < 400 ms
First voice: < 800 ms
```

### Simple Tool

```text
Planner: < 500 ms
Tool + Persona: < 1.5 sec
```

### Complex Task

```text
2-5 sec acceptable
```

ให้ Thinking Animation ปิดช่องว่างของ Latency

---

# 24. Development Phases

## Phase 1 — Core Chat

ทำก่อน:

```text
Qwen3.5-9B
Persona
Streaming
Basic Context
```

เป้าหมาย:
AI คุยได้ดีและตอบไว

---

## Phase 2 — Tool System

เพิ่ม:

```text
Qwen3.5-4B Planner
Tool Registry
JSON Validator
Tool Executor
```

Tool ตัวแรกแนะนำ:

```text
time
timer
notes
weather
calendar
```

---

## Phase 3 — Memory

เพิ่ม:

```text
Qwen3-Embedding-0.6B
Vector DB
Memory Extractor
Memory Retrieval
Conversation Summary
```

---

## Phase 4 — Character System

เพิ่ม:

```text
Emotion Output
Behavior Planner
Live2D
Blink
Idle
Thinking Animation
Lip Sync
```

---

## Phase 5 — Voice

เพิ่ม:

```text
STT
Streaming TTS
Emotion TTS
Interrupt / Barge-in
```

---

## Phase 6 — Advanced Agent

เพิ่ม:

```text
Deep Planner
Multi-step Tools
Task State
Background Jobs
Notifications
Computer Vision
Screen Understanding
```

---

# 25. Final Model Stack

## Recommended Production Stack

```text
FAST TOOL PLANNER
Qwen3.5-4B Q4_K_M

MAIN / DEEP BRAIN
Qwen3.5-9B Q4_K_M

PERSONA
Qwen3.5-9B Q4_K_M
(same loaded model)

MEMORY EMBEDDING
Qwen3-Embedding-0.6B

MEMORY RERANKER
Qwen3-Reranker-0.6B

DATABASE
PostgreSQL / SQLite
+
Vector DB

ANIMATION
Custom Behavior Planner
+
Live2D

VOICE
Streaming STT
+
Streaming TTS
```

---

# 26. สิ่งที่ไม่ควรทำ

อย่า:

```text
❌ ใช้ Model เดียวทำทุกอย่างโดย Prompt ยาวมหาศาล
❌ โหลด Tool Schema ทุก Tool ทุก Request
❌ ใช้ 256K Context ตลอดเวลา
❌ เก็บ Chat History ทั้งหมดเป็น Memory
❌ ให้ Persona Execute Tool
❌ ให้ LLM เลือกชื่อ Live2D Motion โดยตรง
❌ รอ LLM ตอบจบก่อนเริ่ม TTS
❌ ให้ Tool Planner แต่งค่าที่ผู้ใช้ไม่ได้บอก
```

ควร:

```text
✅ Separate responsibilities
✅ Dynamic Tool Schema
✅ Confidence escalation
✅ External Memory
✅ Streaming
✅ Behavior Planner
✅ Verified Tool Result
✅ Small context + Retrieval
```

---

# 27. Architecture ที่แนะนำที่สุด

```text
                        ┌──────────────────┐
                        │       USER       │
                        └────────┬─────────┘
                                 │
                        ┌────────▼─────────┐
                        │   STT / INPUT    │
                        └────────┬─────────┘
                                 │
                        ┌────────▼─────────┐
                        │   Intent Router  │
                        └───────┬───┬──────┘
                                │   │
                 conversation   │   │ tool
                                │   │
               ┌────────────────┘   └──────────────┐
               │                                   │
       ┌───────▼────────┐                 ┌────────▼─────────┐
       │ Memory Search  │                 │ Qwen3.5-4B      │
       └───────┬────────┘                 │ Tool Planner     │
               │                          └────────┬─────────┘
               │                                   │
               │                          confidence low
               │                                   │
               │                          ┌────────▼─────────┐
               │                          │ Qwen3.5-9B      │
               │                          │ Deep Planner    │
               │                          └────────┬─────────┘
               │                                   │
               │                          ┌────────▼─────────┐
               │                          │ Tool Executor    │
               │                          └────────┬─────────┘
               │                                   │
               └──────────────────┬────────────────┘
                                  │
                         ┌────────▼─────────┐
                         │ Qwen3.5-9B      │
                         │ Persona         │
                         └────────┬─────────┘
                                  │
                    ┌─────────────┴─────────────┐
                    │                           │
            ┌───────▼────────┐          ┌──────▼───────┐
            │ Behavior       │          │ Streaming    │
            │ Planner        │          │ TTS          │
            └───────┬────────┘          └──────┬───────┘
                    │                           │
               ┌────▼────┐                ┌────▼────┐
               │ Live2D  │                │ Voice   │
               └─────────┘                └─────────┘
```

---

# สรุปแนวทางสุดท้าย

ถ้ามี VRAM 16GB และต้องการ AI ผู้ช่วยที่สามารถโตไปเป็นระบบจริงได้ ให้ใช้แนวทางนี้:

```text
Qwen3.5-4B  = สมองเร็วสำหรับ Tool
Qwen3.5-9B  = สมองหลัก + Persona + Deep Reasoning
Qwen3 Embed = ระบบความจำ
Reranker    = คัด Memory
Behavior    = คุมตัวละคร
TTS         = เสียง
```

อย่าพยายามทำให้ LLM ตัวเดียวแบกทุกหน้าที่

หัวใจของระบบไม่ใช่แค่ "ใช้โมเดลใหญ่ที่สุด"

แต่คือ

> **ใช้โมเดลที่เหมาะสมกับแต่ละหน้าที่ แล้วให้แต่ละส่วนส่งต่อข้อมูลที่สะอาดและมีโครงสร้างให้กัน**

สิ่งนี้จะทำให้ระบบเร็วกว่า เสถียรกว่า Debug ง่ายกว่า และสามารถขยายจาก AI Companion ธรรมดาไปเป็น Agent เต็มรูปแบบได้ในอนาคต
