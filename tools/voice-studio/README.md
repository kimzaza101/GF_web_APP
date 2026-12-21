# ARIA Voice Studio

เว็บแยกสำหรับบันทึกเสียงของตนเองหรือเสียงที่ได้รับอนุญาต ทดลองสร้างประโยคใหม่ แล้วเลือกให้ ARIA ใช้ โดยเก็บเสียงเดิมไว้ ไม่ใช่การเทรนโมเดลใหม่

เปิดบน PC ด้วย PowerShell:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\GF_web_APP\tools\voice-studio\start.ps1
```

เว็บอยู่ที่ [Voice Studio](http://127.0.0.1:8095) ใช้ Python/model cache เดิมบน D: และ warm engine แยกที่8094 (credential ปกป้องด้วย Windows CurrentUser DPAPI) เปิดเฉพาะ loopback เว็บต้องทำงานบน PC เดียวกับ F5 ไม่ใช้ cloud hosting เพราะการสร้างและเลือกเสียงอยู่บนเครื่องนี้

1. เลือก WAV หรืออัดผ่านไมโครโฟน (หยุดอัตโนมัติ15วินาที) ใช้เสียงพูด3–20วินาที ไม่มีเพลง/ผู้พูดอื่น
2. ตั้งชื่อ พิมพ์คำถอดเสียงให้ตรง และยืนยันสิทธิ์ใช้เสียง แล้วบันทึกต้นแบบ
3. เลือกโปรไฟล์ พิมพ์ประโยคใหม่ ปรับความเร็ว แล้วสร้างตัวอย่าง ครั้งแรกอาจใช้เวลาหลายนาที
4. ฟังตัวอย่าง แล้วกด **ใช้เสียงนี้กับ ARIA** มีปุ่มกลับไปใช้เสียงเดิม ไม่แก้เสียงเดิมหรือเลือกเสียงให้เอง

เก็บโปรไฟล์/ผลงาน/active pointer ที่ `.local-data/voice-studio` และ WAV ใหม่ที่ `infra/tts-service/voices/studio_<id>.wav` ไม่ส่ง recordings ขึ้น cloud ข้อมูลนี้ไม่ได้เข้ารหัสเพิ่มโดย Voice Studio ควรรักษาสิทธิ์ของ Windows account/ดิสก์และไม่แชร์โฟลเดอร์โดยไม่ตั้งใจ

การ activate เปลี่ยน `secretary_main` สำหรับคำขอใหม่ผ่าน `app/core/voice_selection.py` และแยก cache key ต่อ UUID; คำขอที่กำลังสร้างอยู่ใช้ snapshot เดิม การเล่นเสียงเก่าที่เคยสร้างไม่ถูกเปลี่ยน ต้องสร้างเสียงครั้งใหม่ ไม่เปลี่ยนโมเดลหรือ voice_id อื่น

ถ้า TTS8090 รัน source เก่าก่อนติดตั้ง feature นี้ ต้อง restart TTS หนึ่งครั้ง Launcher เปิดเฉพาะ Studio8095/F5แยก8094 ที่ยังไม่ listen ไม่ปิด process ที่มีอยู่ และไม่เริ่ม API/Gateway/relay ของ ARIA ทั้งชุดแทน normal supervisor ตรวจ runtime ของ ARIA แยกเมื่อจะใช้จากมือถือ

F5 ต้องมี qualified model cache, server token และ RAM/VRAM ผ่าน guards เดิม ไม่มีเสียงปลอมแทน ไม่มี public/LAN port และไม่ทำ automatic transcription

ทดสอบด้วย isolated fixtures:

```powershell
D:\AML\sm120-windows\Scripts\python.exe -m unittest discover -s D:\GF_web_APP\tools\voice-studio -p test_studio.py -v
```

## ปรับพารามิเตอร์

เปิด “ปรับพารามิเตอร์เสียง” เพื่อปรับ Steps4–64 และ CFG0–5; ความเร็ว0.7–1.3× อยู่เหนือปุ่มสร้างเสียง ค่าแนะนำ1×/Steps32/CFG2.0 ปุ่มคืนค่าปรับทั้งสามค่า แต่ละตัวอย่างจำค่าของตน เมื่อเลือกใช้เสียง จะเลือกค่าของตัวอย่างนั้นด้วย คำขอ ARIA ใหม่ใช้ voice/preview-specific cache identity และคูณความเร็วกับค่าที่ Client ขอ (จำกัด0.5–2×)

สถานะพร้อมสร้างเสียงตรวจ RAM/VRAM ตาม guardจริง (cold RAM5GiB/VRAM8GiB; loaded RAM3GiB/VRAM2GiB) และ refreshทุก10วินาที การลด Steps ไม่ได้ลดเกณฑ์ RAMสำหรับโหลดโมเดลครั้งแรก หาก RAMไม่พอ ให้บันทึกงานแล้วปิดโปรแกรมที่ยังไม่ใช้ ไม่จำเป็นต้องลดความยาวข้อความเพื่อแก้ cold-load RAM
