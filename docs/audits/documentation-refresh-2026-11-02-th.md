# ตรวจเอกสารหลักเทียบโค้ด — 2 พฤศจิกายน 2026

ขอบเขต: อัปเดตเอกสารหลักให้ตรงกับ source ใน workspace และหลักฐานที่เก็บไว้ ไม่ใช่การเปลี่ยน application หรือการตรวจรับระบบใหม่ วันที่ทั้งหมดใช้ Asia/Bangkok

## ฐานข้อมูลที่ใช้ตรวจ

- Branch `codex/rev4-ai-core`; HEAD `aaa94ab685e2fed64a87a67d37165c9ecb81d773` มีทั้ง modified และ untracked work เดิม จึงไม่ถือว่า HEAD แทน source ที่ใช้งานทั้งหมด
- แผนหลัก Revision 2.81 และมติ E17/E58/E151/E152/E158/E160 ใช้อ้างอิงขอบเขตที่ตกลงไว้; ปรับเป็น Revision 2.82 โดยไม่เปลี่ยนมติ
- ตรวจ registration, routes, database version, shared write/calendar contracts, relay download implementation, deterministic calendar reply และ F5 asset preflight
- อ่านผลตรวจแบบมีวันที่: [PC calendar](../evidence/UI-V4/20261025/pc-calendar/verification.json), [desktop UI](../evidence/UI-V4/20261025/desktop-ui/verification.json), [TTS repair](../evidence/UI-V4/20261025/tts-repair/verification.json) และ [calendar range contract](../contracts/calendar-range-read.md)

## ข้อเท็จจริงที่แก้ให้ตรงกัน

| ประเด็น           | สถานะที่ใช้ต่อ                                                                                                                | แหล่งอ้างอิงใน repo                                                                                                                                                                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| เส้นทาง app       | Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS → SQLCipher; Supabase Auth เป็น cloud identity          | [ADR-0010](../adr/0010-vercel-supabase-pc-relay.md), [worker](../../infra/home-ai-worker/src/relay-worker.mjs), [app module](../../apps/api/src/app.module.ts)                                                 |
| Canonical storage | PC SQLCipher SQLite, source schema 10; legacy Supabase CRUD ยังอยู่ร่วมกันและเลือก backend ผ่าน config                        | [database](../../apps/api/src/local-data/database.ts), [client data access](../../apps/client/src/app/core/api-client.service.ts)                                                                              |
| AI writes         | 7 tools: tasks create/update/complete, events create/update, notes create/update; ยืนยันต่อรายการ 5 นาที; AI delete ไม่อนุญาต | [contracts](../../packages/contracts/src/rev4-write-tools.ts), [confirmation service](../../apps/api/src/assistant-runtime/rev4-write-confirmation.service.ts)                                                 |
| Calendar Chat     | มี bounded range read เพิ่มจาก today reads; deterministic date/title reply พร้อม coverage notice                              | [range contract](../contracts/calendar-range-read.md), [reply](../../infra/home-ai-gateway/src/rev4/structured-read-reply.mjs)                                                                                 |
| Phone calendar    | canonical timed events กับ native mappings แยกจาก read-only all-day observations; PC monthly mirror มี owner/device binding   | [phone contract](../../packages/contracts/src/phone-calendar.ts), [device contract](../../packages/contracts/src/device-calendar.ts), [controller](../../apps/api/src/local-data/phone-calendar.controller.ts) |
| Files             | มี bounded encrypted relay download และ Android save; documents ใช้ lexical FTS5; vector Memory แยกต่างหาก                    | [download](../../apps/client/src/app/core/local-file-download.mjs), [file API](../../apps/api/src/local-data/local-files.controller.ts), [indexer](../../apps/api/src/local-data/local-document-indexer.ts)    |
| TTS               | มี qualified offline F5/Vocos asset check; cache เป็น runtime dependency ไม่ใช่ disposable cache                              | [asset check](../../infra/tts-service/app/core/f5_assets.py), [TTS README](../../infra/tts-service/README.md)                                                                                                  |
| Releases          | วันที่ 25 ต.ค. web `main-4PTBOP3T.js`, Android `main-WKYBZKUK.js`; ไม่ใช่ bundle เดียวกันหลัง desktop adaptation              | [desktop report](../evidence/UI-V4/20261025/desktop-ui/report-th.md), [PC calendar report](../evidence/UI-V4/20261025/pc-calendar/report-th.md)                                                                |

Source clarification: การ refresh หลังยืนยันใน Client ใช้ `refreshBusinessDataAfterConfirmation()` และ per-entity `refreshAfterConfirmedWrite()` ไม่พบ `SystemDataEventsService` / `business_state_changed` ที่แผนเดิมอ้าง จึงแก้คำอธิบาย current implementation และเก็บบันทึก E152 เดิมเป็นประวัติ

## ผล runtime ที่ตรวจในรอบนี้

ใช้ Node fetch, GET แบบไม่เปลี่ยนข้อมูล, timeout 3 วินาทีต่อ endpoint และแสดงเฉพาะ status/error ไม่อ่าน Owner content หรือ credential fields

| Endpoint บน loopback           | ผลวันที่ 2 พ.ย. 2026 |
| ------------------------------ | -------------------- |
| `http://127.0.0.1:3001/health` | `ECONNREFUSED`       |
| `http://127.0.0.1:3001/ready`  | `ECONNREFUSED`       |
| `http://127.0.0.1:3002/health` | `ECONNREFUSED`       |
| `http://127.0.0.1:8090/health` | `ECONNREFUSED`       |

ผลนี้หมายถึงไม่รับ connection บน endpoint ที่ตรวจ ณ เวลานั้น ไม่พิสูจน์สาเหตุ ไม่ตรวจ endpoint ที่อาจเปลี่ยนไปตาม local configuration และไม่ยืนยันว่า public web หรือ deployment ล่าสุดหยุดทำงาน ไม่ได้ start/restart services, โหลดโมเดล, ทดสอบเสียง หรือเปลี่ยน deployment

## แยกผลตรวจเก่าจากรอบนี้

- 25 ต.ค. PC calendar full CI: 783 ผ่าน (root 596 / Gateway 155 / Worker 32), browser fixture 8 checks บน 3 widths; มี actual phone publication และ Owner PC read แต่ไม่มี Owner appointment mutation เพื่อ QA
- Desktop UI: focused 133, browser 29 layouts / 15 groups; ไม่ได้รัน full CI ใหม่ในรอบ UI นี้
- TTS repair: TTS 48, Node audio/relay 20 และ real paired HTTP/provider 7 checks; WAV จริงไม่เงียบ แต่ audible playback บน PC/phone หลัง repair ยังไม่ยืนยัน
- ตัวเลขข้างต้นไม่ใช่ผล tests วันที่ 2 พ.ย. งานรอบนี้ตรวจเอกสารและ source แล้วตรวจ formatting, local links และ consistency ตามผลที่บันทึกท้ายเอกสาร

## ขอบเขตที่ยังคงเดิม

E160 เป็น Owner-accepted personal-use closure; E159 mouth PASS ที่ผิดยังถูกถอน W04 recovery และ STT ถูกตัดออก; บัญชี provider จริงไม่ใช่เงื่อนไขบังคับ งาน resilience/reconnect/timing/performance ที่ Owner deferred ไม่ถูกเปิดใหม่ การตรวจเอกสารไม่รับรอง commercial redistribution หรือ whole-system readiness

สิ่งที่เหมาะกับงานต่อเมื่อได้รับมอบหมายคือเช็กเหตุผลที่ services ไม่รับ connection และ retest actual PC/phone playback หลัง TTS repair โดยตรวจสถานะเครื่องและการเชื่อมต่อใหม่ก่อน ห้ามใช้สภาพ browser/device วันที่ 25 ต.ค. เป็นข้อเท็จจริงปัจจุบัน

## ผลตรวจเอกสาร

- ตรวจเอกสาร Markdown 18 ฉบับ (รวม archive): UTF-8 ไม่พบ replacement characters; relative local links 788 รายการตรวจปลายทางครบ
- แก้ลิงก์ log ในแผนหลักให้ตรง repo root, ลิงก์ benchmark ใน System plan และเปลี่ยนลิงก์ historical build ที่ไม่มีใน dist แล้วเป็น build identity พร้อมอ้าง manifest เดิม
- Prettier ผ่านสำหรับ README, ภาพรวมใหม่, review นี้ และ Behavior Planner README; ไม่ reformat historical plans/evidence ทั้งชุด
- ตรวจ current master revision/schema/range-read/release identities/runtime observation/confirmation-refresh wording และสร้าง SHA-256 sidecar ใหม่
- ไม่รัน application CI/build/model/device acceptance เพราะงานรอบนี้แก้เฉพาะเอกสาร; ผล functional เก่าคงวันที่และขอบเขตเดิม
