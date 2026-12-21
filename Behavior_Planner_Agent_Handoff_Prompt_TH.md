# Prompt สำหรับส่งให้ Coding Agent (Behavior Planner)

> **Behavior integration:** package `packages/behavior-planner` และ Client adapter/CharacterController มี implementation แล้ว; ข้อความให้รอ P06 ด้านล่างเป็นแผนเดิม ไม่ใช่ integration hold ใหม่

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


คัดลอกข้อความด้านล่างทั้งหมดไปใช้กับ agent ที่จะรับงานนี้

---

คุณรับผิดชอบสร้างโมดูล **Behavior Planner** ใน `D:\GF_web_APP` ตามแผนขนาบ (parallel packet) ที่เตรียมไว้แล้ว

อ่านก่อนลงมือ ตามลำดับ:

1. `Behavior_Planner_Implementation_Blueprint.md` — source of truth ของโมดูล (SHA-256 `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`)
2. `Behavior_Planner_Execution_Plan_TH.md` — แผนงาน BP01–BP03, decisions D-BP01 ถึง D-BP08 และ test matrix ที่ใช้ตรวจรับ
3. `docs/agent-handoff.md` — สถานะ repo ปัจจุบัน
4. โครงสร้างที่เลียนแบบได้: `packages/contracts/` (package/tsconfig) และ `scripts/*.test.mjs` (รูปแบบ test)

ขอบเขตรอบนี้: **ทำ BP01 → BP02 → BP03 ให้จบตามลำดับ** แล้วปิดด้วย gate report

กฎสำคัญ:

- Pure TypeScript เท่านั้น: ห้าม import Cubism/Live2D SDK, ห้าม hard-code Live2D parameter IDs, ห้ามเรียก LLM/n8n/Supabase/NestJS/Ollama/network
- Core logic เป็น pure functions; Angular `BehaviorPlannerService` เป็น thin wrapper ที่ `apps/client/src/app/character/behavior/`
- Runtime dependency ของ package = 0; random ต้อง inject ได้เพื่อ deterministic test
- Unknown input ทุกชนิด fallback ปลอดภัยตาม blueprint section 25 ห้าม crash
- ห้าม wire เข้าหน้า UI, ห้ามสร้าง debug page, ห้ามยุ่งกับ CharacterController (รอ P06)
- ห้าม train/เพิ่ม ML model ใน V1; ทำ `RuleBasedBehaviorPolicy` พร้อมทาง `BehaviorPolicy` abstraction
- สิ่งที่ blueprint กำกวม (logical ranges ที่ไม่ครบ, invalid transition, holdMs, ผลของ bias) ให้ตัดสินใจเองแบบ consistent + test กำกับ + บันทึกเป็น assumption ในรายงาน (D-BP07/D-BP08)
- แก้ root `package.json` เท่าที่จำเป็นเพื่อเพิ่ม workspace/scripts ตามแผนหัวข้อ 6 (BP01/BP03)
- เก็บทุกอย่างบน `D:` ตาม D15; ห้าม global install หรือแก้ persistent config บน `C:`

กฎ git (สำคัญ — working tree มีงาน P03 ของ agent อื่นที่ยังไม่ commit):

- ตรวจ `git status --short` ก่อน stage; **ห้าม `git add -A`**
- Stage เฉพาะไฟล์ของงานนี้: `packages/behavior-planner/**`, `apps/client/src/app/character/**`, `scripts/behavior-planner.test.mjs`, `docs/evidence/BP/**` และส่วนแก้ใน root `package.json` / `docs/agent-handoff.md` / `docs/requirements-traceability.md`
- ห้าม stage งานค้างของคนอื่น, ห้าม force-push/reset; ถ้า push ไม่ได้ให้รายงาน branch + commit SHA

Gate ตรวจรับ:

- **GBP01:** package build/typecheck/lint/format + unit tests ชุดแรกผ่าน
- **GBP02:** test matrix ทุก ID ในแผนหัวข้อ 7 ผ่านแบบ deterministic; ตัวอย่าง blueprint sections 20–21 ได้ผลตรง conceptual output
- **GBP03:** `npm run ci` ผ่านทั้ง repo (รวม test เดิม 17 ตัว); ไม่มีหน้า UI ถูกแตะ; dependency audit สะอาด; มี README + gate report `docs/evidence/BP/report.md`

รายงานสุดท้ายต้องมี: สถานะ GBP01–GBP03 แยก PASSED/FAILED/BLOCKED, files changed, commands + exit codes, ผล test matrix ราย ID, assumptions (D-BP07/D-BP08), PERF01, blockers, และ next steps ที่เหลือ (wiring ที่ P06)

ห้ามอ้างว่า Live2D integration ผ่านเพราะแพ็กเกจนี้เสร็จ — มันคือ logic layer ที่รอถูกเชื่อมเท่านั้น
