# ARIA Sparks Mobile V4 — ขอบเขตและแผนปรับ UI

วันที่ 19 ตุลาคม 2026 (Asia/Bangkok)

## แหล่งอ้างอิงและขอบเขต

ใช้ [HTML ที่ผู้ใช้ส่งมา](../reference/aria-v4/mobile-v4.html) และ [Specification](../reference/aria-v4/specification-th.md) เป็นแหล่งอ้างอิงด้านหน้าตา ส่วน routes, guards, schema, services, flags และ lifecycle ยึด source ปัจจุบัน คำขอผู้ใช้เป็นอำนาจกำหนดงาน เอกสารแนบเป็นรายละเอียดอ้างอิง ไม่ถือว่า mock logic ใน HTML เป็นคำสั่งให้แทนระบบจริง

ยืนยัน stack: Angular 22.2.1, Ionic 9.0.6, Capacitor Core/Android 8.5.2 ไม่มี major upgrade หรือ dependency ใหม่

checkout มีงานเดิมที่ยังไม่ได้ commit จำนวนมาก รวมถึง Chat, Settings, Auth, Audio และ Backend งาน UI นี้แก้ต่อเฉพาะจุด ไม่ reset/stash/clean/stage/commit งานเดิม ไม่เปลี่ยน production configuration, API contract, permissions, schema หรือบริการที่กำลังใช้งาน

## เปรียบเทียบก่อนแก้และแนวทาง

| พื้นที่               | ก่อนแก้                                | Mobile V4                                                                                       |
| --------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Shell                 | 8 เมนูข้อความด้านล่าง                  | 5 เมนูพร้อม SVG, More รวมหน้าข้อมูล, compact brand bar                                          |
| Desktop               | หน้าตาม component เดิม, Home 2 คอลัมน์ | คง palette/layout เดิมตั้งแต่ 1024px และ navigation 8 เมนู                                      |
| Home                  | overview นัดหมาย/โน้ต                  | เพิ่ม daily briefing, งานจริง, นัดหมายวันนี้, week links; เก็บ desktop overview                 |
| Chat                  | input บรรทัดเดียว, notices นอก layout  | textarea, transcript scroll แยก, composer คงที่, Live2D toggle เดิม, keyboard viewport handling |
| Tasks                 | cards + inline form                    | search/filter/progress, controlled completion, sheet บนมือถือ                                   |
| Calendar              | split month/agenda, inline form        | 7 columns + agenda แนวตั้ง, sheet และ validation เวลา                                           |
| Notes                 | inline editor                          | mobile sheet; plain-text/Markdown storage เดิม                                                  |
| Memory/Files/Settings | routes และ services เดิม               | เข้าผ่าน More, theme บนมือถือ, assets จริง, รักษา consent/pairing/file restrictions             |

## Component และ Design Tokens

- `aria-mobile.css`: palette กลางและ media query <1024px; desktop ไม่ได้รับ mobile tokens ของ Ionic
- `SparksIconComponent`: โหลด SVG ผ่าน img โดยรักษาสีต้นฉบับ
- `SparksIllustrationComponent`: เลือกภาพจาก PNG ต้นฉบับครบ 16 regions ด้วย CSS sprite ไม่แก้ pixels หรือ generate artwork
- `MobileViewportService`: media-query signal และ visual viewport; ซ่อน nav ระหว่าง keyboard ย่อ viewport
- `EditorSheetComponent`: Ionic modal sheet บนมือถือ และ form inline บน desktop; focus/backdrop/gesture เป็นของ Ionic
- `MorePageComponent`: router links ไป Notes/Memory/Files/Settings ตาม flags เดิม
- `TabsShellComponent`: compact header, 5 tabs, connectivity/reminder banners และ notification sheet ที่อ่าน service จริง

Palette หลัก: #B5263A, #E33B3A, #D98CA7, #D8C8D7, #C0A8BE, #F8F5F3, #1F1B23, #7D7B9A, #66BFD3, #C8A36A; surface #FFFCFB และ background #FAF4F5 ตาม HTML

## ลำดับงานและการตรวจรับ

1. อ่าน source/reference/manifest, ตรวจ dirty checkout และ mapping ไอคอน
2. เพิ่ม tokens, shared components และ shell โดยใช้ services ชุดเดียวกับ desktop
3. เชื่อม Home/Chat/Tasks/Calendar และ More child routes ทีละหน้า
4. นำเข้า SVG 60 ไฟล์, ภาพ data-URI ต้นฉบับ 6 ภาพ และ PNG ชุด 16 ภาพที่ผู้ใช้ระบุเพิ่ม; ไม่ generate ไอคอน
5. ตรวจ build/typecheck/lint/tests และ XML/hash ของ SVG
6. ทดสอบ production bundle ผ่าน browser ที่ 360×800, 390×844, 430×932, desktop 1440×1000 และ landscape 844×390
7. ทดสอบด้วย Nest API/SQLite แยกและ paired session ของ test owner จริง; Gateway เป็น fixture ควบคุม ไม่มี Owner content หรือ production writes
8. บันทึก [รายงานผล](../evidence/UI-V4/20261019/report-th.md), asset mapping, JSON, screenshots และข้อจำกัดของ native/production acceptance
9. ตามคำอนุญาต deploy ที่ผู้ใช้ให้ภายหลัง: ส่ง Web/PWA ผ่าน source candidate ที่ตรวจ API/shared hashes แล้ว และตรวจ production bundle/assets/config/public startup ตาม [รายงาน Deploy](../evidence/UI-V4/20261019/deployment/report-th.md)
10. ตามคำสั่งทดสอบ emulator เพิ่มเติม: ตรวจแท็บเก่า เพิ่ม PWA update notice สร้าง/ติดตั้ง signed APK และตรวจ native UI/IME/Live2D ตาม [รายงานล่าสุด](../evidence/UI-V4/20261019/emulator/report-th.md)

ข้อจำกัดที่ยังต้องแยก: browser emulation ไม่รับรอง native keyboard/safe-area; รอบตรวจซ้ำมี Android emulator จริงแล้ว แต่ยังไม่มี physical Android/iOS; Gateway fixture ไม่รับรองคุณภาพโมเดลจริง; render Live2D ไม่รับรอง live audio/lip-sync ทั้งวงจร อัปเดต Web/PWA, signed APK และ release snapshot โดยไม่เปลี่ยน Owner acceptance/deferred gates
