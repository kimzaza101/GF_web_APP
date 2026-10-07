# Requirements traceability

สถานะ ณ 8 ตุลาคม 2026: P03/G03, P04/G04 และ P06/G06 ผ่านและปิดแล้ว. G05 ยังคง BLOCKED ตาม `docs/evidence/P05/report.md`; P06 เริ่มด้วย phase-sequencing amendment ที่ผู้ใช้สั่งโดยตรง และไม่ได้ถือว่า G05 ผ่าน

| Blueprint section | Requirement | Phase / gate | สถานะปัจจุบัน | Evidence / ข้อจำกัด |
|---|---|---|---|---|
| 1 | ผลิตภัณฑ์, core principles, user stories | P00, G03–G12 | วางแผน | ยังไม่มี feature implementation |
| 2 | Hybrid architecture และ trust boundaries | P01, G07–G11 | baseline บันทึกแล้ว | ADR-0001; ยังไม่มี integration |
| 3 | โครงสร้าง repository | G01 | ผ่าน (bootstrap) | npm workspaces, lockfile, CI และ README; baseline และ phase commits อยู่ใน Git history |
| 4 | Ionic/Angular routes และ shell | G02–G04/G12 | Auth/Tasks and P04 Calendar/Notes pages implemented and browser-smoke verified | `npm run ci`/production build and live HTTP checks pass; authenticated Calendar load/form and Notes create/delete browser smoke passed |
| 5 | Live2D loader/controller/mapping | G05–G06 | P05 delivered; G05 BLOCKED; P06/G06 PASSED | P05 remaining evidence: saved web screenshot, web runtime cleanup/re-entry proof, and Android asset-failure fallback. P06/G06 passed controller tests, six-state Android visual matrix, hide plus app-shell navigation/Tasks CRUD, repeated route re-entry, background resume, and `npm run ci` (79/79 tests). Chat remains the P01 route placeholder until P08, which is on hold. See `docs/evidence/P05/report.md` and `docs/evidence/P06/report.md`. |
| 6 | Schema, constraints, RLS, indexes | G02–G04/G08 | P02 profiles, P03 tasks, and P04 events/notes applied | P04 migration applied without resetting local data; A/B isolation and event/note constraints tested live |
| 7 | NestJS API และ JWT | G02–G04/G08 | Profile, Tasks, Events, and Notes APIs live verified | `/auth/profile`, `/tasks`, `/events`, and `/notes` live-tested with JWT/RLS; G04 HTTP CRUD/search persistence passes |
| 8 | AI response contract | G08–G09 | draft เท่านั้น | ยังไม่มี AI pipeline |
| 9 | Validated AI tools | G09A–G09B | ยังไม่เริ่ม | ต้องผ่าน G08 และ atomic-write design |
| 10 | n8n orchestration | G08–G09 | ยังไม่เริ่ม | n8n ไม่อยู่ใน PATH |
| 11 | Home gateway/Ollama security | G07/G11 | Local Gateway & Model Layer PASSED; Cloud route pending tunnel | P07 Gateway delivered (`infra/home-ai-gateway`): Bearer auth, concurrency guard (429), Ollama loopback isolation, tool calling, structured outputs, 768-dim embeddings, dual-model architecture v1; live G07 tests passed (see `docs/evidence/P07/report.md`) |
| 12 | Core prompt/persona & Model Layer | G07/G08/G10B | Architecture v1 Model Layer delivered | Dual-Model Router (`/v1/router/intent`), Fast Planner (`/v1/planner/plan`), Deep Planner (`/v1/deep-planner/plan`), Thai Persona Engine (`/v1/persona/speak`), and API contract (`docs/contracts/home-ai-gateway-api.md`) delivered; n8n agent consumes contracts |
| 13 | Auth/RLS/secrets/security | G02/G08–G11 | Live Auth, Tasks & RLS passed; native Android smoke verified | live Gotrue, Mailpit, token verify, A/B/anonymous RLS/API checks passed (`npm run test:live`); debug APK installed and verified on `DNP_NX9` with login and task creation form |
| 14 | Realtime และ HTTP fallback | G10A | ยังไม่เริ่ม | — |
| 15 | Notifications | G10B | ยังไม่เริ่ม | — |
| 16 | Voice | Optional | เลื่อนตามแผน | ไม่ใช่ MVP gate |
| 17 | Failure behavior | G11 | บันทึกความเสี่ยง | ยังไม่มี fault injection |
| 18 | Environment variables | G01/G07–G11 | ตัวอย่างใน P01 | `.env.example` ใช้ placeholder; ไม่มี secret จริง |
| 19 | Development order | P00–P12 | P00–P04 passed | see P03/P04 evidence and `docs/agent-handoff.md` |
| 20 | MVP Definition of Done | G12 MVP | ยังไม่ผ่าน | Bootstrap ไม่ใช่ MVP completion |
| 21 | Functional/security/resilience tests | G02–G12 | P03 passed; P04 live API/DB checks passed | CI covers event/note contracts and timezone edge cases; live G04 tests cover Thai search, overlap, DST, A/B RLS, pagination, stale edit, HTTP CRUD and reload |
| 22 | Demo scenarios 1–4 | G12 | ยังไม่เริ่ม | — |
| 23 | Coding-agent master prompt | ทุก gate | อ่านแล้ว | Handoff prompt จำกัดรอบแรกไว้ P00/P01 |
| 24 | Final hybrid architecture | P01/G12 | baseline บันทึกแล้ว | ยังไม่มี cloud/deployment evidence |

เกณฑ์: สถานะ "ผ่าน" ใช้เฉพาะเมื่อ gate มี evidence ตาม execution plan; การมีเอกสารหรือ scaffold ไม่ถือเป็น feature integration.

ผล P03/G03: ดู `docs/evidence/P03/report.md`; recheck CI, live G02/G03 และ Tasks HTTP ผ่านในวันเดียวกัน อุปกรณ์ไม่ได้เชื่อมต่อในการ recheck จึงอ้างอิงหลักฐาน native smoke ที่เก็บไว้ก่อนหน้าเท่านั้น.

ผล P04/G04: migration, API/DB, RLS, Thai search, event overlap/DST, HTTP CRUD และ persistence ผ่าน live checks; production build/typecheck ผ่าน; authenticated browser smoke เปิด Calendar/ฟอร์มนัดหมายและทดสอบสร้าง/ลบบันทึกชั่วคราวผ่านแล้ว. G04 ปิดแล้ว; P04 Android rendering ยังไม่มีหลักฐาน. ดู `docs/evidence/P04/report.md` และ ADR-0004.

## Parallel packet: Behavior Planner (BP01–BP03)

- Source of Truth: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`)
- Package: `@secretary/behavior-planner` (`packages/behavior-planner/`), wrapper: `BehaviorPlannerService` (`apps/client/src/app/character/behavior/behavior-planner.service.ts`)
- Gates: GBP01, GBP02, GBP03 PASSED.
- Evidence: `docs/evidence/BP/report.md`. Full repo CI suite passes 54 tests; zero runtime dependencies; pure TS without Live2D SDK coupling. CharacterController integration deferred to P06.

