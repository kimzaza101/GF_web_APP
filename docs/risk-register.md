# Risk register

อัปเดต 2 พฤศจิกายน 2026 · [Master plan2.83](../AI_Secretary_Master_Plan_Latest_TH.md) · [review evidence](audits/documentation-refresh-2026-11-02-th.md)

## Current risks

| ID | ความเสี่ยง/ผลกระทบ | การควบคุมและสถานะ |
| --- | --- | --- |
| R01 | Legacy local Supabase/Docker availability ไม่ได้ตรวจใหม่; legacy integration checks อาจรันไม่ได้ | ตรวจเมื่อทำงาน legacy stack เท่านั้น; ไม่ใช้ Docker เป็น prerequisite ของ local SQLCipher runtime หรือเปิด W04 recovery ที่ excluded กลับมา |
| R02 | Remote route ต้องพึ่ง cloud Auth/relay, network และ Home PC | ใช้ ADR-0010 encrypted relay/outbound worker; ไม่ต้องเปิด public Nest/model/DB port; ตรวจ remote path ใหม่เมื่อแก้ transport |
| R03 | APK build/install ไม่เท่ากับ device acceptance; web/APK ต่าง bundle หลัง desktop update | ตรวจ signer/installed hash/config และ affected native flow ตามงาน; วันที่25Octเป็นหลักฐานเก่าไม่ใช่ inventory วันนี้ |
| R04 | Character/audio functional evidence ไม่รับรอง phoneme timing/late-playback resilience ทุกกรณี | รักษา E160 personal-use acceptance; broader deferred work คงเดิม; actual audible endpoint retest หลัง TTS repair ยังเปิด |
| R05 | Model/SDK provenance และ redistribution terms ไม่ได้ยืนยันสำหรับ commercial/public redistribution | Owner scope ใช้ส่วนตัว; ขยาย distribution ต้องตรวจ terms ตาม scope ใหม่ ไม่เปลี่ยน personal closure เป็นคำรับรอง license |
| R06 | Legacy P07 queue evidence ไม่ใช่หลักฐาน multi-tenant Rev4 | คง owner/device/session/grant binding และ encrypted relay; ไม่อนุมาน multi-user readiness จาก single-owner checks |
| R07 | Tool caches/temp อาจเขียน C: | เก็บ project outputs/caches/temp บนD: แบบ process-scoped; SDKเดิมE:; ไม่ทำ global install/persistent config โดยอนุมาน |
| R08 | Default local API/readiness/Gateway/TTS probes ปฏิเสธconnection2Nov; remote business/AI readiness ยังไม่ยืนยัน | เก็บผล ECONNREFUSED; ตรวจ config/task/service metadata เมื่อได้รับมอบหมาย runtime work; ไม่สรุปสาเหตุหรือ start/restart ในรอบเอกสาร |
| R09 | F5/Vocos model cache เป็น runtime dependency; ลบแล้ว synthesis อาจล้ม | คง qualified asset preflight/missing-model503; ห้ามนับ model cache เป็นพื้นที่ disposable; restoreต้องตรวจpinned digests |
| R10 | Phone all-day mirror อาจเก่า/partial/ไม่มีเมื่อphoneปิด | แสดง source/time/coverage/partial; ต้องforeground/online; ไม่importcanonical holidaysและไม่อ้างbackground/delete propagation |
| R11 | Dirty workspace และหลักฐานหลายช่วงอาจทำให้ claim release/test ผิดชุด | แยก source/commit/build/config/release IDs และวันที่; CI783/desktop133/TTS48เป็นคนละรอบ; ไม่อ้างfullCIใหม่วันนี้ |

## Historical risk register

ตารางด้านล่างคงตามประวัติ ข้อเสนอให้เปิด public NestJS หรือถือ R2 recovery เป็น required blocker ถูก supersede โดย current risks และมติ Owner


| ID | ความเสี่ยง / evidence | ผลกระทบ | การควบคุม / เงื่อนไขหยุด | Gate |
|---|---|---|---|---|
| R01 | Docker CLI มี แต่ Docker daemon ติดต่อไม่ได้ในการตรวจ 2026-10-09; local Supabase stack ไม่ทำงาน และพอร์ต `54321` ปิด | local DB/Auth/RLS/migration replay และ production-schema restore rehearsal ทำไม่ได้จนกว่าจะมี runtime ที่ใช้งานได้โดยไม่เขียน C: | รักษา D15; ใช้ runtime ที่ยืนยันการเก็บข้อมูลบน D: เท่านั้น; ห้ามอ้าง local live test จนกว่าจะตรวจ health ใหม่ | R2 / P08 |
| R02 | Hosted Supabase `gf-web-app` (`urkhlsfhbxuwsdtshpfb`) ใน `kimzaza101's Org`, `ap-southeast-1`, Free; หก migrations และ G07 roundtrip verified ผ่าน signed-in CLI identity | MCP connector ยังเห็นอีก organization หนึ่ง; API smoke process ยัง bind เฉพาะ loopback | ใช้ linked CLI สำหรับ hosted DB; ก่อน Android/public clients ต้อง deploy NestJS ที่ HTTPS reachable และจัดการ domain/TLS | G07 passed; public API P12 |
| R03 | Android SDK อยู่ E: และไม่มี env vars ใน shell เริ่มต้น | native build อาจหา SDK ไม่พบ; APK build ยังไม่พิสูจน์ device runtime | process-scoped SDK path ไป E: และ Gradle/temp/user data อยู่ D:; debug APK build ผ่าน; ไม่ติดตั้งลง C: | G12/device |
| R04 | P05 Live2D loader and debug route fully verified; saved web screenshot, web runtime cleanup/re-entry proof, and Android asset-failure fallback + recovery evidence collected in `docs/evidence/P05/`. | G05 passed and closed; P06/G06 CharacterController also passed. | Preserve supplied files and evidence; maintain cleanup policies. | G05 (ปลดแล้ว) |
| R05 | Model/SDK rights for public release are not verified; local SDK use is installed on D:. | Do not publish or redistribute model/SDK assets without a release-term review. | Review terms for intended distribution before public release. | G05/G12 release |
| R06 | G07 hosted tool-free roundtrip, finite expiry/retention, duplicate-finalize after ack loss, and 3-attempt dead-letter passed. One worker identity can read the shared queue across users; current deployment is private/single-owner. | Public or multi-tenant use could expose cross-user queued requests; the loopback NestJS API is not reachable from Android or remote clients. | Keep service-role and run-token secrets on API only; partition queue/authorization by tenant before multi-user use; configure and verify private HTTPS access before remote clients. P08 implementation is released; G08 and R2 remain open. | G07 passed; multi-user/P12 |
| R07 | แหล่งเก็บ C: ต้องจำกัด | cache/installer อาจเขียนลง user profile บน C: | D15: process-scoped cache/temp/home paths บน D:; หยุดหาก tool บังคับเขียน C: | ทุก phase |
