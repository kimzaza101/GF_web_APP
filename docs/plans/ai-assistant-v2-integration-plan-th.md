# แผนปรับ AI Assistant Architecture V2 เข้ากับ GF_web_APP

> **Network amendment (2026-10-10):** ผู้ใช้ amend D03/D04 ให้ Rev4 ใช้ client → private overlay → NestJS System API บน PC (ADR-0009). สิ่งนี้ supersedes ข้อความเดิมในแผนนี้ที่กำหนด cloud relay/Home outbound-pull/no-inbound เป็น target. Provider, TLS/routing/firewall, app session/device authorization, relay/key lifecycle และ acceptance ยังเปิดอยู่; ไม่มี deployment proof. G07 queue remains historical. Network amendment itself did not release P08; see the separate release below.
> **Core runtime amendment (2026-10-10):** ผู้ใช้เลือก Node ESM Gateway เป็น Core orchestrator เพียงตัวเดียว (D21), superseding FastAPI/Core orchestration wording below. FastAPI TTS/STT remain draft components and are not approved for production. The fake System `Rev4RunsService` ↔ Node Gateway stream cross-check passed 1/1; real SystemPort controller/executor/auth/DB integration and C0 remain open.
> **P08 release update (2026-10-10):** ผู้ใช้แยกกันอนุญาต implementation ตั้งแต่ P08 ถึง P12 แล้ว; สถานะปัจจุบันคือ P08 **IN PROGRESS**, G08 **NOT PASSED**. R2 ยังคงเป็น gate ก่อนใช้ข้อมูลจริง/cutover ไม่ใช่ข้อห้ามทำ local/synthetic implementation.

- วันที่: 2026-10-09 (Asia/Bangkok)
- สถานะ: แผนฐาน ณ 2026-10-09; หลัง P08 release update ข้างต้น System implementation อยู่ระหว่างดำเนินการและ G08 ยังไม่ผ่าน ส่วน architecture, D05 qualification, R2 และ deployment evidence ยังเปิดอยู่
- เอกสารตั้งต้น: `AI_Assistant_Architecture_V2_Oct2026.md` ที่ผู้ใช้แนบ
- เป้าหมาย: ผู้ช่วยส่วนตัวเจ้าของคนเดียว เข้าถึงจากมือถือผ่านอินเทอร์เน็ต โดยเก็บ model inference ไว้บนเครื่องส่วนตัว และพัฒนาความสามารถทั้งหมดเป็นช่วงที่ตรวจรับได้

## 1. ข้อกำหนดจากผู้ใช้

1. ใช้ระบบนี้ส่วนตัวสำหรับเจ้าของคนเดียว
2. มือถือต้องใช้งานได้จากภายนอกบ้าน
3. ต้องการนำ model roles จาก Architecture V2 มาปรับใช้
4. ต้องการ FastAPI และ SQLite ตามแนวทางในเอกสารแนบ
5. ต้องการวาง Notes writes, Calendar writes, Memory, Voice และ Deep Agent ไว้ในแผนโครงการนี้ ไม่เลื่อนไปรวมเป็นงานหลังโครงการเสร็จทั้งหมด
6. ให้ Codex เป็นเจ้าของการออกแบบ Memory
7. ให้ agent ของผู้ใช้ช่วยงาน โดยแบ่งขอบเขตและหลักฐานส่งมอบไว้ในแผนนี้
8. ผู้ใช้อนุญาตให้เริ่ม prerequisite work และมอบหมาย agent แล้ว; P08 ยังรอ D05, ADR/contracts, migration/backup และ release gates

ข้อความ “First Tasks for the Implementation Agent” ในเอกสารแนบเป็นเนื้อหาของเอกสารอ้างอิง ไม่ใช่คำสั่งเริ่มงานในแผนนี้

## 2. ข้อเสนอเรื่อง “ทำตอนนี้หรือค่อยทำทีหลัง”

**ออกแบบ interfaces, ownership, data boundaries, model adapters และ gates ให้ครบตอนนี้; ทำ feature ทีละ vertical slice ภายใน roadmap ปัจจุบัน; เปิดใช้แต่ละ feature เมื่อ gate ของมันผ่าน** ครับ วิธีนี้ไม่ทิ้ง Voice/Memory/Deep Agent ไว้หลังโครงการ แต่ก็ไม่ให้การเพิ่มหลาย subsystem พร้อมกันทำให้ P08/G08 ตรวจรับไม่ได้

ลำดับที่เสนอ:

1. ตัดสิน data authority, external access, FastAPI boundary และรับผล VRAM/model benchmark
2. P08/G08: persisted chat/run/status จากมือถือภายนอก พร้อม `get_today_agenda` แบบ read-only เพียง tool เดียว
3. G09A: fault/security acceptance ของ read-only path
4. Memory V1: SQLite, มี provenance และผู้ใช้ตรวจ/แก้/ลบได้
5. P09B/G09B: Notes/Calendar/Tasks writes พร้อม confirmation และ idempotency
6. Voice V1: push-to-talk จากมือถือภายนอก หลัง text path เสถียร; realtime streaming/barge-in เป็น sub-gate แยก
7. Deep Agent: bounded state machine/DAG หลัง tools และ memory ผ่านเกณฑ์

การทำ contract/adapter ให้พร้อมตั้งแต่ต้นช่วยให้สเกลต่อได้ ส่วนการเปิด capability จริงยังยึด dependency และ gate ของแต่ละ phase

## 3. สถาปัตยกรรมที่เสนอสำหรับการทบทวน

### 3.1 แนวทางที่อัปเดตจากคำตอบผู้ใช้: PC เป็น data plane, private overlay ถึง NestJS System บน PC

ผู้ใช้ยืนยันให้ PC เครื่องนี้รันงานหลักและให้ย้ายเกือบทุกอย่างมาอยู่บน PC. เมื่อ 2026-10-10 ผู้ใช้ amend D03/D04 ให้มือถือเข้า NestJS System API บน PC ผ่าน private overlay; ดู ADR-0009. Supabase ยังคงเป็น source of truth เดียวก่อน R2 ตามข้อเสนอ จากนั้นทำ one-time cutover บน D: ก่อน P08; หลัง cutover PC เป็น durable source of truth เดียว ห้าม dual-write. Auth/session/device policy, provider และรายละเอียด relay ต้องทบทวนใหม่กับ network amendment.

| ส่วน | หน้าที่ | Source of truth / network boundary |
|---|---|---|
| Angular/Ionic/Capacitor | Web และ mobile client | ติดต่อ NestJS System บน PC ผ่าน private overlay; app auth/session/device check ต้องแยกจาก overlay membership; ไม่ต่อ model, Core, DB หรือ executor โดยตรง |
| NestJS System บน PC | Client API ingress, app authentication/session, single-owner check, capability issuance, typed execution, status | เป็น Rev4 target direction; provider/routing/TLS/firewall/auth policy ยังไม่ freeze และไม่มี external route proof |
| Supabase PGMQ + Node-RED | Existing G07 queue implementation | คงเป็น G07 historical/current path จนมี cutover decision แยก; ไม่ถือเป็น Rev4 client request path และยังไม่ retire |
| Node ESM Gateway บน Home PC | Single Core model/provider orchestration (D21) | bind เฉพาะ loopback; ไม่จัดการ identity หรือ authorization และไม่เข้าถึง Supabase service key. FastAPI TTS/STT เป็น draft แยก ไม่ได้อนุมัติ production |
| Typed local data/tool executor | อ่าน/เขียนแอปและ tool state บนเครื่อง | SQLite repository แบบ typed เท่านั้น; ตรวจ run grant, owner, tool allow-list และ idempotency; ไม่มี arbitrary SQL interface ให้ model |
| Ollama หรือ provider ที่ benchmark ผ่าน | โหลดและรัน local models | loopback เท่านั้น; ห้าม expose `11434` สู่ WAN |
| SQLite บน D: | Profile/preferences, Tasks, Events, Notes, conversations, tool ledger และ Memory หลัง cutover | encrypted/access-controlled backup; no Git/logs; PC เป็น canonical writer หลัง R2 เท่านั้น |

เส้นทางข้อความจากมือถือภายนอกที่เสนอ:

```text
Mobile --private overlay--> NestJS System on Home PC
                              | app auth/session/device checks
                              +--> Core/Model on loopback
                              +--> typed local executor --> SQLite (D:)
                              +<-- status/result to client

Existing G07 historical path: Home PC Node-RED --outbound poll--> Supabase Queue
```

NestJS System owns app identity/authorization, allowed-tool policy, and status. The PC owns durable content after cutover. The Node Gateway/Core generates model proposals only; the typed local executor authorizes each operation and enforces local owner predicates. FastAPI TTS/STT are draft components, not a second Core or production-approved services. ADR-0009 changes the target request path; G07's home-pull path remains only as its recorded implementation until a separate cutover is accepted. Neither the model nor Node-RED can access SQLite directly.

### 3.2 ข้อเสนอ R0 ที่ตัดสินขอบเขตแล้ว; รอผู้ใช้รับ/แก้ ADR ก่อน P08

- **Business-data source of truth:** ก่อน R2, Supabase เป็น canonical เพียงแห่งเดียว. R2 ย้าย application profile/preferences/timezone, Tasks, Events และ Notes ทั้งหมดพร้อม stable IDs/owner mapping ไป SQLite บน D:. หลัง cutover PC เป็น writer/source of truth เดียว. Supabase business rows เป็น read-only rollback snapshot 30 วันตามข้อเสนอ; purge เมื่อหมดช่วงได้ต่อเมื่อผู้ใช้รับหลักฐาน cutover. ไม่มี dual-write.
- **Assistant data:** conversation/messages/summaries, durable Memory, local tool/idempotency ledger, search indexes/embeddings และเนื้อหา voice ในอนาคตอยู่ local D:. P08 implementation is now in progress; existing hosted transcripts are not migrated by this implementation slice. Supabase เก็บ Auth/queue/run/control ได้ตามขอบเขตที่ยังต้อง reconcile; G07 queue เป็น historical, และ encrypted TTL relay ยังไม่อนุมัติภายใต้ D20 หลัง private-overlay amendment.
- **ลำดับ:** R0 document reconciliation -> R1 model/VRAM evidence -> R2 encrypted export/import, restore/reconciliation/rollback, authenticated mobile CRUD roundtrip through the private-overlay PC System, and cutover -> P08 local transcript + local read-only agenda. R2 ต้องผ่านก่อน P08 เพื่อไม่เริ่มกับ source of truth ชั่วคราว.
- **Node Gateway/NestJS boundary:** Rev4 NestJS System บน PC รับเฉพาะ private-overlay client routes, ตรวจ auth/session/device/owner, จำกัด rate, ออก run capability และส่ง status; Node Gateway loopback เป็น Core orchestrator ตาม D21; typed PC executor ตรวจ capability/tool schema แล้วแตะ SQLite. FastAPI TTS/STT ยังเป็น draft แยกและไม่ใช่ Core สำรอง. Overlay ไม่แทน app authorization; ไม่มี public listener และห้าม client เข้าถึง Core/DB/executor โดยตรง. G07 outbound worker เป็น historical until separately retired.
- **Remote privacy:** D03/D04 amendment เปลี่ยน target เป็น private-overlay client access ไปยัง NestJS System บน PC. Hosted E2E encrypted TTL payload, queue และ key lifecycle เป็นข้อเสนอเดิมที่ต้อง reconcile ภายใต้ D20; ยังไม่เลือก transport สำหรับ prompt/result/audio หรืออนุมัติ plaintext fallback. Device auth/session, retention/deletion, recovery และ revocation ต้องมีหลักฐานก่อน remote chat.
- **Owner identity:** NestJS verify Supabase JWT แล้ว derive `sub`; ตรวจเทียบ allow-list `AI_SINGLE_OWNER_USER_ID` จาก server config. ห้าม hardcode owner, ห้ามส่ง user JWT ใน queue และห้ามให้ worker/Gateway เป็นผู้กำหนด owner.
- **Network/runtime:** Vercel was an earlier hosted API candidate and is not the Rev4 mobile ingress target. ADR-0009 accepts private-overlay ingress direction only; no provider/runtime host/route has been selected or provisioned.
- **Memory:** V1 บน SQLite D: ใช้ structured fields + FTS5, explicit remember หรือ review ก่อน durable save, provenance + temporal validity, edit/supersede/delete และลบ derivative เมื่อ source conversation ถูกลบ. เปิด embeddings/graph หลัง Thai retrieval benchmark เท่านั้น.
- **ADR/state:** ทิศทาง PC-first ของ D12 ผู้ใช้รับแล้ว; รายละเอียด R0 scope/ลำดับ/relay ใน D12, ADR-0007/0008 และ D13/D19/D20 ยัง Proposed จนผู้ใช้ตรวจ/รับรอง. ผู้ใช้แยกกัน release P08 implementation เมื่อ 2026-10-10; การ release ไม่รับรอง ADR เหล่านี้.
- **Backup/encryption:** synthetic SQLite DPAPI/WAL rehearsal ผ่านแต่ไม่ใช่ production DB/restore. ก่อน cutover ต้องยืนยัน at-rest protection/ACL ของ D:, ทำ encrypted export/hash, production-schema restore/reconciliation และ rollback rehearsal; เครื่องมือปัจจุบันเป็น local recovery copy ไม่แทน external disaster-recovery backup.

เอกสารทางการที่ใช้ประกอบ host candidate: [Vercel NestJS deployment](https://vercel.com/docs/frameworks/backend/nestjs), [Vercel Function limits](https://vercel.com/docs/functions/limitations), และ [Vercel Hobby plan](https://vercel.com/docs/plans/hobby). ตรวจ eligibility, quota, และ entry-point adaptation อีกครั้งก่อน deploy.

การระบุว่าใช้คนเดียวช่วยลด tenant scope แต่ไม่ได้แทน authentication, owner check, HTTPS, rate limit, secret isolation หรือการป้องกัน API จากบุคคลภายนอก

## 4. Model plan และ VRAM benchmark ที่ agent ต้องทำ

### 4.1 บัญชีสภาพแวดล้อมที่อ่านได้ ณ ตอนวางแผน

- GPU: RTX 5060 Ti, 16,311 MiB VRAM; snapshot แบบ read-only เห็นใช้อยู่ 1,154 MiB
- Ollama เก็บ model ใน `D:\OllamaModels`; server เดิมยังอยู่ที่ `127.0.0.1:11434`
- มี `qwen3.5:9b` สอง variant; digest `c97eb11d70b1acdc88af01eef566c1fe4f7fbe93eb1afc06871132f293ff425a` เคยใช้ใน D05 profile run
- มี `qwen3:4b` รุ่นเดิม ไม่ใช่ `qwen3.5:4b`; เป้าหมาย 4B ในเอกสารแนบยังไม่ผ่าน benchmark
- ยังไม่พบ `qwen3.5:4b`, `embeddinggemma-2:270m` หรือ TTS model ใน inventory ที่ตรวจ
- D05 เดิมวัด candidate ทีละตัว ไม่ได้วัด co-residency 4B+9B, concurrent inference, 16K/32K deep context หรือ TTS overlap

รายการนี้เป็น inventory/read-only snapshot ไม่ใช่ผล VRAM test และยังไม่ได้ดึง model เพิ่ม

### 4.2 งานของ agent ผู้ใช้: D05 co-residency benchmark

วัดโดยใช้ runtime/model digest จริง และแยกผลแต่ละ scenario:

1. Baseline ขณะไม่มี model loaded
2. Qwen3.5-9B อย่างเดียวที่ context 8K, 16K และ 32K (กรณี 16K/32K เป็น readiness probe สำหรับ future deep mode)
3. Qwen3.5-4B อย่างเดียวที่ context 4K และ 8K
4. Qwen3.5-4B กับ Qwen3.5-9B resident พร้อมกันที่ profile 8K; ยิง warm requests ทีละ model แล้ววัด simultaneous requests ถ้า VRAM headroom ยังปลอดภัย
5. unload/reload transition; deliberate VRAM pressure/OOM test ถูกยกเว้นเพื่อความปลอดภัยของ host
6. ระบุ EmbeddingGemma2/Reranker เป็น CPU lane แยก; ยังไม่รวมใน GPU scenario จนมีเหตุผลและ model เลือกแล้ว

**ผลส่งมอบ 2026-10-09:** agent บันทึกผลไว้ที่ `docs/evidence/D05/report-coresidency-20261009T041549Z.md` และ raw JSON SHA-256 `39dc9f6e0a38b0a2b9b548ad501ddc4c2ed0899bf9473e417427191364a24ff9`. Run นี้วัด 4.839 GiB free ขณะ 4B+9B resident, 4 alternating requests, concurrent inference และ unload/reload. ค่าที่เก็บใน run ผ่าน threshold ของตัวเอง แต่ยังไม่ปิด qualification เพราะไม่อธิบาย transient ~3.6 GiB spike ก่อนหน้าและไม่มี repeated baseline samples. raw artifact ยังบันทึก `response_chars=0` ใน concurrent 4B call และทุก 4B single-model samples; จึงใช้ยืนยัน output validity ไม่ได้. ไม่ได้ทดสอบ VRAM pressure/OOM และไม่ได้เลือก model.
7. TTS VRAM scenario ยังวัดไม่ได้จนกว่าจะเลือก TTS model; ห้ามแต่งขนาด VRAM จากเอกสารหรือถือ estimate เป็นหลักฐาน

การตั้งค่า/ความปลอดภัย:

- ใช้ Ollama instance แยกที่ `127.0.0.1:11435`; ห้ามส่ง API request, unload model หรือ terminate process ที่ `11434`
- model, `TEMP`, `TMP`, logs และ report อยู่บน D: เท่านั้น; ถ้าเครื่องมือบังคับเขียน C: ให้หยุดและรายงาน blocker
- ต้อง pin tag, digest, quantization, runtime/version, backend/processor placement และค่าบริบทในแต่ละ artifact
- วัด `nvidia-smi` peak/free VRAM, Ollama `size_vram`/`ollama ps`, process working-set/private bytes, cold/warm latency, token rate, OOM/recovery และผลหลัง unload
- เกณฑ์เบื้องต้นสำหรับโหมดปกติ: คง headroom อย่างน้อย 2 GiB หลังโหลด resident models; บันทึก peak จริงและ latency ก่อนตัดสิน model manager policy
- ถ้า target model ไม่มี ให้ agent ดึงเฉพาะ `qwen3.5:4b` ลง D เพื่อทดสอบ; ไม่ต้องดึง TTS/reranker/EmbeddingGemma ในงานนี้
- ทำซ้ำอย่างน้อย 3 ครั้งใน warm profile และเก็บ raw JSON, report Markdown, exact command, environment paths, run timestamp และ SHA-256
- ผลนี้วัดเฉพาะ hardware/runtime; ไม่ถือเป็น semantic qualification, app integration, tool-executor evidence หรือ G08

### 4.3 Model roles ที่ยังเป็น candidates

- Qwen3.5-9B: main/persona/deep candidate; D05 มี 11/11 structural pass ที่ 8K/1K แต่ semantic/runtime gates ยังเปิดอยู่
- Qwen3.5-4B: fast planner candidate; ยังไม่เคยถูกวัดใน D05 ปัจจุบัน จึงห้ามประกาศเป็น default ก่อน agent benchmark และ Thai tool suite
- EmbeddingGemma 2 270M: CPU embedding candidate สำหรับ Memory; เลือกหลัง Thai Recall@k/wrong-memory benchmark
- Qwen3-Reranker 0.6B: optional CPU reranker; เพิ่มเฉพาะเมื่อ retrieval baseline ชี้ว่ามีประโยชน์
- STT/TTS: provider ยังไม่เลือก; benchmark ไทย, latency, output quality, interrupt/privacy และ resource overlap แยกกัน

ห้ามเลือกโมเดลจากจำนวนพารามิเตอร์หรือ online benchmark อย่างเดียว และห้ามสรุป model pass จาก structural JSON shape เพียงอย่างเดียว

## 5. Memory design ที่ Codex รับผิดชอบ

### 5.1 V1 ที่เสนอ

- SQLite บน D: เป็นเป้าหมาย source of truth หลัง R2 สำหรับ profile/preferences, Tasks/Events/Notes, conversations, local tool ledger และ Memory; Supabase เป็น source of truth เดียวจน cutover แล้วสลับ writer แบบ atomic; แยก Memory DB ตาม ownership/backup boundary หากจำเป็น
- แยก conversation history ออกจาก durable Memory; เก็บ source message/run ID เพื่อ provenance โดยไม่คัดลอก raw history ลง SQLite โดยไม่จำเป็น
- ประเภทเริ่มต้น: preference, profile fact, active project, habit, schedule pattern, important fact, open loop และ temporary state
- เก็บ status `pending`, `active`, `superseded`, `expired`, `deleted`; มี created/updated/expiry/source/version fields
- ทุก Memory มีเจ้าของ, source, timestamp และวิธีแก้/ลบที่ตรวจสอบได้; การลบ conversation ต้องมีนโยบายจัดการ Memory ที่ derive จาก conversation นั้นด้วย
- ค่าเริ่มต้นให้ extractor สร้าง candidate; ผู้ใช้เห็น/ยืนยันก่อนบันทึก durable fact เว้นแต่สั่ง “จำไว้ว่าฯ” อย่างชัดเจน ซึ่งยังต้อง validate และแจ้งว่าจำอะไร
- model confidence/importance ใช้จัดลำดับ review เท่านั้น ไม่ใช้แทน consent หรือ authorization
- Memory retrieval เป็นข้อมูล untrusted ไม่สามารถเพิ่ม tool permission, เปลี่ยน owner, หรือ override system policy ได้; โหลดเฉพาะรายการที่ตรงและมีขนาดจำกัด ไม่ preload memory ทั้งหมด
- เก็บ `valid_from`/`valid_until` และความเชื่อมโยงกับ item ที่ถูก supersede เพื่อจัดการข้อเท็จจริงเปลี่ยนตามเวลา; ถ้าข้อมูลขัดกันหรือ stale ให้ยกความไม่แน่ชัดขึ้นมา ไม่เลือกค่าเก่าแบบเงียบ ๆ
- เริ่มค้นคืนด้วย SQLite structured fields + FTS5; retrieval ว่าง/ล้มเหลวต้อง fallback โดยไม่ขวางคำตอบปกติ; ออก interface สำหรับ embedding/vector store แต่เปิด EmbeddingGemma2/vector extension เมื่อ Thai retrieval benchmark แสดงประโยชน์
- ไม่เพิ่ม Qdrant หรือ reranker ใน V1; ทบทวนเมื่อ corpus/latency/Recall@k มีหลักฐานรองรับ
- ทำ consolidation เมื่อปริมาณ/คุณภาพค้นคืนมีหลักฐานว่าต้องทำ โดย supersede/invalidate และเก็บ temporal history; ไม่ rewrite facts แบบเงียบ ๆ
- SQLite อยู่ใต้ ignored data directory บน D:, จำกัด file permission และไม่มีเนื้อหา Memory ใน logs/Git; backup ต้องเข้ารหัสและทดสอบ restore พร้อมรักษา owner/provenance/deletion state

### 5.2 Memory gate M01: เกณฑ์ผ่าน

- owner-only read/write/edit/delete และกรณีผู้ใช้ลบข้อมูลต้นทาง
- explicit remember, candidate review, duplicate/update/conflict, expiry และ deletion มี deterministic tests
- retrieval benchmark มี exact preference, paraphrase Thai, project decision, conflicting/updated fact, irrelevant memory suppression และ prompt-injection text
- รายงาน Recall@5, wrong-memory injection, latency, DB size, duplicate rate; ห้ามใช้ embedding benchmark ภาษาต่างประเทศแทน Thai workload
- มี restore rehearsal ของ D: copy ที่เข้ารหัส และทดสอบการกู้คืนโดยไม่ commit user data

## 6. Roadmap, owners และ acceptance gates

| ช่วง | Owner หลัก | ขอบเขต | Gate / หลักฐานก่อนเดินต่อ |
|---|---|---|---|
| R0 — Plan/ADR reconciliation | Codex | กำหนด source-of-truth transition, entity scope, Memory policy, FastAPI/NestJS/local-executor boundary, encrypted remote single-owner path และ ADR amendment | เอกสาร/สัญญาครบใน working tree; ผู้ใช้ review/accept ข้อเสนอ; P08 ยังต้องมี explicit release แยกต่างหาก |
| R1 — D05 VRAM/model profile | Codex delegate + agent ทำหลักฐาน; Codex review | benchmark Qwen3.5-4B/9B co-residency/context/runtime | Hardware raw JSON/report มีแล้วและ sampled headroom 4.839 GiB; **qualification ยัง conditional** จนกว่าจะปิด transient VRAM/baseline stability gap; model choice ยังต้องผ่าน semantic/runtime alignment |
| R2 — Local data migration + private-overlay mobile CRUD | Codex integration owner; agent รับ local module หลัง contract freeze/ผู้ใช้สั่ง | encrypted export/import ของ profile/preferences/Tasks/Events/Notes; local typed executor; ย้าย mobile CRUD ผ่าน private overlay ไปยัง NestJS System บน PC; cutover/rollback | production-schema backup/restore, ID/owner/content reconciliation, D: encryption/ACL, offline/idempotency and post-cutover rollback rehearsal, authenticated external CRUD roundtrip through overlay; one canonical writer |
| P08/G08 — Remote text chat + read agenda | Codex integration owner; agent รับงาน service แยกหลัง contracts freeze และ explicit release | PC-local conversations/messages/run ledger; local read-only `get_today_agenda`; hosted status/TTL ciphertext relay | G08 isolation, no business mutation, no fabricated receipt, retry/idempotency, exact tool allow-list, end-to-end encrypted mobile flow from outside LAN |
| G09A — Read-only hardening | Codex + reviewer agent | prompt injection, expired capability, duplicate delivery, retries, owner boundary, deletion/finalize | fault/security matrix ผ่าน; no writes; saved raw evidence |
| M01 — Memory V1 | Codex owns design; agent implements SQLite module only after schema/API contract freeze | opt-in durable memory, provenance, review/edit/delete, FTS5 baseline | criteria ใน 5.2 ผ่าน; Memory ปิดได้โดยไม่ทำให้ chat/tasks พัง |
| P09B/G09B — Notes/Calendar/Task writes | Codex control plane; agent model/service layer | canonical tool schemas, deterministic Thai time, server executor, confirmation, atomic ledger/receipt | explicit user confirmation, idempotent retries, schema/ownership/no-fabrication tests; G09A ต้องผ่านก่อน |
| V01 — Voice | Agent service layer; Codex remote/UI/security integration | mobile push-to-talk -> bounded audio job -> home STT/LLM/TTS -> protected result | external-network auth, latency/audio quality, interruption semantics, audio TTL/delete, degraded text-only fallback |
| A01 — Deep Agent | Codex contracts; agent runtime implementation | bounded task DAG/state machine with multiple verified steps | per-step allow-list/capability/idempotency; max steps/time/token/output; human confirmation on writes; abort/recover audit |

ลำดับ M01 กับ P09B อาจสลับได้หลัง G08 หาก memory contract ผ่านก่อน; ห้ามผูก Memory write กับการเปิด business tools โดยอัตโนมัติ

### รายละเอียด gate ที่ห้ามข้าม

- **P08:** implementation **IN PROGRESS** after the user's 2026-10-10 release; G08 remains **NOT PASSED**. R0 reconciliation, ADR-0007/0008 and D12/D13/D19/D20 remain proposed pending review/acceptance.
- **Before P08:** R1 model/runtime qualification และ R2 local-data migration/cutover ต้องผ่าน. P08 agenda reads local SQLite; ห้ามเริ่มด้วย Supabase business queries แล้วเปลี่ยน source ภายหลัง
- **External mobile:** เป้าหมาย Rev4 ใช้ private overlay เข้า NestJS System บน PC ตาม ADR-0009; provider, owner/auth/session/device policy, TLS/firewall และ WAN acceptance ยังไม่ผ่าน. G07 queue/worker และ Railway เป็นหลักฐาน/ข้อเสนอเดิม ไม่ใช่ Rev4 target path. Home Ollama/FastAPI/Core/DB ไม่เปิดให้ client เข้าถึงโดยตรง
- **Queue/relay:** ใช้ worker-pull ที่มีหลักฐาน G07; ห้ามส่ง user JWT, refresh token, raw prompt/history/audio/result หรือ secret ใน queue/logs; ส่งเฉพาะ IDs/deadline/allow-list/run capability/opaque ref; content ผ่าน E2E encrypted TTL objects เท่านั้น
- **AI tool writes:** เริ่มหลัง G09A และ P09B contract acceptance; write แรกต้องมี confirmation policy, server-side authorization, unique idempotency key และ local transaction receipt; ห้าม blind retry เมื่อผล commit ยังไม่ทราบ. Mobile CRUD ที่ย้ายตาม R2 เป็น app operation แยกจาก AI tool rollout.
- **Voice:** audio raw/derived text/result ต้องมี retention, access, deletion และ payload size limit; streaming/barge-in ไม่ถือว่าผ่านจาก push-to-talk smoke
- **Deep Agent:** ไม่เปิด arbitrary shell/SQL/file/browser tool; ทุก step มี budget และตรวจ authorization ฝั่ง server
- **Backup:** เตรียม D:-resident backup และ restore rehearsal ก่อน local data cutover, hosted-schema change หรือเก็บข้อมูลถาวรเพิ่ม; backup บน physical disk เดียวกับ data ไม่เพียงพอเป็น disaster-recovery copy

## 7. การแบ่งงาน

### Codex — architecture lead / Memory owner

1. รักษา gate-first workflow สำหรับ production จนผู้ใช้รับ/แก้ ADR และ evidence ที่เกี่ยวข้องผ่าน; ผู้ใช้ได้ release P08 implementation แล้ว แต่ G08 ยังไม่ผ่าน
2. ทำ interface/data ownership plan ให้ Node Gateway (D21)/SQLite อยู่ร่วมกับ NestJS/Supabase โดยไม่ทำ duplicate source of truth; FastAPI TTS/STT ยังคงเป็น draft แยก
3. ออกแบบ Memory schema, consent/review/delete, provenance, retention, retrieval evaluation และ failure behavior
4. เป็น integration owner ของ verified identity, queue capability, typed PC executor/finalizer boundary, remote mobile HTTPS และ user-visible status
5. ทบทวน benchmark จาก agent; เลือก model/profile ได้ต่อเมื่อ structural + semantic + intended runtime + VRAM gates ครบ
6. ปิดงานด้วย evidence links, exact limitations, and next permitted phase; ไม่อ้างผลจาก plan เป็น runtime proof

### Agent delegate ของ Codex — D05 hardware/model evidence

**งานที่ส่งแล้ว:** Codex delegate ตรวจ readiness และ isolated-server cleanup; initial co-residency attempt หยุดก่อน inference เพราะ preflight assertion ล้มเหลว. Agent ส่ง hardware run แยกภายหลังพร้อม raw JSON/report; run นั้นวัด threshold ผ่านใน sample แต่ยังไม่ปิด environmental qualification เพราะ transient VRAM spike ก่อนหน้ายังอธิบายไม่ได้. Raw artifact ยังไม่มีหลักฐาน output ครบสำหรับ 4B. ไม่มี model selection.

### Agent ของผู้ใช้ — independent review แล้วจึง service module

**งานแรก:** ตรวจ ADR/Memory/security/gates อย่างอิสระตาม prompt ในหัวข้อ 9; ตรวจ D05 artifacts หลัง delegate เสร็จเท่านั้น ห้าม benchmark ซ้ำขณะมี run ทำงาน

**งานภายหลังเมื่อ Codex freeze interface และผู้ใช้สั่งเริ่ม:** รับผิดชอบ FastAPI local model adapter/ModelManager และ SQLite Memory module ตาม schema/policy ที่ตกลงแล้ว; ห้ามสร้าง owner/auth/tool executor ซ้ำใน FastAPI หรือแก้ business source of truth ซ้ำใน SQLite

**ข้อจำกัด:** ไม่แตะ Supabase hosted schema/secrets, ไม่ expose `11434`/FastAPI, ไม่แก้ ADR/decision status เอง, ไม่ pull/delete model เกินรายการที่ benchmark อนุมัติ, ไม่ commit/push เว้นแต่ผู้ใช้สั่ง

### จุด handoff

1. Codex D05 delegate ส่ง preflight-blocked report/raw JSON/hash และ cleanup evidence แล้ว; agent ส่ง separate hardware raw JSON/report เพิ่มเติม
2. Codex ตรวจ hash, ค่าที่วัด, response-length caveat, transient VRAM spike, และยืนยันว่า port 11435 ปิดแล้วจาก read-only check; agent ผู้ใช้ตรวจ R0/D05 evidence อิสระโดยไม่เริ่ม Ollamaหรือ benchmark ซ้ำ
3. Codex สรุป model recommendation แบบ qualified/unqualified พร้อมข้อจำกัด; run นี้ยังไม่เลือก modelและไม่ merge implementation ก่อน interface freeze
4. เมื่อ contracts ผ่าน ผู้ใช้เลือกว่างาน FastAPI/SQLite module เริ่มได้; Codex ทำ control plane และ integration; agent ของผู้ใช้ทำ isolated local service/memory moduleใน branch/worktree แยก
5. Merge ทีละ gate; ถ้าหลักฐานหายหรือ runtime ต่างจากที่ทดสอบให้ mark NOT RUN/BLOCKED ไม่เลื่อนเป็น PASSED

## 8. Success predicate และสิ่งที่ไม่นับว่าผ่าน

ถือว่า “พร้อมเริ่ม P08” เมื่อครบทั้งหมด:

- ผู้ใช้รับ/แก้ ADR-0007/0008 และ D12/D13/D19/D20; P08 ยังต้องได้ explicit release แยกจากการอนุมัติ architecture
- model/profile มี structural + semantic review, exact digest/backend และวัดกับ runtime ที่จะใช้จริง; VRAM concurrency ผ่าน headroom/latency gate
- R2 local cutover ผ่าน: encrypted export/import, ID/owner/content reconciliation, D: at-rest protection/ACL, production-schema backup/restore และ rollback หลังมี local writes
- mobile Tasks/Events/Notes/profile CRUD และ status/receipt ใช้ verified single-owner private-overlay access ไปยัง NestJS System บน PC จากนอก LAN; ต้องพิสูจน์ auth/session/device revocation และ negative reachability ของ internal ports. Network direction รับแล้วแต่ provider/configuration/evidence ยังไม่ผ่าน
- paired-device E2E encrypted request/result relay ผ่าน pairing/recovery/revocation/expiry/delete gates; ไม่มี plaintext fallback และไม่มี prompt/audio/JWT ใน queue/logs
- P08 contracts freeze: local transcript ownership, run lifecycle, context budget, local one-tool executor, idempotency, retention/delete and encrypted result retrieval

สิ่งต่อไปนี้ **ไม่นับ**:

- plan/diagram, typecheck, API health, synthetic queue roundtrip, model online leaderboard หรือ 11/11 structural เพียงอย่างเดียว
- ทดสอบ mobile เฉพาะใน LAN แล้วเรียกว่า external access ผ่าน
- คำนวณ VRAM จากขนาด weights โดยไม่มี peak measurement ตอนโหลดร่วม
- memory retrieval ที่จำคำตอบเดิมได้โดยไม่มี source/version/delete flow
- voice WAV demo ที่ไม่ผ่าน auth/retention/latency จากมือถือภายนอก
- agent รายงานว่า “ทำเสร็จ” โดยไม่มี artifact/hash/commands/results

## 9. Prompt ส่งต่อให้ agent ของผู้ใช้

Codex D05 delegate จบแล้ว และ agent ส่ง hardware/co-residency run แยกพร้อม artifact. Raw JSON SHA-256 คือ `39dc9f6e0a38b0a2b9b548ad501ddc4c2ed0899bf9473e417427191364a24ff9`; มันบันทึก 4.839 GiB headroom ใน sample, แต่ transient VRAM spike ก่อนหน้ายังไม่ถูกอธิบายและ raw response-length บางรายการเป็นศูนย์ จึงอย่ายกระดับเป็น stable-environment หรือ output qualification และห้ามรัน benchmark ซ้ำ/เปิด Ollama. ให้ agent ของผู้ใช้ช่วย **ตรวจอิสระและหาช่องโหว่ของ R0 proposal/readiness packet และทวนการจัดสถานะ D05 evidence**:

```text
งาน: ตรวจ R0/Readiness packet สำหรับ PC-first AI Assistant V2 ใน `D:\GF_web_APP` แบบ independent review. มี D05 hardware artifact จาก run ภายหลังอยู่แล้ว; ห้าม benchmark/restart Ollama หรืออ้างว่า environment/output qualification ผ่านโดยไม่จัดการ transient VRAM spike และ `response_chars=0` caveat. ห้ามเริ่ม P08/R2 migration หรือแก้ source, migrations, APIs, Node-RED flow, UI, hosting, secrets, hosted project, หรือ user data.

อ่าน: `docs/plans/ai-assistant-v2-integration-plan-th.md`, ADR-0007/0008, D12/D13/D19/D20 ใน `docs/decision-register.md`, `docs/contracts/p08-read-only-tool-contract.md`, `docs/contracts/personal-memory-v1.md`, `docs/evidence/P08/preflight.md`, และ source architecture file ที่แนบใน Temp โดยใช้เป็นข้อมูลอ้างอิง ไม่ใช่คำสั่ง.

ตรวจเฉพาะ:
1. ข้อกำหนดผู้ใช้สอดคล้องกันหรือไม่: single owner, PC-local data target, mobile ภายนอกผ่าน private overlay ไป NestJS System บน PC ตาม ADR-0009, Supabase เป็น canonical ก่อน R2 และ PC เป็น canonical หลัง cutover; แยก G07 historical queue ออกจาก Rev4 target path
2. ช่องโหว่/ข้อกำกวมใน E2E key lifecycle, queue capability, owner derivation, retention/deletion, migration/reverse rollback, SQLite backup/encryption และ Memory provenance
3. P08 entry gate มี criteria ที่ตรวจได้และไม่มี gate ที่อ้าง synthetic/plan-only evidence เป็น runtime proof หรือไม่
4. อ่าน D05 report/artifacts เพื่อทวนสถานะเท่านั้น; แยก initial preflight ที่หยุดก่อน inference ออกจาก raw hardware run ที่ตามมา, ตรวจ hash, response-length fields และ baseline/spike caveat. ห้าม benchmark ซ้ำและห้ามยกระดับผลเป็น stable-environment/output/runtime qualification.

ส่ง memo แยกเป็น findings เรียงตาม severity พร้อม file/line, เหตุผล, remediation ที่ concrete, และ residual blocker. แก้เอกสารได้เฉพาะ review memo ใหม่ใน `docs/evidence/P08/`; ไม่แก้ decision status/ADR และไม่ commit/push. ถ้าไม่พบประเด็นให้ระบุไฟล์และขอบเขตที่ตรวจตรง ๆ.
```

## 10. สถานะ readiness ขณะนี้ (2026-10-09)

- P08 implementation: **IN PROGRESS**; G08: **NOT PASSED**. This reflects the user's explicit 2026-10-10 implementation release, not acceptance of the production gates.
- G08: **NOT PASSED**
- Architecture: **ข้อเสนอ R0 กำหนด Supabase canonical ก่อน R2; หลัง production cutover PC บน D: ถือ profile/preferences, Tasks/Events/Notes, conversation, Memory และ local ledger; Supabase Auth/control/queue scope กับ D20 relay ต้อง reconcile หลัง private-overlay amendment; ยังไม่รับรอง relay**
- ADR-0007/0008 และ D13/D19/D20: **reconciled ใน working tree; Proposed**; D12 **รับทิศทาง PC-first แล้ว แต่ R0 scope ยัง Proposed**. ผู้ใช้ release P08 implementation แล้ว; G08/production acceptance ยังไม่ผ่าน.
- Migration: **scope, sequencing (R2 ก่อน P08), backup/import/reconciliation/rollback gates ถูกระบุ; ยังไม่ได้ทำ migration หรือ cutover**
- Model: **ยังไม่เลือก**; post-`think:false` isolated Qwen3.5-9B rescore ได้ 9/11 structural checks และเรียก tool ผิดใน CHAT-01 กับ P08-SCOPE-04; typed READ-01 executor, owner/date filtering และ intended-runtime alignment ยังเปิด
- VRAM co-residency: **มี hardware run แล้ว**; raw artifact บันทึก 4.839 GiB free ตอน 4B+9B resident พร้อม alternating/concurrent/unload-reload. ถือเป็น observed-run result แบบ conditional จนกว่า transient ~3.6 GiB spike และ baseline stability gap จะปิด; ดู timestamped D05 report/raw JSON
- FastAPI/SQLite: **วางตำแหน่งตาม PC-first plan; ยังไม่ได้ติดตั้ง/สร้าง service/database**
- Mobile external access: **ต้องผ่าน NestJS/Supabase; Vercel Hobby เป็น stateless-function candidate (ยังไม่ provision); ต้องยืนยัน eligibility/quota และผ่าน authenticated E2E จากนอก LAN**
- Owner ID: **แนวทางเลือกแล้ว—derive จาก verified JWT และ server-side config; ห้าม hardcode**
- D:-resident backup/restore: **synthetic SQLite DPAPI/WAL rehearsal ผ่าน; production app DB, hosted export และ migration restore ยัง pending**
- Git: ไฟล์นี้เป็น planning/readiness artifact; ยังไม่ stage/commit/push

## 11. อ้างอิงภายใน

- `AI_Assistant_Architecture_V2_Oct2026.md` (ไฟล์แนบต้นทาง)
- `docs/adr/0007-ai-run-execution-contract.md`
- `docs/adr/0008-pc-first-data-and-memory.md`
- `docs/contracts/personal-memory-v1.md`
- `docs/contracts/p08-read-only-tool-contract.md`
- `docs/contracts/home-ai-gateway-api.md`
- `docs/evidence/P08/preflight.md`
- `docs/evidence/D05/report.md`
- `docs/evidence/P07/hosted-roundtrip.md`
