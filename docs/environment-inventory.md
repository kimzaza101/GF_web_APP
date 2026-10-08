# Environment inventory

> Current refresh (2026-10-07): user-supplied Cubism Web SDK 5-r.5 is installed at `D:\GF_web_APP\CubismSdkForWeb-5-r.5`; build preparation stages Core/model/shaders on D:. Direct browser runtime smoke and the client CI/Android APK build pass. With the user's temporary C: runtime-file authorization, APK install/launch and the Thai sign-in page were verified in Android WebView; screenshot is `docs/evidence/P05/android-startup.png`. The emulator is stopped, its exact C: runtime directory is empty, and no physical device is connected. Authenticated Live2D app-route/WebView smoke is pending. The original E: AVD baseline remains unchanged. The original inventory rows below preserve the P00 baseline snapshot.

ตรวจเมื่อ 7 ตุลาคม 2026 ที่ `D:\GF_web_APP` สำหรับ P00 โดยอ่านค่าเครื่องและเรียก CLI แบบ read-only; ไม่พิมพ์ secret/token และไม่เปลี่ยนการตั้งค่าบน C:.

## สภาพตั้งต้นของ workspace ตอน P00 (ก่อน bootstrap)

- ยังไม่มี Git repository (`git status --short --branch` คืน exit 1: not a git repository)
- ยังไม่มี source code, manifests, README, `.env` หรือ `AGENTS.md` ใน workspace
- มี blueprint, handoff prompt, execution plan และ `model/` เท่านั้น
- ไม่พบ `D:\AGENTS.md` หรือ `D:\GF_web_APP\AGENTS.md`
- SHA-256 ของ blueprint ตรงกับ revision ใน execution plan: `9A0C33B34C0FA56D3FB6A9FFD72EF831FFAFD211404B4CCBDEE4205CE88ECD43`

## เครื่องมือและเครื่อง

| รายการ | ตรวจพบ | ผลต่อ phase |
|---|---|---|
| OS | Windows 11 Pro 64-bit, build 26200 | ใช้ PowerShell; เก็บงานใน D: |
| Node.js / npm | Node `24.18.0`, npm `11.12.1` | ผ่านขั้นต่ำ Angular 22 และ Nest CLI ที่ตรวจจาก official docs |
| Git | `2.48.1.windows.1` | พร้อมใช้งาน; ตอนตรวจ P00 ยังไม่ initialize repo (ภายหลัง initialize บน D:; ยังไม่มี commit) |
| Docker | CLI `29.8.1`; Docker API `npipe:////./pipe/dockerDesktopLinuxEngine` ติดต่อไม่ได้ | ห้ามอ้างว่า Supabase local stack ทำงาน; ไม่แก้/เริ่ม Docker Desktop ตามข้อจำกัด C: |
| Java | `21.0.10` LTS | ใช้กับ Android build ได้เมื่อกำหนด cache/temp ไป D: |
| Android SDK | พบเดิมที่ `E:\AndroidSDK`; platforms `android-36`, `android-36.1`; build-tools `35.0.0`, `36.0.0`; ADB `37.0.1` | ใช้ได้โดยไม่ติดตั้งลง C:; `ANDROID_HOME`/`ANDROID_SDK_ROOT` ยังไม่ตั้งใน environment ปัจจุบัน |
| RAM | 31.6 GB รวม, 9.7 GB ว่างขณะตรวจ | เพียงพอสำหรับ build; Supabase local ยังรอ Docker |
| GPU | NVIDIA GeForce RTX 5060 Ti, 16,311 MiB VRAM, driver `610.62` | พร้อมสำหรับการประเมิน local model ภายหลัง; ยังไม่ benchmark |
| D: | NTFS, 240,046,305,280 bytes รวม, 92,076,449,792 bytes ว่าง | พื้นที่ว่างประมาณ 85.7 GiB; caches, dependencies, temp และ outputs ให้อยู่ที่นี่ |
| Supabase CLI | `2.109.0` | อ่าน help และ projects list แล้ว; ยังไม่มี project config/link สำหรับ workspace |
| Ollama | `0.35.1`, API `http://127.0.0.1:11434/api/tags` ตอบ HTTP 200; ไม่มี model กำลังทำงานใน `ollama ps` | Models ที่มี: `qwen3:4b`, `qwen3.5:9b`, `nomic-embed-text`, `qwen2.5-coder:1.5b`, `qwen2.5-coder:7b`, `scb10x/typhoon-ocr1.5-3b`; ยังไม่เลือกหรือทดสอบ tool calling |
| n8n | ไม่พบ executable ใน PATH | ยังไม่เกี่ยวกับ P00/P01; blocker ของ phase AI ภายหลัง |
| Network | มี non-loopback IPv4 interfaces และ default route | ยืนยันได้เพียง network route; ยังไม่ได้ทดสอบ tunnel, public exposure หรือ cloud-to-home |

Supabase CLI แสดง hosted projects ที่สถานะ inactive และไม่ได้ link กับ workspace นี้ ไม่มี project ถูกเลือกหรือแก้ไข ชื่อและ refs ไม่บันทึกใน repository.

## ผลตรวจหลัง P01 bootstrap (2026-10-07)

- สร้าง repository บน `D:\GF_web_APP` branch `main`; ยังไม่มี commit
- `npm ci --no-audit` และ `npm run ci` ผ่าน; CI script ครอบ format check, lint, typecheck, production builds ของ client/API, 3 unit/contract tests และ API health smoke
- เพิ่ม Android shell และ build debug APK สำเร็จด้วย SDK เดิมที่ `E:\AndroidSDK`; Gradle build จบ `BUILD SUCCESSFUL`. P03 APK ติดตั้งและเปิดบนอุปกรณ์ `DNP_NX9` โดยใช้ ADB reverse สำหรับ local API/Supabase; รายละเอียดอยู่ใน `docs/evidence/P03/report.md`.
- npm, temporary, Gradle และ Java user caches/data สำหรับงานนี้ถูก redirect แบบ process-scoped ไปยัง `D:\GF_web_APP`; ไม่มี global installs หรือการเปลี่ยน persistent environment/config บน C: ที่ตั้งใจทำ
- Supabase CLI config สร้างที่ `infra/supabase/`; local stack ไม่ได้ start เพราะ Docker daemon ไม่มี named pipe และไม่มี cloud project ถูกเลือก/linked
- โมเดลต้นฉบับไม่ได้แก้ไข; P01 เพิ่มเฉพาะ shell/config/contracts/bootstrap และยังไม่มี feature Auth, CRUD, migrations, AI หรือ Live2D runtime

## คำสั่งสำรวจที่มีผลต่อการตัดสินใจ

| คำสั่ง/วิธีตรวจ | Working directory | Exit / ผล |
|---|---|---|
| `Get-ChildItem -Force` และ recursive file inventory | `D:\GF_web_APP` | 0; พบเฉพาะเอกสารกับ model assets |
| `git status --short --branch` | `D:\GF_web_APP` | 1; ไม่ใช่ Git repository |
| `node --version`, `npm --version`, `git --version`, `java -version`, `supabase --version`, `docker --version` | `D:\GF_web_APP` | 0; versions ตามตาราง |
| `docker version --format '{{.Client.Version}} / {{.Server.Version}}'` | `D:\GF_web_APP` | 1; Docker daemon ไม่มี named pipe |
| `supabase projects list` | `D:\GF_web_APP` | 0; แสดง projects แต่ไม่มีอันใด linked; ไม่มี mutation |
| `ollama list`, `ollama ps`, GET Ollama `/api/tags` | `D:\GF_web_APP` | 0 / HTTP 200; inventory ด้านบน |
| `E:\AndroidSDK\platform-tools\adb.exe version` | `D:\GF_web_APP` | 0; ADB `37.0.1` |
| ตรวจ `D:\AndroidSDK`, `E:\AndroidSDK`, Android SDK default path บน C: | `D:\GF_web_APP` | พบ SDK ที่ E: เท่านั้น; ไม่พบในตำแหน่ง C: ที่ตรวจ |

## Official compatibility sources ที่ตรวจวันที่นี้

- [Angular version compatibility](https://angular.dev/reference/versions): Angular `22.2.1` รองรับ Node `^22.22.3`, `^24.15.0` หรือ `>=26`; TypeScript `>=6.0 <6.1`.
- [Ionic Angular overview](https://ionicframework.com/docs/angular/overview): Ionic Angular v9 รองรับ Angular 18–22 และใช้ Capacitor เป็น native runtime.
- [NestJS first steps](https://docs.nestjs.com/first-steps): Nest CLI generators ต้องใช้ Node `24.15+` ในสาย 24; เครื่องนี้ใช้ `24.18.0`.
- [Capacitor Android docs](https://capacitorjs.com/docs/android): Capacitor v8 เพิ่ม Android platform ผ่าน `@capacitor/android` และ `npx cap add android`.
- [Supabase local development](https://supabase.com/docs/guides/local-development): `supabase start` ต้องมี Docker-compatible runtime; Docker API บนเครื่องนี้ยังไม่พร้อม.
- [Supabase breaking changes](https://supabase.com/changelog?types=breaking-change): public tables บนโปรเจกต์ใหม่ต้องเปิด Data API ด้วย grants อย่างชัดเจน; migrations ในอนาคตต้องทดสอบ grants ควบคู่ RLS.

## ข้อจำกัดที่ยังเปิด

- Supabase local stack ยัง start ไม่ได้จนกว่า Docker daemon ที่เก็บข้อมูลบน D: จะพร้อม
- ไม่มี Supabase project สำหรับแอปนี้ที่ถูกกำหนด/อนุญาตให้ใช้; ห้าม link/deploy ใด ๆ โดยอนุมาน
- สิทธิ์เผยแพร่ model/SDK Live2D ยังไม่ตรวจ; review terms ก่อน public release
- Current Live2D model มี 9 distinct motion files/groups; G05 ผ่านแล้วพร้อมหลักฐาน web authenticated rendering, WebGL resource lifecycle, และ Android WebView asset-failure fallback & recovery (ดู `docs/evidence/P05/report.md`)
- Home AI Gateway, n8n, cloud route, auth providers, physical-device install, authenticated Live2D Android rendering และ model tool-calling ยังไม่ผ่านการทดสอบ
