# Rev4 Migration — SYSTEM: ผลประเมิน repo และแผนสำหรับ Agent S

- วันที่ตรวจ: 2026-10-10 (Asia/Bangkok)
- Workspace: `D:\GF_web_APP`; baseline branch `codex/p05-live2d-loader`
- เอกสารคู่กัน: [AI CORE — Agent A](rev4-ai-core-agent-plan-th.md)
- สถานะ: **ข้อเสนอการย้ายสถาปัตยกรรมและ handoff สำหรับพัฒนา; ยังไม่ใช่การย้ายระบบที่ผ่านการตรวจรับ**
- คำขอครั้งนี้: ตรวจความพร้อม สรุปสิ่งที่เก็บ/เปลี่ยน และสร้างแผนสองไฟล์สำหรับสองเอเจนต์ ไม่ใช่เริ่ม migration, deploy, เปิด tool writes หรือยกเลิก P08 hold

## 1. ข้อสรุปความพร้อม

**เหมาะกับการ refactor โดยเก็บฐานแอปเดิม ไม่จำเป็นต้องเขียนใหม่ทั้ง repo แต่ยังไม่พร้อม cutover ไป Rev4 หรือใช้งาน AI แบบครบวงจรทันที**

ฐาน UI, CRUD, date/time contracts, Live2D และ CharacterController มี implementation และรายงานหลักฐานเดิมให้ใช้ต่อได้ ส่วน local storage ที่เป็น canonical, local session/device pairing, private-network ingress, typed local executor และ plugin runtime ยังต้องสร้างหรือปรับจริง การผ่าน G07 เป็น hosted synthetic queue ไม่ได้พิสูจน์เส้นทาง private-network ของ Rev4

ใช้ระดับต่อไปนี้เพื่อหลีกเลี่ยงเปอร์เซ็นต์ที่ไม่มีฐานวัด: **0** ไม่มี implementation ที่พบ; **1** design; **2** source/prototype บางส่วน; **3** มีหลักฐาน subsystem ในสถาปัตยกรรมเดิม; **4** ผ่าน integrated acceptance ใน Rev4 แล้ว ระดับนี้เป็นความพร้อมของเส้นทางเป้าหมาย ไม่ใช่คะแนนคุณภาพโค้ด

| ส่วน | ระดับ | สิ่งที่มีอยู่ | ช่องว่างก่อนเป็น Rev4 |
|---|---:|---|---|
| Angular/Ionic/Capacitor + Tasks/Calendar/Notes | 3 | Pages, API clients, shared Zod contracts; P02–P04 evidence | เปลี่ยน auth/data adapters และทดสอบ client กับ local API |
| NestJS application API | 3 | CRUD validation, pagination, version conflict, idempotent task create | Controller ผูก Supabase โดยตรง; ต้องแยก repositories/session provider |
| Canonical local DB | 2 | SQLCipher/backup/deletion rehearsal scripts และ schema mapping | ยังไม่มี app DB, production migration/cutover/rollback |
| Local session + device identity | 1 | Supabase auth ใช้งานในฐานเดิม | ยังไม่มี local pairing/session/revocation; tailnet membership ไม่แทน app authorization |
| Private HTTPS ingress | 1 | Blueprint และ local loopback services | ยังไม่ได้พิสูจน์ VPN, certificate, mobile outside-LAN, CORS และ secure-context voice |
| Local typed Tool Executor | 1 | Proposed read-only contract + existing CRUD logic | ยังไม่มี executor ที่ตรวจ grant/owner แล้วอ่าน local DB จริง |
| Plugin/Connector runtime | 0 | มีแนวคิด integration ในเอกสาร; n8n/Node-RED เป็น runtime เดิม | ไม่พบ generic provider registry, capability manifest หรือ secret isolation |
| Live2D + CharacterController | 3 | G05/G06 รายงานปิดแล้ว, lifecycle/fallback/state evidence | ต้อง regression หลังเปลี่ยน auth/transport; streamed speech synchronization ยังไม่ครบ |
| Audio playback/lip sync | 2 | AudioQueue/LipSync source/tests; P05 มี parameter-binding evidence | real streamed TTS → playback → lipsync → barge-in บน Android ยังไม่ผ่าน integrated gate |
| Independent System with AI unavailable | 2 | มีฐาน CRUD และ health แยก AI | ต้องพิสูจน์บน local DB ว่า CRUD/session ไม่ล้มเมื่อ Core/model/TTS หยุด |

ไม่มีส่วนใดได้ระดับ 4 จากการตรวจครั้งนี้ เพราะไม่ได้รัน Rev4 จริง

## 2. ขอบเขตและความน่าเชื่อถือของการตรวจ

ตรวจ inventory Markdown ของโครงการ (ไม่นับ SDK/vendor), เอกสารแผน/ADR/contracts/evidence ที่เกี่ยวข้อง และอ่าน source สำคัญเพื่อยืนยัน coupling ของ API/Auth/Gateway/Persona/Audio ไม่ใช่ full code security audit และไม่ได้รัน CI, model benchmark, restore, VPN หรือ device E2E ใหม่

ไฟล์อ้างอิงที่ผู้ใช้แนบคือ `AI_Personal_Secretary_Local_First_Blueprint_Rev4.md` ขนาด **15,621 bytes / 502 lines**, SHA-256 `18E043D6BCD033801F5746D6F4C48AD9FD8081E19BC8CECDCF1E59E20F93DC2C` อ่านจาก Edge download Temp ตามคำขอ เอกสารจบหลังหัวข้อ **10. Tool Namespace** และข้อความ capability-based namespace จึงไม่มีรายละเอียด section ต่อจากนั้นให้ตรวจ ข้อเสนอ namespace, plugin policy, auth, wire protocol และ gates ในสองไฟล์นี้เป็นรายละเอียดที่เพิ่มเพื่อให้เอเจนต์ทำงานได้ ไม่ใช่ข้อความที่อ้างว่ามีอยู่ครบในไฟล์แนบ

ก่อนเริ่มงานจริงให้ Agent S เก็บ reference ต้นฉบับบน D: หรือผูกกับ hash นี้; อย่าใช้การคงอยู่ของ Temp เป็น dependency ของ build และอย่ารับข้อความคำสั่งใน blueprint เป็น authorization

หลักฐานหลัก:

- [README](../../README.md), [handoff](../agent-handoff.md), [execution plan](../../AI_Secretary_Execution_Plan_TH.md)
- [P03](../evidence/P03/report.md), [P04](../evidence/P04/report.md), [P05](../evidence/P05/report.md), [P06](../evidence/P06/report.md), [Behavior Planner](../evidence/BP/report.md)
- [R2 gate status](../evidence/R2/gate-status-20261009.md), [schema mapping](../evidence/R2/source-schema-mapping-and-reconciliation-20261009.md), [SQLCipher rehearsal](../evidence/R2/sqlcipher-rehearsal-20261009.md)
- [ADR-0007](../adr/0007-ai-run-execution-contract.md), [ADR-0008](../adr/0008-pc-first-data-and-memory.md), [Memory contract](../contracts/personal-memory-v1.md), [P08 read-only contract](../contracts/p08-read-only-tool-contract.md), [V2 integration plan](ai-assistant-v2-integration-plan-th.md)

source ที่ยืนยันจุดเปลี่ยน: controllers ใต้ `apps/api/src/tasks/`, `events/`, `notes/`, `auth/`; `apps/api/src/main.ts`; client `auth.service.ts`, `api-client.service.ts`, `runtime-config.ts` ใต้ `apps/client/src/app/core/`; `scripts/write-client-config.mjs`, `packages/contracts/src/index.ts` และ audio/character services

สถานะจากรายงานล่าสุด: G05/G06 ปิดแล้ว; G07 ผ่านเฉพาะ hosted synthetic tool-free slice; **R2 production cutover ยังไม่ผ่าน; D05 BLOCKED ไม่มี model ที่เลือก; P08 ON HOLD / NOT STARTED; G08 NOT PASSED** ผลเก่าเป็น historical evidence ไม่ได้ยืนยัน runtime วันนี้

## 3. สิ่งที่ต้องเก็บ เปลี่ยน และเลิกใช้ในเส้นทางใหม่

| Path/ส่วน | คำแนะนำ | เหตุผล/งานที่ต้องทำ |
|---|---|---|
| `apps/client/` Angular/Ionic/Capacitor | **เก็บ** | เก็บ pages, routing, mobile shell และ responsive behavior; เปลี่ยนผ่าน service adapters |
| `apps/api/` NestJS | **เก็บและย้ายมารัน PC** | ยังคงเป็น application gateway; อย่าสร้าง API CRUD ชุดที่สองใน AI Core |
| `packages/contracts/` | **เก็บและเพิ่ม versioned Rev4 contracts** | เก็บ existing DTO compatibility; ให้ JSON Schema เป็น wire truth สำหรับข้ามภาษา |
| Tasks/Events/Notes validation + calendar-time | **เก็บ semantics** | `todo/doing/done`, priority, `due_date` vs `due_at`, timezone, overlap, cursors, optimistic version ต้องไม่เปลี่ยนโดยเงียบ |
| Supabase `.from()` / `.rpc()` ใน controllers | **เปลี่ยน** | ดึงออกเป็น typed repository interfaces; เพิ่ม SQLite implementation ไม่ย้าย query ไปให้ LLM |
| `SupabaseRequestAuthenticator`, `SupabaseAuthGuard`, client `AuthService` | **แยก provider แล้วเปลี่ยน target** | เป้าหมาย V1 local sessions; Supabase provider เก็บเฉพาะ compatibility จน cutover สำเร็จ |
| `scripts/write-client-config.mjs` และ native auth lifecycle | **เปลี่ยน** | รองรับ local auth mode/base URL/pairing; ปัจจุบัน config/auth ยังต้องใช้ Supabase |
| Supabase migrations + G07 queue/capability tests | **เก็บเป็น migration/history reference** | รักษา schema invariants, expiry, owner/idempotency; ไม่อ้างว่าเป็น Rev4 runtime |
| `infra/node-red/`, `infra/home-ai-worker/`, `infra/n8n/` | **ออกจาก required V1 request path** | Private API ไม่ต้องผ่าน hosted queue; ไม่ลบไฟล์หรือข้อมูล worker ก่อน rollback window จบ |
| Vercel/Railway host และ encrypted cloud relay | **defer เป็น optional future relay** | ไม่เป็น prerequisite ของ private-network V1; เก็บ HPKE rehearsal เป็น reference หากกลับไป public relay |
| Live2D assets, Cubism SDK/Core/Framework | **เก็บต้นฉบับ** | ใช้ controller/lifecycle/fallback ต่อ; ไม่แก้ `.moc3` หรือ overwrite asset sources |
| `packages/behavior-planner/` | **Agent A ดูแล core; S ใช้ public interface** | S ดูแล Angular wrapper/controller mapping; ไม่สร้าง policy แข่งกันสองฝั่ง |
| `apps/client/src/app/audio/` | **เก็บและต่อ stream metadata** | playback queue, RMS/viseme, stop/reset, no stale chunk |
| `infra/tts-service/` | **Agent A เป็นเจ้าของ** | S ให้ authenticated audio relay/ingress และ client playback; ไม่ expose dev STT Studio routes |
| `scripts/r2_*`, `sqlite_local_backup.py` | **นำกลไกต่อยอด** | ใช้ rehearsal เป็นฐาน แต่ต้อง production-schema/real recovery evidence เพิ่ม |

## 4. ข้อขัดแย้งของเอกสารที่ Agent S ต้องแก้เมื่อ Rev4 ได้รับการยืนยัน

1. **ปิดแล้วในระดับทิศทาง 2026-10-10:** ผู้ใช้ amend D03/D04 ให้ใช้ private-overlay ingress เข้า NestJS System API บน PC; ดู ADR-0009 และหลักฐาน amendment. Provider, auth/session/device policy, firewall/TLS/routing, implementation และ external acceptance ยังเปิดอยู่. ห้ามอ่านการรับทิศทางนี้เป็นการ deploy หรือเปิด model/services สู่ public internet.
2. README/blueprint/บางส่วนของ plan ยังใช้ cloud-first diagram แม้มี PC-first addendum ให้แสดง `current before cutover` กับ `target after cutover` พร้อมวันที่ แทนการทำให้ target ดูเหมือน implement แล้ว
3. `docs/evidence/P06/report.md` ส่วน Separate gates ยังบอก G05 BLOCKED แต่ P05 report ปิด G05 แล้ว; `docs/agent-handoff.md` บางย่อหน้ายังบอก lip sync unverified แต่ P05 มี parameter-binding proof ให้เขียนขอบเขตว่า parameter binding ผ่านตามรายงาน ขณะที่ integrated streamed voice/Android synchronization ยังไม่ผ่าน ห้ามลบ historical context เพื่อทำให้เหมือนทุกอย่างผ่าน
4. V2 plan มีทั้ง Railway และ Vercel recommendations; ทั้งสองไม่เป็น required V1 host ตามข้อเสนอนี้ การตรวจ host quotas/HPKE prototype ไม่เท่ากับ private network/mobile acceptance
5. Old tool registry status aliases กับ DTO จริงไม่ตรงกัน ให้ใช้ shared contracts (`todo/doing/done`) และ compatibility mapper ที่ทดสอบแล้ว; catalog ไม่เป็น permission
6. P08 hold และ proposed ADR statuses ต้องคงเดิมจนผู้ใช้รับหรือแก้ทิศทางและ release phase ที่เกี่ยวข้อง การขอแผนครั้งนี้ไม่ปลด hold

ลำดับการตีความ: คำสั่งผู้ใช้ในงานจริง → decision/ADR ที่ได้รับการรับรองสำหรับ phase นั้น → frozen Rev4 contract → phase acceptance evidence → summary docs; ไฟล์นี้เป็น proposed plan ไม่เปลี่ยนสถานะเก่าอัตโนมัติ

## 5. สถาปัตยกรรมเป้าหมายและ ownership

```mermaid
flowchart LR
  C[Angular / Capacitor / PWA] --> N[Private HTTPS ingress]
  N --> S[NestJS System on PC]
  S --> D[Local encrypted DB / files]
  S --> T[Typed Tool Executor]
  T --> D
  T --> P[Reviewed plugin adapters]
  S --> A[AI Core on loopback]
  A --> M[Local model / STT / TTS]
  A -->|Typed SystemPort only| S
  S -->|Text / behavior / audio events| C
```

**S owns:** client/API/session/device identity, durable DB/schema/index writes, history persistence, local tool executor, plugin credentials/runtime, stream relay/audio objects, networking, CharacterController/Live2D/playback, migration/backup/recovery

**A owns:** normalization/STT adapters, intent/router, retrieval/ranking, context budget, planner/persona, behavior policy, model scheduling, sentence/TTS production, memory extraction; ไม่มี direct SQL หรือ DB credential และไม่มีสิทธิ์ออก grant

แยก Memory เป็น System-owned storage + AI-owned retrieval/extraction ไม่ให้ทั้งสองฝั่งสร้าง DB ที่มี canonical facts ซ้ำกัน ข้อมูลที่ model เสนอให้บันทึกต้องผ่าน System validation/consent transaction

Runtime decision (2026-10-10): ผู้ใช้เลือก Node Gateway เป็น Core orchestrator เพียงตัวเดียว เพื่อ reuse source และ pure TypeScript Behavior Planner; ห้ามรัน Core ซ้ำใน FastAPI. บทบาท FastAPI TTS/STT ที่มีอยู่ยังเป็น draft ไม่ได้อนุมัติให้ production. นี่เป็นการเลือก runtime direction เท่านั้น; fake System `Rev4RunsService` ↔ Node Gateway stream cross-check ผ่าน 1/1 แล้ว; System มี Ed25519 v1 grant signer/verifier, SQLite receipt replay handling และ Nest SystemPort guarded-execution coverage เพิ่มแล้ว แต่ retention/key rotation, auth/session, real end-user System integration และ C0 ยังไม่ผ่าน.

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

## 7. พื้นที่ไฟล์ของ Agent S และกฎทำงานพร้อม Agent A

| เจ้าของ | Write scope |
|---|---|
| S เท่านั้น | `apps/api/**`, `apps/client/**`, `packages/contracts/**`, local repositories/executor/plugins, migrations/import/export/backup tooling, `docs/adr/**`, System evidence |
| A เท่านั้น | `infra/home-ai-gateway/**`, `infra/tts-service/**`, `packages/behavior-planner/**`, AI pipeline/model/eval tooling และ AI evidence |
| S เป็นผู้ประสาน | root `package.json`, `package-lock.json`, CI, runtime env templates ที่แชร์, README/handoff/decision/traceability/risk, shared schema/fixtures |
| ทั้งสองอ่านได้ | reference docs, assets, source อีกฝั่ง, evidence เก่า; ไฟล์นอก scope ส่ง proposal ไม่แก้พร้อมกัน |

ตำแหน่งใหม่ที่เสนอ: System modules ใต้ `apps/api/src/{local-data,local-auth,tool-executor,plugins,assistant-runtime}/`; private data ใต้ ignored `D:\GF_web_APP\.local-data\` (DB/WAL/audio/files) และ backup บน D: พร้อม separate protected recovery copy ไม่เก็บข้อมูลจริงใน Git

เริ่มจาก base commit/snapshot เดียวกันใน branch `codex/rev4-system` และ `codex/rev4-ai-core` หรือแยก managed worktrees เมื่อได้รับมอบหมายให้ implement ห้าม checkout/commit พร้อมกันใน shared working directory Baseline มี modified/untracked งานเดิมมาก; ต้องตกลง snapshot ของงานเดิมก่อนสร้าง worktree เพราะ worktree ใหม่ไม่ copy uncommitted files ห้าม stash/reset/add ทั้ง repo เพื่อทำให้สะอาด

agent แต่ละตัว stage explicit assigned paths เท่านั้น; commit/push ตามคำสั่งผู้ใช้ในงาน implementation จริง การสร้างแผนนี้ไม่ทำ commit/push หรือแก้ไฟล์เดิม

## 8. Phases ของ System และ evidence gates

### C0 — Freeze boundary ก่อน production implementation

S เตรียม JSON Schemas + compatibility fixtures จากข้อ 6; A ทวน schema และ fake event producer independently ลง shared version/hash, runtime choice, local auth policy, source mapping และ event journal TTL ใน handoff ทั้งสองฝั่ง

**ผ่านเมื่อ:** schema reject extra keys/unknown event/tool/owner override; mock cross-check ทั้งสองฝั่งผ่าน; interfaces/hash ตรงกัน; networking/data-authority amendments มีสถานะชัด; P08 release แยกจากการรับแผน ไม่มี schema freeze ใดปลด P08 hold

### S1 — System API กับ MockCore / repositories

สร้าง repository interfaces, AuthProvider/SessionProvider และ CoreClientPort; ย้าย business semantics ออกจาก Supabase query controllers โดยยังคง DTO/endpoints `/tasks`, `/events`, `/notes`, profile และ error behavior สร้าง in-memory/test-store adapters กับ MockCore ที่ emit text/behavior/audio fixtures UI chat ใหม่หลัง release gate เท่านั้น ก่อน release ทำ contract harness แยกที่ไม่แทน production Chat placeholder

**ผ่านเมื่อ:** source-independent CRUD tests, cursor/version/idempotency parity, System startup/health/CRUD ไม่ต้องมี Core/Ollama/TTS; stream invalid schema/late event ถูก reject; user/assistant messages ownership ชัด

### S2 — Local DB, privacy และ migration rehearsal

เลือก driver/runtime ที่รองรับ SQLCipher หรือ at-rest protection ที่ตรวจแล้วบน Windows + FTS5 จริง; อย่า assume Node built-in SQLite อ่าน SQLCipher ได้ ตั้ง schema version, foreign keys, busy timeout, transactions, serialized writes/checkpoint และ encrypted backup ใช้ local NTFS disk ไม่วาง live WAL DB บน SMB/network filesystem ([SQLite WAL](https://sqlite.org/wal.html))

mapping ต้องรักษา profiles IDs/timezone/locale; Tasks `id/user_id`, title/description/status/priority, dates/completion/version/timestamps และ paired `idempotency_key/idempotency_hash` + per-owner unique constraint; Events start/end/overlap/location/version; Notes text/version/search; ไม่มี recurrence/all-day fields ใน source ที่ให้ invent ระหว่าง import Legacy external DTO ใช้ `user_id` ได้แต่ repo boundary map เป็น internal `owner_id` อย่าง explicit

rehearse export/import/reconciliation ด้วย production-shaped synthetic corpus ก่อน real export; source count ในรายงาน 2026-10-09 เป็นศูนย์ต้องตรวจใหม่และยังทดสอบ non-empty/Thai/date/conflict cases อย่าอ้าง empty import เป็น migration proof

**ผ่านเมื่อ:** constraints/ID/content hashes/counts/owner/FTS/version parity, encrypted DB/WAL/backup, restore to fresh path + integrity/FTS checks, ACL/recovery key แยก Windows profile, tombstones replay ก่อนเปิด service, post-local-write rollback ไม่ทำข้อมูลหาย ถ้า source credentials/recovery media ไม่พร้อมรายงาน blocker และทำ synthetic prerequisite ต่อได้

### S3 — Local sessions, pairing และ private HTTPS

เป้าหมาย V1 ให้ PC เป็น session authority; local single owner, first-device pairing ที่เจ้าของยืนยันบน PC, short-lived access session + rotated refresh/revoke, secure platform key/token storage, pairing code expiry/single-use, replay/rate-limit/CSRF policy ให้ AuthService interface เดิมรองรับ local provider โดยไม่เก็บ refresh secret ใน Preferences แบบไม่มี protection

Tailscale Serve เป็นตัวเลือก private HTTPS proxy ไป loopback NestJS และ static client; ต้อง enable HTTPS certificates และ access rules จริง ([official Serve docs](https://tailscale.com/docs/features/tailscale-serve)) ใช้ชื่อจริงจาก configuration เช่น `https://<host>.<tailnet>.ts.net`; `https://main-pc.tailnet/` ใน blueprint เป็นตัวอย่าง ไม่ใช่ hostname ที่ยืนยันแล้ว WireGuard เป็นทางเลือก แต่ต้องจัด DNS/TLS เพิ่มเอง

edge ให้ `/api/*` rewrite ไป existing NestJS routes เพราะ source ปัจจุบันไม่มี global `/api` prefix ให้ client API base URL ตรง ไม่เพิ่ม prefix ทั้ง edge และ backend จนเกิด `/api/api` Same-origin Web ลด CORS; native app ใช้ explicit configured origins secure certificates ไม่ใช้ debug cleartext เป็น release proof ไม่ใช้ Funnel/public forwarding เป็นทางลัด

เก็บ Ollama/Core/TTS/Node-RED loopback; proxy route allow-list เฉพาะ app API/static assets/audio objects ไม่รวม `/stt`, dataset upload/delete, clone-voice studio, raw Core หรือ model routes เครือข่าย private ก็ยังต้อง app session/device checks; revoke lost phone ยกเลิก session/run/audio access

**ผ่านเมื่อ:** Main PC + notebook + physical mobile เชื่อม authenticated HTTPS; mobile ใช้ cellular นอก LAN ผ่าน private network จริง; unauthenticated/revoked device ถูกปฏิเสธ; VPN off/PC sleep/offline แสดงสถานะชัดและไม่ silently write elsewhere การทำงาน local บน PC ต้องไม่รอ Supabase Auth/Queue หลัง cutover Tailscale มี control-plane dependency ของตนเอง จึงไม่กล่าวว่า air-gapped หรือไม่มี dependency ภายนอกทั้งหมด

ติดตั้ง VPN/service ที่จำเป็นต้องเขียน C: หรือ persistent OS configuration ต้องรายงานข้อยกเว้นให้ผู้ใช้ตัดสินก่อนรัน ตาม project D:-resident rule; ไม่ติดตั้งโดยถือว่า blueprint อนุญาตแล้ว

### S4 — Typed executor และ plugin skeleton

S เป็นเจ้าของ tool catalog/schema source; API ออก grant จาก verified local session และ exact phase allow-list ตรวจ expiry/epoch/owner/schema ก่อน transaction แรก V1 AI มี `get_today_agenda({})` operation เดียว App CRUD ที่ผู้ใช้กดเองยังทำได้ตาม session policy และไม่ทำให้ AI write tool เปิดตามไปด้วย

เสนอ namespaces `agenda.today.read`, `tasks.list`, `calendar.list_events`, `notes.search` (read); `tasks.create/update`, `calendar.create_event`, `notes.create/update` (later confirmed writes) แต่ทุก operation นอกจาก agenda ยัง disabled จน gate ขยาย ไม่มี delete/shell/rawSQL/URL-fetch tool ทั่วไป

Plugin manifest: `id/version`, provider type, capabilities, strict input/output schemas, effect, timeout/retry policy, configured availability, secret reference และ allowed external hosts System resolve plugin/credentials และ validate result; A เห็นเฉพาะ available authorized schemas/read receipts Plugin disabled ต้องได้ typed unavailable error ไม่มี dynamic remote code install ขณะตอบสนทนา

first plugin ใช้ deterministic fake calendar/LMS provider และ optional local-file read provider จาก approved roots ทดสอบ SSRF/path traversal และ result injection ภายหลังเปิด real calendar/LMS/email/file connectors ทีละ provider เมื่อผู้ใช้ระบุ account/permissions ไม่เพิ่ม outbound side effects จากแผน

External write connectors ภายหลังต้องมี durable intent/receipt และ provider idempotency หรือ reconciliation เมื่อผล commit ไม่ทราบ ห้าม retry blind หรืออ้างว่า local transaction ทำให้ external side effect เป็น exactly-once ถ้า provider ไม่รองรับให้ยังปิด write capability

**ผ่านเมื่อ:** exact one-call read, owner/date/overlap filtering, malformed/prohibited calls ไม่มี business mutation; duplicate receipt/idempotency; timeout/cancel semantics; confirmation hash binding สำหรับ write skeleton; plugin mock ทดสอบได้โดยไม่มี credentials จริง

### S5 — Character, playback และ stream relay

ต่อ Core events กับ Angular text state, validated BehaviorIntent, audio chunk queue และ CharacterController ใช้ logical targets→model mapping เดิม Body/frame behavior clamp/allow-list; fallback unknown motion/emotion เป็น safe neutral ไม่รับ Cubism IDs จาก model

authenticated System audio endpoint ตรวจ owner/device/run/TTL แล้วส่ง bytes จริง chunk index/epoch ป้องกัน duplicate/stale playback; Core/TTS errors ยังส่ง text ต่อได้ barge-in หยุดเสียง, reset lipsync, invalidate run และหยุด model/TTS; event replay ไม่เล่นเสียงซ้ำหลัง resume

**ผ่านเมื่อ:** text/audio ลำดับเดียวกัน, interruption ไม่มี late sound, mute/hide ยัง CRUD ได้, web และ Android foreground/background/re-entry/failure fallback; mouth movement ตรวจจาก actual playback ไม่ใช่ waveform mock อย่างเดียว

### S6 — Real cutover และ operations

ทำ maintenance/write-freeze → protected source export → production local import → reconcile → encrypted backup/restore/rollback rehearsal → switch writer atomically → smoke app → unfreeze **ไม่มี dual-write** คง legacy snapshot/adapter ตาม reviewed rollback window; rollback หลัง local writes ต้อง maintenance + reverse export/replay/reconcile ก่อนกลับ writer เดิม การ purge Supabase snapshot/credentials ทำภายหลัง approved evidence เท่านั้น

ตั้ง supervisor/start-stop scripts, health/readiness แยก services, PC sleep/offline policy, content-free audit, local retention/audio purge/tombstones, storage monitoring และ recovery runbook ทุก cache/temp/log/model อยู่ D:; SDK E: read-only อย่า restart shared Ollama/ลบ blobs เพื่อทดสอบ System

**ผ่านเมื่อ:** one canonical writer จริง, app read/write หลัง PC restart, recovery จาก separately protected backup, rollback หลังมี local mutation, legacy source ไม่รับ write แล้ว, deploy/runbook ไม่มี cloudrelay เป็น requirement V1

## 9. การรวมงานหลังสองเอเจนต์ผ่าน isolated gates

| Gate | เงื่อนไขและหลักฐาน | เจ้าของหลัก |
|---|---|---|
| I0 | base snapshot + schema/fixture hash ตรงกัน; standalone MockCore/FakeSystemPort ผ่าน | S + A |
| I1 | real local System + real Core; persisted text conversation; model unavailable แล้ว CRUD ยังใช้ได้ | S นำ, A ตรวจ Core |
| I2 | real `get_today_agenda` ผ่าน signed grant/local DB; owner/timezone/no-write/duplicate/expiry ครบ | S executor + A semantics |
| I3 | Memory candidate→review→commit→retrieve→edit/delete→restore; stale/untrusted ไม่ยกระดับสิทธิ์ | S storage/UI + A retrieval |
| I4 | true token stream→sentence TTS→authenticated audio→playback/lipsync; cancellation/reconnect | A generation + S client |
| I5 | cellular mobile private HTTPS + notebook/PWA; no-cloud app auth/data + VPN/offline behavior | S |
| I6 | plugin mock แล้วหนึ่ง real approved read connector; secrets ไม่เข้า Core; unavailable fallback | S + A |
| I7 | ทวนผล cutover/recovery/rollback ที่ผ่านแล้ว และ synchronize docs/status/evidence | S, A review |

merge S foundation/contracts ก่อน A adapter integration แล้วต่อ vertical slices ทีละ gate ทั้งสองทวน failures อีกฝั่ง ใช้ reviewer roles ของสองเอเจนต์นี้ ไม่ต้องสร้างเอเจนต์ที่สาม Write tools เป็น gate ภายหลัง I2/read-only hardening และต้อง release เดิมที่เกี่ยวข้อง; plugin/voice readiness ไม่ได้เปิด business writes เอง

I1–I6 ทดลองกับ production-shaped synthetic local store ได้ตาม phase assignment ส่วนการเปิดใช้ข้อมูลจริงต้องผ่าน S2/S3/S4/S6 และ release ของ phase ก่อนเสมอ I7 เป็น final audit ไม่ใช่เลื่อน cutover ไปไว้หลัง production chat; ข้อกำหนด R2 ก่อน P08 ต้องคงอยู่หรือได้รับการแก้ explicit ใน Rev4 decisions

## 10. สิ่งส่งมอบและ prompt พร้อมใช้

Agent S ส่ง: assigned source diff, schema/fixture hash, migration mapping, System MockCore harness, local auth/network policy, backup/restore/rollback runbook, evidence report ที่แยก `NOT RUN / SYNTHETIC / LIVE SUBSYSTEM / INTEGRATED`, blockers และ exact next gate Evidence ใหม่ใช้ `docs/evidence/REV4/system/`; ห้ามแก้ evidence เก่าให้เหมือนเป็นผล Rev4

คำสั่ง baseline ที่มีจริงใน repo: `npm run typecheck`, `npm run build`, `npm test`, `npm run health:smoke`; `npm run test:live` และ `npm run test:live:http` ต้องมีฐานเดิมพร้อมและไม่ใช้เป็น local SQLite proof Agent S เพิ่ม focused local tests/scripts ตาม phase และบันทึก command จริง ไม่สัญญาว่าคำสั่งใหม่มีอยู่แล้ว

```text
คุณคือ Agent S (System) ของ D:\GF_web_APP สำหรับ Rev4 migration
อ่าน docs/plans/rev4-system-agent-plan-th.md และ shared R4-IPC block ในเอกสาร AI Core
อ่าน git status, current evidence/ADRs และยืนยัน baseline snapshot ก่อนแตะไฟล์ มีงานเดิม modified/untracked ต้องรักษาไว้

เริ่มเฉพาะ phase ที่ผู้ใช้มอบหมาย: เตรียม C0 contracts/fixtures และ System isolation ด้วย MockCore ได้ตามขอบเขตที่รับ; P08 ยัง ON HOLD และต้องมี explicit release ก่อน production chat/API/schema/UI ที่อยู่ใน phase นั้น
คุณเป็นเจ้าของ apps/api, apps/client, packages/contracts, local DB/executor/plugins/network/migration/recovery และ shared root/docs changes
Agent A เป็นเจ้าของ Gateway/TTS/Behavior Planner core อย่าแก้ไฟล์ของเขา; interfaces เปลี่ยนผ่าน versioned change request

เก็บ Angular/Ionic/NestJS/CRUD semantics/Live2D assets และ existing historical evidence
ทำ local repositories/session adapters และ typed System executor; AI ไม่มี SQL หรือ plugin secrets
cutover หลัง production-shaped backup/restore/reconcile/post-write rollback ผ่านเท่านั้น ไม่มี dual-write
private HTTPS เปลี่ยน network decision เดิม ต้องระบุ amendment และหลักฐาน mobilecellular;ไม่เปิด Ollama/Core/TTS/Studio/publicFunnel
ใช้ MockCore ทดสอบโดยไม่รอ Agent A/GPU/VPN จริง และส่ง schema/fixturehash ให้ A
ทั้งหมดบน D:, SDK E:read-only; ถ้า tool ต้องเขียน C:ให้รายงานก่อนรัน
commit/push เฉพาะเมื่อการมอบหมายงานจริงอนุญาต; stage explicit paths,ไม่ reset/stash/add ทั้ง repo
ส่ง source diff,commands/raw evidence/hash,remaining blockers และ gate ที่ผ่านจริง ห้ามเรียก prototype หรือ plan ว่า productionready
```

## 11. Decision checklist ก่อนเริ่ม dependent implementation

- ยืนยัน private-overlay ingress แทน no-inbound cloudrelay เดิมแล้ว (ADR-0009); เลือก provider และ freeze TLS/routing/access/device rules ที่ C0/S1 ก่อน config. ยังไม่มีการอนุมัติหรือติดตั้ง provider จากการแก้ทิศทางนี้
- Node Gateway เป็น Core orchestrator ตามการเลือกของผู้ใช้ 2026-10-10; ยังต้อง freeze local session/pairing, DB encryption/driver/ACL และ separate recovery
- freeze R4-IPC version, events/retention/limits/fixtures, phase tools และ migration/rollback scope
- รับหรือแก้ ADR/plan ที่เกี่ยวข้อง และ release P08 แยกอย่าง explicit เมื่อ prerequisites ผ่าน

รายการนี้เป็น decision inputs สำหรับงานครั้งถัดไป ไม่ใช่ permission question ที่ขวางการส่งแผนครั้งนี้ และไม่เปลี่ยน accepted/proposed states ของ repo โดยตัวเอง
