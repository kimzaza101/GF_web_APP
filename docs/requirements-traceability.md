# Requirements traceability

สถานะ ณ 7 ตุลาคม 2026 หลัง P00/P01 และ P02 source work; P02 runtime gate ยังไม่ผ่าน

| Blueprint section | Requirement | Phase / gate | สถานะปัจจุบัน | Evidence / ข้อจำกัด |
|---|---|---|---|---|
| 1 | ผลิตภัณฑ์, core principles, user stories | P00, G03–G12 | วางแผน | ยังไม่มี feature implementation |
| 2 | Hybrid architecture และ trust boundaries | P01, G07–G11 | baseline บันทึกแล้ว | ADR-0001; ยังไม่มี integration |
| 3 | โครงสร้าง repository | G01 | ผ่าน (bootstrap) | npm workspaces, lockfile, CI และ README; repo ยังไม่มี commit |
| 4 | Ionic/Angular routes และ shell | G02–G04/G12 | Auth/profile source implemented | register/login/reset/callback routes and profile settings; no live Auth runtime |
| 5 | Live2D loader/controller/mapping | G05–G06 | ยังไม่เริ่ม | Assets มี 2 motions; blocker G05 |
| 6 | Schema, constraints, RLS, indexes | G02–G04/G08 | P02 profile migration drafted | not applied; database replay and User A/B RLS tests await Docker or a designated project |
| 7 | NestJS API และ JWT | G02–G04/G08 | profile API source implemented | `GET /auth/profile`, `PATCH /auth/profile`; CI mock verifies request behavior, live JWT validation remains untested |
| 8 | AI response contract | G08–G09 | draft เท่านั้น | ยังไม่มี AI pipeline |
| 9 | Validated AI tools | G09A–G09B | ยังไม่เริ่ม | ต้องผ่าน G08 และ atomic-write design |
| 10 | n8n orchestration | G08–G09 | ยังไม่เริ่ม | n8n ไม่อยู่ใน PATH |
| 11 | Home gateway/Ollama security | G07/G11 | สำรวจ local Ollama | ยังไม่มี gateway หรือ route |
| 12 | Core prompt/persona | G08/G10B | ยังไม่เริ่ม | — |
| 13 | Auth/RLS/secrets/security | G02/G08–G11 | source controls implemented, G02 pending | no-token/Auth-rejection request tests pass; forged/expired/wrong-issuer/audience and A/B RLS tests require live Auth/DB |
| 14 | Realtime และ HTTP fallback | G10A | ยังไม่เริ่ม | — |
| 15 | Notifications | G10B | ยังไม่เริ่ม | — |
| 16 | Voice | Optional | เลื่อนตามแผน | ไม่ใช่ MVP gate |
| 17 | Failure behavior | G11 | บันทึกความเสี่ยง | ยังไม่มี fault injection |
| 18 | Environment variables | G01/G07–G11 | ตัวอย่างใน P01 | `.env.example` ใช้ placeholder; ไม่มี secret จริง |
| 19 | Development order | P00–P12 | P00/P01 passed; P02 source in progress | see P02 evidence and `docs/agent-handoff.md` |
| 20 | MVP Definition of Done | G12 MVP | ยังไม่ผ่าน | Bootstrap ไม่ใช่ MVP completion |
| 21 | Functional/security/resilience tests | G02–G12 | P02 source tests pass; live security tests pending | CI passes 11 unit/contract tests and health smoke; no live Supabase JWT/RLS or Android sign-in test |
| 22 | Demo scenarios 1–4 | G12 | ยังไม่เริ่ม | — |
| 23 | Coding-agent master prompt | ทุก gate | อ่านแล้ว | Handoff prompt จำกัดรอบแรกไว้ P00/P01 |
| 24 | Final hybrid architecture | P01/G12 | baseline บันทึกแล้ว | ยังไม่มี cloud/deployment evidence |

เกณฑ์: สถานะ "ผ่าน" ใช้เฉพาะเมื่อ gate มี evidence ตาม execution plan; การมีเอกสารหรือ scaffold ไม่ถือเป็น feature integration.

ผล P02 source: `npm run ci` ผ่าน (11 tests) และ Android APK ประกอบได้หลัง `cap sync`; ดู `docs/evidence/P02/report.md`. Supabase local stack ยังเริ่มไม่ได้และไม่มี cloud project ถูกเลือก. Migration replay, live Auth/JWT, A/B RLS isolation และ Android device sign-in ยังไม่ผ่าน.
