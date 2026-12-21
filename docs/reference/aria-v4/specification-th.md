# TASK: Integrate ARIA × Sparks Mobile V4 UX/UI into the EXISTING AI Personal Secretary App

> **คำสั่งสำหรับ AI Coding Agent (Codex / Antigravity / Cursor / Claude Code ฯลฯ)**  
> **Mode:** IMPLEMENT — อ่านโปรเจกต์ก่อน แล้วลงมือแก้โค้ดจริง ทดสอบ และรายงานผล  
> **ภาษา:** ใช้ภาษาไทยในการสื่อสารและรายงานผล  
> **สำคัญ:** ฉันส่งไฟล์ HTML ต้นแบบให้แล้วในบริบท/Workspace นี้ **ไม่ต้องขอไฟล์ซ้ำ** ให้ค้นหาและอ่านไฟล์นั้นก่อน

## 0) วัตถุประสงค์

นำดีไซน์ **ARIA × Sparks — Rose & Ribbon / Mobile-first V4** จาก HTML ที่ส่งไว้ ไปใช้งานกับ **โปรเจกต์ AI Personal Secretary ตัวจริง** โดยรักษาระบบ Backend, AI Core, Authentication, Security, API, Database, Live2D และฟีเจอร์ปัจจุบันเอาไว้

**ผลลัพธ์ที่ต้องการคือ UI ที่ผสานกับแอปเดิมและใช้งานได้จริง ไม่ใช่เว็บเดโมหน้าใหม่ และไม่ใช่การเปิดไฟล์ HTML ใน `<iframe>`**

แนวคิด: **Mobile Native UX × Anime Companion × Rose & Ribbon**. สี/อารมณ์จากตัวละคร Sparks (แดงไวน์ ชมพูลาเวนเดอร์ ขาวมุก ลายหัวใจ ไพ่ โบว์) แต่ให้ความง่ายในการใช้งานเป็นอันดับแรก อย่าเพิ่มกรอบประดับจนอ่านข้อมูลยาก

## 1) Source of truth และกฎความสำคัญ

1. **โค้ดจริงของโปรเจกต์** คือ source of truth ด้านข้อมูล, business logic, API, security, routing, guards และ flow การใช้งาน
2. **HTML Mobile V4 ที่ฉันส่งมา** คือ source of truth ด้านหน้าตา, spacing, visual hierarchy, mobile layout และการออกแบบ interaction ที่สอดคล้องกับระบบจริง
3. **ไฟล์อ้างอิง PC/เว็บที่มีอยู่ (ถ้ามี)** คือ source of truth สำหรับ desktop layout; อย่าทำ PC กลายเป็น layout มือถือที่ถูกยืดออก
4. หาก HTML เป็นเพียง demo/mocks แต่โค้ดจริงมีระบบทำงานแล้ว **ให้เชื่อมไปยังระบบจริง ไม่ยก mock logic ทับของเดิม**
5. หากดีไซน์ขัดกับ accessibility, ความปลอดภัย หรือความสามารถ API ปัจจุบัน ให้รักษาความถูกต้องของระบบและปรับ UI อย่างเหมาะสม พร้อมรายงานเหตุผล

**ไฟล์ที่คาดว่าได้รับ:** `ARIA_Sparks_Rose_Ribbon_Mobile_V4.html` (หรือไฟล์ HTML มือถือ Rose & Ribbon V4 ที่มีเนื้อหาเทียบเท่า)  
**ไฟล์ Desktop (optional):** `ai-secretary-pc-rose-ribbon-v4.html`  
อย่ายึดติดชื่อหรือ path ถ้าไฟล์ถูกเปลี่ยนชื่อ ให้ค้นหาไฟล์ HTML ล่าสุดที่ผู้ใช้ส่งมาใน Workspace

## 2) เริ่มจากตรวจสอบโปรเจกต์จริงก่อนเขียนโค้ด

ตรวจสอบแบบอัตโนมัติ:

- โครงสร้าง repo, `package.json`, เวอร์ชัน Ionic / Angular / Capacitor หรือ framework จริงที่ใช้อยู่, routes และ standalone/module components
- Shell สำหรับ mobile กับ desktop, global styles, fonts, component library และ design tokens เดิม
- Routes ที่มีอยู่: `/home`, `/chat`, `/tasks`, `/calendar`, `/notes`, `/memory`, `/files`, `/settings`, `/debug/live2d` และ auth routes (หากมี)
- Services/state management ที่มีอยู่: Tasks, Calendar, Notes, Memory, Files, Chat, Tool Approval, Notification, Auth, Device/Pairing และ Live2D
- ข้อจำกัดของระบบ: สิทธิ์, API schema, loading/error states, text/voice policy, session, offline และความพร้อมใช้จริงของ feature แต่ละหน้า
- อุปกรณ์และจอเป้าหมาย: มือถือ Android/iOS และเว็บมือถือเป็นหลัก; desktop **ต้องไม่ regression**

Stack เป้าหมายของโปรเจกต์ที่วางแผนไว้คือ **Ionic + Angular + Capacitor** (เดิมระบุ Ionic 9 / Angular 22 / Capacitor 8) แต่ให้ **ยืนยันจาก `package.json`** ก่อนเสมอ อย่าอัปเกรด major version หรือเปลี่ยน framework เพียงเพราะข้อความนี้

หลัง audit ให้สรุปไฟล์/คอมโพเนนต์ที่จะเปลี่ยนสั้น ๆ แล้ว **ลงมือ implement ต่อได้เลย** โดยไม่ต้องรออนุมัติ ยกเว้นพบการเปลี่ยนสถาปัตยกรรมใหญ่หรือความเสี่ยงต่อข้อมูลจริง

## 3) Design system — ใช้ร่วมกันทั่ว Mobile UI

| Token | สี | ใช้สำหรับ |
|---|---|---|
| `--aria-primary` | `#B5263A` | CTA, active navigation, primary actions |
| `--aria-primary-accent` | `#E33B3A` | accent เล็ก ๆ, decoration |
| `--aria-eye-pink` | `#D98CA7` | pink accent / selected detail |
| `--aria-hair-base` | `#EEE8ED` | soft surface / companion background |
| `--aria-hair-shadow` | `#D8C8D7` | light borders, shadow tint |
| `--aria-hair-accent` | `#C0A8BE` | pastel ornament |
| `--aria-skin` | `#F5E5DE` | illustrative tint |
| `--aria-paper` | `#F8F5F3` | white-paper surface |
| `--aria-ink` | `#1F1B23` | main text |
| `--aria-lavender-gray` | `#7D7B9A` | secondary accent |
| `--aria-cyan` | `#66BFD3` | info / connection hint |
| `--aria-brass` | `#C8A36A` | reminder / premium accent |

หมายเหตุ: HTML prototype อาจใช้เฉด surface เพิ่มเติม เช่น `#FAF4F5`, `#FFFCFB` ให้คงเฉดเดิมได้ตราบเท่าที่ contrast เหมาะสม จัดการผ่าน CSS variables / SCSS tokens แทนการ hardcode ซ้ำทั้ง repo

- Design mood: Soft Royal / Cute Gothic / Anime Companion; **ตกแต่งเฉพาะจุด** เช่น header, hero, empty state, approval card
- ฟอนต์ไทยอ่านง่าย เช่น Noto Sans Thai ที่โปรเจกต์มีอยู่ หรือฟอนต์ที่มีสิทธิ์ใช้งาน; อย่าทำ UI แคบเพราะ serif decorative font
- แสดง typography, spacing, border radius และ shadows อย่างสม่ำเสมอ
- ไม่ใช้สีล้วนเพื่อสื่อ success/error/priority ต้องมีข้อความ, รูปทรง หรือ label ประกอบ
- ไม่ใช้ภาพ illustration ขนาดใหญ่เป็นไอคอน action เล็ก ๆ

## 4) โครงหน้า Mobile — ห้ามใช้ Desktop layout ย่อขนาด

ออกแบบ **Mobile-first จริง**; ทดสอบอย่างน้อยที่ 360×800, 390×844, 430×932 และขนาดจอ/ซูมที่ใกล้เคียงจริง

**App shell:**

- Top app bar กะทัดรัด มี brand/ชื่อหน้า, การแจ้งเตือน และ profile ตามบริบท
- Bottom navigation ติดด้านล่าง: **Home, Chat, Tasks, Calendar, More** พร้อมไอคอนและข้อความไทยสั้น ๆ; active state ชัดเจน
- เคารพ `safe-area-inset-top` / `safe-area-inset-bottom` และ behavior ของ Ionic/Capacitor ใน Android/iOS
- Navigation ไม่ถูกคีย์บอร์ดบังหรือซ้อนกับ input ในหน้า Chat
- Content ของแต่ละหน้า scroll ได้เอง; ไม่มี horizontal overflow, nested scroll ที่ผิดธรรมชาติ หรือปุ่มที่มองไม่เห็น
- Touch targets โดยทั่วไป **อย่างน้อย 44×44 CSS px**
- ฟอร์มบนมือถือเป็น bottom sheet / mobile-friendly modal; validation แสดงใกล้ช่องกรอก; ปุ่ม Save/Cancel ชัดเจน
- อย่าทำกรอบจำลองโทรศัพท์/Android status bar ปลอมใน production; ใช้ระบบ status bar ของอุปกรณ์จริงและ safe area

**Responsive architecture:**

- ใช้ mobile shell จริงสำหรับจอเล็ก ไม่ใช่ desktop sidebar ที่บีบลงมา
- ถ้ามี desktop shell เดิม ต้องคง desktop shell ไว้ หรือแยก responsive shell อย่างชัดเจน; ออกแบบ breakpoint โดยดูโครงจริง (แนวทางประมาณ `>=1024px` สำหรับ desktop หากเหมาะสม)
- ส่วน state/data/services ต้องแชร์กันระหว่าง mobile และ desktop ไม่สร้างฐานข้อมูล/mock data สองชุด
- Browser resize / orientation change ต้องไม่ทำให้หน้าจอหรือสถานะข้อมูลหาย

## 5) Screen-by-screen implementation

### 5.1 Home `/home`

- Header + concise Daily Briefing; ใช้ Sparks เป็น companion highlight ตาม HTML
- Summary ของ **งานค้าง, นัดหมาย, งานเสร็จ** ต้องมาจาก data/services จริง; จัดการ loading/empty/error อย่างเหมาะสม
- CTA ไป Tasks, Calendar, Chat ใช้ router จริง
- ห้าม hardcode ตัวเลข, ชื่อ task, หรือวันปัจจุบันจาก demo
- ข้อมูลเวลาและวันที่แสดงสำหรับ `Asia/Bangkok` ตามค่าบัญชี/ระบบ (ถ้ามี); ไม่ฝังวันที่ `2026-10-19` ไว้ใน production

### 5.2 Chat `/chat`

- โครงมือถือ: compact header → **Live2D stage ที่ย่อ/ซ่อนได้** → transcript scroll → composer sticky ด้านล่าง
- ต้องมี **Character mode / Text-only mode** โดยไม่ทำข้อความหายเมื่อสลับ
- ช่องพิมพ์ต้องรับภาษาไทย/หลายบรรทัด, ส่งข้อความ, ปิดคีย์บอร์ด/เลื่อนประวัติได้เหมาะสม
- เชื่อม message history, streaming, loading, error และ retry ผ่าน chat service/API เดิม
- **ห้ามใส่ mock bot reply ที่พูดว่าเชื่อม AI แล้ว**; ถ้า endpoint ไม่พร้อมให้แสดงสถานะไม่พร้อมตรง ๆ
- **Live2D Sparks:** เรียก CharacterControllerService, motion/expression/lipsync/animation services เดิม หากมี; ไม่ใช้ SVG ภาพ placeholder ทับโมเดลจริง
- สถานะ Thinking, Listening, Sync, Offline ต้องมาจากสถานะจริง ไม่ simulate แบบหลอกผู้ใช้
- ถ้ามี **AI Tool Proposal** ให้แสดง action, arguments, ผลกระทบ, target และปุ่ม **ยืนยัน/ยกเลิก**; จะ execute ได้ต่อเมื่อมีการอนุมัติและฝั่ง server ตรวจสิทธิ์แล้วเท่านั้น
- แยก proposal pending / executing / succeeded / failed อย่างชัดเจน; ไม่สร้าง task ใน local UI เพื่อแกล้งว่า tool call สำเร็จ
- **เสียง:** หาก runtime ปัจจุบันยังมี text-only policy หรือ audio feature ยัง gated อยู่ ให้เก็บปุ่ม microphone/voice เป็น disabled พร้อมคำอธิบาย ไม่ bypass policy เพื่อให้ demo ดูครบ

### 5.3 Tasks `/tasks`

- Mobile **single-column task rows** พร้อม search, filter (ทั้งหมด/วันนี้/ยังไม่เสร็จ/เสร็จแล้ว), priority, due date, status
- เพิ่ม/แก้ไขงานผ่าน bottom sheet พร้อม validation และกรอกข้อมูลให้ครบตาม schema จริง
- ติ๊กเสร็จแล้วต้องเรียก update service จริง; ถ้า request ล้มเหลว UI ต้องไม่ค้างเป็น success ปลอม
- รองรับ empty, loading, API error และ retry
- ไม่สูญเสีย sort/filter เมื่อกลับจาก detail หรือ sheet โดยไม่จำเป็น

### 5.4 Calendar `/calendar`

- แสดง month grid 7 คอลัมน์สำหรับมือถือ + agenda ของวันที่เลือก (ไม่แบ่ง desktop columns บนมือถือ)
- เลือกวัน, เปลี่ยนเดือน, เพิ่ม/แก้ไขนัดหมาย พร้อมการบันทึก API จริง
- วันเริ่มสัปดาห์และการแสดงปี/ภาษาให้เคารพ locale; ตรวจการแปลง พ.ศ. กับ ค.ศ. **แสดงผลไทยได้แต่เก็บข้อมูลตามมาตรฐาน API**
- Event dot / agenda ต้องสะท้อน event จริง; วันที่ไม่มี event แสดง empty state
- ตรวจ end time, timezone, DST ตามระบบที่ใช้อยู่ แม้ UX จะเป็นภาษาไทย

### 5.5 More `/more` (เมนู UI) และฟีเจอร์เดิม

- `More` เป็น entry รวม feature ไม่ใช่การลบ routes เดิม
- ลิงก์ไป **Notes `/notes`**, **Memory `/memory`**, **Files `/files`**, **Settings `/settings`** ด้วย router เดิม
- Notes: list/search/create/edit ตามฟีเจอร์เดิม; คง markdown support หากระบบเดิมรองรับ
- Memory: settings, memory review และ consent flow เดิม; ห้ามเก็บความจำโดยไม่ขออนุญาตตามนโยบายของระบบ
- Files: upload/list/preview/delete ตามความสามารถจริง พร้อม progress, error และข้อจำกัดไฟล์จาก server; ห้ามสมมติ upload สำเร็จ
- Settings: profile, reminders, paired devices, security, sign out ตามสิทธิ์และ data flow เดิม
- `More` เป็น route ใหม่ได้หากจำเป็น แต่ **อย่าลบหรือ redirect routes เดิมให้พัง**; รองรับ deep links และ refresh

### 5.6 Authentication & Debug

- Preserve `/login`, `/forgot-password`, `/reset-password`, `/auth/callback` และ auth guards; ปรับ style ได้ตาม theme แต่ **ห้ามเปลี่ยนการตรวจสิทธิ์**
- รักษา `/debug/live2d` สำหรับ developer; ไม่ให้ปุ่ม debug โผล่ใน main navigation ของผู้ใช้ทั่วไปโดยไม่จำเป็น
- อย่าทำ registration/public access กลับมาเปิดเองหากระบบ production ปิดไว้

## 6) Icon strategy — **ผู้ใช้ทำไอคอนเสร็จแล้ว ให้ใช้ ASSETS จริงก่อนเสมอ**

> **อัปเดตสำคัญ (19 ต.ค. 2026):** ผู้ใช้แจ้งว่าทำชุดไอคอนเสร็จแล้ว อย่าตีความข้อความเก่าใน HTML prototype / Icon Inventory ที่เขียนว่า “ไอคอนยังขาด” ว่าเป็นงานให้สร้างใหม่โดยอัตโนมัติ ชุดไอคอนจริงที่ผู้ใช้สร้างเสร็จเป็น **source of truth ด้านรูปลักษณ์ของไอคอน** เมื่อพบไฟล์เหล่านั้นใน Workspace

### 6.1 ค้นหาและตรวจ asset ก่อนลงมือ

1. ค้นหา SVG/PNG/WebP ที่เกี่ยวข้องใน repo, ไฟล์ที่ผู้ใช้นำเข้า และโฟลเดอร์ assets ที่เข้าถึงได้ เช่น `src/assets`, `public`, `assets`, `resources`, shared UI packages และ manifest ต่าง ๆ **อย่าเดาชื่อหรือ path ว่ามีแน่**
2. สร้าง **Icon Asset Mapping** จากไฟล์จริง: `logical name → actual path → file type → intended size/usage → implemented location` ตรวจด้วยว่าไฟล์ใดเป็น P0/P1, ภาพประกอบสถานะ 16 ชิ้น หรือ assets เพิ่มเติม
3. อย่าใช้ภาพรวมไอคอน (contact sheet) มาแทนไฟล์ SVG ที่แยกไว้แล้ว และอย่าสร้างภาพ/ไอคอนทดแทนเองหากมี original ใช้ได้
4. **ถ้าหาไฟล์ที่ผู้ใช้ทำเสร็จไม่พบ** ให้รายงานอย่างตรงไปตรงมาว่าค้นหาใน path ใดแล้วบ้าง พร้อมระบุรายการไฟล์ที่ขาด และ **ขอ path/ไฟล์จากผู้ใช้ก่อน** ไม่อ้างว่าได้ใช้ไอคอนชุดจริงแล้ว
5. ห้ามแก้ไฟล์ icon master ต้นฉบับแบบทำลายของเดิม; ถ้าต้อง normalize หรือ optimize ให้สร้างเวอร์ชันที่ใช้ในแอปโดยรักษา design ดั้งเดิมไว้

### 6.2 แยกประเภทและตำแหน่งใช้งาน

**A. Functional / Navigation / Action (โดยมาก 18–24 px):** ใช้ไอคอนที่สร้างเสร็จแล้วในระบบจริงตาม P0/P1 ให้ครบตามฟีเจอร์ที่เปิดใช้งาน ไม่สลับกับ glyph ทั่วไปโดยไม่จำเป็น

- Navigation: `Home`, `Chat`, `Tasks`, `Calendar`, `More` — ใช้ที่ Bottom Navigation, active/inactive ชัดเจน, artwork 24×24 และพื้นที่สัมผัสอย่างน้อย 44×44 CSS px
- Basic Actions: `Add`, `Back`, `Close`, `Search`, `Filter`, `Check`, `Edit`, `Delete`, `More Options`, `Chevron Right`, `Save` ตามหน้าที่จริง
- Chat: `Send`, `Microphone`, `Mic Muted`, `Attachment`, `New Chat`, `Chat History`, `Stop Response`, `Show/Hide Character`
- Calendar/Tasks: `Clock`, `Priority Flag`, `Repeat`, `Location`, `Sort`
- Connection/System: `Online`, `Offline`, `Reconnect`, `Paired Device`, `Unpair`, `Lock`, `Permission Required`
- AI tools: `Proposal Pending`, `Approve`, `Reject`, `Executing`, `Cancel Execution`
- Media/Live2D: `Mute`, `Speaker`, `Play/Pause`, `Emotion`, `Expand Canvas`
- Notes/Files/Memory: `Upload`, `Download`, `File Preview`, `Pin Note`, `Tag`, `Remember/Forget`

**B. Rich Notification & Status Illustrations (โดยมาก 64–160 px):** ใช้ภาพประกอบที่ผู้ใช้ทำไว้จริงใน notification, assistant feedback, feature header และ empty states ตามความเหมาะสม

`New Message`, `Reminder Bell`, `Calendar Event`, `Task Complete`, `Urgent Alert`, `Warning`, `Error`, `Success`, `Info`, `Sync/Loading`, `AI Thinking`, `Listening`, `Do Not Disturb`, `Note/Memo`, `Settings`, `Sleep/Idle` — **ครบ 16 รายการ**

- ภาพประกอบรายละเอียดสูง **ไม่ใช้เป็นปุ่ม 20–24 px** ที่ต้องอ่านออกเร็ว
- ถ้ามี P2 / Empty State illustrations เพิ่มเติมให้ใช้ตามสถานะจริงที่โปรเจกต์รองรับ ไม่แสดง illustration ที่ทำให้ผู้ใช้เข้าใจผิดเกี่ยวกับสถานะระบบ
- ถ้าผู้ใช้ทำไอคอนเพิ่มเติมนอกเหนือรายการนี้ ให้ตรวจสอบและใช้เฉพาะจุดที่มีความหมายชัดเจนโดยไม่ยัดทุกชิ้นลงหน้าจอ

### 6.3 วิธี integrate กับ Ionic + Angular

- ปรับโครงสร้างจัดเก็บไฟล์ให้เข้ากับ convention ของ repo; ตัวอย่างเท่านั้น: `src/assets/ui/icons/` และ `src/assets/ui/illustrations/` **ไม่บังคับย้ายไฟล์ถ้าโครงเดิมถูกต้อง**
- สร้าง shared icon component/helper ตาม pattern ของโปรเจกต์ หรือใช้ path asset โดยตรงใน template เพื่อให้เรียกซ้ำได้โดยไม่คัดลอก SVG ไปทั่ว repo
- สำหรับ SVG หลายสี/มี gradient ให้รักษาสี fill, stroke, viewBox และรายละเอียดตามต้นฉบับ; อย่าฝืนใช้ CSS `currentColor` กับทุก path จนสีของงานออกแบบเสีย
- สำหรับ SVG เส้นสีเดียว สามารถใช้ state สีของ theme ได้เมื่อไฟล์รองรับจริง; แยก active/disabled/pressed state ที่สื่อความหมายได้โดยไม่พึ่งสีอย่างเดียว
- ใช้ `aria-label` กับปุ่มที่มีแต่ไอคอน, `alt=""` สำหรับภาพตกแต่ง, และ descriptive alt/ข้อความเมื่อภาพมีความหมาย; หลีกเลี่ยงการทำ action ด้วยภาพที่กดไม่ได้จริง
- ตรวจ SVG/XML ให้ปลอดภัยก่อนนำไปใช้ โดยเฉพาะ SVG จากภายนอก: ไม่มี script, event handlers, foreignObject ที่ไม่จำเป็น หรือ reference ภายนอกไม่รู้ที่มา; อย่า inject SVG ที่ไม่ผ่านการตรวจด้วย `innerHTML`
- ไม่ทำให้ layout shift หรือโหลดไฟล์ใหญ่เกินจำเป็น; ใช้ lazy loading กับภาพประกอบนอกหน้าจอตามเหมาะสม
- ใช้ Ionicons/Lucide/ระบบไอคอนเดิม **เฉพาะกรณีที่ไม่มี asset ผู้ใช้สำหรับหน้าที่นั้นจริง ๆ** และต้องรายงาน fallback ทุกจุดให้ตรวจสอบ

### 6.4 Acceptance checks สำหรับไอคอน

- [ ] ระบุรายการไฟล์ไอคอนจริงที่ค้นพบพร้อม path และ mapping ไปยังหน้า/คอมโพเนนต์
- [ ] P0 ทุกชิ้นที่มีไฟล์จริงถูกใช้ใน Mobile UI (โดยเฉพาะ Bottom Nav, actions และ Chat)
- [ ] P1 ที่เกี่ยวข้องกับฟีเจอร์เปิดใช้งานถูกผูกกับหน้าจอและ states จริง
- [ ] Rich illustrations 16 ชิ้นถูกนำเข้าระบบ asset อย่างถูกต้อง และใช้ในขนาดที่เหมาะสมในจุดที่จำเป็น **ไม่ต้องแสดงครบ 16 แบบพร้อมกัน**
- [ ] ไม่มีการแทนไอคอนของผู้ใช้ด้วย emoji, Unicode symbol, emoji font หรือ Lucide/ion-icon โดยพลการ
- [ ] ไอคอนไม่แตก ไม่ถูกบีบสัดส่วน ไม่ถูกตัดขอบ และความหมายยังชัดเจนเมื่อแสดงในหน้าจอ 360–430 px
- [ ] ทุกปุ่มไอคอนกดได้ในพื้นที่อย่างน้อย 44×44 px, มี accessible name, และมี focus/disabled state
- [ ] ระบุ **unused / missing / fallback** ไอคอน (ถ้ามี) ในรายงานผลอย่างชัดเจน

## 7) กฎวิธีเขียนโค้ด (สำคัญมาก)

- **ห้าม copy/paste HTML ทั้งหน้าลง Angular template แล้วใช้ `innerHTML` / `document.getElementById` เป็นวิธีจัดการ state**; HTML ที่ส่งมาเป็น *reference prototype* เท่านั้น
- แปลงเป็น component structure, HTML template, SCSS และ TypeScript ตาม conventions ปัจจุบันของ repo
- ใช้ Angular bindings / signals / RxJS / services และ dependency injection ตาม pattern ที่โค้ดปัจจุบันใช้
- ไม่สร้าง API endpoints เองโดยเดาสัญญา; ตรวจ DTO/response/error จาก codebase ก่อน
- ไม่ใส่ mock data ถาวรใน production state; หากจำเป็นเพื่อ storybook/dev preview ให้ isolate ใน dev/test เท่านั้น
- อย่าแก้ backend schema, auth policies, tool permission, n8n/system orchestrator, RAG, memory DB, cloud settings หรือ Supabase migrations หากไม่มีความจำเป็นจากงาน UI
- ห้ามเก็บ secrets, tokens หรือ personal data ใน localStorage เพื่อความสะดวกโดยไม่มี policy รองรับ
- หลีกเลี่ยง dependency เพิ่มโดยไม่จำเป็น, ห้าม major upgrade/refactor ยกโปรเจกต์โดยไม่มีเหตุผล
- รักษา API error handling, pagination, validation, null safety, loading state และ caching behavior ที่มีอยู่
- Reactivity ต้องไม่ทำให้ input กระตุก, cursor หาย, keyboard ปิด หรือ Live2D remount ทุกครั้งที่ข้อความใหม่เข้ามา
- ถ้า feature ยังไม่เชื่อมจริง ให้ disabled/coming soon หรือแสดง error ที่ถูกต้อง — ห้าม toast ว่า “สำเร็จแล้ว” หากไม่ได้บันทึกจริง
- ยึดหลัก security และ runtime profile ของโปรเจกต์: **อย่าเปิด audio/voice หรือ tool privileges ที่ยัง gated อยู่**

## 8) Accessibility, Performance & QA

ต้องตรวจอย่างน้อย:

1. **360×800, 390×844, 430×932**: ไม่มี horizontal overflow, bottom nav ไม่ทับ content, chat composer ไม่ซ่อนด้วย keyboard
2. **Desktop 1280×800 / 1440×900**: ยังใช้งานได้ ไม่มีการบังคับ mobile max-width 430px ครอบทั้งเว็บ
3. Light theme อ่านง่าย; contrast ของข้อความ, tap target, focus state, label, screen-reader hints
4. Header/footer คงที่อย่างเหมาะสม, content scroll ลื่น, body ไม่ scroll ซ้อนผิดพฤติกรรม
5. SPA routing, back navigation, deep linking และ refresh route
6. การทำงานจริงของ Create/Update/Complete tasks, Create event, Notes CRUD, การส่งแชต และ confirm tool proposal (ตาม API ที่เชื่อมพร้อม)
7. Loading/empty/error/offline/retry states ในทุกหน้าที่สำคัญ
8. Reconnect/live data update ไม่ทำให้ messages ซ้ำหรือรายการข้อมูลหาย
9. Live2D: unmount / resume / resize / GPU cleanup ตาม service เดิม; portrait/landscape ไม่เกิด canvas ซ้อน
10. Existing unit/e2e/lint/build tests ผ่าน; ถ้าสภาพแวดล้อมรันทดสอบไม่ได้ ระบุคำสั่งที่ต้องรันและสาเหตุแทนการเดาผล

**ห้ามรายงานว่า “ทดสอบผ่าน” ถ้าไม่ได้รันจริง** และห้ามปิดงานถ้ายังมี build errors ที่เกิดจากการแก้ไขนี้

## 9) ลำดับการลงมือทำ (ทำเป็นขั้น แต่ไม่ต้องรอทุกขั้น)

**Phase A — Audit / Mapping**

- ระบุ source HTML ที่ใช้, routes/components/services ปัจจุบัน และจุดที่ผูก data จริง
- จัดแผน mapping ของ UI กับ feature เดิม; เลือกตำแหน่ง global theme และ shared components

**Phase B — Shell / Theme / Navigation**

- ทำ Design Tokens + MobileShell + compact app bar + five-tab bottom nav + safe area
- ปรับ responsive เพื่อไม่ทำลาย PC/Desktop

**Phase C — Feature screens**

- ทำ Home → Chat → Tasks → Calendar → More → Notes/Memory/Files/Settings ให้สไตล์ตรงต้นแบบ
- ใช้ API services ของจริง (ไม่แทนด้วย fake responses) และ reuse business logic ที่มี

**Phase D — Polish / QA**

- ตรวจ mapping ของชุดไอคอนที่ผู้ใช้ทำเสร็จแล้ว, integrate ของจริง, loading/empty/error, approval state, accessibility, responsive checks
- รัน build/lint/tests เท่าที่ repo รองรับ, แก้ errors ที่ทำให้เกิดขึ้น และตรวจ navigation สำคัญ

ถ้างานมากเกินหนึ่งรอบ ให้เริ่มจาก shell + 5 main screens ที่ **ครบและทำงานได้จริง** ก่อน พร้อม TODO รายละเอียดของส่วนที่เหลือ โดยไม่หลอกว่าทำทุก feature แล้ว

## 10) Definition of Done — เกณฑ์รับงาน

- [ ] UI มือถือดูและใช้งานเหมือน native-style app ตาม Mobile V4 ไม่ใช่ desktop ย่อขนาด / เว็บที่ย่อ
- [ ] Bottom navigation มี Home / Chat / Tasks / Calendar / More ครบ กดแล้วเปลี่ยน route จริง
- [ ] Header, scroll, keyboard, bottom composer และ safe areas บนมือถือไม่มีปัญหาเด่นชัด
- [ ] Theme สีและ visual hierarchy สอดคล้องกับ Rose & Ribbon palette
- [ ] ใช้ชุดไอคอนที่ผู้ใช้ทำเสร็จแล้วจาก asset จริงตาม Section 6; มีรายงาน mapping และไม่แทนด้วย placeholder โดยพลการ
- [ ] Home data มาจาก service จริง ไม่ใช่ข้อมูลตัวอย่าง 2026 ที่ hardcode
- [ ] Chat มี Live2D/Text-only toggle; transcript+composer ทำงานกับบริการจริงเท่าที่ระบบพร้อม
- [ ] Tool proposal ต้องได้รับการอนุมัติและผ่าน server authorization ก่อน execute
- [ ] Tasks/Calendar/Notes ไม่เสีย CRUD หรือ validation เดิม
- [ ] Memory/Files/Settings ยังเข้าถึง routes/features เดิมได้
- [ ] Desktop layout ปัจจุบันยังใช้งานได้ ไม่ถูกแทนด้วย mobile view
- [ ] Mock features แสดงเป็น unavailable/disabled อย่างซื่อสัตย์ถ้ายังไม่ต่อจริง
- [ ] Build/tests ที่รันได้ผ่าน และไม่มี regression ที่ตรวจพบ

## 11) รูปแบบรายงานตอนจบที่ต้องการ

ตอบเป็นภาษาไทยและใส่ข้อมูลต่อไปนี้:

1. **สิ่งที่ปรับแล้ว** — สรุปหน้าที่เสร็จและ UI behaviors
2. **ไฟล์ที่แก้/สร้าง** — ระบุ path จริงแบบย่อและหน้าที่ของแต่ละไฟล์ รวมทั้ง **Icon Asset Mapping: ชื่อไอคอน → path → จุดที่ใช้**
3. **API/บริการที่เชื่อมจริง** — ระบุส่วนที่ใช้ service เดิมและส่วนที่ยังไม่มี backend
4. **ผลตรวจ** — คำสั่ง build/lint/test/e2e ที่ *รันจริง*, ผ่าน/ไม่ผ่าน และ error ที่เหลือ
5. **Known gaps / Next steps** — สิ่งที่ยังทำไม่ได้และเหตุผลตรงไปตรงมา
6. **วิธีทดลอง** — คำสั่งรันโปรเจกต์และ routes สำคัญสำหรับตรวจด้วยตนเอง

**ลงมือแก้โปรเจกต์จริงได้เลยเมื่อ audit เสร็จ อย่าส่งกลับมาเพียง mockup, screenshot, คำแนะนำ หรือโค้ดตัวอย่างโดยไม่ทำการแก้ไขไฟล์จริง**
