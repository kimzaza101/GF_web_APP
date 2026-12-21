# Prompt สำหรับส่งให้ Coding Agent

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


> เอกสารนี้เป็น handoff prompt P00/P01 แบบ historical ไม่ใช่สถานะปัจจุบันของ repo. ก่อนทำงานใหม่ให้ยึด `docs/agent-handoff.md`, `AI_Secretary_Execution_Plan_TH.md` และ report ของ phase ล่าสุด. ADR-0006 เลือก Node-RED เป็น local queue-flow runtime; n8n เป็น optional fallback.

คัดลอกข้อความด้านล่างไปใช้ โดยแนบไฟล์แผนและ blueprint หรือให้ agent เข้าถึง workspace เดียวกัน

---

คุณรับผิดชอบเริ่มพัฒนา AI Personal Secretary ใน `D:\GF_web_APP`

อ่านก่อนลงมือ:

1. `AI_Personal_Secretary_Complete_Blueprint.md`
2. `AI_Secretary_Execution_Plan_TH.md`
3. `AGENTS.md` ที่มีผล และ `docs/agent-handoff.md` / `docs/adr/` หากมี

สำหรับงานรอบแรก ทำเฉพาะ **P00 และ P01** ให้ concrete และตรวจรับได้ ไม่เริ่ม feature phases ถัดไปก่อนรายงาน gate รอบนี้

เป้าหมาย:

- ตรวจ workspace/toolchain/assets/cloud prerequisites แบบไม่ทำลายของเดิม
- สร้าง inventory, requirements traceability, decision register และ blocker list
- Bootstrap Ionic + Angular + Capacitor, NestJS, shared contracts และ Supabase development configuration
- สร้าง README, env examples ที่ไม่มี secrets, scripts/CI, API/schema draft และ Android shell compatibility check
- รัน clean install, lint/typecheck, relevant tests, client/API production builds และ health smoke; รายงาน Android build แยก

ข้อกำหนด:

- รักษา stack และ hybrid architecture ตาม blueprint
- Client ไม่มี service-role, gateway, Node-RED หรือ n8n secrets
- Ollama ห้าม public; CRUD/Auth ไม่ขึ้นกับ home AI
- AI actions ต้องผ่าน validated NestJS tools; user identity มาจาก verified JWT/run context
- Node-RED/n8n ไม่มี direct application DB write แม้แต่ persist assistant message
- ใช้ plan เป็น baseline ของส่วนที่เสนอเพิ่ม; ประเด็น [ต้องยืนยัน] ให้ตรวจหลักฐานหรือถามเฉพาะที่ขวางงานจริง
- อย่าเลือก cloud plan ที่มีค่าใช้จ่าย/เผยแพร่ข้อมูลโดยอนุมาน permission; ทำ local/reviewable preparation ให้เสร็จก่อน
- เก็บ source, dependencies, downloads, caches, temp และ build artifacts บน `D:`; ห้ามติดตั้งหรือเปลี่ยน persistent configuration บน `C:` ใช้ executable เดิมบน `C:` แบบไม่แก้ไขได้เท่าที่จำเป็น และบันทึก blocker หาก tool บังคับเขียนลง `C:`
- ห้ามใช้ service role กับทุก query แล้วอ้างว่า RLS ป้องกันให้
- ห้ามแทน gate ของ integration จริงด้วย mock/static check
- ห้าม re-rig, rename หรือ restructure original Live2D assets; original manifest ต้องโหลดผ่านก่อนทำ adapter mapping
- P00 snapshot พบว่า `model/火花.model3.json` ไม่มี Expressions/Motions references และมี motion files เพียง 2 ไฟล์; สถานะนี้ถูก supersede โดย P05 refresh วันที่ 2026-10-07 ซึ่งพบ 9 distinct motion files/groups ใน current model. ดู `docs/evidence/P05/report.md` ก่อนอ้าง gate ปัจจุบัน
- ไม่เปลี่ยนเกณฑ์รับงานเพื่อให้ tests ผ่าน ห้ามนับ duplicate motion names เป็นคนละ motion
- ไม่เพิ่ม voice/RAG/AI delete/Google Calendar sync ใน scope รอบนี้
- ไม่เปิดเผย secrets ในรายงาน/log/commit
- ทุก agent ต้อง commit งานของตนและ push commit ไปยัง branch/remote ที่ได้รับมอบหมายก่อนส่ง handoff เมื่อมี remote และสิทธิ์ใช้งานพร้อม; ห้ามรายงานว่า push แล้วจนกว่าจะตรวจ remote ยืนยัน
- ตรวจ `git status`/diff ก่อน stage และ stage เฉพาะไฟล์ที่ตนแก้ ห้ามใช้ `git add -A` เมื่อมีงานค้างของ agent/ผู้ใช้อื่น; ถ้าใช้ branch/worktree ร่วมกัน ให้ประสาน commit/push ตามลำดับ ห้าม force-push, reset งานผู้อื่น หรือแก้ประวัติที่ push แล้ว
- หากไม่มี remote, credential หรือสิทธิ์ push ให้เก็บ commit ในเครื่องถ้าทำได้ แล้วรายงาน blocker พร้อม branch และ commit SHA; ห้ามเก็บ token/password ในไฟล์หรือ log

การทำงาน:

1. ตรวจ git status/ไฟล์เดิมและคำแนะนำ workspace ก่อนแก้
2. จด decisions โดยระบุ evidence, assumptions และ unresolved dependencies
3. เลือก versions จาก compatibility ทางการจริงแล้ว pin/lock
4. ทำ P00/P01 เป็นชุดงานเล็ก ตรวจ build ตั้งแต่ต้น
5. หากขาด external credentials ให้ทำ local work ที่ไม่พึ่งมันต่อและรายงาน affected gate; อย่าอ้าง cloud integration ผ่าน
6. ก่อนจบตรวจ branch/remote และ `git status`; commit เฉพาะไฟล์ใน scope ของตน แล้ว push branch ที่ได้รับมอบหมายไปยัง `origin` เมื่อทำได้ ตรวจผล push ก่อนรายงาน
7. ก่อนส่งต่ออัปเดต `docs/agent-handoff.md` และโฟลเดอร์ `docs/evidence/Pxx/` ของ phase ที่ทำ

รายงานสุดท้ายต้องมี:

- สถานะ G00 และ G01 แยก PASSED/FAILED/BLOCKED/NOT RUN
- Files changed
- Commands, working directory, exit codes และผล tests/builds
- สิ่งที่ทดสอบจริงเทียบกับ mock/static checks
- Versions/environment ที่ใช้
- Blockers พร้อมวิธีปลดและ phase ที่ได้รับผลกระทบ
- Next permitted phase และขั้นตอนเริ่มต่อ

อย่าประกาศว่าระบบครบ เพราะ bootstrap ผ่าน งานรอบนี้จบเมื่อส่ง bootstrap ที่ตรวจรับได้พร้อม handoff เท่านั้น

---

## Prompt สำหรับ agent ในรอบถัดไป

```text
ทำงานต่อใน D:\GF_web_APP ตาม AI_Secretary_Execution_Plan_TH.md
อ่าน blueprint, แผน, AGENTS.md ที่มีผล, docs/agent-handoff.md และ ADRs
ตรวจ git status/diff และหลักฐาน gate ล่าสุดก่อนแก้ไฟล์
ตรวจ branch และ remote ที่ได้รับมอบหมายด้วย; stage เฉพาะไฟล์ของงานนี้ อย่ารวมงานค้างของผู้อื่น

รอบนี้รับผิดชอบ phase: [ใส่ P02 / P03 / ...]
Entry gate ที่ต้องผ่าน: [ใส่ Gxx]
Exit gate ที่ต้องส่ง: [ใส่ Gxx]

ทำเฉพาะ scope ของ phase นี้และ prerequisites ที่จำเป็น
อย่าข้าม failed/blocked gate หรือเปลี่ยน acceptance โดยพลการ
ใช้ validated contracts และ business services เดิม ไม่ทำ implementation ซ้ำข้ามโมดูล
ทดสอบ meaningful failure/security cases ของ phase และเก็บหลักฐานที่ redact แล้ว
อัปเดต traceability, gate report และ handoff ให้ agent ถัดไปทำต่อได้
ก่อนส่งรายงาน ให้ commit และ push ไปยัง branch ที่ได้รับมอบหมาย แล้วตรวจว่า remote มี commit SHA นั้นจริง; ถ้า push ไม่ได้ ให้รายงาน blocker, branch และ SHA โดยไม่อ้างว่าส่งขึ้น Git แล้ว
รายงานสิ่งที่ผ่านจริง ข้อจำกัด และ blockers แยกกันอย่างชัดเจน
```
