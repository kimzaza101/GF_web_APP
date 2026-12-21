# ภาพอ้างอิง UX/UI — AI Personal Secretary

เปิด `index.html` เพื่อดูภาพทั้งหมดและกรองตามแอป/เว็บ คลิกภาพเพื่อเปิดต้นฉบับ

เก็บแล้ว 24 ภาพ: แอป 24, เว็บ 0. Browser use ยังถูกปิดกั้นโดย Work settings; ยังไม่มีภาพเว็บจากรอบนี้

| หน้า | Route | แอป | เว็บ |
| --- | --- | --- | --- |
| หน้าแรก | `/home` | captured | not-captured |
| แชต | `/chat` | captured | not-captured |
| งาน | `/tasks` | captured | not-captured |
| ปฏิทิน | `/calendar` | captured | not-captured |
| บันทึก | `/notes` | captured | not-captured |
| ความจำ | `/memory` | captured | not-captured |
| ไฟล์ | `/files` | captured | not-captured |
| ตั้งค่า | `/settings` | captured | not-captured |
| ทดสอบ Live2D | `/debug/live2d` | captured | not-captured |
| เข้าสู่ระบบ | `/login` | not-captured | not-captured |
| ลืมรหัสผ่าน | `/forgot-password` | not-captured | not-captured |
| สมัครสมาชิก | `/register` | not-captured | not-captured |
| ตั้งรหัสผ่านใหม่ | `/reset-password` | not-captured | not-captured |
| สถานะยืนยันตัวตน | `/auth/callback` | not-captured | not-captured |

ภาพแอปครอบคลุมหน้าหลัก 8 แท็บ, แบบฟอร์มสร้าง/แก้ไขงาน นัดหมาย บันทึก, หน้า Memory, Files, Settings ส่วนต่าง ๆ, หน้าทดสอบ Live2D และสถานะแชตแบบข้อความ/ตัวละคร/ข้อเสนอ/การ์ดยืนยัน

- Browser use ยังถูกปิดกั้นโดย Work settings; ยังไม่มีภาพเว็บจากรอบนี้
- ภาพแอปเก็บผ่านหน้าต่าง emulator ต้นฉบับ 390×895 รวมกรอบหน้าต่างและ navigation ของ Android
- หน้า Login/Forgot password/Register ต้องอยู่ในสถานะออกจากระบบ; ชุดแอปนี้รักษา session ที่ใช้งานอยู่
- Register ถูกปิดใน Production config; Reset password ต้องมี authenticated session; Auth callback เป็นหน้าสถานะชั่วคราว
- แบบฟอร์มเพิ่มและแก้ไขถูกเปิดเพื่อถ่ายภาพแล้วปิด ไม่มีการส่งหรือบันทึกข้อมูล
- Settings มีสถานะ error ของ tombstone และ debug Live2D ไม่มีตัวละครปรากฏในภาพ; เก็บตามที่แอปแสดงจริง ไม่ได้แก้ระบบในรอบนี้

## ไฟล์ภาพ

- [หน้าแรก](app/01-home.jpg) — `app/01-home.jpg` (390×895)
- [แชตพร้อมตัวละครและคำตอบ](app/02-chat-with-character.jpg) — `app/02-chat-with-character.jpg` (390×895)
- [แชต — สนทนาแบบข้อความ](app/02a-chat-text-only.jpg) — `app/02a-chat-text-only.jpg` (390×895)
- [แชต — ข้อความเสนอคำสั่ง](app/02b-chat-proposal-text.jpg) — `app/02b-chat-proposal-text.jpg` (390×895)
- [แชต — การ์ดคำสั่งที่ยืนยันแล้ว](app/02c-chat-confirmed-tools.jpg) — `app/02c-chat-confirmed-tools.jpg` (390×895)
- [งาน — รายการทั้งหมด](app/03-tasks-list.jpg) — `app/03-tasks-list.jpg` (390×895)
- [งาน — แบบฟอร์มสร้าง](app/03a-tasks-create-form.jpg) — `app/03a-tasks-create-form.jpg` (390×895)
- [งาน — แบบฟอร์มแก้ไข](app/03b-tasks-edit-form.jpg) — `app/03b-tasks-edit-form.jpg` (390×895)
- [ปฏิทิน — ภาพรวมเดือน](app/04-calendar-month.jpg) — `app/04-calendar-month.jpg` (390×895)
- [ปฏิทิน — นัดหมายในวันที่เลือก](app/04a-calendar-agenda.jpg) — `app/04a-calendar-agenda.jpg` (390×895)
- [ปฏิทิน — แบบฟอร์มนัดหมายใหม่](app/04b-calendar-create-form.jpg) — `app/04b-calendar-create-form.jpg` (390×895)
- [ปฏิทิน — แบบฟอร์มแก้ไขนัดหมาย](app/04c-calendar-edit-form.jpg) — `app/04c-calendar-edit-form.jpg` (390×895)
- [บันทึก — ค้นหาและรายการ](app/05-notes-list.jpg) — `app/05-notes-list.jpg` (390×895)
- [บันทึก — แบบฟอร์มเขียนบันทึก](app/05a-notes-create-form.jpg) — `app/05a-notes-create-form.jpg` (390×895)
- [บันทึก — แบบฟอร์มแก้ไข](app/05b-notes-edit-form.jpg) — `app/05b-notes-edit-form.jpg` (390×895)
- [ความจำ — การตั้งค่าและเสนอรายการใหม่](app/06-memory-top.jpg) — `app/06-memory-top.jpg` (390×895)
- [ความจำ — แบบฟอร์มและสถานะรายการว่าง](app/06a-memory-lists.jpg) — `app/06a-memory-lists.jpg` (390×895)
- [ไฟล์ในเครื่อง — อัปโหลดและรายการไฟล์](app/07-files.jpg) — `app/07-files.jpg` (390×895)
- [ตั้งค่า — โปรไฟล์และอุปกรณ์](app/08-settings-profile.jpg) — `app/08-settings-profile.jpg` (390×895)
- [ตั้งค่า — รายการอุปกรณ์ที่จับคู่](app/08a-settings-devices.jpg) — `app/08a-settings-devices.jpg` (390×895)
- [ตั้งค่า — ท้ายรายการอุปกรณ์และปุ่มยกเลิกการจับคู่](app/08b-settings-pairing-bottom.jpg) — `app/08b-settings-pairing-bottom.jpg` (390×895)
- [ตั้งค่า — tombstone การเตือนและเมนูท้ายหน้า](app/08c-settings-reminders.jpg) — `app/08c-settings-reminders.jpg` (390×895)
- [หน้าทดสอบ Live2D — ส่วนตัวอย่างโมเดล](app/09-live2d-debug-top.jpg) — `app/09-live2d-debug-top.jpg` (390×895)
- [หน้าทดสอบ Live2D — motion และอารมณ์](app/09a-live2d-debug-controls.jpg) — `app/09a-live2d-debug-controls.jpg` (390×895)
