# ผลตรวจ GF_web_APP — 20 ตุลาคม 2026

พบข้อบกพร่องใหม่ 3 จุดในระบบซิงก์ปฏิทิน Android แม้ชุดตรวจมาตรฐานทั้งหมดที่รันในรอบนี้ผ่าน ยังไม่ควรถือว่าระบบซิงก์พร้อมตรวจรับจาก Owner จนแก้และทดสอบเส้นทาง Auth/relay ร่วมกับบริการซิงก์จริง

ฐานตรวจ: `D:\GF_web_APP`, branch `codex/rev4-ai-core`, HEAD `aaa94ab685e2fed64a87a67d37165c9ecb81d773` พร้อมงานค้างเดิม, Master Plan Revision 2.69 ตรวจเทียบ source manifest ของ device-calendar ทั้ง 20 ไฟล์แล้ว SHA-256 ตรงทั้งหมด ผลเก่าจากวันที่ 18 ใช้เป็นแนวตรวจซ้ำเท่านั้น ไม่ใช้แทนผลปัจจุบัน

## R01 — P1: ตรวจ session ของ Owner คนเดิมทำให้ซิงก์ยกเลิกตัวเอง

ตำแหน่งหลัก: [device-calendar.service.ts:75](../../apps/client/src/app/core/device-calendar.service.ts#L75), ช่วง 75–82

Effect ติดตาม `auth.user()` ซึ่งเป็น object โดยเพิ่ม `generation` และล้าง state ทุกครั้งที่ object เปลี่ยน แม้ `user.id` เดิม ส่วน `RelayNetworkService.requestSystem()` เรียก `getVerifiedUser()` และ `getAccessToken()` ก่อนส่งแต่ละคำขอ (`relay-network.service.ts:95–97`) ซึ่ง `AuthService` เปลี่ยน session/user object (`auth.service.ts:48,66–68`) ผลคือ manifest request ทำให้ generation เปลี่ยน และ `assertCurrent()` ของ coordinator ยกเลิกการซิงก์ก่อนอ่าน CalendarProvider

ทำซ้ำใน Chrome ด้วย Angular effect/injection และ `DeviceCalendarService`, coordinator, `AuthService` จาก source จริง ใช้ Auth HTTP/storage/native/API ที่ควบคุมและไม่มีบัญชีจริง:

- Control ไม่เปลี่ยน session: manifest 1 ครั้ง, native read 1 ครั้ง และอัปเดต notice สำเร็จ
- เรียก Auth methods แบบเดียวกับ relay โดยคืน user/session ใหม่ที่มี ID เดิม: manifest 1 ครั้ง, generation 2 → 3, native read **0**, notice ยังไม่ซิงก์, error **null**
- จึงไม่มี error แจ้งผู้ใช้ เพราะ catch ไม่แสดง error ของ generation เก่า ขณะที่ restore จะตั้งเวลาลองใหม่ ซึ่งพบเงื่อนไขเดิมอีก

แนวแก้: ให้ effect ติดตาม owner ID ที่มีค่าเสถียร เช่น computed ของ primitive ID หรือเปรียบเทียบ ID ก่อน reset คงการยกเลิกเมื่อเปลี่ยนเจ้าของจริง เพิ่ม integration regression ที่เรียก Auth methods ระหว่าง manifest/POST ไม่ใช้เพียง panel state หรือ native provider แยก

หลักฐาน: [calendar-service-results.json](../../.cache/review-20261020/calendar-service-results.json), [fixture Angular](../../.cache/review-20261020/calendar-service-fixture.ts), [runner](../../.cache/review-20261020/calendar-service-review.mjs)

## R02 — P2: connect ที่ค้างจากบัญชีเก่ากลับมาเลือกปฏิทินและเริ่มซิงก์ให้บัญชีใหม่

ตำแหน่ง: [device-calendar.service.ts:127](../../apps/client/src/app/core/device-calendar.service.ts#L127), ช่วง 122–131

`connect()` จับ owner/choice ก่อน `await setSecureItem(...)` แต่หลัง await ไม่ตรวจ owner/generation ซ้ำ หากผู้ใช้เปลี่ยนบัญชีระหว่างนั้น effect ของบัญชีใหม่จะล้าง selection ไปแล้ว จากนั้น continuation เดิมกลับมาตั้งปฏิทินของบัญชีเก่าและเรียก `sync()` ซึ่งจับ principal ของบัญชีใหม่

ทำซ้ำด้วย secure-storage promise ที่ควบคุม: A เลือกปฏิทิน → หน่วงการบันทึก → สลับเป็น B ที่ไม่มี config → ปล่อยการบันทึกของ A ผลคือ selection ของ A กลับมา, อ่าน native 1 ครั้ง และส่ง GET/POST ของรายการ native fixture ภายใต้ B โดย B ไม่ได้เลือกปลายทางนี้

หลักฐานนี้ใช้ API port ควบคุมเพื่อแยก race ออกจาก R01 ไม่ได้แสดงว่าข้อมูล Owner จริงรั่วใน Production; R01 ปัจจุบันอาจยกเลิกเส้นทาง relay ก่อนถึงขั้น import แต่ race นี้ยังเกิดได้กับ direct/local transport และต้องไม่เหลือเมื่อแก้ R01

แนวแก้: จับ generation และตรวจ owner/selection intent หลัง await ก่อนแก้ state หรือเริ่ม sync; ป้องกัน connect ซ้อน เพิ่ม regression เปลี่ยนบัญชี/ออกจากระบบระหว่าง secure storage

หลักฐานอยู่ใน `changedOwner` ของ [calendar-service-results.json](../../.cache/review-20261020/calendar-service-results.json)

## R03 — P2: ผลตอบกลับหายหลัง import สำเร็จทำให้หน้าปฏิทินไม่รีเฟรช แม้ลองซิงก์ซ้ำ

ตำแหน่ง: [device-calendar-sync.ts:123](../../apps/client/src/app/core/device-calendar-sync.ts#L123), ร่วมกับ skip ช่วง 133–139 และ revision ที่ `device-calendar.service.ts:252`

Coordinator เรียก `touched()` หลังได้รับผล `linked` เท่านั้น หาก System commit การ import แล้ว response หาย `port.post()` จะ throw ก่อนตั้ง touched การลองใหม่อ่าน manifest ที่มี base/ARIA/native hash ตรงกัน จึงข้ามรายการและยังไม่เรียก touched อีก `CalendarPage` ใช้ revision เพื่อโหลดเดือนใหม่ ทำให้ข้อมูลที่บันทึกแล้วไม่แสดงจนผู้ใช้สั่งโหลดผ่านทางอื่น

ทำซ้ำด้วย coordinator/controller/SQLCipher จริงในฐานข้อมูลแยก: native fixture หนึ่งรายการ → controller commit → จำลอง response หาย → retry สำเร็จ ผล canonical event **1**, POST รวม **1**, touched callbacks **0**, conflicts/missing/skipped **0** ไม่มีการสร้างซ้ำ แต่ไม่มีสัญญาณให้ UI โหลดข้อมูล

แนวแก้: invalidate/reload canonical calendar หลังรอบที่อาจมีผลบันทึก แม้ response หาย หรือจำ dirty reconciliation ไว้จน retry ตรวจข้อมูลล่าสุดสำเร็จ เพิ่ม assertion ด้าน UI invalidation ในชุด lost-ack เดิม

หลักฐาน: [calendar-lost-ack-results.json](../../.cache/review-20261020/calendar-lost-ack-results.json), [runner](../../.cache/review-20261020/calendar-lost-ack-review.mjs)

## ผลตรวจปัจจุบัน

| รายการ | ผลที่รันในรอบนี้ |
| --- | --- |
| npm test | 741/741: root 554, Gateway 155, Worker 32; fail/cancel/skip 0 |
| TTS synthetic suite | 42/42; Starlette/httpx deprecation warning 1 รายการ |
| format, lint, typecheck | ผ่านทั้งหมด |
| Builds | contracts/behavior/API ผ่านใน pretest/typecheck; Client production build ผ่าน |
| Health smoke | ผ่าน SQLite readiness และ HTTP health/ready |
| Runtime read-only | API3001, Gateway3002, TTS8090, F5 8092 ตอบ health HTTP200 |
| Scheduled Tasks | LocalSystem และ RelayWorker Running |
| Source manifest ล่าสุด | device-calendar 20/20 hashes ตรง evidence |
| ตัวอย่างทำซ้ำใหม่ | Angular service/Auth 2 กรณี และ SQLCipher lost-response 1 กรณียืนยันอาการข้างต้น |

Log อยู่ที่ [โฟลเดอร์ตรวจ](../../.cache/review-20261020) ชุดมาตรฐานที่ผ่านไม่ได้รวมข้อผิดพลาดข้างต้นเป็น regression failures; ตัวอย่างใหม่ตั้ง assertion ให้ยืนยันอาการผิดที่พบ

## รุ่นเผยแพร่และขอบเขต

เว็บสาธารณะตอบ HTTP200 และยังเสิร์ฟ `main-QVJTFKQ6.js` ขณะที่ build จาก source ปัจจุบันเป็น `main-DH25UFHI.js` / `styles-IJRJ2FOK.css` ตรงรุ่นมือถือที่บันทึกไว้ในหลักฐาน device-calendar ล่าสุด เว็บจึงยังขาดการป้องกันฟอร์มแก้ไขค้างจากรุ่นสุดท้ายตามที่รายงานเดิมระบุ ไม่พยายาม deploy/promote รอบนี้ ดู [public-web.json](../../.cache/review-20261020/public-web.json)

ADB ไม่พบอุปกรณ์ จึงไม่มี fresh physical-device/Owner calendar sync, listening หรือ end-to-end latency acceptance ในรอบนี้ ไม่มีการ restart บริการแอป, แตะ Owner business data, เปลี่ยน Auth/RLS/schema บน cloud, stage หรือ commit ทำเพียงอ่าน ตรวจ build/tests ใน workspace ฐานข้อมูลและ browser fixture แยก และเพิ่มเอกสารผลตรวจนี้ ไม่เปลี่ยน application source หรือสถานะ gate ของ Master Plan

อ่าน [Supabase skill](C:/Users/kimha/.codex/plugins/cache/openai-curated-remote/supabase/1.0.0/skills/supabase/SKILL.md) และตรวจ [getSession documentation](https://supabase.com/docs/reference/javascript/auth-getsession) ประกอบการตาม Auth path; ข้อสรุป bug อาศัย source รุ่นที่ติดตั้งและตัวอย่างทำซ้ำจริง ไม่อาศัยการคาดเดาพฤติกรรมจากเอกสารเพียงอย่างเดียว

ทำซ้ำจาก workspace root:

```powershell
node .cache/review-20261020/calendar-service-review.mjs
node .cache/review-20261020/calendar-lost-ack-review.mjs
```
