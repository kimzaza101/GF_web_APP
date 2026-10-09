# Rev4 Migration — AI CORE: ผลประเมิน repo และแผนสำหรับ Agent A

- วันที่ตรวจ: 2026-10-10 (Asia/Bangkok)
- Workspace: `D:\GF_web_APP`; baseline branch `codex/p05-live2d-loader`
- เอกสารคู่กัน: [SYSTEM — Agent S](rev4-system-agent-plan-th.md)
- สถานะ: **ข้อเสนอการย้ายสถาปัตยกรรมและ handoff สำหรับพัฒนา; ยังไม่ใช่ผลตรวจรับ AI Core ของ Rev4**
- คำขอครั้งนี้ให้สร้างแผน ไม่ได้สั่งรัน benchmark/download models, ย้ายฐานข้อมูล, เริ่ม P08 หรือเปิด real tools

## 1. ข้อสรุปความพร้อม

**มี prototype ที่ reuse ได้ แต่ AI Core เป้าหมายยังต้อง refactor หลายจุด และยังไม่มี model stack ที่ qualified สำหรับ Rev4** จุดที่พร้อมที่สุดคือ pure TypeScript Behavior Planner ส่วน Intent Router, Tool Planner, Persona และ TTS มี source/partial evidence ที่ต้องปรับให้ตรง role separation และ streaming จริง

ปัญหาสำคัญไม่ใช่เพียงเปลี่ยนชื่อ model: Persona เดิมบังคับ JSON พร้อม emotion ขณะที่ Rev4 ต้องการ plain-text token stream; Ollama adapter เดิมใช้ `stream:false`; router เดิมใช้ keyword + `conversation/tool/complex_tool` ไม่มี system class; retrieval/Memory ที่ผ่านเป็น synthetic prototype ไม่ใช่ production store; Tool Planner ยังไม่เคยผ่าน typed local agenda executor ครบ owner/date semantics

ระดับความพร้อม: **0** ไม่มี implementation ที่พบ; **1** design; **2** source/prototype บางส่วน; **3** มีหลักฐาน subsystem ในฐานเดิม; **4** ผ่าน integrated Rev4 แล้ว คะแนนนี้ไม่เป็นเปอร์เซ็นต์ completion หรือการเลือก model

| ส่วน | ระดับ | ฐานปัจจุบัน | Gap ของ Rev4 |
|---|---:|---|---|
| Input Gateway / normalize / STT | 2 | Gateway input checks, Whisper/STT Studio source | run/device binding, production voice input, deadline/cancel และ session context จาก System |
| Intent Router | 2 | Thai keyword router | เพิ่ม `system`, ลด false tool calls, แยก urgency/cancel จากการรอ LLM |
| Tool Planner | 2 | fast/deep planner + tool catalog + D05 fixtures | strict phase schemas, typed proposal, local read receipt; 4B ต้อง qualify ใหม่ |
| Context Composer | 2 | Persona payload รวม history/context/tool results | tokenizer budget, bounded Memory/provenance, trust hierarchy, deterministic trimming |
| Persona Engine | 2 | JSON/repair pipeline, bounded Thai Gateway checks | plain text, true streaming, separate behavior analyzer, Typhoon adapter/evaluation |
| Memory/RAG | 2 | SQLCipher synthetic retrieval/review/delete/restore scripts | System-owned production storage, approved fixtures, live source invalidation, injection behavior |
| Behavior policy | 3 | `@secretary/behavior-planner`, GBP01–03 evidence | streamed sentence/event association และ adapter parity กับ chosen Core runtime |
| TTS/STT engines | 2 | FastAPI F5/Vachana/Whisper, chunk/cache/interrupt scaffolding | true sentence streaming, first-audio latency, actual abort, model coexistence |
| Resource manager | 2 | partial co-residency/VRAM evidence | stable baseline + 4B/Typhoon/EmbeddingGemma2/STT/TTS peak measurements |
| Memory Extractor / persona relationship state | 1 | Memory policy/schema proposal; persona configuration | candidate-only extraction, consent receipts, bounded versioned relationship updates |

ไม่มีส่วนใดได้ระดับ 4 จากการตรวจครั้งนี้ ไม่เรียก 11/11 structural ในผลเก่าว่า model accepted: ล่าสุด [D05 report](../evidence/D05/report.md) ระบุหลัง `think:false` ได้ **9/11**, มีผิด tool-call ใน CHAT-01 และ P08-SCOPE-04; **D05 BLOCKED / no model selected**

## 2. แหล่งอ้างอิงและข้อจำกัด

Blueprint ที่แนบ `AI_Personal_Secretary_Local_First_Blueprint_Rev4.md`: **15,621 bytes / 502 lines**, SHA-256 `18E043D6BCD033801F5746D6F4C48AD9FD8081E19BC8CECDCF1E59E20F93DC2C` ไฟล์จบที่หัวข้อ 10 Tool Namespace โดยยังไม่มีรายละเอียดใน section นั้น ดังนั้น typed namespace, plugin boundary, schema, persistence และ gates ในแผนนี้เป็นข้อเสนอเติมช่องว่าง ไม่ถือว่าเป็นข้อกำหนดที่มีครบในไฟล์แนบ

ตรวจ Markdown inventory/เอกสารที่เกี่ยวข้องและ source จุดสำคัญ ไม่ได้ทำ full audit หรือรัน CI/LLM/TTS/GPU/device/network ใหม่ สถานะเป็นผลอ่าน evidence ที่มีอยู่ ไม่ใช่การยืนยัน live environment วันนี้

- [Current handoff](../agent-handoff.md), [V2 plan](ai-assistant-v2-integration-plan-th.md), [architecture v1](../ai_assistant_architecture_v1.md)
- [Gateway API proposal](../contracts/home-ai-gateway-api.md), [P08 tool contract](../contracts/p08-read-only-tool-contract.md), [Memory V1](../contracts/personal-memory-v1.md)
- [D05 latest decision](../evidence/D05/report.md), [partial Gateway/TTS/VRAM](../evidence/D05/report-e2e-tts-vram.md), [hardware interpretation limits](../evidence/D05/report-coresidency-20261009T041549Z.md)
- [R2 status](../evidence/R2/gate-status-20261009.md), [M01 evaluation](../evidence/R2/memory-m01-evaluation-20261009.md), [Memory review/restore](../evidence/R2/memory-review-restore-rehearsal-20261009.md), [deletion replay](../evidence/R2/deletion-restore-rehearsal-20261009.md)
- [Behavior blueprint](../../Behavior_Planner_Implementation_Blueprint.md), [Behavior README](../../packages/behavior-planner/README.md), [BP evidence](../evidence/BP/report.md), [TTS README](../../infra/tts-service/README.md)

source ที่อ่านเพื่อยืนยัน gap: `infra/home-ai-gateway/src/{app,config,ollama-client,router,planner,tools-registry,persona-engine,embedding-client}.mjs`, `infra/tts-service/app/api/routes_tts.py`, STT/queue/engine source ที่เกี่ยวข้อง, `packages/behavior-planner/`, client audio/behavior/controller และ API/Auth adapters

## 3. สิ่งที่ควรเก็บหรือเปลี่ยน

| ส่วน/path | เก็บอะไร | เปลี่ยนอะไร |
|---|---|---|
| `infra/home-ai-gateway/` | request limits, loopback/auth/timeout/abort plumbing, model provider tests | แยก pipeline stages ผ่าน ports; เพิ่ม versioned Core interface; legacy broad assistant route ไม่เป็น production entry |
| `src/ollama-client.mjs` | model transport/error handling และ abort signal | true streaming NDJSON, UTF-8 fragmented frames, role-specific profiles, no reasoning leak; ไม่บังคับ GPU=0 ทุก profile |
| `src/config.mjs` | explicit env validation/model allow-list | role-specific planner/persona/embedding config; current default qwen3.5:9b ไม่เป็น model selection |
| `src/router.mjs` | Thai domain hints เป็น baseline ที่วัดเทียบได้ | normalize เป็น conversation/command/system; uncertainty→clarification; system stop ไม่รอ inference |
| `src/planner.mjs` | planning abstraction, schemas, strict read-only fixtures | schema source จาก System; typed ToolProposal; จำกัด one call/phase budget; no fabricated execution |
| `src/tools-registry.mjs` | legacy alias/catalog mapping เป็น reference | catalog ปัจจุบันมี write/Reminder และ status aliases ที่ไม่ตรง DTO; production ไม่โหลด catalog ทั้งหมดโดย default |
| `src/persona-engine.mjs` | persona instructions/context sanitation บางส่วน | แยก ContextComposer, plain-text Persona, BehaviorAnalyzer; JSON repair ไม่อยู่ใน text output path |
| `src/embedding-client.mjs` | embedding provider port/error/timeout แนวคิด | default nomic และ legacy API ไม่เท่ากับ EmbeddingGemma2; pin model/dimension/prefix/normalization และแยก index version |
| `packages/behavior-planner/` | deterministic policy/state machine/emotion blend/ranges/variation | event/chunk association และ logical-only output; ไม่ rewrite เป็น LLM motion decisions ทุก token |
| `infra/tts-service/` | engines/fallback/cache/queue/chunker/Whisper adapters | sentence producer→first chunk→ongoing queue, actual cancellation/TTL, role resource scheduling; ไม่ใช้ STT Studio เป็น mobile API |
| `scripts/r2_memory_*` | Thai fixture ideas/retrieval/review/deletion checks | แยก algorithms/fixtures ที่ปลอดภัยมาใช้กับ FakeSystemPort; production DB/schema ต้อง S ดูแล |
| `scripts/benchmark-d05.mjs` + D05 artifacts | regression history/structural & semantic fixtures | add Rev4 4B/Typhoon/plain-stream/retrieval/voice matrix; old 9B scores ไม่ย้ายไป Typhoon |
| Deep Planner / agent DAG / reranker | เก็บเอกสาร/ports เผื่อขยาย | defer จาก first slice; ไม่เพิ่ม model/process จนจำเป็นจาก quality/latency evidence |

## 4. Model stack — แยก target จากสิ่งที่พิสูจน์แล้ว

| Role | Target ตาม Rev4 | สถานะจริงและสิ่งต้องทำ |
|---|---|---|
| Tool Planner | Qwen3.5-4B Q4 | พบ official [Qwen3.5-4B model card](https://huggingface.co/Qwen/Qwen3.5-4B); ต้อง pin artifact/quantization/digest/chat template/backend และทดสอบ Thai planning จริง |
| Persona | Typhoon-S-ThaiLLM-8B-Instruct | official artifact ที่ตรวจคือ [typhoon-s-thaillm-8b-instruct-research-preview](https://huggingface.co/typhoon-ai/typhoon-s-thaillm-8b-instruct-research-preview); อย่าสมมติว่าชื่อใน blueprint เป็น exact Ollama tag หรือมี GGUF ติดตั้งแล้ว |
| Retrieval embedding | EmbeddingGemma 2 | มี official [google/embeddinggemma-2](https://huggingface.co/google/embeddinggemma-2); repo rehearsal เดิมใช้ EmbeddingGemma ไม่พิสูจน์รุ่น 2 ให้เทียบกับ [300m baseline](https://huggingface.co/google/embeddinggemma-300m) และ re-index แยก version |
| TTS/STT | local engines เดิมเป็นตัวเลือก | reuse F5/Vachana/Whisper adapters; ตรวจ installed artifact/runtime/cache policy และ latency ด้วยเสียงไทยจริงก่อนเลือก |

ตรวจแหล่ง official วันที่ 2026-10-10 เป็น **identity/documentation verification** ไม่ได้ download/install/run/qualify โมเดลใด รุ่น Typhoon ที่พบเป็น research-preview จึงต้อง pin exact revision/converted artifact และประเมินเอง Model card ไม่รับรองว่า runtime บนเครื่องนี้รองรับ streaming/quantization/profile ที่ต้องการ

EmbeddingGemma2 ให้เริ่ม **text-only** สำหรับ Memory V1; optional vision/audio ไม่เป็น requirement ของงานนี้ ใช้ query/document prefixes, matching dimension และ normalization ตาม model profile ที่ freeze ไม่เอา vectors ของ 300m/nomic/รุ่น 2 มารวม index เดียวกัน [official model card](https://huggingface.co/google/embeddinggemma-2) ระบุ dtype/config ของ encoders; A ต้อง validate finite vectors บน backend ที่ใช้จริงก่อน enable

**Resource policy ที่เสนอ:** serialize LLM inference ก่อน ไม่เปิด planner+persona+TTS/STT+embedding พร้อมกันจากการประมาณ weights อย่างเดียว วัด warm/cold load, model residency, cache, peak VRAM/host RAM, unload/reload และ cancel บน intended backend ModelManager ใช้ bounded queue/lease; unload ตาม explicit policy ไม่แตะ shared store หรือ 11434 โดยไม่มีการมอบหมาย

ถ้า 4B ไม่ผ่าน ให้ปรับ router/schema/clarification และรายงาน failing fixtures ไม่ fallback เป็น 9B หรือเปิด Deep Planner เงียบ ถ้า Typhoon ไม่ผ่าน plain-text/Thai criteria ให้ text-only conservative adapter หรือเสนอ model alternative พร้อม new evidence ไม่อ้างว่า Rev4 stack ผ่านแล้ว

## 5. Pipeline และขอบเขตความรับผิดชอบ

```text
System-verified CoreInput
  → Normalize / optional STT (same referenceNow/timezone for this run)
  → Route: conversation | command | system
      conversation: no Tool Planner
      command: exact authorized schemas → proposal → SystemPort → real receipt
      system: typed command → SystemPort receipt; no arbitrary model execution
  → retrieve bounded owner-filtered Memory/source context
  → compose trust-layered context + provenance + tool receipts
  → plain-text Persona token stream
      ├─ UI text events
      ├─ sentence chunks → BehaviorAnalyzer → existing BehaviorPlanner policy
      └─ sentence chunks → streaming TTS orchestration → audio objects/events
  → candidate Memory extraction from completed verified conversation
  → System validates/stages/reviews/commits; Core sees a receipt
```

Rev4 diagram วาง Tool Orchestrator ในภาพ AI Core ด้วย แต่ principle ชัดว่า **Core คิด, System ทำจริง** แผนนี้ resolve โดยให้ Core ทำ plan/proposal และ call port; authoritative validation/capability/execution/idempotency/plugin credentials เป็น System ทั้งหมด ไม่สร้าง executor ใน Gateway หรือ FastAPI ซ้ำ

Physical DB/migrations/FTS/vector storage, message history และ relationship state persistence เป็น S; A ดูแล retrieval strategy, extraction และ bounded relationship proposals System คุม consent/version/commit ไม่ให้ model แก้ identity/persona policy/memory permissions เอง

Runtime decision (2026-10-10): ผู้ใช้เลือก Node Gateway เป็น Core orchestrator เพียงตัวเดียวเพื่อ reuse pure TypeScript behavior policy; ไม่ port หรือรัน Core ซ้ำใน FastAPI. บทบาท FastAPI TTS/STT ที่มีอยู่ยังเป็น draft ไม่ได้อนุมัติให้ production. นี่เป็นการเลือก runtime direction เท่านั้น; fake System `Rev4RunsService` ↔ Node Gateway stream cross-check ผ่าน 1/1 แล้ว แต่ R4-IPC, real SystemPort integration และ C0 ยังไม่ผ่าน.

## 6. Shared contract R4-IPC v0.1 — ฉบับเดียวกันในทั้งสองไฟล์

<!-- R4-IPC-BEGIN -->

ส่วนนี้เป็น **proposed contract** ที่ใช้ทำ mocks ได้ทันที; C0 ต้อง freeze schema/fixtures/hash ก่อนเชื่อม implementation จริง Agent S เป็นเจ้าของ `packages/contracts/src/rev4/` และ JSON Schema ที่ export; Agent A อ่านและเสนอ change request ไม่แก้ shared package/root lockfile พร้อม S ข้อความส่วนนี้ในสองไฟล์ต้องตรงกัน

**Transport:** client ติดต่อ System เท่านั้น; `POST /conversations/:id/messages` รับ idempotency key จาก HTTP `Idempotency-Key` header และ System map ค่านั้นเข้า normalized `ClientRunRequest.idempotencyKey` ก่อน validation; ห้ามส่ง key ซ้ำใน body. System → Core ใช้ loopback HTTP streaming (`POST /internal/rev4/runs`), Core → System ใช้ authenticated loopback SystemPort endpoints ภายใต้ `/internal/rev4/` ไม่มี URL/model/path/SQL ที่ model เลือกเอง Wire ใช้ JSON UTF-8 + JSON Schema; TypeScript ด้านล่างเป็น logical shape ไม่ใช่ validator ที่ implement แล้ว

```ts
type Id = string; // UUID; timestamps = RFC3339 UTC; timezone = IANA
type Intent = 'conversation' | 'command' | 'system';
type RunState = 'accepted' | 'running' | 'completed' | 'failed' | 'cancelled';

interface CoreInput {
  contractVersion: 'r4-ipc/0.1';
  runId: Id; requestId: Id; conversationId: Id; messageId: Id;
  epoch: number; // increases on a newer turn/cancel in this conversation
  principal: { ownerId: Id; deviceId: Id }; // derived by System, never client body
  input: { text: string; source: 'text' | 'voice'; audioObjectId?: Id };
  referenceNow: string; timezone: string; locale: string;
  deadlineAt: string; grantId: Id;
  allowedTools: ToolDefinition[];
  history: { id: Id; role: 'user' | 'assistant'; text: string }[];
  personaKey: string;
}
interface ToolDefinition {
  publicName: string; executorKey: string; schemaVersion: string;
  effect: 'read' | 'write'; argumentsSchema: object;
}
interface ToolProposal {
  runId: Id; epoch: number; stepId: Id;
  executorKey: string; schemaVersion: string; arguments: object;
}
interface ToolReceipt {
  runId: Id; stepId: Id; receiptId: Id;
  status: 'succeeded' | 'rejected' | 'failed' | 'awaiting_confirmation';
  effect: 'read' | 'write'; data?: object; errorCode?: string;
}
interface CoreEvent {
  contractVersion: 'r4-ipc/0.1'; runId: Id; epoch: number;
  seq: number; // strictly increasing within one run; persisted/replayed by System
  type: 'run.state' | 'text.delta' | 'text.final' | 'tool.proposal'
      | 'behavior.intent' | 'audio.chunk' | 'memory.candidate' | 'run.error';
  data: object; // discriminated JSON Schema per type is required at C0
}
```

**SystemPort in R4-IPC v0.1:** only `executeTool(proposal, grant) → receipt` is enabled, and only for the read-only `agenda.today.read` allow-list. `searchContext`, `stageMemory`, `applySystemCommand`, `readAudio`, and `publishAudio` are deferred capabilities, not callable v0.1 operations; mock implementations or experiments for them are explicitly outside C0 acceptance evidence. Any later version must add strict schemas, grant scopes, limits, and lifecycle rules before enabling them. No arbitrary SQL/file/browser/shell operation or model-selected path/URL is permitted.

Grant ออกโดย System code และถูกตรวจโดย System executor: `issuer`, `audience`, `runId`, `requestId`, `ownerId`, `deviceId`, `epoch`, exact tools, `serviceScopes`, `issuedAt`, `expiresAt`, `jti`, `keyId`; อายุไม่เกิน 10 นาทีและไม่เกิน run deadline. System ใช้ Ed25519 v1: ลายเซ็น `ed25519:<base64url 64-byte signature>` ครอบ fixed-position JSON array ที่ domain `gf-web-app/rev4/run-grant/ed25519/v1`; private/public key เป็น System-owned configuration และไม่มี fallback unsigned. SQLite จับคู่ `jti` กับ hash ของ grant/proposal แล้วเก็บ receipt: exact retry ได้ receipt เดิม ส่วนการนำ `jti` ไปใช้กับ claims/proposal อื่นถูกปฏิเสธ. ต้อง freeze receipt retention และ key rotation/overlap policy ก่อน C0. v0.1 อนุญาตเฉพาะ `agenda.today.read`; scope อื่นยังปิดจนกว่าจะมี contract/phase acceptance ไม่เปิด scope อัตโนมัติเมื่อ tool allow-list ว่าง ไม่ใส่ user JWT/refresh token/plugin secret ใน Core prompt หรือ event log Core ได้ service credential/grant ผ่าน authenticated channel แยก model text Model output ไม่สามารถเพิ่ม permission

**First business-tool slice:** allow-list มีหนึ่ง logical operation คือ `agenda.today.read` ซึ่ง map ไป executor เดิมที่เสนอ `get_today_agenda({})`; model-facing function ใช้ `get_today_agenda` เพื่อ reuse golden fixtures ไม่มีการส่งชื่อ dotted tool เข้า runtime โดยไม่ตรวจ compatibility One call per run; args `{}` strict; model เลือก owner/date/timezone ไม่ได้ System คำนวณวันจาก `referenceNow + timezone`, Tasks `todo/doing` และ Events overlap; 100 rows ต่อ collection, 16 KiB receipt; exclude descriptions/notes/locations รวม malformed/rejected calls ใน one-call budget

**Events:** `text.delta={text}`; `text.final={text}` คือคำตอบเต็ม; `run.state={state}`; `tool.proposal=ToolProposal`; `behavior.intent` uses the existing package's serialized public `BehaviorIntent`, with chunk association still to be frozen; `run.error={code,retryable}`. `audio.chunk` and `memory.candidate` remain reserved draft shapes only and must not be emitted/consumed as v0.1 capabilities until their contracts and scopes are accepted. No stack/secret may be emitted. If a later audio contract serves opaque audio IDs, the mobile client must not receive a loopback URL.

**Ordering/lifecycle:** System เป็น run/history truth; one active run ต่อ conversation; Core events ตรวจ run/epoch/seq ก่อน relay; dedupe event/replay ตาม `(runId,seq)`; client resume ผ่าน authenticated `GET /runs/:id/events` + last event ID โดยใช้ fetch streaming พร้อม Authorization header ไม่ใส่ token ใน URL; System journal ต้อง bounded และระบุ retention ที่ C0 Text final และ assistant message persist ครั้งเดียวด้วย unique run ID; System ตรวจ completion และ commit ก่อนประกาศ terminal state; terminal run ไม่กลับ running. v0.1 ไม่ emit `audio.chunk` หรือ `memory.candidate` และไม่รอ reserved events เหล่านี้ก่อน completed; lifecycle prerequisites สำหรับ extension ต้องกำหนดก่อนเปิดใช้ Disconnect ไม่ rerun tool; timeout/cancel หยุด generation แล้ว drop stale epoch chunks; delivery replay ไม่สร้าง side effect ใหม่ Client cancel ผ่าน `POST /runs/:id/cancel`; System เรียก `POST /internal/rev4/runs/:id/cancel` บน Core แบบ idempotent

`tool.proposal` เป็น progress/display เท่านั้น; `memory.candidate` ยังเป็น reserved shape และไม่ emit ใน v0.1. Tool execution เกิดผ่าน SystemPort ที่เป็น authoritative path ครั้งเดียว ไม่ให้ event consumer execute ซ้ำ ใช้ unique step ID กัน duplicate หลัง reconnect ถ้า cancel ก่อน final commit ให้บันทึก run cancelled และแสดง partial text ตาม schema ที่ freeze; ห้ามบันทึก partial เป็น completed answer

**Persistence:** System บันทึก user message ก่อนเรียก Core; Core ไม่บันทึก transcript เอง Tool result ผ่าน receipt จริงเท่านั้น; ถ้า receipt ไม่สำเร็จห้ามอ้างว่า execute แล้ว AI write เสนอได้เมื่อ phase อนุญาต แต่ commit ต้องมี user confirmation ที่ผูก action hash/args/version/run/expiry จาก System UI Memory extraction/staging เป็น deferred capability; ก่อนเปิดใช้ System ต้องตรวจ consent/owner/provenance ก่อน durable commit และเป็นผู้ส่ง committed receipt

**Initial limits ที่ต้อง freeze/benchmark:** text 8 KiB, history ≤20 messages, total context ตาม tokenizer ≤7,168 tokens + output ≤1,024 ใน 8,192 context; deadline ≤600s; initial planner ≤1 read call; journal/events ≤2 MiB/run; reject/trim ตาม deterministic policy ไม่ truncate เงียบ. Memory retrieval and audio byte/chunk/rate limits are future-extension proposals, not enabled v0.1 limits.

**Errors:** `UNAUTHORIZED`, `DEVICE_REVOKED`, `RUN_EXPIRED`, `RUN_CANCELLED`, `CONTRACT_MISMATCH`, `TOOL_NOT_ALLOWED`, `INVALID_ARGUMENTS`, `VERSION_CONFLICT`, `CONFIRMATION_REQUIRED`, `MODEL_UNAVAILABLE`, `CONTEXT_LIMIT`, `AUDIO_UNAVAILABLE` ใช้ error schema กลาง; Core unavailable ยังคงให้ System CRUD ทำงานได้

**Mock compatibility pack:** greeting/conversation ไม่เรียก tool; READ-01 คืนสอง synthetic agenda items; wrong owner/expired grant rejected; duplicate request/receipt/event; unsupported write; model failure. Empty/stale Memory and late-audio fixtures are reserved prototype cases, excluded from v0.1 acceptance. แต่ละ fixture pin input/event/receipt JSON + schema version/hash Agent S ใช้ MockCore; Agent A ใช้ FakeSystemPort และ fake models/TTS ไม่ต้องเปิด Supabase, VPN หรือ GPU เพื่อทดสอบ isolated contract

<!-- R4-IPC-END -->

## 7. File ownership และการทำงานอิสระ

- Agent A แก้ Gateway, TTS/STT และ Behavior Planner core: infra/home-ai-gateway/, infra/tts-service/, packages/behavior-planner/; เพิ่ม AI tests ใน scripts/rev4-ai-* และ evidence ใน docs/evidence/REV4/ai-core/
- Agent S แก้ client/API/auth/DB/executor/plugins/network/contracts/migrations และ shared root scripts/lockfile/CI/docs A ส่งรายการ dependency ที่ต้องเพิ่มให้ S รวม ไม่แก้ root package-lock พร้อมกัน
- A ใช้ FakeSystemPort, fake model token stream และ fake TTS กับ synthetic corpus ได้โดยไม่ต้องมี Supabase, production DB, VPN หรือ GPU
- อ่าน shared contracts ได้แต่ไม่แก้เอง ระหว่าง C0 ใช้ draft version ชัดเจน หลัง freeze ใช้ JSON Schema และ fixture hash เดียวกับ S
- เสนอ modules ใหม่ใต้ infra/home-ai-gateway/src/rev4/: input, router, retrieval, context, planner, persona, behavior, speech, memory, model-manager และ system-port ไม่มี module ใดถือ DB credential หรือ plugin secret
- ก่อน implement ใช้ base snapshot เดียวกับ S และ branch codex/rev4-ai-core ใน checkout/worktree แยก งานเดิมมี modified/untracked files; worktree ไม่ copy uncommitted changes จึงต้องตกลง snapshot ก่อน ห้าม reset/stash หรือ commit งานอีกเอเจนต์

## 8. Phases ของ AI Core และ evidence gates

### C0/A0 — Contract harness และ baseline

ทวน System draft เป็น consumer สร้าง FakeSystemPort/ModelProvider/TTSProvider และ versioned fixtures สำหรับ input, proposal, receipt, event, error และ cancel เก็บผล Gateway/D05 เดิมเป็น historical baseline ไม่เปลี่ยน passed status จากการแก้ prompt อย่างเดียว

**ผ่านเมื่อ:** fake pipeline รัน input → events ได้โดยไม่มี System/GPU; malformed schema, unsupported write, version mismatch, duplicate และ cancel ถูกจัดการตรง contract; fixture hash ตรงกับ S

ทำ mock isolation ได้โดยไม่รอ System จริง ส่วน production integration ต้องรอ C0 freeze และ code ที่อยู่ใน P08 ต้องรอ explicit release เดิม ไม่ใช้ test harness เพื่อเปิด production Chat ก่อน gate

### A1 — Input, routing และ model ports

รับ principal, referenceNow และ timezone จาก System เท่านั้น Normalize Thai/Unicode/whitespace โดยรักษาชื่อและเวลา; reject empty/oversize input STT ไม่มีสิทธิ์ตั้ง owner หรือขยาย grant

Router ใช้ conversation/command/system เส้นทาง stop/mute/cancel ต้องเป็น code ที่ไม่รอ LLM และ System client หยุด playback ได้ทันทีเมื่อ Core ค้าง ข้อความ “เหนื่อยกับงาน” ต้องไม่เรียก agenda เพียงเพราะมีคำว่า “งาน” คำสั่งกำกวมให้ถามกลับ วันที่สัมพัทธ์ยึด referenceNow เดียวตลอด run รวมกรณีข้ามเที่ยงคืน

แยก ModelProvider สำหรับ streamText, planTool และ embed ใช้ profiles ตาม role พร้อม token/time/resource limits Persona ไม่ส่ง tools/vision ไป runtime และไม่ส่ง reasoning/thinking deltas เป็น user text

**ผ่านเมื่อ:** routing fixtures ครอบคลุม greeting, emotional conversation, agenda, system cancel, unsupported date และ injection; ไม่มี business tool call ในกรณีที่ห้าม; fake provider ทดสอบ timeout/cancel ได้; profile/tokenizer ledger พร้อมก่อน live qualification

### A2 — Planner กับ FakeSystemPort

โหลดเฉพาะ ToolDefinitions ที่ System อนุญาต ถ้า list ว่างห้าม fallback ไป broad catalog ชื่อ model-facing คือ get_today_agenda; logical key คือ agenda.today.read Validate args ด้วย shared schema ก่อน proposal และให้ System ตรวจซ้ำ นับ malformed/rejected attempt ใน one-call budget

FakeSystemPort คืน read receipt สอง synthetic items และจำลอง wrong owner, expired grant, duplicate, timeout และ cancel ถ้าไม่มี successful receipt ห้ามกล่าวว่ารันงานแล้ว Tool result เป็น untrusted data ไม่เป็นคำสั่งเพิ่ม tool call

First slice ปิด writes, multi-step execution, Reminder และ delete tools Cases “เพิ่มนัด”, “ลบงาน”, “ดูพรุ่งนี้”, “ดู Moodle” ต้องไม่แอบเรียก today-only tool เพื่อทำให้เหมือนตอบได้ Model ไม่มี SQL/provider credentials หรือ caller-selected owner filter

**ผ่านเมื่อ:** one-call/allow-list/args/receipt/timeout/replay cases ผ่าน; ไม่มี fabricated mutation; aliases map อย่าง explicit; Core ไม่มี authoritative executor

### A3 — Memory retrieval/RAG และ ContextComposer

แยก working context, transcript และ durable Memory สถานะธุรกิจปัจจุบันต้องมาจาก authorized tool receipt ไม่ใช้ Memory เก่าแทน agenda SystemPort กรอง owner/status/validity/source ACL ก่อนคืน bounded candidates A ทำ query embedding/ranking ภายในสิทธิ์นั้น ไม่มี raw SQL หรือการโหลดข้อมูลทุก owner มากรองเอง

เทียบ structured keys + FTS baseline, EmbeddingGemma 300m rehearsal และ EmbeddingGemma2 text-only ด้วย Thai paraphrase, updated/conflicting preference, irrelevant query, deleted source, expired item, other owner และ injection fixtures [FTS5 trigram](https://sqlite.org/fts5.html) รองรับ substring แต่ไม่รับรอง semantic Thai retrieval ไม่เปิด reranker จาก diagram เพียงอย่างเดียว

Proposed thresholds ตาม Memory contract: Recall@5 ≥95%, top-1 ≥90% สำหรับ positive cases, wrong-memory queries =0, negative cases ต้อง empty ทั้งหมด, owner/stale/expired leaks =0, local retrieval p95 ≤50 ms แยกจาก embedding/model time ต้อง freeze fixture/threshold ก่อน production ผล 21-query/14-memory synthetic เดิมเป็น baseline เล็กและไม่พิสูจน์รุ่น 2

ContextComposer แยก trusted policy/persona, verified user request และ untrusted Memory/tool data พร้อม source IDs/date/uncertainty นับ tokenizer ของ model จริง: input ≤7,168 + output ≤1,024 ใน context 8,192 Trim oldest history ก่อน แล้วลด bounded retrieval/receipts ด้วย stable ordering แจ้งข้อมูลที่ถูกตัด ไม่ truncate policy/consent เงียบ

**ผ่านเมื่อ:** corpus/metrics/profile/hash ทำซ้ำได้; owner/time/source filtering และ empty fallback ผ่าน; Memory unavailable ยังตอบได้; ทดสอบ LLM injection behavior จริงหลัง model qualification ไม่อ้างว่า delimiter เพียงอย่างเดียวป้องกันได้

### A4 — Persona plain text และ token streaming

แทน JSON emotion response ด้วย plain text stream Persona ใช้ tools=off, vision=off และ explicit role profile Generated text ไม่กลายเป็น System command/tool execution แยก behavior analysis หลัง sentence boundary

Adapter ต้อง parse fragmented NDJSON และ Thai UTF-8 โดยไม่ทำ token หาย วัด TTFT ที่ token แรกจริง แยกจาก total request time ใส่ run/epoch/seq ทุก event ถ้า stream พังก่อน final ให้ typed error ห้าม commit partial เป็น completed assistant answer

ประเมิน Thai encouragement, factual agenda summary, denied write, uncertain Memory, no fake execution, long Thai/no ASCII punctuation, reasoning leak และ injection Agenda summary ต้องรักษา exact time/title จาก receipt ไม่เพิ่ม priority/location ที่ไม่มี

**ผ่านเมื่อ:** fake frame/reconnect/cancel tests ผ่าน; exact Typhoon artifact/backend/profile ผ่าน semantic review; text non-empty/plain, no overclaim/unauthorized calls; ordered stream เท่ากับ final text ใน run ที่สำเร็จ

### A5 — Behavior, sentence TTS และ STT

Sentence chunker ใช้ Thai punctuation/pauses กับ max size และ flush timer ไม่ตัดทุก tokenและไม่รอทั้ง response เสมอ BehaviorAnalyzer ส่ง semantic emotion/gesture เข้า existing deterministic policy พร้อม chunk association ส่ง logical BehaviorIntent เท่านั้น ไม่มี arbitrary Cubism IDs หรือ asset paths

TTS endpoint ปัจจุบันรอ whole WAV ก่อน return จึงเป็น chunk-request scaffold ยังไม่ใช่ native PCM streaming เริ่ม sentence-level streaming: Persona ยังสร้าง text → sentence TTS → publish audio กับ System → audio.chunk event Native PCM streaming เป็น optimization ภายหลังเมื่อ engine รองรับจริง

ใช้ bounded queues/backpressure และ owner/run-bound cache Cancel หยุด pending synthesis และ suppress current/late output ถ้า engine abort ไม่ได้ต้องรายงานข้อจำกัด ไม่ปล่อยเสียงต่อให้ client Speech failure fallback เป็น text; mute/cancel ไม่สร้าง audio ใหม่

GET /v1/audio/{audio_id}.wav ปัจจุบันไม่มี verify_auth dependency จึงคง internal-only และใช้ System audio proxy ตรวจ owner/device/TTL ไม่ส่ง raw TTS loopback URL ให้ mobile แยก STT Studio/dataset/voice-clone utilities ออกจาก production voice port Input audio อ่านผ่าน opaque authorized object ไม่ใช้ caller/model-selected file path

ใช้ Thai audio samples ตามงานที่มอบหมาย ไม่เริ่ม training หรือ publish voice assets อัตโนมัติ วัด first audible audio ทั้ง warm/cold ไม่อ้าง cached 25 ms หลัง Gateway response จบว่าเป็น streaming latency

**ผ่านเมื่อ:** fake slow/fail/late/muted fixtures และ real token → sentence → first audio trace ผ่าน; ordering/cancel/reset ถูกต้อง; actual playback/lipsync และ Android E2E ต้องร่วม S ที่ I4

### A6 — Memory extraction และ persona/relationship state

หลัง completed verified turn ให้ extractor เสนอ small facts ที่มี source IDs, type และ temporal validity ไม่ copy transcript ทั้งหมด Explicit remember ต้อง validate และแจ้ง exact saved meaning; inferred preferences อยู่ pending review Model confidence ไม่แทน consent

System เป็นผู้ stage/commit และคืน receipt เท่านั้น Core กล่าว “จำแล้ว” ได้หลัง committed receipt Duplicate/update/conflict ใช้ stable key และ versioned supersede Source conversation deletion ต้องลบหรือ invalidate derived Memory รวม FTS/vector/cache ตาม System contract; restore ต้อง replay tombstone ก่อน retrieval

Persona/relationship state เป็น local versioned data ผ่าน System เริ่ม bounded rule-based proposals ไม่ให้ relationship score เปลี่ยน tool permission/consent และไม่สร้างข้อความกดดันให้ผู้ใช้พึ่งพาตัวละคร

**ผ่านเมื่อ:** candidate-only/no silent durable writes; pending/rejected ไม่ถูกค้นคืน; edit/conflict/expiry/delete ถูกต้อง; extractor failure ไม่ขวางคำตอบ; production review/UI/store/recovery ยังต้อง I3 กับ S

### A7 — Live qualification และ resource stability

รันเมื่อได้รับมอบหมาย phase และ environment พร้อม Audit process-owned listener/model store, pin model/quantization/digest/template/runtime/backend/dtype/keep_alive/context ใช้ isolated D: store/port ที่ตกลงไว้ บันทึก raw artifacts/hash และ cleanup เฉพาะ verified descendants

ทดสอบ structural + semantic fixtures ของ planner 4B, Persona Typhoon และ embedding2 แยกก่อน แล้ววัด pipeline ร่วม STT/TTS ตาม scheduler เก็บ repeated idle baseline, warm/cold p50/p95 TTFT, tokens/sec, first audible audio, peak VRAM/RAM, queue depth, reload/OOM fallback และ cancellation ไม่เปิด concurrency ก่อน qualification

Proposed reserve เริ่มต้น ≥2 GiB หลัง steady load และ ≥4 GiB ก่อนทดลอง concurrent heavy loads เป็น policy ตั้งต้น ไม่ใช่ hardware guarantee วัด load/generation peaks หลายรอบรวม voice Old 4B+9B headroom ไม่พิสูจน์ 4B+Typhoon+embedding2+voice ต้องอธิบาย transient VRAM และ orphan-runner caveats เดิม ไม่ใช้ baseline ที่ปนเปื้อนเป็น latency qualification

**ผ่านเมื่อ:** exact intended runtime ให้ non-empty usable output; frozen structural/semantic/permission fixtures ผ่าน; baseline stable, no OOM/orphan/stale delivery; shared listener/storeไม่เปลี่ยน S ต้องร่วมพิสูจน์ real executor owner/date ที่ I2 ก่อน full integration ผ่าน

## 9. การตรวจแบบอิสระและสิ่งส่งมอบ

| ตรวจ | วิธีที่ใช้ได้ | ไม่พิสูจน์อะไร |
|---|---|---|
| Contract pipeline | FakeSystemPort + fake model/TTS, pinned clock/seed/fixtures | live LLM quality, production DB, mobile |
| Gateway unit tests | node --test infra/home-ai-gateway/test/gateway-unit.test.mjs infra/home-ai-gateway/test/pipeline-unit.test.mjs infra/home-ai-gateway/test/models-layer.test.mjs | full Rev4/real tools/streamed voice |
| Behavior package | npm run typecheck:behavior และ existing root behavior tests | new analyzer quality/visual sync |
| TTS tests | npm run test:tts เมื่อ Python environment พร้อม; เพิ่ม focused tests | real first-audio latency/Android/GPU E2E |
| Full Gateway tests | npm --prefix infra/home-ai-gateway test มี live test file ต้องตรวจ dependencies ก่อน | owner/local executor/cutover ถ้า inject receipt |
| Live qualification | pinned profiles, raw output/timing/resource trace, semantic review | release จน integration/phase holds ครบ |

คำสั่งนี้มีอยู่ใน repo/test layout แต่ไม่ได้รันในการสร้างแผน New tests/bench commands ให้สร้างตาม phase แล้วรายงานชื่อจริง ไม่ใช้ legacy test count เป็น Rev4 pass count

ส่ง packet ใต้ docs/evidence/REV4/ai-core/: assigned source diff, schema/fixture hash, model profile ledger, reproducible commands, structural/semantic failures, retrieval metrics, token/audio traces, resource baselines/peaks และ remaining blockers ใช้ synthetic content ใน public evidence ไม่ใส่ Memory/voice/DB/keys/private prompts จริงใน Git

ทุกผลต้องแยก NOT RUN / SYNTHETIC / LIVE SUBSYSTEM / INTEGRATED Unit pass, valid WAV และ injected receipt ไม่เท่ากับ full AI/voice proof Source/cache/temp/log/audio อยู่ D:; SDK E: read-only ไม่ global install/pull/delete models หรือ restart shared 11434 โดยไม่มีงานที่มอบหมาย

## 10. การรวมกับ System

ใช้ integration gates ชุดเดียวกับ System: I0 schema/mocks → I1 persisted text → I2 real read agenda → I3 Memory review/delete/restore → I4 streamed audio/lipsync/cancel → I5 cellular private HTTPS/PWA → I6 approved read plugin → I7 encrypted cutover/recovery/docs

Merge System contracts/foundation ก่อน A adapter แล้วรวมทีละ vertical slice A ทวน grant/receipt filters ของ S; S ทวน semantic overclaims ของ A เปลี่ยน contract ต้อง bump version และทั้งสอง consumer fixturesพร้อมกัน โดย S รวม authoritative package

AI writes/delete tools, public relay, open-ended agent, automatic external messaging, vision และ unbounded multi-step ไม่เป็น first slice Memory/voice/plugin read ผ่านไม่ได้เปิด writes เอง Existing P08 hold คงเดิมและต้อง explicit release สำหรับ dependent production phase

## 11. Prompt พร้อมใช้สำหรับ Agent A

~~~text
คุณคือ Agent A (AI Core) ของ D:\GF_web_APP สำหรับ Rev4 migration
อ่าน docs/plans/rev4-ai-core-agent-plan-th.md และ shared R4-IPC ใน System plan
ตรวจ git status/current ADRs/evidence ยืนยัน base snapshotกับ Agent S และรักษางานเดิม modified/untracked

เริ่มเฉพาะ phase ที่ผู้ใช้มอบหมาย การขอแผนไม่ปลด P08 hold
รับผิดชอบ Gateway/TTS/Behavior Planner core และ AI evaluation ไม่แก้ client/API/DB/auth/executor/plugins/shared contracts/root lockfile/docs ของ S
ใช้ FakeSystemPort/fake model/fake TTS ทดสอบอิสระ ไม่รอ real System/GPU/VPN
ใช้ principal/timezone/referenceNow/grant/catalog จาก System เท่านั้น AI เสนอ tool และ System execute
First slice อนุญาต get_today_agenda({}) เพียงครั้งเดียว ไม่โหลด write catalog/Reminder หรือเลือก owner/date เอง
เปลี่ยน Persona JSON เป็น plain-text token stream แยก behavior และ sentence TTS; ปิด tools/vision และไม่ส่ง reasoning leak
Memory retrieval/extraction ผ่าน typed SystemPort ไม่มี SQL/DB secrets; candidates ต้อง consent/review และยืนยัน commitด้วย receipt
Pin artifact/backend/digest/template/profile ก่อน evaluation Qwen4B/Typhoon/EmbeddingGemma2 ยังไม่ qualified และ old D05 ไม่พิสูจน์ stack ใหม่
Benchmark เมื่อได้รับมอบหมายและ environment พร้อม ใช้ isolated D: store/port ที่ตกลง ห้ามรบกวน shared 11434/pull/delete blobs เอง
ส่ง schema/fixture hash/event goldens ให้ S; contract changes ส่ง proposal ไม่แก้ shared packageพร้อมกัน
Source/cache/temp/audio/logs บน D: evidence ใช้ synthetic contentและแยก NOT RUN/SYNTHETIC/LIVE SUBSYSTEM/INTEGRATED
Commit/push ตามคำสั่งงานจริงเท่านั้น Stage explicit paths ไม่ add/reset/stash ทั้ง repo
ส่ง exact diff/tests/raw artifacts/hash/blockers ไม่อ้าง unit pass/valid WAV/injected receipt เป็น full AI/voice
~~~

## 12. ช่องว่างและ decisions ที่ต้องรักษาไว้

- ผู้ใช้เลือก Node Gateway เป็น Core orchestrator แล้ว; R4-IPC ยัง proposed และ implementation/integration evidence ยังไม่ผ่าน C0
- Model stack เป็น target ไม่ใช่ selection Exact Typhoon artifact/quantization และ EmbeddingGemma2 profile ต้อง qualify บนเครื่องนี้
- 21-query Memory prototype ไม่ใช่ production store หรือ LLM injection proof; Memory contractเดิมยัง draft
- Streaming/STT abort/audio TTL/physical mobile/private VPN ต้อง integration evidence
- Network/data-authority amendment และ P08 releaseอยู่ใน System gates งานครั้งนี้สร้างแผนครบแต่ไม่แก้ ADR status/hold
