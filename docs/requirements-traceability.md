# Requirements traceability

สถานะ ณ 7 ตุลาคม 2026 หลังปิด P03/G03; P04 ยังไม่เริ่ม

| Blueprint section | Requirement | Phase / gate | สถานะปัจจุบัน | Evidence / ข้อจำกัด |
|---|---|---|---|---|
| 1 | ผลิตภัณฑ์, core principles, user stories | P00, G03–G12 | วางแผน | ยังไม่มี feature implementation |
| 2 | Hybrid architecture และ trust boundaries | P01, G07–G11 | baseline บันทึกแล้ว | ADR-0001; ยังไม่มี integration |
| 3 | โครงสร้าง repository | G01 | ผ่าน (bootstrap) | npm workspaces, lockfile, CI และ README; baseline และ phase commits อยู่ใน Git history |
| 4 | Ionic/Angular routes และ shell | G02–G04/G12 | Auth & Tasks UI implemented | register/login/profile and Tasks CRUD UI implemented and tested |
| 5 | Live2D loader/controller/mapping | G05–G06 | ยังไม่เริ่ม | Assets มี 2 motions; blocker G05 |
| 6 | Schema, constraints, RLS, indexes | G02–G04/G08 | P02 profiles & P03 tasks applied | applied via `supabase db reset`; User A/B RLS verified live |
| 7 | NestJS API และ JWT | G02–G04/G08 | Profile and Tasks APIs live verified | `/auth/profile` and `/tasks` live tested with live JWT and RLS |
| 8 | AI response contract | G08–G09 | draft เท่านั้น | ยังไม่มี AI pipeline |
| 9 | Validated AI tools | G09A–G09B | ยังไม่เริ่ม | ต้องผ่าน G08 และ atomic-write design |
| 10 | n8n orchestration | G08–G09 | ยังไม่เริ่ม | n8n ไม่อยู่ใน PATH |
| 11 | Home gateway/Ollama security | G07/G11 | สำรวจ local Ollama | ยังไม่มี gateway หรือ route |
| 12 | Core prompt/persona | G08/G10B | ยังไม่เริ่ม | — |
| 13 | Auth/RLS/secrets/security | G02/G08–G11 | Live Auth, Tasks & RLS passed; native Android smoke verified | live Gotrue, Mailpit, token verify, A/B/anonymous RLS/API checks passed (`npm run test:live`); debug APK installed and verified on `DNP_NX9` with login and task creation form |
| 14 | Realtime และ HTTP fallback | G10A | ยังไม่เริ่ม | — |
| 15 | Notifications | G10B | ยังไม่เริ่ม | — |
| 16 | Voice | Optional | เลื่อนตามแผน | ไม่ใช่ MVP gate |
| 17 | Failure behavior | G11 | บันทึกความเสี่ยง | ยังไม่มี fault injection |
| 18 | Environment variables | G01/G07–G11 | ตัวอย่างใน P01 | `.env.example` ใช้ placeholder; ไม่มี secret จริง |
| 19 | Development order | P00–P12 | P00–P03 passed; P04 ready to begin | see P03 evidence and `docs/agent-handoff.md` |
| 20 | MVP Definition of Done | G12 MVP | ยังไม่ผ่าน | Bootstrap ไม่ใช่ MVP completion |
| 21 | Functional/security/resilience tests | G02–G12 | P03 functional/security checks passed | CI passes 17 unit/contract tests; `npm run test:live` and `npm run test:live:http` pass live DB/Auth/RLS/Tasks checks |
| 22 | Demo scenarios 1–4 | G12 | ยังไม่เริ่ม | — |
| 23 | Coding-agent master prompt | ทุก gate | อ่านแล้ว | Handoff prompt จำกัดรอบแรกไว้ P00/P01 |
| 24 | Final hybrid architecture | P01/G12 | baseline บันทึกแล้ว | ยังไม่มี cloud/deployment evidence |

เกณฑ์: สถานะ "ผ่าน" ใช้เฉพาะเมื่อ gate มี evidence ตาม execution plan; การมีเอกสารหรือ scaffold ไม่ถือเป็น feature integration.

ผล P03/G03: `npm run ci` ผ่าน (17 tests), `supabase db reset` ผ่าน, `npm run test:live` และ `npm run test:live:http` ผ่าน (anonymous/A/B Auth, RLS isolation, NestJS HTTP profile & tasks API, pagination, idempotency, stale edit, invariants, complete/reopen), Angular Tasks UI CRUD/reload ผ่าน, และ Android APK ติดตั้ง/เปิด/login/เปิดฟอร์มสร้างงานบน `DNP_NX9` หลัง `cap sync` และเพิ่ม debug cleartext manifest; ดู `docs/evidence/P03/report.md`. Supabase local stack ทำงานบน Docker (data บน D:). Phase P04 พร้อมเริ่มงาน.

## Parallel packet: Behavior Planner (BP01–BP03)

- Source of Truth: `Behavior_Planner_Implementation_Blueprint.md` (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`)
- Package: `@secretary/behavior-planner` (`packages/behavior-planner/`), wrapper: `BehaviorPlannerService` (`apps/client/src/app/character/behavior/behavior-planner.service.ts`)
- Gates: GBP01, GBP02, GBP03 PASSED.
- Evidence: `docs/evidence/BP/report.md`. Full repo CI suite passes 54 tests; zero runtime dependencies; pure TS without Live2D SDK coupling. CharacterController integration deferred to P06.

