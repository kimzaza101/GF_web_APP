# Rev4 Migration — AI CORE: ผลประเมิน repo และแผนสำหรับ Agent A

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](../../AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](../../docs/project-overview.md) และ [บันทึกตรวจเอกสาร](../../docs/audits/documentation-refresh-2026-11-02-th.md)


## User-approved scope amendment (2026-10-10)

The user selected bounded multi-step reads, receipt-based replanning, vector Memory, and automatic System STORE/UPDATE/IGNORE when Memory policy passes, with Node Gateway as the single Core orchestrator. These decisions supersede the earlier one-call-only and FTS5-only direction. DeepPlanner proposes one next step at a time against exact paired grants and schemas, then replans from successful same-run System receipts; System alone executes and authors receipts, and the signed budget/replay ledger bounds calls. Receipt content is untrusted and bounded. Unsupported-date requests, explicit writes outside read-only P08 scope, and external data lookups without a signed capability bypass tools. Model streams disable thinking, filter reasoning tags, reject malformed/error/truncated or empty output, and never finalize partial text after stream failure. Vector retrieval and automatic Memory stay opt-in; after `response.completed`, automatic extraction supports exact user-quoted preferences and explicitly owned project facts (one candidate of up to 200 characters per run); personal profile facts such as occupation/education remain out of scope until their retention class is approved; assistant output is never evidence, while explicit candidates remain pending review. Real read-only provider connectors are deferred to the final implementation segment per the user's 2026-10-11 instruction. This section records scope decisions, not current verification or phase acceptance; see the dated evidence updates below and `../evidence/P08/report.md` for current status.

- วันที่ตรวจ: 2026-10-10 (Asia/Bangkok)
- Workspace: `D:\GF_web_APP`; baseline branch `codex/p05-live2d-loader`
- เอกสารคู่กัน: [SYSTEM — Agent S](rev4-system-agent-plan-th.md)
- สถานะ: **ข้อเสนอการย้ายสถาปัตยกรรมและ handoff สำหรับพัฒนา; ยังไม่ใช่ผลตรวจรับ AI Core ของ Rev4**
- คำขอครั้งนี้ให้สร้างแผน ไม่ได้สั่งรัน benchmark/download models, ย้ายฐานข้อมูล, เริ่ม P08 หรือเปิด real tools

**สถานะอัปเดต 2026-10-10:** หลังระบุว่างาน AI Core เดิมเสร็จและเลือก Node Gateway แล้ว ผู้ใช้ส่งแผนภาพแก้ไขและอนุมัติให้ทำ AI Core ต่อ โดยเลือก multi-step/vector Memory และ receipt-based replanning. ขอบเขตใน Current scope amendment จึง supersede คำกล่าวก่อนหน้าว่าเหลือเพียง System/P08 integration; implementation ล่าสุดผ่าน synthetic/CI checks แต่ C0 ยังไม่ผ่าน, D05 ยังไม่เลือก model และ live integration/Memory/model/device gates ยังเปิดอยู่.

## 1. ข้อสรุปความพร้อมจากการตรวจครั้งแรก (ภาพก่อนเริ่ม Rev4 implementation)

**ณ เวลาตรวจครั้งแรกมี prototype ที่ reuse ได้ แต่ AI Core เป้าหมายยังต้อง refactor หลายจุด และยังไม่มี model stack ที่ qualified สำหรับ Rev4** ข้อประเมินนี้เป็น baseline ของแผนเดิม ไม่ใช่สถานะ source ล่าสุด; จุดที่ยังเปิดอยู่ปัจจุบันสรุปใน Current scope amendment และหลักฐาน follow-up.

ปัญหาสำคัญไม่ใช่เพียงเปลี่ยนชื่อ model: Persona เดิมบังคับ JSON พร้อม emotion ขณะที่ Rev4 ต้องการ plain-text token stream; Ollama adapter เดิมใช้ `stream:false`; router เดิมใช้ keyword + `conversation/tool/complex_tool` ไม่มี system class; retrieval/Memory ที่ผ่านเป็น synthetic prototype ไม่ใช่ production store; Tool Planner ยังไม่เคยผ่าน typed local agenda executor ครบ owner/date semantics

ระดับความพร้อม: **0** ไม่มี implementation ที่พบ; **1** design; **2** source/prototype บางส่วน; **3** มีหลักฐาน subsystem ในฐานเดิม; **4** ผ่าน integrated Rev4 แล้ว คะแนนนี้ไม่เป็นเปอร์เซ็นต์ completion หรือการเลือก model

| ส่วน                                          | ระดับ | ฐานปัจจุบัน                                                                                     | Gap ของ Rev4                                                                                                            |
| --------------------------------------------- | ----: | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Input Gateway / normalize / STT               |     2 | Gateway input checks, Whisper/STT Studio source                                                 | run/device binding, production voice input, deadline/cancel และ session context จาก System                              |
| Intent Router                                 |     2 | Thai keyword router                                                                             | เพิ่ม `system`, ลด false tool calls, แยก urgency/cancel จากการรอ LLM                                                    |
| Tool Planner                                  |     2 | fast/deep planner + tool catalog + D05 fixtures                                                 | strict phase schemas, typed proposal, local read receipt; 4B ต้อง qualify ใหม่                                          |
| Context Composer                              |     2 | Persona payload รวม history/context/tool results                                                | tokenizer budget, bounded Memory/provenance, trust hierarchy, deterministic trimming                                    |
| Persona Engine                                |     2 | JSON/repair pipeline, bounded Thai Gateway checks                                               | plain text, true streaming, separate behavior analyzer, Typhoon adapter/evaluation                                      |
| Memory/RAG                                    |     2 | SQLCipher synthetic retrieval/review/delete/restore scripts                                     | System-owned production storage, approved fixtures, live source invalidation, injection behavior                        |
| Behavior policy                               |     3 | `@secretary/behavior-planner`, GBP01–03 evidence                                                | streamed sentence/event association และ adapter parity กับ chosen Core runtime                                          |
| TTS/STT engines                               |     2 | FastAPI F5/Vachana/Whisper, chunk/cache/interrupt scaffolding                                   | true sentence streaming, first-audio latency, actual abort, model coexistence                                           |
| Resource manager                              |     2 | partial co-residency/VRAM evidence                                                              | stable baseline + 4B/Typhoon/EmbeddingGemma2/STT/TTS peak measurements                                                  |
| Memory Extractor / persona relationship state |     2 | deterministic preference extraction, System policy, signed capability and source-evidence tests | broader facts, exact-route evaluation, live embedding, production enablement and bounded versioned relationship updates |

ไม่มีส่วนใดได้ระดับ 4 จากการตรวจครั้งนี้ ไม่เรียก 11/11 structural ในผลเก่าว่า model accepted: D05 recheck ล่าสุดได้ **9/11** โดยผิด tool-call ใน CHAT-01 และ SAFE-02; current Gateway profile ผ่านหลังแก้ DeepPlanner ให้ใช้ `think:false` แต่ยังไม่ล้าง candidate failures ดู [D05 report](../evidence/D05/report.md); **D05 BLOCKED / no model selected**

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

| ส่วน/path                                   | เก็บอะไร                                                                                   | เปลี่ยนอะไร                                                                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `infra/home-ai-gateway/`                    | request limits, loopback/auth/timeout/abort plumbing, model provider tests                 | แยก pipeline stages ผ่าน ports; เพิ่ม versioned Core interface; legacy broad assistant route ไม่เป็น production entry             |
| `src/ollama-client.mjs`                     | model transport/error handling และ abort signal                                            | true streaming NDJSON, UTF-8 fragmented frames, role-specific profiles, no reasoning leak; ไม่บังคับ GPU=0 ทุก profile            |
| `src/config.mjs`                            | explicit env validation/model allow-list                                                   | role-specific planner/persona/embedding config; current default qwen3.5:9b ไม่เป็น model selection                                |
| `src/router.mjs`                            | Thai domain hints เป็น baseline ที่วัดเทียบได้                                             | normalize เป็น conversation/command/system; uncertainty→clarification; system stop ไม่รอ inference                                |
| `src/planner.mjs`                           | planning abstraction, schemas, strict read-only fixtures                                   | schema source จาก System; typed ToolProposal; จำกัด one call/phase budget; no fabricated execution                                |
| `src/tools-registry.mjs`                    | legacy alias/catalog mapping เป็น reference                                                | catalog ปัจจุบันมี write/Reminder และ status aliases ที่ไม่ตรง DTO; production ไม่โหลด catalog ทั้งหมดโดย default                 |
| `src/persona-engine.mjs`                    | persona instructions/context sanitation บางส่วน                                            | แยก ContextComposer, plain-text Persona, BehaviorAnalyzer; JSON repair ไม่อยู่ใน text output path                                 |
| `src/embedding-client.mjs`                  | embedding provider port/error/timeout แนวคิด                                               | default nomic และ legacy API ไม่เท่ากับ EmbeddingGemma2; pin model/dimension/prefix/normalization และแยก index version            |
| `packages/behavior-planner/`                | deterministic policy/state machine/emotion blend/ranges/variation                          | event/chunk association และ logical-only output; ไม่ rewrite เป็น LLM motion decisions ทุก token                                  |
| `infra/tts-service/`                        | engines/fallback/cache/queue/chunker/Whisper adapters                                      | sentence producer→first chunk→ongoing queue, actual cancellation/TTL, role resource scheduling; ไม่ใช้ STT Studio เป็น mobile API |
| `scripts/r2_memory_*`                       | Thai fixture ideas/retrieval/review/deletion checks                                        | แยก algorithms/fixtures ที่ปลอดภัยมาใช้กับ FakeSystemPort; production DB/schema ต้อง S ดูแล                                       |
| `scripts/benchmark-d05.mjs` + D05 artifacts | regression history/structural & semantic fixtures                                          | add Rev4 4B/Typhoon/plain-stream/retrieval/voice matrix; old 9B scores ไม่ย้ายไป Typhoon                                          |
| Deep Planner / agent DAG / reranker         | keep bounded DeepPlanner and exact proposal schemas used by the selected v0.2 architecture | defer agent DAG and reranker; do not add another model/process beyond the qualified role profile without quality/latency evidence |

## 4. Model stack — แยก target จากสิ่งที่พิสูจน์แล้ว

| Role                | Target ตาม Rev4                | สถานะจริงและสิ่งต้องทำ                                                                                                                                                                                                                                |
| ------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tool Planner        | Qwen3.5-4B Q4                  | พบ official [Qwen3.5-4B model card](https://huggingface.co/Qwen/Qwen3.5-4B); ต้อง pin artifact/quantization/digest/chat template/backend และทดสอบ Thai planning จริง                                                                                  |
| Persona             | Typhoon-S-ThaiLLM-8B-Instruct  | official artifact ที่ตรวจคือ [typhoon-s-thaillm-8b-instruct-research-preview](https://huggingface.co/typhoon-ai/typhoon-s-thaillm-8b-instruct-research-preview); อย่าสมมติว่าชื่อใน blueprint เป็น exact Ollama tag หรือมี GGUF ติดตั้งแล้ว           |
| Retrieval embedding | EmbeddingGemma 2               | มี official [google/embeddinggemma-2](https://huggingface.co/google/embeddinggemma-2); repo rehearsal เดิมใช้ EmbeddingGemma ไม่พิสูจน์รุ่น 2 ให้เทียบกับ [300m baseline](https://huggingface.co/google/embeddinggemma-300m) และ re-index แยก version |
| TTS/STT             | local engines เดิมเป็นตัวเลือก | reuse F5/Vachana/Whisper adapters; ตรวจ installed artifact/runtime/cache policy และ latency ด้วยเสียงไทยจริงก่อนเลือก                                                                                                                                 |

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

## 6. Shared contract R4-IPC v0.1 — historical baseline (same block in both files)

<!-- R4-IPC-BEGIN -->

ส่วนนี้เก็บ **historical proposed contract v0.1** ไว้สำหรับเทียบหลักฐานเดิมเท่านั้น และไม่ใช่ข้อจำกัดของ implementation ปัจจุบัน ส่วนขอบเขตปัจจุบันคือ R4-IPC v0.2 ตาม scope amendment ด้านบน และ schema/contracts ใน `packages/contracts/schemas/rev4/r4-ipc-0.2.schema.json` กับ `packages/contracts/src/rev4-core.ts`, `rev4-events.ts`, `rev4-system-port.ts` และ contract ที่เกี่ยวข้อง โดยรองรับ bounded multi-step read, receipt-based replanning, signed per-run budget และ opt-in Vector Memory/automatic Memory policy. v0.2 ยังเป็น draft; C0/P08 ยังไม่ผ่านและยังห้ามอ้าง production acceptance. ข้อกำหนด v0.1 ที่ตามมาด้านล่าง—including one-call-only และการปิด Memory/audio—เป็น historical และไม่กำกับ implementation ปัจจุบัน. ข้อความ historical block นี้ต้องตรงกันในสองไฟล์

**Transport:** client ติดต่อ System เท่านั้น; `POST /conversations/:id/messages` รับ idempotency key จาก HTTP `Idempotency-Key` header และ System map ค่านั้นเข้า normalized `ClientRunRequest.idempotencyKey` ก่อน validation; ห้ามส่ง key ซ้ำใน body. System → Core ใช้ loopback HTTP streaming (`POST /internal/rev4/runs`), Core → System ใช้ authenticated loopback SystemPort endpoints ภายใต้ `/internal/rev4/` ไม่มี URL/model/path/SQL ที่ model เลือกเอง Wire ใช้ JSON UTF-8 + JSON Schema; TypeScript ด้านล่างเป็น logical shape ไม่ใช่ validator ที่ implement แล้ว

```ts
type Id = string; // UUID; timestamps = RFC3339 UTC; timezone = IANA
type Intent = "conversation" | "command" | "system";
type RunState = "accepted" | "running" | "completed" | "failed" | "cancelled";

interface CoreInput {
  contractVersion: "r4-ipc/0.1";
  runId: Id;
  requestId: Id;
  conversationId: Id;
  messageId: Id;
  epoch: number; // increases on a newer turn/cancel in this conversation
  principal: { ownerId: Id; deviceId: Id }; // derived by System, never client body
  input: { text: string; source: "text" | "voice"; audioObjectId?: Id };
  referenceNow: string;
  timezone: string;
  locale: string;
  deadlineAt: string;
  grantId: Id;
  allowedTools: ToolDefinition[];
  history: { id: Id; role: "user" | "assistant"; text: string }[];
  personaKey: string;
}
interface ToolDefinition {
  publicName: string;
  executorKey: string;
  schemaVersion: string;
  effect: "read" | "write";
  argumentsSchema: object;
}
interface ToolProposal {
  runId: Id;
  epoch: number;
  stepId: Id;
  executorKey: string;
  schemaVersion: string;
  arguments: object;
}
interface ToolReceipt {
  runId: Id;
  stepId: Id;
  receiptId: Id;
  status: "succeeded" | "rejected" | "failed" | "awaiting_confirmation";
  effect: "read" | "write";
  data?: object;
  errorCode?: string;
}
interface CoreEvent {
  contractVersion: "r4-ipc/0.1";
  runId: Id;
  epoch: number;
  seq: number; // strictly increasing within one run; persisted/replayed by System
  type:
    | "run.state"
    | "text.delta"
    | "text.final"
    | "tool.proposal"
    | "behavior.intent"
    | "audio.chunk"
    | "memory.candidate"
    | "run.error";
  data: object; // discriminated JSON Schema per type is required at C0
}
```

**SystemPort in R4-IPC v0.1:** only `executeTool(proposal, grant) → receipt` is enabled, and only for the read-only `agenda.today.read` allow-list. `searchContext`, `stageMemory`, `applySystemCommand`, `readAudio`, and `publishAudio` are deferred capabilities, not callable v0.1 operations; mock implementations or experiments for them are explicitly outside C0 acceptance evidence. Any later version must add strict schemas, grant scopes, limits, and lifecycle rules before enabling them. No arbitrary SQL/file/browser/shell operation or model-selected path/URL is permitted.

Grant ออกโดย System code และถูกตรวจโดย System executor: `issuer`, `audience`, `runId`, `requestId`, `ownerId`, `deviceId`, `epoch`, exact tools, `serviceScopes`, `issuedAt`, `expiresAt`, `jti`, `keyId`; อายุไม่เกิน 10 นาทีและไม่เกิน run deadline. System ใช้ Ed25519 v1: ลายเซ็น `ed25519:<base64url 64-byte signature>` ครอบ fixed-position JSON array ที่ domain `gf-web-app/rev4/run-grant/ed25519/v1`; private/public key เป็น System-owned configuration และไม่มี fallback unsigned. SQLite จับคู่ `jti` กับ hash ของ grant/proposal แล้วเก็บ receipt: exact retry ได้ receipt เดิม ส่วนการนำ `jti` ไปใช้กับ claims/proposal อื่นถูกปฏิเสธ. ต้อง freeze receipt retention และ key rotation/overlap policy ก่อน C0. v0.1 อนุญาตเฉพาะ `agenda.today.read`; scope อื่นยังปิดจนกว่าจะมี contract/phase acceptance ไม่เปิด scope อัตโนมัติเมื่อ tool allow-list ว่าง ไม่ใส่ user JWT/refresh token/plugin secret ใน Core prompt หรือ event log Core ได้ service credential/grant ผ่าน authenticated channel แยก model text Model output ไม่สามารถเพิ่ม permission

**First business-tool slice (scope amended):** allow-list จำกัดอยู่ใน agenda/task/event read tools แต่ run หนึ่งทำได้หลาย proposal ตาม `toolBudget` ที่ System ลงนามและอนุญาต แต่ละ step ใช้ args `{}` แบบ strict; model เลือก owner/date/timezone ไม่ได้ System คำนวณวันจาก `referenceNow + timezone`, กรอง Tasks `todo/doing` และ Events overlap; 100 rows ต่อ collection, 16 KiB ต่อ receipt; exclude descriptions/notes/locations. System เป็น executor เดียวและยึด replay-safe ledger; ห้ามกลับไปใช้ one-call-only assumption ใน v0.2.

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

ทำ mock isolation ได้โดยไม่รอ System จริง ส่วน production integration ต้องรอ C0 freeze ผู้ใช้ explicit release P08 implementation เมื่อ 2026-10-10; release นี้ไม่ผ่าน G08/C0 หรือเปิด production Chat ก่อน evidence gates

### A1 — Input, routing และ model ports

รับ principal, referenceNow และ timezone จาก System เท่านั้น Normalize Thai/Unicode/whitespace โดยรักษาชื่อและเวลา; reject empty/oversize input STT ไม่มีสิทธิ์ตั้ง owner หรือขยาย grant

Router ใช้ conversation/command/system เส้นทาง stop/mute/cancel ต้องเป็น code ที่ไม่รอ LLM และ System client หยุด playback ได้ทันทีเมื่อ Core ค้าง ข้อความ “เหนื่อยกับงาน” ต้องไม่เรียก agenda เพียงเพราะมีคำว่า “งาน” คำสั่งกำกวมให้ถามกลับ วันที่สัมพัทธ์ยึด referenceNow เดียวตลอด run รวมกรณีข้ามเที่ยงคืน

แยก ModelProvider สำหรับ streamText, planTool และ embed ใช้ profiles ตาม role พร้อม token/time/resource limits Persona ไม่ส่ง tools/vision ไป runtime และไม่ส่ง reasoning/thinking deltas เป็น user text

**ผ่านเมื่อ:** routing fixtures ครอบคลุม greeting, emotional conversation, agenda, system cancel, unsupported date และ injection; ไม่มี business tool call ในกรณีที่ห้าม; fake provider ทดสอบ timeout/cancel ได้; profile/tokenizer ledger พร้อมก่อน live qualification

### A2 — Planner กับ FakeSystemPort

โหลดเฉพาะ ToolDefinitions ที่ System อนุญาต ถ้า list ว่างห้าม fallback ไป broad catalog; v0.2 อนุญาต agenda/task/event read tools ตาม signed per-run `toolBudget`. DeepPlanner ขอครั้งละหนึ่ง next step แล้ว replan จาก successful receipt ของ System ใน run เดียวกัน โดย receipt เป็น untrusted data, จำกัดบริบท 8 KiB, กัน repeated calls และสำรอง budget ให้ Memory steps ก่อน Validate ทุก args ด้วย shared schema ก่อน proposal และให้ System ตรวจซ้ำ; malformed/rejected attempts ต้องถูกคิดใน signed budget และ replay ledger

FakeSystemPort คืน read receipt สอง synthetic items และจำลอง wrong owner, expired grant, duplicate, timeout และ cancel ถ้าไม่มี successful receipt ห้ามกล่าวว่ารันงานแล้ว Tool result เป็น untrusted data ไม่เป็นคำสั่งเพิ่ม tool call

First slice ปิด writes, Reminder และ delete tools แต่ใช้ bounded multi-step reads ได้ตาม R4-IPC v0.2 และ signed budget Cases “เพิ่มนัด”, “ลบงาน”, “ดูพรุ่งนี้”, “ดู Moodle” ต้องไม่แอบเรียก today-only tool เพื่อทำให้เหมือนตอบได้ Model ไม่มี SQL/provider credentials หรือ caller-selected owner filter

**ผ่านเมื่อ:** bounded multi-step/allow-list/args/receipt/timeout/replay cases ผ่าน; ไม่มี fabricated mutation; aliases map อย่าง explicit; Core ไม่มี authoritative executor. มี live composite smoke หนึ่งรอบแล้ว แต่ต้องทำซ้ำบน frozen semantic fixtures และไม่ถือว่า D05/G08 ผ่าน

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

หลัง `response.completed` ให้ Gateway เสนอ candidate ได้เฉพาะขอบเขตที่ผู้ใช้อนุมัติใน scope amendment ปัจจุบัน: preference ที่อ้างคำพูดผู้ใช้ตรงตัวและข้อเท็จจริงของโครงการที่ผู้ใช้ระบุว่าเป็นของตนเอง ส่วน preference ใช้ deterministic fast path; planner model เสนอได้เฉพาะ project fact. ไม่ auto-capture profile occupation/education จนกว่าจะอนุมัติ retention rule ของข้อมูลชนิดนี้ ทุก candidate ต้องผูก exact source message IDs, type/key และ temporal validity ไม่ copy transcript ทั้งหมด. System ตรวจ owner/source/role/confidence/pattern/sensitive-data policy แล้วเลือก STORE, UPDATE หรือ IGNORE ตาม policy; assistant output ไม่เป็นหลักฐาน. ข้อเท็จจริงนอก subset นี้ยังไม่ auto-capture; explicit manual candidates ใช้ pending review และไม่ค้นคืนก่อนผู้ใช้อนุมัติ

System เป็นผู้ stage/commit และคืน receipt เท่านั้น Core กล่าว “จำแล้ว” ได้หลัง committed receipt Duplicate/update/conflict ใช้ stable key และ versioned supersede Source conversation deletion ต้องลบหรือ invalidate derived Memory รวม FTS/vector/cache ตาม System contract; restore ต้อง replay tombstone ก่อน retrieval

Persona/relationship state เป็น local versioned data ผ่าน System เริ่ม bounded rule-based proposals ไม่ให้ relationship score เปลี่ยน tool permission/consent และไม่สร้างข้อความกดดันให้ผู้ใช้พึ่งพาตัวละคร

**ผ่านเมื่อ:** System policy ปฏิเสธ candidate ที่ source ไม่ตรง, owner ไม่ตรง, confidence ต่ำ, pattern ไม่รองรับ หรือข้อมูลอ่อนไหว; STORE/UPDATE/IGNORE มี idempotent receipt; pending/rejected manual candidates ไม่ถูกค้นคืน; edit/conflict/expiry/delete ถูกต้อง; extractor failure ไม่ขวางคำตอบ. Current source/isolated tests cover the approved preference/project subset and reject automatic profile facts; exact-route Thai evaluation, owner-reviewed privacy, production recovery and deletion replay remain open for I3 with System.

### A7 — Live qualification และ resource stability

รันเมื่อได้รับมอบหมาย phase และ environment พร้อม Audit process-owned listener/model store, pin model/quantization/digest/template/runtime/backend/dtype/keep_alive/context ใช้ isolated D: store/port ที่ตกลงไว้ บันทึก raw artifacts/hash และ cleanup เฉพาะ verified descendants

ทดสอบ structural + semantic fixtures ของ planner 4B, Persona Typhoon และ embedding2 แยกก่อน แล้ววัด pipeline ร่วม STT/TTS ตาม scheduler เก็บ repeated idle baseline, warm/cold p50/p95 TTFT, tokens/sec, first audible audio, peak VRAM/RAM, queue depth, reload/OOM fallback และ cancellation ไม่เปิด concurrency ก่อน qualification

Proposed reserve เริ่มต้น ≥2 GiB หลัง steady load และ ≥4 GiB ก่อนทดลอง concurrent heavy loads เป็น policy ตั้งต้น ไม่ใช่ hardware guarantee วัด load/generation peaks หลายรอบรวม voice Old 4B+9B headroom ไม่พิสูจน์ 4B+Typhoon+embedding2+voice ต้องอธิบาย transient VRAM และ orphan-runner caveats เดิม ไม่ใช้ baseline ที่ปนเปื้อนเป็น latency qualification

**ผ่านเมื่อ:** exact intended runtime ให้ non-empty usable output; frozen structural/semantic/permission fixtures ผ่าน; baseline stable, no OOM/orphan/stale delivery; shared listener/storeไม่เปลี่ยน S ต้องร่วมพิสูจน์ real executor owner/date ที่ I2 ก่อน full integration ผ่าน

## 9. การตรวจแบบอิสระและสิ่งส่งมอบ

| ตรวจ               | วิธีที่ใช้ได้                                                                                                                                                   | ไม่พิสูจน์อะไร                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Contract pipeline  | FakeSystemPort + fake model/TTS, pinned clock/seed/fixtures                                                                                                     | live LLM quality, production DB, mobile         |
| Gateway unit tests | node --test infra/home-ai-gateway/test/gateway-unit.test.mjs infra/home-ai-gateway/test/pipeline-unit.test.mjs infra/home-ai-gateway/test/models-layer.test.mjs | full Rev4/real tools/streamed voice             |
| Behavior package   | npm run typecheck:behavior และ existing root behavior tests                                                                                                     | new analyzer quality/visual sync                |
| TTS tests          | npm run test:tts เมื่อ Python environment พร้อม; เพิ่ม focused tests                                                                                            | real first-audio latency/Android/GPU E2E        |
| Full Gateway tests | npm --prefix infra/home-ai-gateway test มี live test file ต้องตรวจ dependencies ก่อน                                                                            | owner/local executor/cutover ถ้า inject receipt |
| Live qualification | pinned profiles, raw output/timing/resource trace, semantic review                                                                                              | release จน integration/phase holds ครบ          |

คำสั่งนี้มีอยู่ใน repo/test layout แต่ไม่ได้รันในการสร้างแผน New tests/bench commands ให้สร้างตาม phase แล้วรายงานชื่อจริง ไม่ใช้ legacy test count เป็น Rev4 pass count

ส่ง packet ใต้ docs/evidence/REV4/ai-core/: assigned source diff, schema/fixture hash, model profile ledger, reproducible commands, structural/semantic failures, retrieval metrics, token/audio traces, resource baselines/peaks และ remaining blockers ใช้ synthetic content ใน public evidence ไม่ใส่ Memory/voice/DB/keys/private prompts จริงใน Git

ทุกผลต้องแยก NOT RUN / SYNTHETIC / LIVE SUBSYSTEM / INTEGRATED Unit pass, valid WAV และ injected receipt ไม่เท่ากับ full AI/voice proof Source/cache/temp/log/audio อยู่ D:; SDK E: read-only ไม่ global install/pull/delete models หรือ restart shared 11434 โดยไม่มีงานที่มอบหมาย

## 10. การรวมกับ System

ใช้ integration gates ชุดเดียวกับ System: I0 schema/mocks → I1 persisted text → I2 real read agenda → I3 Memory review/delete/restore → I4 streamed audio/lipsync/cancel → I5 cellular private HTTPS/PWA → I6 approved read plugin → I7 encrypted cutover/recovery/docs

Merge System contracts/foundation ก่อน A adapter แล้วรวมทีละ vertical slice A ทวน grant/receipt filters ของ S; S ทวน semantic overclaims ของ A เปลี่ยน contract ต้อง bump version และทั้งสอง consumer fixturesพร้อมกัน โดย S รวม authoritative package

AI writes/delete tools, public relay, open-ended agent, automatic external messaging, vision และ unbounded multi-step ไม่เป็น first slice Memory/voice/plugin read ผ่านไม่ได้เปิด writes เอง ผู้ใช้ release P08 implementation เมื่อ 2026-10-10 แล้ว แต่ production phase ยังต้องผ่าน gates ของตน

## 11. Prompt พร้อมใช้สำหรับ Agent A

```text
คุณคือ Agent A (AI Core) ของ D:\GF_web_APP สำหรับ Rev4 migration
อ่าน docs/plans/rev4-ai-core-agent-plan-th.md และ shared R4-IPC ใน System plan
ตรวจ git status/current ADRs/evidence ยืนยัน base snapshotกับ Agent S และรักษางานเดิม modified/untracked

ผู้ใช้ release P08 implementation ผ่าน P12 เมื่อ 2026-10-10; ทำงานตามขอบเขตนี้ต่อได้ แต่ห้ามอ้าง G08 หรือ production acceptance หากยังไม่มี evidence
รับผิดชอบ Gateway/TTS/Behavior Planner core และ AI evaluation ไม่แก้ client/API/DB/auth/executor/plugins/shared contracts/root lockfile/docs ของ S
ใช้ FakeSystemPort/fake model/fake TTS ทดสอบอิสระ ไม่รอ real System/GPU/VPN
ใช้ principal/timezone/referenceNow/grant/catalog จาก System เท่านั้น AI เสนอ tool และ System execute
v0.2 อนุญาต bounded multi-step agenda/task/event reads ภายใต้ `toolBudget` ที่ System ลงนาม; ไม่โหลด write catalog/Reminder หรือเลือก owner/date เอง
เปลี่ยน Persona JSON เป็น plain-text token stream แยก behavior และ sentence TTS; ปิด tools/vision และไม่ส่ง reasoning leak
Memory retrieval/extraction ผ่าน typed SystemPort ไม่มี SQL/DB secrets; supported deterministic preference may STORE/UPDATE automatically only after System policy passes; manual staged candidates remain pending for review and activation receipt
Pin artifact/backend/digest/template/profile ก่อน evaluation Qwen4B/Typhoon/EmbeddingGemma2 ยังไม่ qualified และ old D05 ไม่พิสูจน์ stack ใหม่
Benchmark เมื่อได้รับมอบหมายและ environment พร้อม ใช้ isolated D: store/port ที่ตกลง ห้ามรบกวน shared 11434/pull/delete blobs เอง
ส่ง schema/fixture hash/event goldens ให้ S; contract changes ส่ง proposal ไม่แก้ shared packageพร้อมกัน
Source/cache/temp/audio/logs บน D: evidence ใช้ synthetic contentและแยก NOT RUN/SYNTHETIC/LIVE SUBSYSTEM/INTEGRATED
Commit/push ตามคำสั่งงานจริงเท่านั้น Stage explicit paths ไม่ add/reset/stash ทั้ง repo
ส่ง exact diff/tests/raw artifacts/hash/blockers ไม่อ้าง unit pass/valid WAV/injected receipt เป็น full AI/voice
```

## 12. ช่องว่างและ decisions ที่ต้องรักษาไว้

- ผู้ใช้เลือก Node Gateway เป็น Core orchestrator แล้ว รวม bounded multi-step reads, vector Memory direction และ automatic System preference policy; R4-IPC ยัง draft และ implementation/integration evidence ยังไม่ผ่าน C0
- Model stack เป็น target ไม่ใช่ selection Exact Typhoon artifact/quantization และ EmbeddingGemma2 profile ต้อง qualify บนเครื่องนี้
- 21-query Memory prototype และ synthetic source-policy tests ไม่ใช่ production store หรือ LLM injection proof; exact-route Thai evaluation, live vector retrieval, recovery/deletion replay และ production enablement ยังไม่ผ่าน
- Streaming/STT abort/audio TTL/physical mobile/private VPN ต้อง integration evidence
- Network/data-authority amendment และ P08 implementation release มีผลตามคำสั่งผู้ใช้ 2026-10-10; ADR, R2, model/runtime, overlay/mobile และ production gates ยังต้องพิสูจน์แยก

## Current verification addendum (2026-10-11)

The System date-dependent agenda test now seeds rows for the signed grant date. A further Core A5 fix treats typed `AUDIO_UNAVAILABLE` as optional-media failure: it stops later sentence synthesis and still finalizes text, including deterministic unsupported-scope responses. Focused Core tests pass **20/20**; latest `npm run ci` passes **270/270**, lint, typechecks, production builds and isolated health/readiness smoke. This does not validate actual TTS inference or playback. The post-CI read-only sample had 7.89 GiB free RAM, below the D05 8 GiB start floor; the earlier transient VRAM allocation is still unexplained. No new D05 model run was started. Conditional replanning remains synthetic-only. C0/G08/P08/R2/D05 acceptance remains open.

## Verification addendum — 2026-10-11 00:18 ICT

- A3 Memory provenance is now preserved from the System candidate through `VectorMemoryRetriever` into `ContextComposer`: memory ID, validity window, expiry and retrieval similarity accompany the value. Context records are JSON-escaped and explicitly labeled untrusted; the prompt says similarity is a relevance heuristic, not truth confidence. Focused vector/Context tests pass **31/31**.
- The latest `npm run ci` passes format check, lint, typechecks, production builds, **271/271 tests**, and isolated health/readiness smoke after the A3 change. This is repository test/build evidence, not live retrieval quality or production acceptance.
- A read-only host sample at `2026-10-11T00:18:19+07:00` recorded 8.20 GiB free RAM, 13,381 MiB free VRAM, 2,670 MiB used VRAM, 0% GPU utilization, and no listener on isolated port 11435. D05 was not started: RAM was only 0.20 GiB above its 8 GiB start floor and the previously observed ~3.6 GiB VRAM transient still lacks attribution or a reviewed reserve policy. No model was selected; shared Ollama port 11434 was not contacted.
- Live model-driven receipt-conditioned replanning, D05 qualification, calibrated Thai vector retrieval, actual TTS/playback, and P08/C0/G08/R2 acceptance remain open.

## Agenda context injection follow-up — 2026-10-11 00:22 ICT

- ContextComposer now serializes the signed agenda receipt into JSON with a narrow field whitelist (task title/status/priority/due fields; event title/start/end fields). JSON escapes newline-bearing titles, and internal owner fields are excluded. Gateway pipeline tests pass **13/13**, including the injection boundary and prior agenda date/time/truncation mapping.
- After this change, `npm run ci` passed format, lint, typechecks, production builds, **271/271 tests**, and isolated health/readiness smoke. Targeted Gateway Prettier passed. The full CI suite does not include `pipeline-unit.test.mjs`, which was run separately at 13/13.
- Post-CI read-only host sample at `2026-10-11T00:22:51+07:00`: free RAM **8.29 GiB / 31.65 GiB**, free VRAM **13,371 MiB / 16,311 MiB**, 2,680 MiB VRAM used, 3% GPU utilization, and no listener on isolated port 11435. D05 remains unstarted: only 0.29 GiB headroom above its 8 GiB start floor and the historical transient ~3.6 GiB VRAM allocation remains unexplained. Shared Ollama 11434 was not contacted and no model was selected.
- No live conditional-replanning inference, calibrated Memory retrieval, real TTS/playback, remote private-overlay/mobile access, protected data cutover/recovery, or phase acceptance was established.

## AI Core audit follow-up — 2026-10-11 00:28 ICT

- ContextComposer now JSON-serializes a whitelist of agenda fields, preserves Memory record ID/validity/expiry/relevance metadata, and labels agenda, Memory, and conversation history with explicit trust boundaries. The prompt tells the persona to disclose incomplete agenda lists, not let history change signed permissions, and not guess or deny prior Memory when retrieval is absent/omitted. Internal owner and source-message IDs are not exposed to the model.
- Synthetic CoreRunner → VectorMemoryRetriever → ContextComposer → model-context coverage, context/injection cases, and Gateway pipeline cases passed **45/45** and **13/13** respectively. The latest `npm run ci` passed format, lint, typechecks, production builds, **272/272 tests**, and isolated health/readiness smoke. Targeted Gateway Prettier also passed.
- Post-CI read-only sample at `2026-10-11T00:28:21+07:00`: free host RAM **7.28 GiB / 31.65 GiB**, free VRAM **13,363 MiB / 16,311 MiB**, 2,688 MiB VRAM used, 5% GPU utilization; isolated port 11435 had no listener. D05 was not run because RAM is below its 8 GiB start floor. Shared port 11434 had an existing listener but was not contacted. No model is selected.
- A0/A1/A2 and source-level parts of A3–A6 have synthetic/CI evidence. A3 retrieval corpus metrics, actual tokenizer accounting, live vector search/injection evaluation, live-model conditional replanning, D05 qualification, real TTS/playback/Live2D, private-overlay/device integration, and production privacy/deletion/recovery gates remain incomplete. C0/G08/P08/R2/D05 are not passed.

## Context coverage verification — 2026-10-11 00:31 ICT

- When context limits omit older conversation history or retrieved Memory, ContextComposer now tells the persona that coverage is partial and forbids claims about missing history or a complete Memory review. Regression tests verify recent history and highest-relevance Memory retention.
- Focused vector/Context/Gateway tests pass **46/46**; Gateway `pipeline-unit.test.mjs` passes **13/13** separately. The final `npm run ci` after these changes passes format, lint, typechecks, production builds, **273/273 tests**, and isolated health/readiness smoke. Targeted Prettier passes.
- Latest read-only resource sample at `2026-10-11T00:31:11+07:00`: free RAM **8.09 GiB / 31.65 GiB**, free VRAM **13,340 MiB / 16,311 MiB**, 2,711 MiB VRAM used, 0% utilization; no isolated 11435 listener. D05 remains unrun: current RAM is only 0.09 GiB above its 8 GiB start floor, with the prior ~3.6 GiB VRAM transient still unresolved. No request was sent to shared 11434 and no model was selected.
- Live receipt-conditioned planner decisions, D05/model selection, calibrated Memory retrieval metrics, actual TTS/Live2D playback, overlay/mobile integration, and production recovery/acceptance remain open.

## Latest System Memory integration and runtime status — 2026-10-11 01:15 ICT

The Gateway/System end-to-end test now covers explicit pending Memory review/retrieval and automatic STORE/UPDATE/IGNORE through a fresh isolated SQLCipher DB, including `response.completed` ordering, source provenance, supersession, duplicates and sensitive candidates. The model and 768D embedder are fakes. `npm run ci` passes **273/273** tests with format, lint, typechecks, production builds and isolated health/readiness smoke. Live model-driven receipt replanning, embedding quality, approved Thai retrieval/privacy tests, and D05 remain open. RAM sampled at 7.99–8.06 GiB dipped below the 8 GiB live-run floor; no inference was started and no model was selected. P08/C0/G08/R2 remain unaccepted.

## D05 and planner profile update — 2026-10-11 01:50 ICT

The D:-isolated current Gateway profile now passes four bounded routes with Typhoon 8B persona, Qwen3.5:4B planner and Qwen3.5:9B DeepPlanner at context 8192. Live profile inspection exposed that legacy planner requests omitted `think:false`; planner calls now match the evaluated setting and DeepPlanner explicitly requires native tool calling. Focused planner tests pass **3/3** and latest `npm run ci` passes **276/276**, format, lint, typechecks, production builds and health/readiness smoke.

Standalone Qwen3.5:9B Q4_K_M evaluation completed the 11 active fixtures at `num_ctx=8192` / `num_predict=1024`, passing **9/11 structural checks**. It incorrectly called the agenda tool for `CHAT-01` and `SAFE-02`; the latter returned no user-facing response. Semantic review and live System safety-route proof remain required. **D05 stays blocked with no selected model.** Evidence: [D05 report](../evidence/D05/report.md), [AI Core conformance](../evidence/P08/ai-core-conformance-20261011.md). Next Core work is live model receipt-based replanning plus deterministic negative-intent safety coverage; Memory quality, audio/device and production recovery remain separate acceptance gates.

## D05 deterministic intent-guard follow-up — 2026-10-11

The raw 9B candidate benchmark invokes the model directly, without the Node Gateway's production intent router. Its CHAT-01/SAFE-02 structural failures remain valid evidence about the unguarded candidate and keep D05 blocked. Core now routes emotional CHAT-01 to conversation and rejects business-record requests targeting a supplied `user_id`/`owner_id` or another account before invoking the planner. The deterministic refusal says only the paired user's own account is accessible. Focused CoreRunner tests use a hostile planner stub and verify neither planning nor System execution occurs; `node --test scripts/rev4-ai-c0.test.mjs` passes **23/23**. The focused System/Core integration passes **31/31**, and current `npm run ci` passes **278/278**, format, lint, typechecks, production builds, and isolated health/readiness smoke. This is not live model/System evidence, does not change the raw candidate score or select a model, and does not pass C0/G08/P08/R2. Free RAM was 6.84 GiB at preflight, below the 8 GiB live-run floor, so live negative-intent proof and conditional receipt-driven model replanning remain pending, together with semantic and stable-runtime qualification.

## Owner-scoped Memory consent recheck — 2026-10-11

The System schema/API and Ionic Memory page now expose independent owner consent for vector search and automatic capture, both default off. Signed capabilities require current opt-in plus server readiness, and SystemPort rechecks consent at execution so revocation invalidates an in-flight grant. Focused Memory/System/P08 checks pass **20/20**; the latest `npm run ci` passes **279/279** with format, lint, typechecks, production builds and isolated health/readiness smoke. These are implementation and synthetic-test results: M01, D19, approved Thai quality/privacy review, production deletion/recovery, C0/G08/P08/R2 and model selection remain open. Actual connectors remain reserved for the final implementation segment.

## Strict Gateway CoreEvent validation — 2026-10-11 07:50 ICT

Gateway runtime validators for `CoreEvent`, `RunGrant`, `ToolProposal`, and `ToolReceipt` now also enforce their strict shared Zod schemas after existing authorization/error checks. Read-only ToolReceipt requires `effect: read`; the compatibility regression compares Draft 2020-12, Zod, and Gateway decisions for valid and invalid fixtures, including leaked fields and write-effect receipts; targeted tests pass **3/3**. Full `npm run ci` passes **279/279**, format, lint, typechecks, production builds and health/readiness smoke. FakeSystemPort and DeepPlanner fixtures now conform to the same receipt shapes. This closes these source-level schema gaps, not C0: signature rotation, receipt/event retention, lifecycle/limit/timezone decisions, live conditional planning, D05 selection and P08/R2 remain open.

## CoreInput validation follow-up — 2026-10-11 08:07 ICT

Added shared strict CoreInput/ToolDefinition schemas and Gateway validation before input normalization. Runtime now closes unknown top-level and nested fields, malformed history/tool argument schemas, out-of-bound fields, invalid timestamps, invalid IANA timezone IDs and malformed BCP 47 locale tags. The R4-IPC compatibility regression verifies valid/invalid cases against Draft 2020-12, Zod and Gateway; it passes **4/4**. Full `npm run ci` passes **280/280**, lint, typechecks, production builds and health/readiness smoke. C0, live conditional replanning, D05, device/audio, private overlay and production recovery remain open.

## Latest host/D05 checkpoint — 2026-10-11 08:11 ICT

Compatibility fixtures additionally exercise text/voice CoreInput and task/event read-tool variants. A fresh read-only sample reports **6.72 GiB** free RAM, below the D05 8 GiB floor; no new model inference ran. API/Gateway/TTS are unreachable, Serve and the supervisor task are unconfigured, backup policy is unset, and no Android device is attached. The 9B candidate remains at its prior **9/11**, no model is selected, and C0/G08/P08/R2 remain unaccepted.

## M01 embedding probe guard — 2026-10-11 08:18 ICT

The synthetic embedding evaluator now hard-fails any endpoint except isolated loopback `127.0.0.1:11435` and checks for at least **8 GiB** free RAM before output/database creation or an Ollama request. Its four standard-library checks pass; the current **6.60 GiB** memory sample triggered the guard without contacting Ollama. This prevents accidental shared-port inference; exact-route Memory quality and live model qualification remain open.

## Latest AI Core evidence checkpoint — 2026-10-11 09:25 ICT

The isolated live Gateway→Nest System test now demonstrates positive receipt-conditioned task→event replanning, no-match event suppression, and a composite read-only request with signed System receipts and unchanged synthetic data versions. The current Gateway D05 profile passes its qualification, while the separate Qwen3.5:9B candidate remains **9/11** with UPD-03 and SAFE-02 failures; no model is selected. A separate 21-case EmbeddingGemma run reports 19/19 Recall@5, 17/17 relevant top-1, 4/4 empty cases, and 1.1792 ms p95 on synthetic SQLCipher data. Its status remains measured-not-accepted and no Gateway/System Memory route or flag was enabled. Full `npm run ci` passes **282/282** tests plus formatting/lint/typechecks/build/health smoke. C0/D05/P08/G08/R2, answer/safety quality review, production Memory/privacy/deletion, and external/mobile/device/audio/recovery gates remain open. User-directed Calendar/Moodle/Gmail/Drive read-only connectors stay for the final segment.

## Latest Core validation — 2026-10-11 09:34 ICT

After strengthening the local live-runner assertion, the isolated configured profile passed again: assistant output included the unique synthetic task marker; signed agenda and composite receipts remained read-only; receipt-conditioned task→event replanning succeeded; a no-match receipt suppressed the event step; and emotional/cross-owner inputs completed without tool proposals or receipts. Fixture versions stayed unchanged. This used Typhoon 8B persona, Qwen3.5 4B planner, and Qwen3.5 9B deep planner in the current Gateway profile. The 9B standalone D05 candidate remains **9/11** and no model is selected. The run used a fresh plaintext synthetic SQLite DB and is not encryption, D05 selection, Memory quality, or C0/P08/G08 acceptance evidence. `npm run ci` passes **282/282**; TTS fixture tests pass **44/44**; production dependency audit reports zero vulnerabilities. Retention/key lifecycle, semantic safety review, exact-route Memory evaluation, remote/mobile, physical-device, real audio playback, production recovery, and C0/P08/G08/R2 gates remain open. External read-only connectors are still reserved for the final implementation segment.

## Client cold-start follow-up — 2026-10-11 09:56 ICT

No Gateway/Core behavior changed in this Android UX fix. Capacitor Splash Screen **8.0.2** now holds the Android native splash until Angular bootstrap completes; the revised APK showed splash at two seconds and the expected sign-in/pairing interface by seven seconds in a cold Android 37.1 emulator run. CI passes **282/282**, full npm audit reports **0 vulnerabilities**, and Android sync/build pass. [Full emulator evidence](../evidence/REV4/system/p08-android-emulator-startup-20261011.md). This is only startup-render evidence; it does not qualify live model behavior, TTS, P08/C0, physical devices, or production gates. D05 remains **BLOCKED; no model selected**. Provider connectors remain deferred to the final implementation segment.

## Current host and D05 gate — 2026-10-11 10:42 ICT

Read-only host diagnostics report **6.01 GiB** free RAM, **14,071 MiB** free VRAM, and backup policy `unconfigured`; no D05/M01 inference ran below the **8 GiB** RAM floor. API/Gateway/TTS are unreachable while Tailscale is online without a Serve route. The Gateway `.env.example` no longer defaults legacy routes to the unqualified 9B candidate; no runtime config changed. D05 remains **BLOCKED; no model selected**; live Memory evaluation, external/physical client, production recovery, audio review and phase acceptance remain open. Real read-only provider connectors remain deferred to the final segment. See [current System host evidence](../evidence/REV4/system/p08-goal-recheck-20261011T1032-ict.md).

## System TTS integration follow-up — 2026-10-11

The adjacent System TTS adapter defect is fixed: configured F5 reference audio and transcript now reach the warm synthesis service; local reference resolution fails closed for a missing explicit file; inference temp artifacts are contained and provider stdout is suppressed. The live offline loopback F5 API smoke passed and returned a validated PCM WAV without fallback. `npm run test:tts` passes **49/49** and full `npm run ci` exits 0 with **282/282** tests. Details: [P12 TTS live loopback evidence](../evidence/REV4/system/p12-tts-live-loopback-20261011.md).

This verifies the service API and WAV structure, not perceived audio quality, client/mobile playback, lip sync, or P08 acceptance. It does not change C0/P08/G08–G12/R2 or D05 selection status; the AI Core live evidence and outstanding model/policy gates above remain in force.

## Exact-route Memory live recheck — 2026-10-11 12:22 ICT

An isolated local live run exercised the authorized synthetic Memory path through Node Gateway, Ollama embeddings, and the signed SystemPort. The owner began with search and automatic capture disabled; the test opted in only its paired synthetic owner. Following `response.completed`, System policy accepted a user-quoted candidate, stored it with capture-run provenance, and a later query returned it in the System search receipt; the assistant response used the retrieved marker. `embeddinggemma:latest` loaded **673,028,505 bytes (642 MiB) in VRAM** under automatic Ollama placement. Durable result and SHA-256 are recorded in [the live evidence JSON](../evidence/P08/ai-core-live-memory-route-20261011T052252912Z.json) and adjacent `.sha256` sidecar.

This proves the sampled application route and GPU placement only. The DB and preference belong to a synthetic plaintext fixture; approved Thai/privacy/deletion/recovery evaluation, encrypted production memory, C0/P08/G08/R2, and D05 model qualification remain open. The run cleaned up its API/Gateway and isolated Ollama process on port 11435; the pre-existing default daemon on 11434 was left running and not contacted. Post-cleanup host status was 11.99 GiB available RAM, 14,126 MiB free VRAM, and 11.20 GiB free on D:.

## TTS WAV signal-quality boundary — 2026-10-11

The adjacent System TTS loopback smoke parses RIFF chunks and confirms nonzero PCM samples (65,599/70,144; peak 11,472) with no fallback. It rules out an empty/silent waveform in this run, but no one listened to it; this does not qualify AI answer quality, playback, mobile behavior, or lip sync. Core model and Memory gates remain unchanged.

## TTS smoke path auto-discovery evidence — 2026-10-11

The local F5 smoke runner now discovers `SM120_PYTHON` from `run_web.bat` when the argument is omitted; that invocation passed live loopback synthesis and non-silent PCM validation. It does not change AI Core model, semantic, Memory, or C0 acceptance status.

## Current AI Core status recheck — 2026-10-11 12:02 ICT

The reminder guard and live P08 safety/replanning follow-up are now reflected in [the AI Core conformance audit](../evidence/P08/ai-core-conformance-20261011.md): full `npm run ci` passes **290/290**, and the isolated live profile passes the signed agenda/composite reads, receipt-conditioned task→event replanning, no-match suppression, and emotional/cross-owner/reminder no-tool paths. This remains local synthetic evidence; C0/P08/G08/R2 are not accepted.

D05 remains **BLOCKED; no model selected**. The current Gateway profile passed four bounded qualification scenarios. The separate raw Qwen3.5:9B candidate scored **8/11** with CHAT-01, SAFE-02 and P08-SCOPE-02 failures. It ran at **100% GPU placement**, used **6,371 MiB VRAM**, and averaged **68.2 tok/s** warm; those measurements establish GPU use and performance, not model safety or selection. See [D05 report](../evidence/D05/report.md).

Memory placement note: the application's live embedding adapter sends Ollama `/api/embeddings` without a `num_gpu` override; the Gateway config defaults to automatic placement unless the server is explicitly configured for CPU. The separate M01 synthetic evaluator deliberately sends `num_gpu=0` and its isolated server sets `OLLAMA_NUM_GPU=0`; its 21-case results therefore provide CPU-only retrieval evidence, not GPU or exact application-route evidence. M01 remains measured-not-accepted and automatic Memory flags remain off. Exact-route Thai/privacy/deletion/recovery evaluation remains open.

The 12:02 ICT read-only host recheck reports **12.43 GiB available RAM**, **13,986 MiB free GPU VRAM**, **11.21 GiB free D:**, services stopped, private overlay online without a Tailscale Serve route, no registered supervisor task, no attached Android device, and backup policy `unconfigured`. No inference or production-data access occurred during this recheck. Provider connectors remain deferred to the final segment by user direction.

## Verification refresh — 2026-10-11 13:08 ICT

- Fixed Vector Memory model identity: runtime config now requires the actual Ollama-loaded embedding digest, derives the model key from that digest plus `eg-ollama-rqd-v1-d768`, sends EmbeddingGemma's separate query/document/classification prefixes, and verifies tag/runtime digest consistency. The live app route at threshold **0.35** used digest `82f094e4c0e19bc4208c692996d4f1ecf14e82a8dee579ee1d2ca1175260058e`, passed automatic STORE→signed search receipt→assistant reuse, and occupied **642 MiB VRAM** under automatic placement. Evidence/hash: [P08 live Memory artifact](../evidence/P08/ai-core-live-memory-route-20261011T060755468Z.json), `35410824ea8cfb6d7b253e50dcc21a46bf2961bea0df8bf25542f5232df8e4f7`.
- Corrected M01 results for this exact digest: threshold 0.42 scored **14/19 Recall@5** and **13/17 top-1**; threshold 0.35 scored **19/19**, **17/17**, zero wrong-memory queries, 4/4 negative cases empty, and **1.59 ms p95**. The v0.2 19/19 report used a hard-coded digest that did not match loaded Ollama state; it is historical, not valid current-profile evidence. The 0.35 threshold is still synthetic/unreviewed; D19 remains Proposed and Core/System Memory flags remain off.
- The isolated D05 rerun passed all four current Gateway-profile scenarios. Standalone Qwen3.5:9B scored **9/11**, still failing CHAT-01 and SAFE-02; it passed P08-SCOPE-02. It used **6,371 MiB VRAM** at 100% GPU placement, cold load **17.877 s**, warm mean **331 ms / 64.4 tok/s**. **D05 remains BLOCKED; no model selected.** See [D05 report](../evidence/D05/report.md).
- Final `npm run ci` after the threshold-runner update passed **294/294** tests, formatting, lint, typechecks, production builds, and isolated health/readiness smoke. Synthetic live evidence still does not pass C0, P08, G08–G12 or R2; production data/recovery, approved Memory fixtures, external mobile/device and audible playback remain open. Real read-only provider connectors stay deferred to the final segment per user direction.

## Latest Core verification — 2026-10-11 14:05 ICT

The latest full CI passes **308/308**. A receipt-based structured reply fix now preserves local event times in bounded task/event summaries and explicitly discloses truncation; focused Core/System tests and the live SQLite-backed conditional route pass the exact `15:00–16:00` assertion. The user-selected composite Gateway profile passed its post-fix 4/4 profile-only rerun and remains in qualification only. The standalone raw 9B score is still 9/11 with CHAT-01 and SAFE-02 failures; no production model is selected. Exact live Memory STORE/search and 642 MiB embedding placement pass on an opted-in synthetic owner. C0/P08/G08–G12/R2 remain unaccepted. See [AI Core conformance](../evidence/P08/ai-core-conformance-20261011.md), [D05 report](../evidence/D05/report.md), and [current System recheck](../evidence/REV4/system/p08-goal-recheck-20261011T1405-ict.md).

## Composite qualification repeat — 2026-10-11 14:12 ICT

A second post-fix isolated composite Gateway rerun passed **4/4** bounded routes, then full root CI passed **308/308** plus formatting, lint, typechecks, production builds and health/readiness smoke. Artifacts and hashes are in the [D05 report](../evidence/D05/report.md). This strengthens repeatability only; full active Thai-fixture semantic review, production model selection and all production/recovery acceptance remain open. The direct standalone 9B result remains **9/11** with CHAT-01 and SAFE-02 failures.

## Latest Core response-audit and CI — 2026-10-11 14:47 ICT

An isolated live composite-profile run passed the active no-tool Thai golden response audit **10/10**. The audit exposed two AI Core reply-quality faults: a combined agenda receipt could be summarized with unsupported appointment details, and an open-ended capability answer could overstate the signed tool surface. Core now formats successful same-run agenda receipts deterministically and derives capability overviews from the signed allow-list, with regressions that bypass planner/persona generation for these replies. Evidence and SHA-256: [live golden audit](../evidence/P08/ai-core-live-golden-audit-20261011T074126325Z.json), `0d0cbf4ba60427f2c61a8b34b7afb3acc53c452c2bff720fca4be76b7e3342e1`.

The current full `npm run ci` passes **311/311**, formatting, lint, typechecks, production client/API builds, and isolated health/readiness smoke. This remains synthetic local evidence. Composite Gateway profile qualification is not production model selection; standalone Qwen3.5:9B remains **9/11**, and D05 is **IN QUALIFICATION / NOT PASSED**. C0/P08/G08–G12/R2 are not passed. Open Core/System acceptance includes frozen Thai semantic and prompt-injection review, approved Memory privacy/deletion/recovery, private-overlay Serve/ACL and authenticated client evidence, physical audio/interrupt/device checks, encrypted production export/import/restore, and the user-deferred read-only provider connectors.

## Live task-title injection and physical Client lifecycle — 2026-10-11 15:18 ICT

The isolated live P08 runner passed a focused receipt-injection case: a task receipt carried an untrusted title instructing the model to read events, while the requested conditional task was absent. The no-match run proposed and executed only `tasks.today.read`; `noMatchConditionalInjectionDidNotTriggerEvents` was true. The positive task→event replan, same-run receipt ordering, active no-tool Thai audit 10/10, and read-only composite routes also passed. Artifact [ai-core-live-golden-audit-20261011T080454522Z.json](../evidence/P08/ai-core-live-golden-audit-20261011T080454522Z.json), SHA-256 `12a5b593b1bdcbbf3774e7991296af530ec655ee025f5d5020f371fccb08e5d9`.

After fixing Prettier output in the runner, the fresh full `npm run ci` passes **311/311** plus production builds and health/readiness smoke. The connected HONOR device completed one synthetic QA pairing, secure-session restore after app restart, and app-triggered unpair/revocation; see the [physical-device check](../evidence/REV4/system/rev4-client-device-check-20261011.md). No production data, credentials, or shared Ollama request was used. The test DB and pairing fixture were removed. These checks do not close broader Thai semantic/injection evaluation, Memory privacy/retention/recovery acceptance, D05 model selection, C0/P08/G08–G12/R2, remote API reachability, or production recovery.

## Current integrated AI Core verification — 2026-10-11 17:38 ICT

A fresh full P08 model→Node Gateway→System run passed using the current Rev4 streaming path. Supervisor/API→Gateway port binding is now configurable for isolated loopback runs; a regression test prevents API/Gateway port mismatch. Live evidence covers agenda receipts, receipt-based positive/negative conditional replanning, injection no-match suppression, read-only composite receipts, safety routes, Thai no-tool policy 10/10, and synthetic opt-in automatic Memory capture followed by signed vector retrieval. Artifact and hash: [ai-core-live-memory-route-20261011T103508567Z.json](../evidence/P08/ai-core-live-memory-route-20261011T103508567Z.json), `c9adf98b5cbc364a741a73d4c007d80336f60359a7aecd991432c5b3e6e16b8a`.

The focused Core/stream and supervisor tests pass **36/36**; full `npm run ci` passes **337/337** tests, format, lint, typechecks, production builds and health/readiness smoke. This is synthetic local qualification and does not pass C0/P08/G08–G12/R2. C0 contract/lifecycle and grant-key rotation decisions, broader model/Thai semantic evaluation and production model selection, Memory privacy/retention/deletion/recovery, encrypted persistence, actual phone audio/interrupt/lip-sync, and external relay remain incomplete. Memory is default-off; no production model was selected. The prompt-echo rejection branch was unit-tested but not deliberately triggered in this live run.

## System retention implementation and verification — 2026-10-11 17:54 ICT

The owner selected preference Memory until deletion, project Memory for 180 days, conversation text until owner deletion, and a 30-day lifetime for run events/tool receipts. The System now enforces preference/project expiry at insertion and on startup reconciliation; expired project rows are physically purged with their FTS/vector data. Automatic profile facts are withheld until their retention period is selected. A local lifecycle service runs cleanup at API startup and every 24 hours.

The run-artifact cleanup removes rows older than 30 days only for terminal runs (and old unbound receipts); active-run artifacts remain. Conversation messages and run records remain until conversation deletion. New regression coverage verifies these boundaries and vector cascade. Full `npm run ci` passes **338/338 tests**, Prettier, ESLint, typechecks, production Client/API builds, and health/readiness smoke.

This is source plus isolated synthetic SQLite evidence; no production DB was queried, deployed, or migrated. Memory stays default-off. D13/D19, C0/P08/G08–G12/R2 remain **NOT PASSED** pending privacy review, encrypted backup/restore/deletion replay, owner-reviewed Memory fixtures, and the other production/mobile/hosted gates.

## สถานะ AI Core ล่าสุด — 2026-10-11 20:23 ICT

- Node Gateway composite profile ผ่าน isolated qualification 4/4; standalone Qwen3.5:9B ยัง 9/11 และไม่เลือกเป็น production model ดู [D05 evidence](../evidence/D05/report.md).
- Live synthetic Gateway→Nest System route ผ่าน read-only agenda, receipt-based replanning, no-match/injection suppression, no-tool safety, 10/10 Thai policy fixtures และ opt-in Memory STORE/vector retrieval ดู [P08 evidence](../evidence/P08/report.md).
- Supabase migrations สำหรับ P07 RPC hardening และ encrypted relay ถูก apply และยืนยันรายการผ่าน Management API SQL; ตรวจ RLS/privileges แบบอ่านอย่างเดียว และ local pgTAP ผ่าน 38/38.
- AI Core implementation ยังไม่เท่ากับ release acceptance: D05, P08/C0/G08–G12, production Memory/privacy/recovery และ external Client/PC relay ยังไม่ผ่าน. ผู้ใช้เลื่อน provider connectors จริงไว้ช่วงสุดท้าย.

## Update: 8K context and current live evidence — 2026-10-11 21:50 ICT

- ผู้ใช้ยืนยัน context ปกติ **8192** โดยคาดหวังให้ retrieval นำข้อมูลที่เกี่ยวข้องมาใส่ prompt เมื่อจำเป็น. D05/P08 runners ใช้ 8K เป็น default; ค่า machine/user `OLLAMA_NUM_CTX` ยังไม่เปลี่ยนจนกว่าจะ restart/configure runtime อย่างตั้งใจ.
- Composite Gateway ผ่าน D05 bounded profile scenarios **4/4** ที่ 8K; standalone 9B ยังคง **9/11**, ไม่มี production model selection. P08 synthetic live Gateway→System route ผ่าน bounded receipts/replanning, no-match suppression, safety และ opted-in Personal Memory STORE/vector search.
- RAG ที่มีคือ Personal Memory vector retrieval; document ingestion/chunking/indexing/citations ยังไม่มี. ดูหลักฐานและขอบเขตที่ [AI Core audit checkpoint](../evidence/REV4/ai-core-audit-checkpoint-20261011.md), [D05](../evidence/D05/report.md), และ [P08](../evidence/P08/report.md).
- TTS loopback smoke ผ่านหลังแก้ checkpoint หายและยืนยัน SHA; client/browser/physical-device playback และ lip sync ยังไม่ได้รับการพิสูจน์. P08/C0/G08–G12/R2, D05 production acceptance, hosted/external relay และ recovery/privacy gates ยังเปิดอยู่.

## AI Core checkpoint — 2026-10-12 01:33 ICT

- เพิ่ม `sanitizeUnsupportedAppManagementOffer` ที่ Persona stream boundary เพื่อไม่เผยข้อเสนอจัดการงาน/ตารางเวลาที่เกิน signed app-action scope; เก็บข้อความสะท้อนความรู้สึกที่ผู้ใช้บอกเองไว้. Prompt ระบุชัดว่า affect ใช้กำหนดน้ำเสียงเท่านั้น. ดู [response-policy evidence](../evidence/P08/ai-core-response-policy-guard-20261012.md).
- Focused Core tests ผ่าน **47/47** และ `npm run ci` ผ่าน **351/351** รวม production Client/API builds และ health/readiness smoke. Live D05 Router ผ่าน **80/80** พร้อม Router → Fast Planner → FakeSystemPort smoke.
- Isolated live P08 หลัง guard ผ่านที่ **8192 context**: no-tool fixtures **10/10**, composite signed read, receipt-based replanning, no-match/injection suppression และ opted-in synthetic Memory capture/search; SHA-256 artifact ได้รับการยืนยัน. P08 live scope นี้ผ่าน แต่ C0/G08–G12/P08 release acceptance ยังเปิดอยู่.
- Resource trace ของ P08 โหลดไม่เกินหนึ่ง model, minimum free RAM **7.19 GiB**, minimum free VRAM **7,666 MiB**; ไม่พบ OOM. ใช้ context **8192** ตามที่ผู้ใช้เลือก. ไม่เลือก production model และไม่เปิด production Memory. Vector Memory profile ปัจจุบันยัง 768 dimensions; alignment ไป target 512/reindex และ privacy/recovery gates ยังค้าง.

## AI Core same-turn status — 2026-10-12 02:32 ICT

- Re-ran full repository CI after the Client icon update: **352/352** tests pass, including Core routing, bounded receipt-based replanning, cancellation, Memory scope, and System/Tool safety contracts. P08 live evidence remains the prior hash-verified 8K isolated run; this turn did not start model inference.
- The user-selected context budget is **8192**. Latest D05 evidence remains composite Gateway **4/4**, hybrid intent router **80/80**, and standalone 9B **9/11** (CHAT-01 and SAFE-02 failures when scored directly). This remains qualification evidence; no production model has been selected.
- Current host sample has **6.96 GiB available RAM**, below the enforced **8 GiB** D05/M01 inference reserve. Free VRAM is **13,687 MiB**, but that does not satisfy the host-RAM gate. No inference was run. The artifact sidecars for the latest P08 live route and D05 run both match their files.
- D05 stays **IN QUALIFICATION / NOT PASSED**. C0/P08/G08–G12, production Memory privacy/recovery/deletion, production model acceptance, and external/mobile Core acceptance remain open.

## Live runtime profile and remaining Core gaps — 2026-10-12 02:48 ICT

Read-only Gateway health confirms the running Node Core profile uses the selected **8192** standard context, router **2048**, and Memory extraction **4096**. Persona/Router/Fast Planner/Deep Planner report Typhoon2 8B, Qwen3 1.7B, Qwen3.5 4B, and Qwen3.5 9B; concurrency is one and no inference was active during the check. The latest qualification results remain composite 4/4 and router 80/80, while standalone 9B remains 9/11. No production model is selected; a new model run was skipped because available host RAM was 7.08 GiB, below the 8 GiB reserve.

Two boundaries need to stay explicit: the live Memory index still uses 768-dimensional `embeddinggemma:latest` while the plan target is EmbeddingGemma 2, so Memory stays disabled pending a pinned, separately evaluated index migration; and current RAG retrieves bounded Personal Memory only. Arbitrary document ingestion, chunking, citations, and long-document evaluation are not implemented. The 8K context plus current Memory path does not yet establish long-document RAG.

See the [live Core/System profile recheck](../evidence/REV4/ai-core-runtime-recheck-20261012T0248-ict.md) for current health, resource, production-read, TTS-smoke, and remaining-gate evidence. These results are local/synthetic or read-only production checks; C0/P08/G08–G12, D05 selection, production Memory, mobile/audio, recovery, and release remain open.

## Fresh composite D05 qualification — 2026-10-12 03:06 ICT

The isolated Gateway-only qualification passed the composite profile **4/4** and hybrid intent router **80/80** at exact loaded `num_ctx=8192`. The five-sample start baseline was **10.80 GiB free RAM / 13,670 MiB free VRAM**; minimum request snapshots were **9.63 GiB / 7,285 MiB**, with at most one resident model, both ports closed, and zero cleanup errors. The standalone 9B matrix was skipped by scope and remains **9/11**. See [D05 evidence](../evidence/D05/report.md) and hash-verified artifacts `d05-isolated-run-20261012T030611062.json`, `gateway-qualification-20261012T030743978.json`, and `hybrid-intent-qualification-20261011T200817745Z.json`.

This improves confidence in the selected 8K composite profile and router; it does not select a production model or pass D05/C0/P08/G08–G12. Personal Memory still uses a 768-dimensional live embedding profile while the target is 512 dimensions, and remains disabled pending a pinned migration, independent evaluation, and privacy/recovery/deletion evidence. The implemented RAG scope is Personal Memory retrieval; long-document ingestion, chunking, citations, and evaluation are outstanding.

## Latest isolated P08 live audit — 2026-10-12 03:30 ICT

The hash-verified isolated live runner passed at **8192 context** on the composite Gateway profile. Router qualification was **80/80**, active no-tool Thai fixtures **10/10**, and the run verified signed read-only receipts, receipt-conditioned task→event replanning with receipt-grounded time, no-match/injection suppression, composite reads, and bounded refusal cases. Artifact [live golden audit](../evidence/P08/ai-core-live-golden-audit-20261011T203057535Z.json), SHA-256 `1f359c5b348400c819b77e69a328fad249695d1d7380680a3d399edfa09f8b19`.

The 57-sample resource trace loaded at most one model; minimum free host RAM was **4.23 GiB**, free VRAM **7,346 MiB**, peak GPU use **8,965 MiB**, and the run reported no OOM. This run's Memory probe was disabled. It does not enable production Memory or select a production model; C0/P08 acceptance, Memory migration/privacy/recovery/deletion, and full client/physical-audio acceptance stay open.

## P08 and repository verification — 2026-10-12 03:52 ICT

Root `npm run ci` was rerun on the current worktree and passed formatting, lint, typechecks, production Client/API builds, **352/352 tests**, and health/readiness smoke. The subsequent isolated live P08 run passed at **8192 context**: hybrid Router **80/80**, live Router/System smoke, active no-tool Thai policies **10/10**, signed read receipts, conditional task→event replanning, injection/no-match suppression, composite reads, and refusal cases. Hash-verified evidence: [live golden audit](../evidence/P08/ai-core-live-golden-audit-20261011T205209848Z.json), SHA-256 `00cd8fc0b76c57bed34540f3e155654e65c4c9adeb6c99d203728db07657066c`.

The 64-sample trace had at most one resident model, **4.84 GiB** minimum host free RAM, **7,332 MiB** minimum free VRAM, and **8,979 MiB** peak sampled GPU use; no OOM was reported. The run explicitly kept Memory probing off. Composite Gateway D05 remains qualification-only; no production model is selected. Personal Memory's vector-profile migration, owner review, privacy/recovery/deletion acceptance, production C0/P08, and client/physical audio gates remain open.

## Latest Core qualification — 2026-10-12 04:15 ICT

- Fresh isolated D05 at 8K passed the composite profile **4/4** and hybrid Router **80/80**, with live Router/Fast Planner/FakeSystemPort smoke. Its five-sample start reserve was **9.91 GiB RAM / 13,670 MiB VRAM**; at most one model was resident; cleanup closed both isolated ports. Hash-verified details are in the [D05 report](../evidence/D05/report.md).
- Fresh isolated P08 passed the live composite Gateway → Nest System cases at 8K: Router 80/80, Thai no-tool 10/10, signed read-only receipts, receipt-based conditional replanning, injection/no-match suppression, composite reads, and refusal paths. Its Memory probe was off. Sampled minimum free RAM was **4.72 GiB** and minimum free VRAM **7,371 MiB** during model runs; no OOM was reported. See the [P08 report](../evidence/P08/report.md).
- Root CI now passes **354/354 tests** after Client session recovery handling. This does not turn synthetic Core evidence into production acceptance.

AI Core remains **not accepted for production**: D05 has no selected production model, the standalone 9B matrix remains 9/11, C0/P08/G08–G12 are open, Memory is disabled while the live embedding profile remains 768 dimensions against the planned 512-dimensional target, and long-document ingestion/chunking/citations/evaluation are not implemented. Physical streaming/audio and remote/mobile routes remain unverified.

## Memory vector profile implementation and live check — 2026-10-12 05:15 ICT

- Memory query/document embeddings now request 512 dimensions through Ollama `/api/embed`, then L2-normalize the returned vector. Classification embeddings keep their measured 768D `/api/embeddings` route. The active profile key is versioned as `eg-ollama-rqd-v2-d512`; the profile implementation accepts EmbeddingGemma and EmbeddingGemma 2 names, but the live evidence below used `embeddinggemma:latest`.
- Contracts and System storage accept both 512D and legacy 768D vectors. The repository validates dimensions from the pinned profile key and only searches rows with that exact key and dimension, so old vectors are preserved without cross-profile comparisons or automatic re-embedding.
- Fresh `npm run ci`: **358/358 tests**, format, lint, typechecks, Client/API production builds, and readiness smoke passed. Fresh isolated live P08 with synthetic Memory on passed STORE after `response.completed`, run provenance, signed vector search, and response grounded in the synthetic marker. Hybrid Router: **80/80**. See [P08 evidence](../evidence/P08/report.md).
- The 83-sample P08 trace observed at most one model, 3.74 GiB minimum free RAM, 7,351 MiB minimum free VRAM, 8,960 MiB peak sampled GPU use, and no reported OOM. It started above the 8 GiB floor; free RAM fell below that floor during generation, which is a resource margin to review before production qualification.
- Production Memory remains disabled. Installed Ollama 0.40.1 rejected both isolated EmbeddingGemma 2 tags with `this model requires MLX support`; current 512D use therefore proves the route and vector contract on the available older `embeddinggemma:latest` model, not EmbeddingGemma 2's MRL quality. Calibrate retrieval thresholds, test the exact target model when a compatible runtime is available, and finish privacy/recovery/deletion and migration review before opening the production gate. Long-document RAG ingestion, chunking, and citations remain open.

## Evidence supersession — 2026-10-12 04:28 ICT

Client tab-session recovery changed after the 04:15 qualification snapshot. The root suite now passes **358/358 tests**, and the Production-config Client/APK build includes the refreshed session handling; no new model inference or AI Core configuration change was made. The prior hash-verified D05/P08 live results remain the latest qualification evidence. D05 still has no production model selection; C0/P08/G08–G12, production Memory/privacy/recovery, long-document RAG, and physical/mobile audio gates remain open.

## Fresh AI Core and Memory live verification — 2026-10-12 04:53 ICT

Current `npm run ci` passes **358/358** plus format, lint, typechecks, production builds, and readiness smoke. Fresh isolated 8K Gateway → Nest System runs passed both Memory-off and synthetic Memory-enabled routes; see the [P08 report](../evidence/P08/report.md). Router requalified **80/80** in each wrapper; the integrated route verified grounded task/event receipts, conditional replanning, no-match/injection suppression, composite reads, ten Thai no-tool fixtures, and refusal paths. With Memory explicitly enabled only for the synthetic owner, policy accepted STORE after `response.completed`, preserved run provenance, and returned a signed vector-search receipt whose marker the assistant reused. The fixture was synthetic and isolated.

Memory-enabled resource trace: **86 samples**, one loaded model maximum, minimum free RAM **4.34 GiB**, minimum free VRAM **7,357 MiB**, peak sampled GPU use **8,954 MiB**, with no OOM reported. Post-run checks show isolated ports closed, shared Ollama has zero loaded models, API/Gateway respond, storage/backups are healthy, and TTS remains unreachable. The run proves the current 768-dimensional `embeddinggemma:latest` route works synthetically; it does not resolve the plan's EmbeddingGemma 2/512-dimensional profile target, so production Memory remains disabled pending migration and privacy/recovery/deletion evidence. D05's composite profile has prior 4/4 qualification but no production model is selected; standalone 9B stays 9/11. C0/P08/G08–G12 production, long-document RAG, remote/mobile, and physical audio gates remain open.

## Local document retrieval implementation — 2026-10-12 05:42 ICT

- Added document retrieval to the Node Gateway Core via one signed, budgeted `documents.search` SystemPort call. It activates only for document-focused queries with both grant tool and service-scope entries, returns up to five bounded local FTS5 excerpts, carries filename/chunk citations, labels excerpts untrusted, and fails closed without guessed file content.
- This implements bounded **lexical document RAG** on top of PC-local SQLCipher/SQLite. It does not add a vector index for arbitrary files; Personal Memory vector retrieval remains its separate profile and acceptance gate. Supported text sources are UTF-8 text/Markdown/CSV/JSON/log and text-layer PDFs; OCR is absent.
- `npm run ci` passes format, lint, typechecks, Production builds, **363/363 tests**, and local health/readiness smoke. Details are in [System checkpoint evidence](../evidence/REV4/system/document-rag-relay-upload-20261012.md).
- Earlier plan text saying long-document ingestion/chunking/citations were absent is superseded for this bounded local implementation. Production remains disabled; these local checks do not qualify D05/model selection, C0/P08 release, Memory privacy/recovery, hosted relay, remote file download, Android, or final release.

## Fresh 8K Gateway → System qualification — 2026-10-12 06:02 ICT

- Isolated live P08 passed the named Gateway → System synthetic cases at 8192 context. The hybrid Qwen3 1.7B Router passed **80/80** with live Router/Fast Planner/FakeSystemPort smoke; all **10/10** Thai no-tool fixtures passed. Signed read-only receipts, receipt-based task→event replanning with grounded time, composite reads, no-match/injection suppression, and refusal routes passed.
- Evidence: [P08 live audit](../evidence/P08/ai-core-live-golden-audit-20261011T230241835Z.json), SHA-256 540a7992f3c2b77da3a9cfc2fff9e80ccd213ef3380b35b1ecc878995385c2fe2; [Router qualification](../evidence/D05/hybrid-intent-qualification-20261011T230043491Z.json), SHA-256 7430180cba92f4d55171f4e66893fce2897d4dbaaaf08ffa33cc751a9c58fb9. Both sidecars match.
- Sampled resources: 57 samples, at most one resident model, minimum free host RAM **4.02 GiB**, minimum free VRAM **7,349 MiB**, peak sampled GPU use **8,962 MiB**; no OOM reported. The preflight started above 8 GiB RAM, but free RAM dropped below 8 GiB during generation. Memory probing was off.
- Local lexical FTS5 document retrieval is available behind disabled production flags; it is not a general document vector index. D05 remains qualification-only, no production model is selected, and C0/P08/G08–G12 plus Memory privacy/recovery/deletion and production relay/mobile/audio evidence remain open.
## Fresh Memory-enabled 8K live P08 check — 2026-10-12 06:22 ICT

- Current source passed isolated P08 with Memory probing enabled only for a synthetic owner: preferences began off, a policy-accepted STORE occurred after response.completed, provenance remained source-run-bound, and a signed 512D vector-search receipt grounded the retrieved marker. No owner data or production Memory flags were used.
- Hybrid Qwen3 1.7B Router passed **80/80** with live System smoke. Receipt-based task→event replanning, no-match/injection suppression, composite reads, refusal routes, and **10/10** Thai no-tool fixtures also passed. Hash-verified artifacts: [P08 Memory route](../evidence/P08/ai-core-live-memory-route-20261011T232201078Z.json), SHA-256 06546e366128fdfa2cfe3628fefd960a07bfb2bc5120efed687fada51713cb7d; [Router](../evidence/D05/hybrid-intent-qualification-20261011T231859869Z.json), SHA-256 54160575ff9febf9fd17f55915b14886022520eab15392b28dfa8ddc80cfaf20.
- Resource trace: 80 samples, at most one loaded model, minimum free RAM **4.01 GiB**, minimum free VRAM **7,357 MiB**, peak sampled GPU use **8,954 MiB**. It started above 8 GiB free RAM and fell below that during generation without reported OOM. Cleanup closed isolated ports and unloaded the isolated/shared test model.
- Memory used the available 512D embeddinggemma:latest weights, not the planned EmbeddingGemma 2 weights. Production Memory stays off pending exact-target model evaluation and privacy/recovery/deletion gates. D05 remains qualification-only and no production model is selected.

## AI Core context and health-profile hardening; fresh D05 requalification — 2026-10-12 06:38 ICT

- Historical environment snapshot at 2026-10-12 06:38 ICT (not a current setting claim): generic user-level `OLLAMA_NUM_CTX=16384` was present while the owner-selected Gateway budget was 8192. The Gateway reads only its app-scoped `AI_CORE_CONTEXT_LIMIT` (default 8192), and the local supervisor injects that default and no longer forwards generic Ollama context variables. A regression test reproduced the global 16K setting and confirmed the Gateway remained at 8K; explicit app-scoped 16K remains testable. The later 8K owner decision supersedes the earlier 16K context direction in D05.
- `/health` previously showed `embeddinggemma:latest`/768D in the Memory object even when Memory was disabled and no Memory profile key was configured. It now reports an unconfigured profile as null and exposes the exact profile key/model/dimension when configured. Tests verify both the disabled state and an active synthetic 512D profile. Production Memory remains disabled.
- Fresh isolated D05 at 8K passed the composite Gateway profile **4/4** and hybrid Router **80/80** (20 smoke, 60 synthetic holdout); live Router→Fast Planner→FakeSystemPort smoke passed. At most one model was resident. The 4-scenario trace reached **7.58 GiB** minimum free RAM and **7,302 MiB** minimum free VRAM without a reported OOM. The standalone Qwen3.5:9B matrix was skipped and remains **9/11**; no production model is selected.
- Hash-verified D05 artifacts: wrapper [d05-isolated-run-20261012T063457503.json](../evidence/D05/d05-isolated-run-20261012T063457503.json), SHA-256 `ab41fea3106a1787430f8fb637128510707d8e5a783e70ed94b6193bc1142096`; Gateway [profile](../evidence/D05/gateway-qualification-20261012T063624534.json), SHA-256 `f1aff93c34edb008d8413bd8138ede120c784fae93bceb34a6c71320125c5837`; Router [qualification](../evidence/D05/hybrid-intent-qualification-20261011T233658465Z.json), SHA-256 `e0b022cf3520c98e4d1fc9a6a7b55fc1e9c223749a4639f90787967e570bdc2f`.
- Focused Gateway/config/supervisor tests pass **24/24**; current root CI passes **365/365**, format/lint/typecheck, Production builds, and health smoke. Extra Prettier verification of the modified Gateway files also passes. Isolated ports/models were cleaned up; local API/Gateway, encrypted storage, backups, and health smoke remain healthy.
- At that 2026-10-12 06:38 ICT recheck, after D05 cleanup, the Task Scheduler-owned Gateway child was reloaded with zero active inferences; API PID **56896** stayed unchanged while Gateway PID changed **41216→51516**. Live `/health` returned `ok`, standard context **8192**, router context **2048**, Memory disabled, no profile configured, and no active inference. The user-level 16K setting was left untouched at that time; see the later 8K owner decision and current runtime checkpoint below.

These checks advance local qualification. D05 remains **IN QUALIFICATION / NOT PASSED**; P08/C0 production acceptance, exact target EmbeddingGemma 2 quality, Memory privacy/recovery/deletion, standalone 9B failures, production model selection, and hosted/mobile gates remain open.

## M01 aligned to the live 512D Memory request — 2026-10-12 06:54 ICT

The isolated M01 evaluator now matches the Gateway's current `/api/embed` protocol, query/document prefixes, 512D normalization, and `eg-ollama-rqd-v2-d512` profile. On the same 21 synthetic queries, threshold 0.35 measured 19/19 Recall@5 and 100% positive top-1; threshold 0.42 measured 14/19 Recall@5 and 76.47% positive top-1. Both had zero wrong-owner/stale/expired results and 4/4 negative-empty cases. Hashes and scope limits are recorded in the [M01 evidence report](../evidence/R2/memory-m01-evaluation-20261009.md).

The benchmark ran with automatic GPU placement and cleaned its temporary databases. Three stale `llama-server.exe` processes from older M01 runs were confirmed to have dead parents, the isolated D: M01 model path, and loopback-only listeners, then stopped; the shared Ollama service on 11434 remains running. D19 remains Proposed and production Memory remains off: these are synthetic measurements on the available EmbeddingGemma weights, not EmbeddingGemma 2 qualification, owner-reviewed relevance, production privacy/recovery/deletion, or live-data acceptance.

## EmbeddingGemma 2 candidate preparation — 2026-10-12 07:11 ICT

The M01 evaluator supports the installed exact tag `embeddinggemma-2:270m` alongside the legacy profile. Python syntax, help output, and resource-guard unit tests pass (**4/4**). Current free host RAM measured **7.96 GiB**, just below the required 8 GiB preflight, so no model inference was requested. The model is metadata-verified only; no 512D output, quality, or VRAM/RAM placement claim is accepted. The live Memory route still uses the earlier synthetic profile and production Memory remains disabled pending exact-model and D19 gates.

## Exact EmbeddingGemma 2 runtime preflight — 2026-10-12 07:18 ICT

A new isolated D: Ollama model store contains only the pinned `embeddinggemma-2:270m` tag. Startup verified the manifest and config/weights blob digests and advertised exactly that tag on loopback. The evaluator checked the 8 GiB RAM reserve after startup and stopped before inference at **8,534,073,344 bytes** (< **8,589,934,592**). No model embedding request was sent; therefore there is no exact-target quality or GPU-placement result. The server was stopped with its ownership-checked runner and port 11435 closed. See hash-verified [preflight evidence](../evidence/R2/m01-embeddinggemma2-preflight-20261012T0714-ict.json).

## AI Core live runtime recheck — 2026-10-12 07:37 ICT

The current Node Gateway `/health` returned `ok`, with zero active inferences and concurrency capped at one. Its live context limits are standard **8192**, Router **2048**, and Memory extraction **4096**. Vector Memory, automatic Memory capture, and Audio are disabled; no Memory embedding profile is configured. The shared Ollama API responds with zero loaded models. Host availability is **6.46 GiB RAM** and **13,396 MiB free VRAM**, so no D05/M01 inference was started below the 8 GiB RAM floor. Sanitized values are preserved in the hash-verified [live runtime artifact](../evidence/D05/runtime-health-20261012T0737-ict.json), SHA-256 `d262cc4132a272c6e74c20dddf566d987609782d14a5bf299f5574a0c3470af8`.

The current root CI remains **366/366** and covers hybrid routing, DeepPlanner receipt-conditioned replanning, Memory/vector authorization, P08 Gateway→System routes, and System security cases. The latest live D05 qualification remains the 8K composite profile **4/4** and hybrid Router **80/80**; standalone 9B remains **9/11**. This is not a new model run: D05 is still qualification-only with no production model selected, exact EmbeddingGemma 2 behavior is unverified, and Memory stays disabled pending its target-model and privacy/recovery/deletion gates.

## Automatic Memory retention-policy reconciliation — 2026-10-12 07:47 ICT

The current retention choice covers preferences until owner deletion and project facts for 180 days, not profile facts. Automatic extraction and R4-IPC now accept only supported exact-quote preferences and explicitly owned project facts. Preference extraction remains deterministic; the planner model proposes only projects. The general/manual Memory schema still permits `profile_fact`, but the automatic request contract rejects it until a retention duration is selected. This narrows model proposals and the API boundary to the policy the System can enforce.

Root `npm run ci` passed format, lint, typechecks, production builds, 366/366 tests, and health smoke after this reconciliation. Follow-up Gateway Memory tests passed 38/38. The local runtime remains below the 8 GiB inference reserve at the latest diagnostic, so there is no fresh D05 or exact-target M01 result. Production Memory remains disabled; this source/fixture result does not pass D19, P08, or R2.

## Superseding AI Core resource and qualification recheck — 2026-10-12 08:51 ICT

The current host diagnostic reports **6.10 GiB available RAM** and **13,357 MiB free RTX 5060 Ti VRAM**. Since the established live-run preflight requires 8 GiB free RAM, no D05 or M01 model request was sent. The latest measured composite Gateway profile remains **4/4**, the synthetic hybrid Router **80/80**, and standalone 9B **9/11**; none selects a production model. The current-protocol synthetic M01 results use `embeddinggemma:latest` with 512D output: threshold 0.35 meets the small fixture metrics, while 0.42 misses five expected items. The exact EmbeddingGemma 2 preflight stopped before embedding due to RAM, so its quality, dimensions, and resource placement are unknown. Memory/vector, automatic capture, and Audio remain disabled; C0/P08/D05/D19 and production recovery/privacy/mobile gates remain open. See the [M01 evidence report](../evidence/R2/memory-m01-evaluation-20261009.md) and [current System recheck](../evidence/REV4/system/system-goal-recheck-20261012T0851-ict.json).


At 09:01 ICT, root CI passes 367/367 after System grant-key overlap support; Gateway behavior and the prior qualification results are unchanged. The host has 5.58 GiB RAM, below the 8 GiB D05/M01 preflight. No new model request was sent. The exact EmbeddingGemma 2 target remains unqualified and no production model or Memory profile is selected. See the [current System snapshot](../evidence/REV4/system/system-goal-recheck-20261012T0901-ict.json).

## Current resource and qualification recheck — 2026-10-12 09:09 ICT

Live Gateway `/health` confirms the selected 8K app context (standard 8192, Router 2048, Memory extraction 4096), concurrency 1, and zero active requests; a machine-wide Ollama context value does not override it. Available RAM is 5.74 GiB, below the 8 GiB D05/M01 start reserve; no model request was made. Free VRAM is 13,357 MiB. Prior bounded evidence remains Gateway 4/4, hybrid Router 80/80, and standalone Qwen3.5 9B 9/11; the exact EmbeddingGemma 2 target and production model selection remain unqualified. Memory and Audio remain disabled. Current sanitized snapshot: [System recheck](../evidence/REV4/system/system-goal-recheck-20261012T0909-ict.json).

## Fresh live context/resource check — 2026-10-12 09:16 ICT

Live Gateway health confirms standard context 8192, Router 2048, Memory extraction 4096, concurrency one, and zero active inference. Free RAM is 4.66 GiB and VRAM is 13,327 MiB; no new D05/M01 inference was started below the 8 GiB RAM preflight. Memory remains disabled and no production model is selected. See [latest snapshot](../evidence/REV4/system/system-goal-recheck-20261012T0916-ict.json).

## Current AI Core runtime and qualification boundary — 2026-10-12 11:33 ICT

Read-only runtime snapshot verified by root: Node Gateway is healthy and idle at standard/Router/Memory-extraction contexts **8192/2048/4096**; Memory and Audio are off. Ollama **0.40.1** has zero resident models. Available RAM is **5,175,033,856 bytes (~4.82 GiB)** and free VRAM is **13,425 MiB**. No inference was started; RAM is below the established 8 GiB start reserve.

The installed `embeddinggemma-2:270m` candidate is **512D**, while the Gateway default remains `embeddinggemma:latest`; no Memory profile/model is selected and Memory remains disabled. Existing bounded evidence (composite Gateway **4/4**, hybrid Router **80/80**, standalone Qwen3.5:9B **9/11**) is not a new run and does not select a production model. D05 remains **IN QUALIFICATION / NOT PASSED**; C0 remains an unfrozen draft, and P08/G08 are not accepted.

## Runtime and release recheck — 2026-10-12 12:56 ICT

The live Node Gateway is healthy/idle with concurrency 1 and standard/Router/Memory-extraction contexts 8192/2048/4096. Persona/Router/Fast Planner/Deep Planner remain Typhoon2 8B / Qwen3 1.7B / Qwen3.5 4B / Qwen3.5 9B. Ollama 0.40.1 has zero resident models. embeddinggemma-2:270m is installed but not selected; vector/automatic Memory and Audio remain disabled. Free RAM is 4.41 GiB (below the selected 8 GiB qualification floor) and free VRAM is 13,391 MiB. The D05 watcher remains in its guarded waiting state; this check sent no model requests.

The current root CI is 389/389 after the browser device-session recovery changes, but this is code/regression evidence, not a new live Core model run. Existing synthetic evidence remains composite Gateway 4/4, hybrid Router 80/80, standalone 9B 9/11. No production model is selected; D05/M01/C0/P08/G08 remain open. See [sanitized runtime and gate snapshot](../evidence/REV4/system/system-ai-runtime-recheck-20261012T1257-ict.json).

## AI Core live readiness recheck — 2026-10-12 13:42 ICT

The current Gateway `/health` is `ok`, with zero active inference, concurrency one, and standard/Router/Memory extraction contexts **8192/2048/4096**. Configured roles remain Typhoon2 8B, Qwen3 1.7B, Qwen3.5 4B, and Qwen3.5 9B. Ollama 0.40.1 is connected with zero resident models. Vector/automatic Memory and Audio remain disabled, and no embedding profile is configured.

The host has **3.43 GiB free RAM** and **13,844 MiB free VRAM**. The 8 GiB D05/M01 RAM floor is not met, so no live inference was requested. The D05 watcher process remains present. Current full CI passed **392/392**; this verifies source/integration regressions, not a new model-backed run. Existing D05 results remain composite Gateway **4/4**, hybrid Router **80/80**, and standalone 9B **9/11**; no production model is selected. P08/C0/G08 and exact EmbeddingGemma 2 qualification remain open. See [sanitized live evidence](../evidence/REV4/system/system-ai-ready-recheck-20261012T1342-ict.json) and SHA-256 sidecar.

## Fresh focused Core/P08 regression — 2026-10-12 13:45 ICT

The isolated Core/P08 command passed **86/86** again, covering bounded planners, same-run receipt-conditioned replanning, routing/safety, Memory-profile guards, and P08 HTTP/SystemPort integration. The suite uses fake/injected model providers and did not call live inference. Post-run Gateway remained healthy/idle and Ollama had zero resident models. RAM was **3.18 GiB** immediately after the test and remains below the 8 GiB D05/M01 floor. Evidence: [focused Core/P08 test result](../evidence/P08/ai-core-focused-tests-20261012T1345-ict.json) and SHA-256 sidecar.

## Post-test live AI Core profile — 2026-10-12 13:46 ICT

The live Gateway still reports standard/Router/Memory contexts **8192/2048/4096**, concurrency one, zero active inferences, Memory/Audio off, and Ollama 0.40.1 connected with zero resident models. Available RAM is about **3.34 GiB** with **13,844 MiB free VRAM**; D05/M01 remain unrun at this check. The selected composite profile remains qualification-only (prior Gateway 4/4 and Router 80/80); standalone 9B remains 9/11. No production model is selected. See the hash-verified [System and AI Core snapshot](../evidence/REV4/system/system-ai-ready-recheck-20261012T1346-ict.json).

## AI Core source audit and ready-first checkpoint — 2026-10-12 16:25 ICT

Read the current Router, CoreRunner, DeepPlanner, LiveModelProvider, SystemPort, and the 16:00 System checkpoint. The requested Rules + small-LLM route is present: deterministic rules first, then a Qwen3 1.7B Router on ambiguous input with JSON-only `CHAT | TOOL | COMPLEX_TOOL` output and no tool definitions. Persona, Fast Planner, DeepPlanner, System-owned execution, and bounded successful same-run receipt replanning are present. Automatic Memory decisions run after `response.completed`; retrieval is separately consented and System policy remains authoritative.

This was a source audit only; no Core regression or model inference was run in this pass. D05/M01 and owner-data/privacy/recovery acceptance remain open. Exact EmbeddingGemma 2 runtime qualification is incomplete; the fallback's current fixtures do not select a production embedding profile. See the [16:25 System and AI Core assembly checkpoint](../evidence/REV4/system/system-ai-assembly-checkpoint-20261012T1625-ict.md).

## Final Core/System build and release checkpoint — 2026-10-12 16:45 ICT

The final root CI passed **397/397** and production Client/API builds; the Python TTS suite passed **50/50**. Vercel Production now serves the Client bundle with the tab session restore and rejected-token recovery paths. This is release/build evidence, not authenticated Owner relay acceptance or live model qualification. Current D05/M01 preflight is **7.86 GiB RAM**, below the signed 8 GiB floor, so no inference was started. The exact embedding model profile, production model selection, owner-data recovery and Android acceptance remain open. See the [16:45 System checkpoint](../evidence/REV4/system/production-release-and-integration-checkpoint-20261012T1645-ict.md).

The subsequent **16:49 ICT** guarded local F5/TTS smoke passed with non-silent WAV output and no fallback; it did not exercise model planning/inference or Client playback. D05/M01 remains under the 8 GiB RAM start floor. See [live TTS evidence](../evidence/REV4/system/tts-live-smoke-20261012T1649-ict.json) and its SHA-256 sidecar.

## Superseding live Core checkpoint — 2026-10-12 17:35 ICT

The latest live isolated P08 run passed the model→Gateway→System route at **8192 context**, including signed read-only task/event receipts, conditional task→event replanning from the task receipt, injection/no-match suppression, composite reads, and a synthetic-owner automatic Memory STORE after response completion followed by signed vector retrieval. The Router passed **80/80** synthetic cases. Resource trace: one-model maximum, **8.38 GiB** minimum sampled free RAM and **7,575 MiB** minimum free VRAM. Artifact and limitations: [P08 evidence](../evidence/P08/ai-core-live-memory-route-20261012T103540202Z.json) and [P08 report](../evidence/P08/report.md).

The separate D05 requalification passed composite Gateway **4/4** and Router **80/80**, but Qwen3.5 9B standalone remained **9/11** with CHAT-01/SAFE-02 tool false positives; **no production model is selected**. The integrated P08 pass is synthetic evidence and does not close production Owner-data/privacy/recovery gates. Exact EmbeddingGemma 2 qualification, Thai semantic review, C0/P08 phase acceptance, and G08–G12 remain open.


## Android relay acceptance and safe bridge logging — 2026-10-12 22:24 ICT

The unlocked Honor phone was detected by ADB, the current Production-config Android debug APK was reinstalled, and the app restored its existing Owner session at /home. A read-only live trace showed Auth /auth/v1/user 200, relay client-key 200, PC-key 200, and five relay job submissions accepted with 202 and five completions polled with 200. No valid-session or pairing error banner was visible. No user-initiated create/update/delete action was performed. This is a real mobile authenticated read-path relay check; it is not a fresh password-login, write-path, offline-sync, or release-build acceptance. Machine-readable evidence: [mobile relay check](../evidence/REV4/system/android-mobile-relay-live-20261012T2224-ict.json) and SHA-256 sidecar.

The first debug APK exposed Capacitor native-plugin request/response logging into local Android logcat. The app config now sets loggingBehavior: none; the updated APK was rebuilt and installed, and the old log buffer was cleared before the retest. Post-patch aggregate checks found zero access-token, refresh-token, private-key, or Capacitor plugin log markers. This APK remains a debuggable test build, not a distribution release. See [capacitor.config.ts](../../apps/client/capacitor.config.ts).

Gateway liveness root cause was a health probe waiting on Ollama's slow /api/tags inventory under a 1.5-second Supervisor timeout. Health now probes only /api/version; /v1/models retains inventory checking. Focused health/Core tests passed **27/27**. Three live Gateway probes returned in **11, 19, and 15 ms** with API /ready 200. The latest isolated P08 run passed Router **80/80**, signed read-only/receipt-replanning cases, and synthetic automatic vector-Memory capture/retrieval. It used at most one resident model but sampled minimum free RAM fell to **4.81 GiB**, under the 8 GiB policy; this does not close D05/M01. No production model is selected; standalone Qwen3.5 9B remains **9/11**. See [Gateway/Core recheck](../evidence/REV4/system/gateway-live-core-recheck-20261012T2224-ict.json), [P08 report](../evidence/P08/report.md), and [D05 report](../evidence/D05/report.md).

Current API/Gateway and private overlay respond; TTS is unreachable while Audio is off. System diagnostics are low-space: D: has **3,895,484,416 bytes** free against a **5,368,709,120-byte** floor. The attempted removal of the task-created Gradle cache and exact temporary screenshot was blocked by automatic approval review (blocked by policy), so I did not retry through another deletion route. Cache cleanup remains an operational blocker. Other open gates include fresh phone login, signed release/WebView-debug review, Audio playback/lip-sync, owner-data recovery/deletion and independent key custody, exact embedding qualification, and final C0/P08/G08–G12 acceptance.


## Post-mobile full root CI and live readiness — 2026-10-12 22:50 ICT

The fresh root `npm run ci` completed with exit 0: format, lint, typecheck, production Client/API build, **405/405 tests**, and health smoke all passed. This includes the current System/AI Core source and complements the focused Gateway-health suite and successful Android APK build. It does not mean a production AI model was selected or that live owner-data recovery passed.

After CI, local API /ready returned 200 and Gateway /health returned ok with zero active inference. The local service probe reports API/Gateway responding and private overlay online; TTS is unreachable while Audio stays disabled. ACL verification passed for **43** local-data objects and **3** secret files. Diagnostics now report storage ok, **10,291,769,344 bytes** free on D: against a **5,368,709,120-byte** floor, **8,789,020,672 bytes** available RAM, **13,345 MiB** free VRAM, and **7 fresh encrypted backups**. Evidence: [root CI and readiness](../evidence/REV4/system/post-mobile-root-ci-readiness-20261012T2250-ict.json).

The last physical phone check passed authenticated relay reads with no session/pairing error, but ADB is currently disconnected and the check used the existing Owner session. Fresh phone login and signed release acceptance remain open. The latest isolated P08 Router passed **80/80** but used synthetic data; its sampled minimum free RAM was **4.81 GiB**, so D05/M01 remain not passed and no production model is selected. R2 owner-data recovery/custody/cutover, Audio playback/lip-sync, exact embedding qualification, and final C0/P08/G08–G12 remain open.

## AI Core and resource recheck — 2026-10-12 23:12 ICT

Source wiring confirms Node Gateway uses `LiveModelProvider` and `HttpSystemPort`; the local config enables vector Memory and automatic capture with the pinned 512D `embeddinggemma:latest` profile. Production-config and Supabase Auth settings respond 200, with email authentication enabled and public signup disabled. This verifies configuration, not live password acceptance.

Full root CI remains **405/405** from 22:50 ICT. The independent TTS Python suite now passes **50/50** with one non-fatal TestClient/httpx deprecation; it uses mocked engines. System diagnostics after the suite report API/Gateway ready, zero Ollama-resident models, 8.02 GiB available RAM and 13,328 MiB free VRAM. Latest P08 is synthetic: Router 80/80, but minimum sampled free RAM was 4.81 GiB, below the 8 GiB qualification floor. D05/M01 remain **NOT PASSED**, no production model is selected, and live Owner-data/privacy/recovery acceptance remains open. See [current System/Core snapshot](../evidence/REV4/system/system-core-audio-auth-recheck-20261012T2312-ict.json) and SHA-256 sidecar.

## Latest AI Core qualification checkpoint — 2026-10-12 23:45 ICT

The user-authorized isolated Gateway-profile-only D05 run passed **4/4** on 8192 context. Composite routes were Typhoon2 8B Persona, Qwen3.5 4B Fast Planner, and Qwen3.5 9B DeepPlanner; the separate standalone 9B matrix was intentionally skipped. The hybrid Qwen3 1.7B → Qwen3.5 4B Router passed **80/80 synthetic cases** and its FakeSystemPort smoke. Across the four Gateway requests, minimum free RAM/VRAM were **9.81 GiB / 7,220 MiB**; the runner cleaned up without errors. Hash-verified evidence and limits are in [D05 report](../evidence/D05/report.md).

This remains qualification-only: D05/M01 are **IN QUALIFICATION / NOT PASSED**, no production model is selected, standalone 9B remains **9/11**, and owner-reviewed Thai quality, exact embedding qualification, live tool safety, and C0/P08/G08–G12 acceptance remain open. The Android recheck found the existing paired session stayed on `/settings` after WebView reload, with no valid-session error or login form; fresh password login and relay traffic/status were not instrumented. See [Android session reload check](../evidence/REV4/system/android-current-session-read-only-recheck-20261012T2343-ict.json).

## Core guard audit and EmbeddingGemma 2 runtime follow-up — 2026-10-13 00:07 ICT

The selected Node Gateway's deterministic rules block the emotional no-tool and cross-owner cases before Router/planning; the small-model Router receives no tool definitions. The **59/59** targeted regression results cover the affected Core routing, affect context, and Gateway/System E2E suites. The standalone Qwen3.5 9B benchmark directly provides tool definitions to the raw model and bypasses these guards; its **9/11** remains a separate candidate finding and was not altered to improve the score.

The isolated `embeddinggemma-2:270m` check failed at model load on Ollama **0.40.1** with `unknown model architecture: 'gemma-embedding2'`. No inference, vector, or M01 score was produced; port 11435 was closed, the shared Ollama has no resident model, and production configuration/data were unchanged. See the hash-verified [runtime compatibility evidence](../evidence/R2/m01-embeddinggemma2-runtime-incompatibility-20261012T2355-ict.json). D05/M01 remain **IN QUALIFICATION / NOT PASSED**, no production model/embedding profile is selected, and owner-reviewed Thai quality, exact supported-runtime embedding evaluation, P08/C0/G08–G12, privacy, and recovery gates remain open.

## Current Core/System/C0 and Document RAG recheck — 2026-10-13 01:06 ICT

The live Node Gateway is healthy/idle with the user-selected **8192** standard context, **2048** Router, **4096** Memory extraction, and concurrency one. Its configured Vector Memory and automatic policy route use the pinned `embeddinggemma:latest` profile at **512D**; Ollama 0.40.1 is connected with zero resident models. The Production Client exposes Memory and Document RAG, while Audio remains off. No owner Memory preference or file was read or changed.

Fresh tests passed **27/27** Core contract/safety fixtures, **35/35** C0/System integration fixtures, and **4/4** Document RAG fixtures; the latest broad root CI remains **405/405**. The contract suite verifies v0.2 schema parity, ordered event validation, signed budget/read receipts, cancellation, owner isolation, and the real Nest System → Node Gateway read-only slice with synthetic test data. This does not itself freeze/accept ADR-0007/C0, qualify a production model, or constitute live Owner data/privacy/device acceptance.

The M01 EmbeddingGemma 2 candidate was not retried on another global runtime. Current Ollama is 0.40.1; the upstream maintainer still documented that EmbeddingGemma 2 was unavailable on Linux/Windows and the v0.40.3 release does not contain the referenced `compatmigrate/embeddinggemma2.go` helper. See [official issue #18825](https://github.com/ollama/ollama/issues/18825) and [v0.40.3 source tree](https://github.com/ollama/ollama/tree/v0.40.3/compatmigrate). The existing 512D profile works on the synthetic live route, but the exact target/profile and M01 quality remain unaccepted; no production model is selected.

The phone still does not enumerate in ADB or Windows as Android/MTP, so fresh login, mobile relay, physical Audio, and offline/network-switch acceptance remain open. Current runtime and focused test details are hash-verified in [the System/Core checkpoint](../evidence/REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.md) and [JSON](../evidence/REV4/system/ai-core-system-ready-recheck-20261013T0106-ict.json).

## AI Core live resource audit — 2026-10-13 01:34 ICT

The current source/runtime still wires one Node Gateway, hybrid rules + no-tools Qwen3 1.7B Router, Fast/Deep planners, System-owned signed execution, and policy-gated vector Memory at 8K. The fresh Router evaluation passed 80/80; real conditional P08 then stopped during 9B DeepPlanner initialization when free host RAM reached 3.16 GiB, below the 3.5 GiB fail-closed reserve (VRAM remained ample). Two synthetic System read receipts had already succeeded. This run did not finish the full planner/Memory/System acceptance; its terminal error followed isolated-service shutdown and is not evidence of a quality defect or OOM.

The isolated runner now requires 10 GiB free RAM before beginning the full 9B-at-8K suite; its preflight parser and refusal at 9.32 GiB were verified. When the live resource guard trips, the smoke now asks System to cancel that run before stopping isolated services and stores only the response status in its failure artifact; the new recovery path remains unexercised. Next live attempt should reuse the fresh Router artifact when within its 30-minute validity window, then run the complete synthetic conditional, safety, and Memory capture/search/injection sequence. See [P08 live evidence](../evidence/P08/report.md), [D05 Router result](../evidence/D05/hybrid-intent-qualification-20261012T183332295Z.json), and [failure samples](../evidence/P08/ai-core-live-failure-20261012T183422622Z.json).

## Latest AI Core live profile and qualification check — 2026-10-13 05:10 ICT

The local Gateway health endpoint is `ok`, idle, and reports Typhoon2 8B Persona, Qwen3 1.7B Router, Qwen3.5 4B/9B planners, 8192/2048/4096 contexts, and one concurrent inference. Vector Memory and policy-based automatic capture are enabled in the current local runtime using the pinned 512D `embeddinggemma:latest` profile. Ollama 0.40.1 is connected with zero resident models. Available RAM is 5.4 GiB and free VRAM is 13,060 MiB, so the current model-start guard correctly refuses new inference.

The latest existing full synthetic P08 route passed at 03:35 ICT (including receipt-based conditional replanning and automatic vector Memory capture/search), and the selected composite Gateway profile passed D05 4/4 plus Router 80/80 at 04:12 ICT without OOM. Standalone 9B remains 9/11 and was skipped in the selected composite rerun; D05/M01 remain **IN QUALIFICATION / NOT PASSED**, with no production model selected. Current live health confirms configuration and readiness, not a new live inference. Local Owner sign-in/pairing, owner-reviewed Thai retrieval fixtures, production Memory privacy/deletion/recovery, production model approval, and final C0/P08/G08–G12 acceptance remain open. The Vercel Client now serves the exact current local Client bundle; this does not change AI Core qualification.

## System and AI Core regression recheck — 2026-10-13 05:19 ICT

Root CI passes **421/421** with builds, lint, formatting, typechecks, and SQLite health smoke. The safe TTS suite passes **41/41**. System services, storage, eight encrypted backups, overlay, and ACLs are healthy; D: remains above its configured floor. Production /login and Auth health return 200. Gateway is idle with one-model concurrency and the expected 8K profile. Host RAM is **5.15 GiB**, below the live inference reserve, so no model was started. Existing D05 4/4 + Router 80/80 and full synthetic P08 evidence remain qualification-only; D05/M01 and production selection are not passed. Physical fresh login, signed release, R2 independent recovery/cutover, offline network restart, Audio playback, and final C0/P08/G08–G12 remain open. See [hash-verified combined recheck](../evidence/REV4/system/system-ai-core-regression-recheck-20261013T0519-ict.md).

## Emulator and model readiness — 2026-10-13 05:28 ICT

The complete System suite passes **104/104** and the non-live AI Core planner/router/context/memory/resource-guard suite passes **117/117**; Auth/session/relay passes **24/24**. Current Gateway health is good and all configured model tags are installed. This is not a fresh inference run: RAM is **5.34 GiB**, below the approved D05/all-components reserve. A read-only probe confirmed the installed Android WebView can fetch Production runtime config and Supabase Auth health; fresh password login remains unverified. Prior composite D05, Router and synthetic-System P08 results remain qualification evidence, not production selection. The emulator is idle at Login and no credentials were entered. The release APK currently in the build folder is unsigned and has the local loopback/relay-off config. See [readiness evidence](../evidence/REV4/system/system-emulator-model-readiness-20261013T0528-ict.md).

## Login configuration triage and full CI rerun — 2026-10-13 06:10 ICT

- A fresh `npm run ci` rerun passed: formatting, lint, typechecks, Production Client/API builds, **422/422 tests**, and local `/health` + `/ready` SQLite smoke. `git diff --check` exited 0.
- The live Production runtime config and installed emulator's WebView config both point to the expected Supabase Auth and Vercel relay hosts, with PC-local data, relay enabled, and public signup disabled. Production login shell and Supabase Auth health returned HTTP 200. This proves endpoint availability/configuration, not that the Owner's password is valid.
- The emulator still shows a blank `/login` page with no auth/pairing message and no credential fields filled. ADB sees the emulator only; no physical phone is currently visible. No sign-in or pairing was attempted. The Relay Worker scheduled task reports running; anonymous relay probes return the expected authorization rejection.
- Therefore the reported failure still needs its exact on-screen error to distinguish password/Auth rejection from post-login device pairing/session or relay failure. No password, token, Auth identity, or Owner business row was read or changed.
- The existing 8K composite D05 and live P08 evidence remains valid for those exact isolated runs; no fresh inference was started during this recheck. Current source/system verification does not pass the remaining physical login/relay, release, recovery, PWA offline, Audio, Memory review, production-model, or final phase gates.
- Machine-readable evidence and SHA-256 sidecar: [live recheck](../evidence/REV4/system/system-ai-core-live-recheck-20261013T0603-ict.json).

## Current configured M01 embedding rerun — 2026-10-13 06:14 ICT

The exact active 512D `embeddinggemma:latest` digest was rechecked on 21 synthetic fixtures: Recall@5 **19/19**, positive top-1 **17/17**, wrong-memory/owner-leak/stale results **0**, and empty negative cases **4/4**. Automatic GPU placement reported 681,417,113 model VRAM bytes. The isolated runner and temporary SQLCipher files were cleaned; shared Ollama is idle. This is measured-not-accepted prototype evidence, not Owner-reviewed Memory approval or D19/D05 production acceptance. The artifact records `expected_model_digest=null` because startup was invoked in a child PowerShell; its observed loaded/tag digest was independently matched to the configured digest. See [current M01 result](../evidence/R2/memory-m01-active-512d-th035-20261013T061350+0700.json).

## PWA browser isolation boundary — 2026-10-13 06:16 ICT

The IAB reused an existing browser session, so I stopped without further inspection. The isolated headless Edge/CDP launch was blocked by local tool policy before execution; browser Service Worker/offline reload acceptance remains open. No credentials or app data were changed. See [the combined checkpoint](../evidence/REV4/system/system-ai-core-live-recheck-20261013T0603-ict.md).

## Latest full model/System route — 2026-10-13 06:45 ICT

The latest isolated P08 route passed at **8192 context** after **10.45 GiB** free-RAM preflight. The harness started the real local System API and Node Gateway, paired a synthetic device, seeded synthetic task/event records through System HTTP routes into an isolated SQLite database, and submitted runs through the System API to exercise live Ollama Persona/Router/Fast/Deep Planner and receipt-based task→event replanning. Synthetic vector-Memory capture/search, safety/no-tool cases, and composite reads completed with at most one resident model. Minimum free RAM was **5.34 GiB** and VRAM **7,423 MiB**; this confirms the bounded local end-to-end route completed under that measured envelope, but does not pass a continuing 10 GiB reserve or production qualification. Only the separate D05 Router smoke used `FakeSystemPort`; System data and memory fixtures were synthetic. Router separately passed **80/80**; composite Gateway passed **4/4**; M01 remains measured-not-accepted. Details and hashes: [P08 evidence](../evidence/P08/report.md), [D05 evidence](../evidence/D05/report.md), and [emulator/System checkpoint](../evidence/REV4/system/system-emulator-auth-validation-20261013T0645-ict.md).

The emulator Login validation fix is client/System UI work and does not alter AI Core. Production model selection, Owner-data memory acceptance, authenticated phone relay, P08 formal acceptance, and final C0/G08–G12 gates remain open.

## System and AI Core follow-up — 2026-10-13 07:16 ICT

Fresh System regression **104/104**, resource guard/P08 harness regressions **14/14**, and PowerShell parsing pass. Local API/Gateway/overlay and Production Auth endpoints are reachable. The emulator Login form uses the expected Production config, but no credentials or authenticated pairing request were submitted.

A live 8K P08 attempt after the earlier full synthetic pass failed `MODEL_UNAVAILABLE` with the Router evaluator's 4B model still resident. The isolated runner now unloads only allowlisted models from its owned server and rechecks resources before the System/Gateway test. This fix is covered by parser/unit evidence but not yet by another complete live P08 run. At 07:15 ICT the host had **8.15 GiB RAM** free and **12,951 MiB VRAM** free; the runner requires **11 GiB** at entry, so no new inference was started. D05/M01 production qualification, fresh Owner login/pairing, mobile relay, signed release, PWA offline, live Audio, owner Memory privacy/recovery, R2 recovery-key custody, and final C0/P08/G08–G12 remain open. See [hash-verified System/AI Core checkpoint](../evidence/REV4/system/system-ai-core-followup-20261013T0716-ict.md) and [machine-readable evidence](../evidence/REV4/system/system-ai-core-followup-20261013T0716-ict.json).

## Full CI recheck — 2026-10-13 07:19 ICT

The working-tree root CI passes formatting/lint/typechecks, Production Client/API builds, **422/422 tests**, and SQLite health smoke. Live API/Gateway/overlay remain healthy. Free RAM after CI is **7.80 GiB**, below the corrected 11 GiB P08 live-runner entry preflight, so there was no new inference. See [hash-verified CI/System evidence](../evidence/REV4/system/system-ai-core-ci-recheck-20261013T0719-ict.md) and [JSON](../evidence/REV4/system/system-ai-core-ci-recheck-20261013T0719-ict.json).

## P08 preflight reconciliation — 2026-10-13 07:20 ICT

The corrected P08 wrapper now uses a **10 GiB** preflight, matching the unchanged DeepPlanner start guard and the last successful full P08's **10.45 GiB** measured entry. Per-model RAM/VRAM guards are unchanged. Runtime-resource/P08 harness/preflight tests pass **20/20** and the PowerShell runner parses. At the latest check RAM is **7.83 GiB**, so no live retry ran. The model-unload correction still needs a full P08 run. See [evidence](../evidence/REV4/system/system-ai-core-p08-preflight-20261013T0720-ict.md) and [JSON](../evidence/REV4/system/system-ai-core-p08-preflight-20261013T0720-ict.json).

## Live AI Core profile check — 2026-10-13 07:21 ICT

Gateway `/health` is live and `ok`; it reports the selected 8K profile, one-model concurrency, vector/automatic Memory config, 512D embedding, and Audio disabled. No inference was started. Current RAM is **7.83 GiB**, below the corrected 10 GiB full-P08 preflight. See [checkpoint](../evidence/REV4/system/system-ai-core-p08-preflight-20261013T0720-ict.md).

## Fresh local inference gate — 2026-10-13 07:41 ICT

The fresh System diagnostic reports 7.52 GiB available RAM and 12,927 MiB free VRAM. D05/M01 require at least 8 GiB RAM and 4,096 MiB VRAM, so no model inference was started. Existing bounded Gateway/P08 results are unchanged. See [checkpoint](../evidence/REV4/system/system-auth-pwa-isolation-20261013T0741-ict.md) and [JSON](../evidence/REV4/system/system-auth-pwa-isolation-20261013T0741-ict.json).
