# E159 — ตรวจปากกับเสียงและปิดงานรอบใช้งานส่วนตัว

วันที่ 18 ตุลาคม 2026 (Asia/Bangkok). Owner กำหนดขอบเขตสุดท้ายว่า **“เช็ดแค่นี้ จังหวะปากกับเสียง แล้วก็ปิดได้เลย เดี๋ยวเรามาคุยรายละเอียดอีกที”** จึงตรวจเฉพาะปากกับเสียงและปิดงานรอบนี้ ส่วนการตรวจรับเรื่อง reconnect, active-run restart/provider correlation, session/fault และ PC outage เลื่อนไปคุยรอบถัดไป ไม่เปลี่ยนผลที่ยังไม่ทดสอบให้เป็นผ่าน.

**ผล: ผ่านการตรวจพฤติกรรมปากกับเสียงของตัวอย่างบน emulator.** ใช้ signed release เดิมบน GF_Release_QA / Android15 API35. เล่นคำตอบภาษาไทยสั้นจาก conversation ควบคุม E158 เห็นปากเปิดปิดเปลี่ยนระหว่าง UI แสดงกำลังพูด และกลับเป็นปิด/พร้อมเมื่อเสียงจบ ไม่มีการขยับค้างหลังจบในช่วงที่สังเกต. เก็บ idle, playing4frames และ ended. นี่เป็น functional amplitude-based lip sync ไม่ใช่การวัดความคลาดเคลื่อนระดับมิลลิวินาทีหรือการเทียบรูปปากรายพยางค์.

Source ที่ตรวจประกอบ: AudioQueue เชื่อม audio element เข้า LipSyncService; service อ่าน waveform/RMS ทุก animation frameและส่งค่า mouthOpen; CharacterController ส่งค่าต่อไป Cubism และ modelใช้ค่าปากหลัง motion/effects ก่อน render. เมื่อจบหรือหยุดเสียงจะ resetปาก. ไม่แก้โค้ดในรอบนี้ และไม่รัน CI/build/deploy/APK ซ้ำ; คงผล E158 CI687/687 และ artifact hashes เดิม.

ข้อสังเกตสำหรับคุยรายละเอียดครั้งหน้า: การสร้างเสียงแบบ manual ของคำตอบ4ขั้นตอนแสดง relay timeout30sสองครั้ง; ตัวอย่างภาษาไทยสั้นสร้างและเล่นสำเร็จ. บันทึกอาการนี้โดยไม่สรุปสาเหตุหรือขยายงานแก้ timeout ในรอบที่ Owner ให้ปิดแล้ว.

| ช่วง | หลักฐาน |
| --- | --- |
| ก่อนเล่น — พร้อม | [idle](e159-lipsync-idle-20261018.jpg) |
| ระหว่างพูด — ปากเปลี่ยนตามการเล่น | [frame1](e159-lipsync-playing-1-20261018.jpg), [frame2](e159-lipsync-playing-2-20261018.jpg), [frame3](e159-lipsync-playing-3-20261018.jpg), [frame4](e159-lipsync-playing-4-20261018.jpg); UTC16:22:09–16:22:11 (23:22 ICT) |
| เสียงจบ — กลับพร้อม/ปากปิด | [ended](e159-lipsync-ended-20261018.jpg) |

![ระหว่างพูด](e159-lipsync-playing-3-20261018.jpg)

![เมื่อเสียงจบ](e159-lipsync-ended-20261018.jpg)

สถานะส่งมอบ: **CLOSED FOR THIS OWNER-APPROVED PERSONAL-USE ROUND**. ใช้ [เว็บ Production](https://gf-web-app-secretary.vercel.app) และ [APK release เดิม](../../../apps/client/android/app/build/outputs/apk/release/app-release.apk). สถานะและมติล่าสุดอยู่ใน [Master Plan Revision2.58](../../../AI_Secretary_Master_Plan_Latest_TH.md), ส่วนหลักฐานส่งมอบหลักยังเป็น [E158](completion-e158-20261018.md). ไม่หยุดบริการ ไม่ลบข้อมูล ไม่ archive chat และไม่เริ่มงานรายละเอียดรอบใหม่โดยอัตโนมัติ.
