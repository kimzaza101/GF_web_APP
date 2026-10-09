# Requirements traceability

สถานะ ณ 10 ตุลาคม 2026: P03/G03, P04/G04, P05/G05 และ P06/G06 ผ่านและปิดแล้ว. G05 PASSED ตาม `docs/evidence/P05/report.md` (หลักฐานครบทั้ง Web authenticated screenshot, WebGL cleanup/re-entry, และ Android asset-failure fallback + recovery). D03/D04 network direction amended by user to private-overlay ingress; see ADR-0009. This is direction only, not implementation evidence.

| Blueprint section | Requirement | Phase / gate | สถานะปัจจุบัน | Evidence / ข้อจำกัด |
|---|---|---|---|---|
| 1 | ผลิตภัณฑ์, core principles, user stories | P00, G03–G12 | วางแผน | ยังไม่มี feature implementation |
| 2 | Hybrid architecture และ trust boundaries | P01, G07–G11 | ADR-0001 baseline refined by ADR-0006; D03/D04 network direction amended under ADR-0009; Node Gateway selected as single Core orchestrator (D21); broader ADR-0007/0008 decisions remain proposed | G07 Node-RED queue path is existing historical evidence. Rev4 target is private-overlay client ingress to NestJS System on PC; provider, TLS/routing/firewall, app session/device policy, and remote proof are open. Node runtime direction is accepted, but R4-IPC and System↔Core integration are not frozen/verified. Do not expose public listener or Ollama/FastAPI/Gateway/DB/executor. R2 source transition remains proposed and required before P08; no dual-write. P08 remains on hold. |
| 3 | โครงสร้าง repository | G01 | ผ่าน (bootstrap) | npm workspaces, lockfile, CI และ README; baseline และ phase commits อยู่ใน Git history |
| 4 | Ionic/Angular routes และ shell | G02–G04/G12 | Auth/Tasks and P04 Calendar/Notes pages implemented and browser-smoke verified | `npm run ci`/production build and live HTTP checks pass; authenticated Calendar load/form and Notes create/delete browser smoke passed |
| 5 | Live2D loader/controller/mapping | G05–G06 | P05/G05 PASSED; P06/G06 PASSED | P05/G05 passed: saved web screenshot, web runtime cleanup/re-entry proof, and Android asset-failure fallback & recovery. P06/G06 passed controller tests, six-state Android visual matrix, hide plus app-shell navigation/Tasks CRUD, repeated route re-entry, background resume, and `npm run ci` (79/79 tests). Chat remains the P01 route placeholder until P08, which is on hold. See `docs/evidence/P05/report.md` and `docs/evidence/P06/report.md`. |
| 6 | Schema, constraints, RLS, indexes | G02–G04/G07/G08 | P02–P04 schemas plus P07 queue/run-lifecycle migrations applied to hosted Supabase | G07 owner-readable run receipt, queue RPCs, service-only finalize, TTL/retention and cleanup cron verified. R2 proposes moving profile/preferences, Tasks, Events, and Notes into local SQLite before P08; production export/import, restore, reconciliation, cutover, and rollback are not run. P08 transcript/tool ledger is not implemented; no dual-write. |
| 7 | NestJS API และ JWT | G02–G04/G08 | Current CRUD APIs live verified; Rev4 private-overlay System ingress is a target requirement only | `/auth/profile`, `/tasks`, `/events`, and `/notes` live-tested with JWT/RLS against current hosted source. After R2, target operations route through NestJS System on PC via the selected private overlay. No overlay/API route is configured or externally verified; app/device authorization and negative reachability gates remain open. |
| 8 | AI response contract | G08–G09 | draft เท่านั้น | ยังไม่มี AI pipeline |
| 9 | Validated AI tools | P08/G08 first read-only `get_today_agenda`; G09A read-only hardening; G09B write tools | ยังไม่เริ่ม; P08 remains on hold | After R2, P08's typed PC executor reads local canonical Tasks/Events and does not mutate business data; local transcript/run ledger persists on PC while hosted status is metadata-only. Defer writes until G09A and atomic-write/confirmation contract pass; Reminders wait for P10B schema; delete tools remain out of P08 scope. |
| 10 | AI orchestration runtime | G07–G09 | G07 hosted tool-free queue slice passed; Rev4 private-overlay ingress target amended; P08 remains on hold | `infra/node-red/flows/p07-supabase-queue-worker.json` documents the existing G07 runtime; it is not proof or required path for Rev4. Expiry, 3-attempt exhaustion, finalize redelivery, and retention evidence: `docs/evidence/P07/hosted-roundtrip.md`. R2 is not run; C0/runtime/network/auth decisions remain open. |
| 11 | Home gateway/Ollama security | G07/G11 | Local Gateway & Model Layer passed; G07 hosted queue → loopback Gateway → NestJS receipt passed | P07 Gateway uses Bearer auth, concurrency guard (429), and Ollama loopback isolation. G07 synthetic roundtrip passed. D05 Vulkan runs are not model-selection evidence; D05 remains blocked. Rev4 private-overlay ingress is not configured; negative reachability checks for Core/Gateway/DB/executor and broader G11 resilience remain open |
| 12 | Core prompt/persona & Model Layer | G07/G08/G10B | Architecture v1 Model Layer delivered | Dual-Model Router (`/v1/router/intent`), Fast Planner (`/v1/planner/plan`), Deep Planner (`/v1/deep-planner/plan`), Thai Persona Engine (`/v1/persona/speak`), and gateway contract (`docs/contracts/home-ai-gateway-api.md`) delivered; host worker consumes the gateway contract; app chat integration is held for P08 |
| 13 | Auth/RLS/secrets/security | G02/G08–G11 | Live Auth, Tasks & RLS passed; native Android smoke verified | live Gotrue, Mailpit, token verify, A/B/anonymous RLS/API checks passed (`npm run test:live`); debug APK installed and verified on `DNP_NX9` with login and task creation form |
| 14 | Realtime และ HTTP fallback | G10A | ยังไม่เริ่ม | — |
| 15 | Notifications | G10B | ยังไม่เริ่ม | — |
| 16 | Voice | Optional | เลื่อนตามแผน | ไม่ใช่ MVP gate |
| 17 | Failure behavior | G07/G11 | G07 fault subset passed | Verified expired-run cleanup, 3-attempt exhaustion, duplicate finalize after injected ack loss, lease-renew RPC, and accelerated retention. Broader G11 resilience remains |
| 18 | Environment variables | G01/G07–G11 | ตัวอย่างใน P01 | `.env.example` ใช้ placeholder; ไม่มี secret จริง |
| 19 | Development order | P00–P12 | P00–P06 passed | see P03–P06 evidence and `docs/agent-handoff.md` |
| 20 | MVP Definition of Done | G12 MVP | ยังไม่ผ่าน | Bootstrap ไม่ใช่ MVP completion |
| 21 | Functional/security/resilience tests | G02–G12 | P03 passed; P04 live API/DB checks passed | CI covers event/note contracts and timezone edge cases; live G04 tests cover Thai search, overlap, DST, A/B RLS, pagination, stale edit, HTTP CRUD and reload |
| 22 | Demo scenarios 1–4 | G12 | ยังไม่เริ่ม | — |
| 23 | Coding-agent master prompt | ทุก gate | อ่านแล้ว | Handoff prompt จำกัดรอบแรกไว้ P00/P01 |
| 24 | Final hybrid architecture | P01/G12 | ADR-0006 remains historical G07 basis; ADR-0009 accepts private-overlay direction; PC-first data cutover remains proposed/not implemented | G07 hosted queue evidence does not prove Rev4 ingress. No overlay route or external mobile-to-PC path is verified. R2 migration, at-rest protection, backup/restore, reconciliation, and rollback remain future gates. No dual-write. |

เกณฑ์: สถานะ "ผ่าน" ใช้เฉพาะเมื่อ gate มี evidence ตาม execution plan; การมีเอกสารหรือ scaffold ไม่ถือเป็น feature integration.

ผล P03/G03: ดู `docs/evidence/P03/report.md`; recheck CI, live G02/G03 และ Tasks HTTP ผ่านในวันเดียวกัน อุปกรณ์ไม่ได้เชื่อมต่อในการ recheck จึงอ้างอิงหลักฐาน native smoke ที่เก็บไว้ก่อนหน้าเท่านั้น.

ผล P04/G04: migration, API/DB, RLS, Thai search, event overlap/DST, HTTP CRUD และ persistence ผ่าน live checks; production build/typecheck ผ่าน; authenticated browser smoke เปิด Calendar/ฟอร์มนัดหมายและทดสอบสร้าง/ลบบันทึกชั่วคราวผ่านแล้ว. G04 ปิดแล้ว; P04 Android rendering ยังไม่มีหลักฐาน. ดู `docs/evidence/P04/report.md` และ ADR-0004.

ผล P05/G05: loader, WebGL renderer, 9 motions, 12 expressions, controls/diagnostics, watermark hiding, web authenticated screenshot (`web-live2d-debug.png`), WebGL resource release/re-entry บน Web runtime, และ Android asset-failure fallback (`android-live2d-asset-fallback.png`) พร้อม recovery (`android-live2d-recovered.png`) ผ่านครบ 100%. G05 ปิดแล้ว. ดู `docs/evidence/P05/report.md`.

## Parallel packet: Behavior Planner (BP01–BP03)

- Source of Truth: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`)
- Package: `@secretary/behavior-planner` (`packages/behavior-planner/`), wrapper: `BehaviorPlannerService` (`apps/client/src/app/character/behavior/behavior-planner.service.ts`)
- Gates: GBP01, GBP02, GBP03 PASSED.
- Evidence: `docs/evidence/BP/report.md`. Full repo CI suite passes 54 tests; zero runtime dependencies; pure TS without Live2D SDK coupling. CharacterController integration deferred to P06.

