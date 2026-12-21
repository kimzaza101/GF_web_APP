# ภาพรวมโปรเจกต์ ARIA × Sparks

ตรวจเอกสารเทียบ source: **2 พฤศจิกายน 2026, Asia/Bangkok** · Workspace `D:\GF_web_APP` · Branch `codex/rev4-ai-core`

ใช้ [Master plan Revision 2.83](../AI_Secretary_Master_Plan_Latest_TH.md) เป็นอำนาจด้านขอบเขตและการตรวจรับ ภาพรวมนี้อธิบาย source ปัจจุบัน; หลักฐาน functional/release ล่าสุดที่ใช้เป็นของวันที่ 25 ต.ค. ไม่ใช่ผลตรวจระบบทั้งชุดวันนี้ ดู [บันทึกการตรวจ](audits/documentation-refresh-2026-11-02-th.md)

## เส้นทางระบบ

```mermaid
flowchart TB
  C[Web / PWA / Android: Angular + Ionic + Capacitor] --> A[Supabase Auth]
  C -->|HTTPS encrypted request| V[Vercel relay handlers]
  V --> Q[Supabase encrypted relay jobs]
  W[Home PC outbound worker] -->|claim / renew / complete| Q
  W -->|decrypt and allowed loopback dispatch| S[NestJS System Core]
  S --> D[(SQLCipher SQLite schema 10 on PC)]
  S -->|run input and signed grants| G[Node ESM Gateway]
  G -->|typed SystemPort tools| S
  G --> O[Ollama local models]
  G --> T[FastAPI TTS 8090 / F5 8092]
  C --> L[AudioQueue / RMS LipSync / CharacterController / Live2D]
  P[Android CalendarProvider] -->|bounded observations and timed mappings| C
```

[ADR-0010](adr/0010-vercel-supabase-pc-relay.md) กำหนด app ingress; Node Gateway เป็น Core orchestrator ตัวเดียว Supabase ใช้ cloud identity และ encrypted relay ข้อมูลธุรกิจ canonical อยู่ใน SQLCipher บน PC ไม่ใช่บน relay queue Tailscale ใช้สำหรับ operator connectivity ส่วน Node-RED/PGMQ/n8n เป็นเส้นทางหรือเครื่องมือจาก baseline P07 เดิม

Remote use ต้องมี cloud Auth/relay, เครือข่าย และ PC พร้อมใช้งาน Local-first ไม่ได้หมายถึง offline-first writes มี legacy Supabase-backed controllers อยู่ร่วมกับ local repositories; Client เลือก backend ผ่าน configuration โดยไม่มี automatic dual write

## ส่วนประกอบและขอบเขต

| ส่วน                           | Source / หน้าที่                                                                                                                               |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/client`                  | Angular/Ionic UI, Capacitor Android, pairing, secure storage adapter, business pages, Chat, notifications, Audio/Live2D                        |
| `apps/api`                     | NestJS, local sessions, owner-scoped repositories, schema/migrations, confirmations, run/events/receipts, Memory, Files, calendar observations |
| `packages/contracts`           | Zod contracts และ R4-IPC v0.2; schema ของ messages, tools, receipts และ device observations                                                    |
| `packages/behavior-planner`    | Pure TypeScript semantic behavior logic; ไม่เปิด DB/network/LLM และไม่เขียน model parameters เอง                                               |
| `infra/home-ai-gateway`        | Routing/planning/persona, signed System tools, receipt-based response, Memory retrieval/extraction และ speech provider                         |
| `infra/home-ai-worker` / `api` | Outbound PC worker และ Vercel encrypted relay handlers                                                                                         |
| `infra/tts-service`            | FastAPI TTS และ F5/Vocos offline runtime; STT source เก่าอยู่นอก scope                                                                         |
| `scripts` / `docs/evidence`    | Automated checks, operations tools และหลักฐานแบบระบุวันที่                                                                                     |

System ตรวจ owner/session/grant, execute tools และสร้าง receipts; AI Core ไม่มีสิทธิ์เปิด DB หรือสร้างผลสำเร็จแทน System Client render ผลที่ validate แล้ว และไม่ใช่ผู้กำหนดสิทธิ์จากข้อความของผู้ใช้ ห้ามเปิด model/Core/Gateway/DB/executor เป็น public listener

## ความสามารถปัจจุบัน

| ความสามารถ                       | สถานะและขีดจำกัด                                                                                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tasks / Events / Notes / Profile | มี paired local business APIs/UI และ optimistic version guards; แยกผล controlled fixtures จาก Owner mutation จริง                                                                              |
| AI writes                        | `tasks.create/update/complete`, `events.create/update`, `notes.create/update`; 7 คำสั่งต้องยืนยันทีละรายการ หมดอายุ 5 นาที; AI delete และ AI reminder creation ไม่อยู่ใน scope                 |
| Chat / run events                | Persisted conversations, bounded event batches, resume/retry/interrupt source; broader reconnect/fault acceptance ยังคง deferred ตาม Owner                                                     |
| Calendar                         | หมวด work/appointment/important/holiday/other; native timed-event mappings; read-only all-day overlay และ PC monthly mirror ไม่มีการ import holidays เป็น canonical events                     |
| Calendar Chat                    | [Bounded range read](contracts/calendar-range-read.md), signed `calendar.range.read`, run-bound native snapshot, deterministic concise date/name answer; มี incomplete-coverage notice         |
| Native sync                      | Phone ต้องเปิด ARIA/online เพื่อ refresh; monthly mirror จำกัด 1,000 items/48 KiB และระบุ partial/source/time; ไม่อ้าง closed-app sync/delete propagation หรือ timed recurring two-way support |
| Memory                           | Local policy/store และ vector retrieval แยกจาก document search; Owner-approved W06 scope ตาม E151                                                                                              |
| Files / documents                | Upload/index/lexical FTS5 retrieval, bounded relay download พร้อม chunk/hash checks และ Android save; ไม่มี document vector index/OCR/malware scanner                                          |
| Reminders                        | Foreground UI/native scheduling; มี controlled emulator และ physical sample evidence; exact scheduling ขึ้นกับ permission และมี inexact fallback ไม่ใช่ delivery SLA                           |
| Character / TTS                  | Live2D ผ่าน CharacterController, behavior intents และ RMS lip-sync; F5 asset preflight ตรวจ qualified offline runtime files                                                                    |
| External providers               | Read-only adapters/controlled fixtures มี source; บัญชี Google/Moodle จริงถูกตัดจาก required scope                                                                                             |

Canonical appointments ที่แก้ไขได้และ phone all-day observations ที่อ่านอย่างเดียวเป็นคนละชุดข้อมูล การอ่านวันหยุดจากสอง subscriptions ไม่ควรสร้าง canonical holiday ซ้ำ การตอบสั้นอาจรวม alias วันปิยมหาราช/Chulalongkorn Day ในการนำเสนอ แต่เก็บ source records ใน receipt

## Model, TTS และขอบเขตที่ Owner ยืนยัน

Master plan บันทึก E151 อนุมัติ composite profile `scb10x/llama3.1-typhoon2-8b-instruct`, Router `qwen3:1.7b`, Fast `qwen3.5:4b`, Deep `qwen3.5:9b` และ Memory `embeddinggemma:latest` 512D threshold 0.35 ไม่ได้ตรวจ loaded models หรือ inference ใหม่ในรอบเอกสารนี้

TTS ใช้ qualified offline F5/Vocos cache ซึ่งเป็น runtime dependency วันที่ 25 ต.ค. คืนไฟล์เดิมและตรวจ publisher digests แล้ว; synthesis/paired HTTP/provider ผ่าน แต่ audible playback บน PC/phone หลัง repair ยังไม่ยืนยัน ไม่ใช้ health/build ผ่านแทนการได้ยินเสียงจริง

E160 เป็น personal-use closure ที่ Owner รับรองแล้ว; E159 false mouth PASS ยังถูกถอน STT และ W04 recovery ถูกตัดออกจาก required scope งาน resilience/reconnect/timing/performance ที่ deferred ไม่ได้กลายเป็น mandatory blockers อีกครั้ง สิทธิ์ commercial redistribution ไม่ได้รับการรับรองจาก personal-use closure

## ผลตรวจและ release ที่มีหลักฐาน

| รอบ                 | ผลที่อ้างได้                                                                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PC calendar 25 ต.ค. | Full CI 783 (root596/Gateway155/Worker32), browser fixture 8 checks/3 widths, physical phone publication และ actual Owner PC read; PC mutation QA ใช้ isolated owners |
| Desktop UI 25 ต.ค.  | Focused133; browser29 layouts/15 groups; deploy/promote มีหลักฐาน; ไม่รัน full CI ใหม่                                                                                |
| TTS repair 25 ต.ค.  | TTS48, Node20, real HTTP/provider7, non-silent WAV; audible endpoint retest ยังเปิด                                                                                   |
| Local probes 2 พ.ย. | API health/readiness, Gateway และ TTS ที่ default ports ตอบ `ECONNREFUSED` ทั้งหมด ไม่ได้ restart เพื่อทดสอบ                                                          |

หลักฐาน release ล่าสุดแยก web `main-4PTBOP3T.js` / Android `main-WKYBZKUK.js` หลัง desktop-only update จึงไม่อ้างว่า bundle เหมือนกัน และไม่อ้างว่า production/device ยังอยู่เวอร์ชันนี้โดยไม่ได้ตรวจสด ดู [desktop verification](evidence/UI-V4/20261025/desktop-ui/verification.json), [calendar verification](evidence/UI-V4/20261025/pc-calendar/verification.json), [TTS verification](evidence/UI-V4/20261025/tts-repair/verification.json)

## Toolchain และวิธีตรวจ

เวอร์ชันที่ pin ใน source: Node `.nvmrc` 24.18.0, npm 11.12.1, Angular22.2.1, Ionic9.0.6, Capacitor core8.5.2 (CLI8.4.3), NestJS12.1.2, TypeScript6.0.3; อ่าน package manifests/lockfile ก่อนเปลี่ยน dependencies เวอร์ชันเหล่านี้ไม่ใช่ผลสำรวจ tool ที่กำลังรันอยู่

ตั้ง process-scoped caches/temp/build paths บน D: ตาม [README](../README.md) และใช้ Android SDK เดิมที่ `E:\AndroidSDK` จากนั้นเลือก checks ที่ตรงกับงาน:

```powershell
npm run ci
npm run test:gateway:ci
npm run test:worker:ci
npm run test:calendar:client
npm run test:tts
```

`npm run ci` รวม format/lint/typecheck/build/tests/health smoke แต่ไม่ใช่การรับรอง live model, hosted Owner flow, audible playback หรือ physical device ทุกกรณี `test:live`/`test:live:http` เป็น legacy Supabase checks ต้องตรวจ prerequisites แยก ไม่ใช่คำสั่งเริ่มระบบ Rev4 ตามปกติ

## เอกสารที่ใช้ทำงานต่อ

อ่าน [Master plan](../AI_Secretary_Master_Plan_Latest_TH.md), [handoff](agent-handoff.md), [requirements](requirements-traceability.md), [decisions](decision-register.md), [risks](risk-register.md) และ [documentation review](audits/documentation-refresh-2026-11-02-th.md) ก่อนเลือกงาน ภาพรวมเดิมถูกเก็บครบที่ [historical overview](reference/archive/project-overview-before-20261102.md) เพื่อรักษารายละเอียดเก่า แต่ไม่ใช้เป็น current status
