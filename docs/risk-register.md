# Risk register

| ID | ความเสี่ยง / evidence | ผลกระทบ | การควบคุม / เงื่อนไขหยุด | Gate |
|---|---|---|---|---|
| R01 | Docker daemon พร้อมและ data ยืนยันบน D: (`D:\DockerDesktopWSL\DockerDesktopWSL\main`); Supabase local stack ทำงาน | ปลดล็อกการทดสอบ local DB, Gotrue Auth, RLS และ migration replay | ตรวจสอบ health สม่ำเสมอ; data/containers อยู่บน D: ตาม D15 | P02 (ปลดแล้ว) |
| R02 | ยังไม่มี hosted project สำหรับแอปนี้ที่ถูกกำหนด | ใช้ local Supabase stack สำหรับ dev/test ได้เต็มรูปแบบ; ห้าม link/deploy cloud โดยพลการ | ใช้ local development stack; ขอ project ที่ผู้ใช้เลือกก่อน cloud mutation | G02+ (local ผ่านแล้ว) |
| R03 | Android SDK อยู่ E: และไม่มี env vars ใน shell เริ่มต้น | native build อาจหา SDK ไม่พบ; APK build ยังไม่พิสูจน์ device runtime | process-scoped SDK path ไป E: และ Gradle/temp/user data อยู่ D:; debug APK build ผ่าน; ไม่ติดตั้งลง C: | G12/device |
| R04 | P05 preflight: current `model/sparks.model3.json` references 12 expressions and 2 distinct motions; all referenced paths and PNG signatures pass. | G05 still requires at least 3 distinct motions; visual behavior is unverified without Cubism runtime. | Preserve supplied files; obtain another usable motion or an explicitly approved gate amendment; load and inspect with the SDK before mapping states. | G05 |
| R05 | สิทธิ์เผยแพร่โมเดล/SDK ยังไม่ยืนยัน | ไม่ควรเผยแพร่ model asset | ตรวจ license ก่อน public release | G05/G12 |
| R06 | มี local Ollama แต่ไม่มี gateway/n8n/secure route | local model list ไม่พิสูจน์ Cloud-to-home AI | ทดสอบ end-to-end เฉพาะ P07 หลัง prerequisites | G07 |
| R07 | แหล่งเก็บ C: ต้องจำกัด | cache/installer อาจเขียนลง user profile บน C: | D15: process-scoped cache/temp/home paths บน D:; หยุดหาก tool บังคับเขียน C: | ทุก phase |
