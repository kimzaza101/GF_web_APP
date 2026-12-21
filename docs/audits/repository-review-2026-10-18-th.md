# ผลตรวจงาน GF_web_APP — 18 ตุลาคม 2026

**สถานะล่าสุดหลังแก้:** R01–R09 แก้และผ่านการตรวจระดับ source/isolated fixtures แล้วใน E157; full CI ผ่าน **683/683** ข้อ ไม่มี skip การ deploy และ Owner/device/final-release acceptance ยังเปิดอยู่ ดูผลแก้ไขท้ายเอกสารและแผนหลัก Revision 2.56

**ผลตรวจ snapshot ก่อนแก้: ยังไม่พร้อมปิดงานหรือรับรอง final release** พบข้อผิดพลาดด้านความถูกต้องของข้อมูล 2 จุด ความเสี่ยงสูญเสีย release signing key 1 จุด และข้อบกพร่อง/ช่องว่างหลักฐานเพิ่มเติมตามรายการด้านล่าง ส่วนผลตรวจเดิมนี้คงไว้เป็นประวัติก่อนแก้ application source และแผนหลัก

ฐานตรวจ: working tree `D:\GF_web_APP`, branch `codex/rev4-ai-core`, HEAD `aaa94ab685e2fed64a87a67d37165c9ecb81d773`, Master Plan Revision 2.55 รวม tracked changes และไฟล์ใหม่ที่เกี่ยวข้อง ไม่ใช่การรับรองทุกไฟล์ใน checkout ซึ่งมี tracked changes 110 ไฟล์และ untracked 1,222 รายการ ณ เวลาตรวจ ใช้ Node 24.18.0 / npm 11.12.1

ขอบเขตปัจจุบันยึดไฟล์แผนล่าสุด: W04 recovery และ STT ถูกตัดจาก required scope; บัญชี provider จริง W09 ถูกแทนด้วย controlled fixtures ตามมติ Owner ไม่เปิด scope เหล่านี้กลับมาในการตรวจนี้

## ข้อค้นพบ เรียงตามผลกระทบ

### R01 — P1: การเปลี่ยนหัวข้อโน้ตทับเนื้อหาเดิมด้วยหัวข้อใหม่

ตำแหน่ง: `infra/home-ai-gateway/src/rev4/intent-router.mjs:617–631`

คำสั่ง `แก้ไขโน้ต "ของเก่า" หัวข้อเป็น "หัวข้อใหม่"` สร้าง `patch = { content: "หัวข้อใหม่", title: "หัวข้อใหม่" }` ทั้งที่ควรเปลี่ยนเฉพาะ title สาเหตุคือ content regex มีคำกว้าง `เป็น` / `to` ซึ่งจับคำสั่งเปลี่ยน title ด้วย เมื่อยืนยัน executor จะเขียน content ที่ไม่ได้สั่งเปลี่ยน การ์ดโน้ตแสดงเพียงชื่อฟิลด์ที่เปลี่ยน ไม่แสดงค่าใหม่ครบถ้วน

พิสูจน์ด้วย production `routeIntent()` ในหน่วยความจำบน catalog จริง คำสั่งภาษาอังกฤษ `update note <uuid> title to "new title"` มีอาการเดียวกัน ไม่ได้เขียนข้อมูล Owner

แนวแก้: แยก title/content intent และ fallback การใช้ข้อความใน quote ให้ไม่สร้าง content เมื่อผู้ใช้ขอเปลี่ยนเฉพาะ title; เพิ่ม regression ที่รักษา body เดิมหลัง confirm

### R02 — P1: AI อาจทำเครื่องหมายงานผิดรายการเมื่อมีมากกว่า 50 งาน

ตำแหน่ง: `apps/api/src/assistant-runtime/rev4-runs.service.ts:654–660` และการเลือก default ID ที่ `734–741`

การค้นเป้าหมายจำกัดเฉพาะ 50 งานล่าสุด แล้วตรวจ title ด้วย substring ในข้อความทั้งคำสั่ง หากงานเก่าชื่อเต็มไม่อยู่ในหน้าแรก แต่งานใหม่ชื่อสั้นเป็นส่วนหนึ่งของชื่อนั้น ระบบจะถือว่าพบเพียงรายการเดียวและเลือก ID ผิดโดย confidence=1

ทำซ้ำด้วย isolated SQLCipher 51 งาน: งานเก่า `ส่งรายงานงบประมาณ`, งานใหม่ `รายงาน`, filler 49 งาน คำสั่ง `ช่วยทำเครื่องหมายงาน "ส่งรายงานงบประมาณ" เสร็จแล้ว` เลือก `รายงาน` หลัง `stageProposal → confirm` จริง งานผิดเป็น `done/version 2` ขณะที่งานที่ระบุยังเป็น `todo` การ์ดยืนยันแสดงเพียงรหัสย่อ/เวอร์ชัน จึงตรวจชื่อเป้าหมายไม่ได้

แนวแก้: resolve ชื่อเป้าหมายครบข้อมูล Owner โดยแยก target phrase จากค่าใหม่ ให้ exact title match มีลำดับก่อน substring และขอความชัดเจนเมื่อไม่แน่นอน; แสดงชื่อรายการจริงบน confirmation

หลักฐาน: `.cache/test-dbs/review-api-4a2123eb-0b47-4e2f-9238-a61401ae5fbd/finding-wrong-task.json` และ runnable repro `.cache/test-dbs/review-api-a71600d0-b24e-46bd-9769-9d5a10474d35/repro-wrong-target.mjs` ไม่มี HTTP/live database

### R03 — P1: ไฟล์ DPAPI หายทำให้สคริปต์ลบ release keystore เดิม

ตำแหน่ง: `scripts/manage-android-release-keystore.ps1:44–46`

เงื่อนไข OR เข้า initialization เมื่อ keystore หรือ DPAPI JSON ขาดอย่างใดอย่างหนึ่ง ถ้า keystore ยังอยู่แต่ DPAPI JSON หาย สคริปต์ลบ keystore ทันที แล้วพยายามสร้าง signer ใหม่ ใช้กับทั้ง `InitOrVerify` และ `BuildSignedRelease` เพราะตรวจ Mode ภายหลัง ไม่มี backup หรือ explicit rotation guard หาก keytool ล้มเหลว กุญแจเดิมก็ถูกลบไปแล้ว; หากสำเร็จ APK รุ่นใหม่จะใช้ certificate คนละตัวและอัปเดตทับแอปเดิมตามปกติไม่ได้

แนวแก้: สร้างใหม่เฉพาะกรณีทั้งคู่ไม่มีไฟล์; กรณีขาดหนึ่งไฟล์ให้ fail closed และรักษาไฟล์เดิม ต้องแยก explicit rotation ต่างหาก ข้อนี้ตรวจยืนยันจาก control flow โดยผู้ตรวจสองคน **ไม่ได้รันสคริปต์หรือแตะ keystore จริง**

### R04 — P2: E153 ปิด W05/G08/G09A/AUTH-01 เกินหลักฐานที่ทดสอบ

ตำแหน่ง: `docs/evidence/W05/w05-e153-live-relay-acceptance-20261017.json:4–6`

Manifest ระบุ `gatesClosed` และ `CLOSED` แต่สคริปต์ที่อ้างใช้ `FakeModelProvider` (`scripts/rev4-w05-live-relay-acceptance.e2e.test.mjs:147`), สร้าง NestJS/Gateway พร้อม synthetic Owner และ DB แยก, เรียก `executeRelayJob` โดยตรง (`302`) และ mock การ complete queue (`323–328`) การ reload เป็นการเรียก active-run endpoint ไม่ได้ reload Angular/browser หรือสลับเครือข่ายจริง ไม่มี hosted Vercel/Supabase queue ในเส้นทางทดสอบ ค่า first-text เพียง assert ว่ามากกว่า 0 ไม่ได้พิสูจน์ latency ของโมเดล/Owner UI

เป็น backend + HPKE fixture integration ที่มีประโยชน์และรันซ้ำผ่าน 1/1 แต่ไม่แทน acceptance ที่แผน W05 กำหนด Health probes Production/local เป็นหลักฐานอีกส่วนหนึ่ง Master Plan ยังระบุ W05 เปิดอยู่ จึงขัดกับ E153

แนวแก้: ระบุ E153 เป็น TESTED-FIXTURE, ถอน final gate closure ที่ยังไม่รองรับ และเก็บหลักฐานจริงตาม exit เดิมก่อนปิด gate ไม่ต้องเปิด W04/STT กลับมา

### R05 — P2: Apostrophe ภายในข้อความที่ครอบด้วย double quotes ทำให้ข้อมูลถูกตัด

ตำแหน่ง: `infra/home-ai-gateway/src/rev4/intent-router.mjs:369–372`

Regex ยอมให้ quote เปิดและปิดคนละชนิด `create note "Don't forget the appointment"` จึงได้ content=`Don`; `create task "Review John's report"` ได้ title=`Review John` ข้อมูลส่วนที่เหลือหายตั้งแต่สร้าง proposal

แนวแก้: จับ quote เป็นคู่ delimiter เดียวกัน พร้อมรองรับ smart quotes ที่เป็นคู่; ทดสอบข้อความที่มี apostrophe และ quote ซ้อน

### R06 — P2: วันเวลาที่ไม่ระบุ offset ไม่ใช้ timezone ของ Owner

ตำแหน่ง: `infra/home-ai-gateway/src/rev4/intent-router.mjs:258–265`

Parser hardcode `+07:00` แม้ System ส่ง profile timezone ใน CoreInput คำสั่ง `สร้างนัด "ประชุม" 2026-10-18 10:00` สำหรับ `Asia/Tokyo` สร้าง start_at=`2026-10-18T03:00:00.000Z` แทน `01:00:00.000Z` จึงบันทึกนัดคลาดเคลื่อน 2 ชั่วโมงหลังยืนยัน `routeIntent()` ไม่รับ timezone มาใช้งาน

แนวแก้: ส่งและใช้ CoreInput.timezone ใน parser หรือขอ offset ชัดเจนก่อน stage; รวม timezone/DST ใน regression

หลักฐาน R01/R05/R06: `.cache/review-20261018/router-repro.mjs` และ `router-repro.json` เรียก production parser ไม่มี network หรือฐานข้อมูล Owner

### R07 — P2: ส่งข้อความผิดเงื่อนไขถาวรแล้ว composer ติด pending

ตำแหน่ง: `apps/client/src/app/pages/chat.page.ts:1192–1207`

catch เก็บ pendingSubmission ไว้ทุก failure รวม definite rejection เช่นข้อความเกิน 8 KiB UTF-8 ที่ server ปฏิเสธ (`rev4-conversation.service.ts:209–212`) การแก้เป็นข้อความสั้น/ส่งใหม่/สร้างสนทนาใหม่ถูก hasPendingSubmission บล็อก ส่วน Retry ส่ง payload เดิม จึงใช้ต่อไม่ได้จน reload

In-memory source harness: `attempts=1, pending=true, canSubmit=false, newConversationBlocked=true`

แนวแก้: แยก ambiguous transport failure ที่ต้องรักษา idempotency จาก definite rejection; validate byte limit และเปิดให้แก้/ยกเลิก pending ที่รู้ว่าไม่ accepted

### R08 — P2: การ์ดยืนยันของสนทนาเก่าค้างในสนทนาใหม่

ตำแหน่ง: `apps/client/src/app/pages/chat.page.ts:875–877` และ `1686–1688`

createConversation ล้างข้อความแต่ไม่ล้าง writeConfirmations; หากเปลี่ยนสนทนาแล้ว listWriteConfirmations ล้มเหลว catch ก็เก็บรายการเดิม เมื่อสนทนา B มีข้อความจะเห็นการ์ดจาก A และ confirm handler ส่ง ID ภายใต้ conversation B จึงถูก server ปฏิเสธ ไม่มีหลักฐานว่าเกิด cross-conversation mutation

แนวแก้: clear รายการเมื่อ scope เปลี่ยน และผูก list/decision กับ conversation ที่ capture ไว้

หลักฐาน R07/R08: `.cache/review-20261018/client-repro.mjs` ใช้ transpiled production TypeScript พร้อม Angular/API doubles ไม่มี browser จริงหรือ network

### R09 — P2: ชุดตรวจปัจจุบันยังไม่ผ่าน CI

`npm run format:check` exit 1 มี 6 ไฟล์: `rev4-runs.service.ts`, `rev4-write-confirmation.service.ts`, `chat.page.ts`, `rev4-w05-live-relay-acceptance.e2e.test.mjs`, `rev4-w07-write-confirmation.e2e.test.mjs`, `intent-router.mjs`

`npm test` exit 1: root ผ่าน 466/467 ข้อ ข้อที่ล้มคือ `scripts/rev4-portable-recovery.test.mjs:439` ซึ่งยังคาด ownerScopedTableCount=19 แต่หลังเพิ่ม `rev4_write_confirmations` ได้ 20 กรณีนี้เป็น stale fixture assertion ใน ordinary CI ไม่ใช่ข้อสรุปว่าระบบ recovery จริงล้ม และไม่ใช่การนำ W04 กลับเป็น required acceptance

แนวแก้: จัด format และปรับ assertion ให้ผูกกับ schema inventory ที่ควรมี พร้อมตรวจความหมายของตารางใหม่ แล้วรัน ordinary CI ใหม่ ไม่ควรประกาศ CI ผ่านจากผลรอบก่อน

## ผลตรวจที่รันในรอบนี้

| การตรวจ | ผล | ขอบเขตหลักฐาน |
| --- | --- | --- |
| format:check | FAIL, exit 1 | 6 ไฟล์ตาม R09 |
| lint | PASS, exit 0 | ordinary ESLint scope |
| typecheck | PASS, exit 0 | contracts/behavior build และ Client/API typecheck |
| npm test | FAIL, exit 1 | root 466/467; contracts/behavior/API pretest builds ผ่าน |
| test:gateway:ci | PASS 135/135 | รันแยกหลัง root fail ทำให้ chained suites ไม่ถูกเรียก |
| test:worker:ci | PASS 32/32 | isolated fixtures |
| E153 script | PASS 1/1 | isolated HTTP + fake model + local HPKE; ตามข้อจำกัด R04 |
| git diff --check | PASS | tracked diff; ไม่ใช่ Prettier |
| System /health, /ready | HTTP 200, ok/ready | GET metadata เท่านั้น |
| Gateway /health | HTTP 200, ok | readiness ไม่ใช่ functional acceptance |
| Scheduled services | Running ทั้ง System/RelayWorker | metadata เท่านั้น |
| Release APK apksigner | PASS, v2 signature, RSA 4096 | ตรวจไฟล์เดิม ไม่ build/ติดตั้ง |

Release APK: `apps/client/android/app/build/outputs/apk/release/app-release.apk`, 15,840,245 bytes, SHA-256 `89fb4a0025b4327f56445f7d34827e2378d0e392bc648e958ca58b75de56310c`, certificate SHA-256 `2c76580dd593cee42c09d4a6f5da3823569eb7653c0fc65f4b9f4f60c4334d6a` ไฟล์ใน APK คือ `main-PVVIHZJH.js`; packaged config มี `systemAudioEnabled=false`, `remoteRelayEnabled=true`, `systemDataBackend=local` การมี signed APK จึงยังไม่พิสูจน์ W08 playback/lip-sync และไม่ได้ใช้แทน final release acceptance

ตรวจ sidecar SHA-256 ของ E152/E153/E155 JSON+log รวม 6 ไฟล์ตรงทั้งหมด แต่ hash ถูกต้องไม่รับรองขอบเขต claim Master Plan ยังแสดง W09 queued/in progress ขณะที่ E155 ระบุ CLOSED จึงควร sync ledger โดยคง provider จริงที่ Owner ตัด scope แล้ว หลักฐาน W08 E154 ระบุเองว่า hosted queue, client playback, Owner listening และ physical device ยังไม่ผ่าน

Logs: `.cache/review-20261018/{format,lint,typecheck,tests,gateway,worker,w05-fixture}.log`; runtime probes: `.cache/review-20261018/runtime-probes.json`

ไม่แก้ source/แผนหลัก, ไม่ deploy/restart/pair/revoke/install APK, ไม่อ่าน credential หรือ Owner content, ไม่ทดสอบโมเดลจริงหรือ playback/device ในรอบนี้ มีเพียง build outputs สำหรับ typecheck/pretest, isolated test data, repro และรายงานตรวจที่ถูกสร้างขึ้น

## ผลแก้ไขตามคำสั่ง Owner — 18 ตุลาคม 2026 (E157)

ข้อ R01–R09 แก้และตรวจซ้ำในระดับ source/isolated fixtures แล้ว รายการด้านบนคงเป็นผลตรวจ snapshot ก่อนแก้ ไม่ใช่สถานะปัญหาปัจจุบัน

- **R01:** Separate title/content write fields; confirmed title-only note update preserves body.
- **R02:** Resolve exact target names across all owner records, reject ambiguous/unowned UUIDs, preserve explicit versions, and show actual target and changed values.
- **R03:** Fail closed on an incomplete keystore/DPAPI pair and preserve existing bytes in both signing modes. Four Windows tests use copied scripts and synthetic D: fixtures.
- **R04:** Correct E152/E153/E155 to TESTED-FIXTURE, close no final gates, preserve historical logs and record original/corrected manifest hashes.
- **R05:** Use paired quotes; preserve apostrophes and quoted update values.
- **R06:** Pass CoreInput timezone to deterministic routing; require a unique valid instant or clarify for invalid dates and DST gaps/folds.
- **R07:** Validate the 8192 UTF-8 byte boundary; release definite initial rejections, retain idempotency after any uncertain attempt.
- **R08:** Clear confirmation state on conversation changes; guard stale lists and decision responses by conversation scope.
- **R09:** Check the explicit 20-table owner schema inventory including write confirmations; restore assertion and ordinary CI pass; scoped formatting fixed.

Full `npm.cmd run ci` exit 0: **root 510/510, Gateway 141/141, worker 32/32**; format/lint/typecheck/local Client+API builds และ health smoke ผ่าน รวม 683/683 tests (skipped 0). [Manifest E157](../evidence/REV4/audit-fixes-e157-20261018.json) และ [CI log](../evidence/REV4/audit-fixes-e157-20261018-ci.log) ผูก source hashes/ขอบเขตไว้แล้ว

การแก้โค้ดและข้ออ้างหลักฐานครบตาม review scope; ยังไม่ deploy/restart, ไม่แตะ Owner DB/กุญแจจริง และไม่ได้ปิด Owner/browser/device/playback/notification/final-release acceptance ดูสถานะล่าสุดในแผนหลัก Revision 2.56
