# แผนดำเนินงาน Behavior Planner (แพ็กเกจขนาน) สำหรับส่งต่อ Coding Agent

> **Behavior integration:** package `packages/behavior-planner` และ Client adapter/CharacterController มี implementation แล้ว; ข้อความให้รอ P06 ด้านล่างเป็นแผนเดิม ไม่ใช่ integration hold ใหม่

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


ฉบับร่างพร้อมมอบหมาย • 7 ตุลาคม 2026 • Workspace: `D:\GF_web_APP`

## 1. วัตถุประสงค์และขอบเขต

สร้างโมดูล **Behavior Planner** ตาม `Behavior_Planner_Implementation_Blueprint.md` (sections 1–30) คือชั้นแปลง semantic behavior จาก AI ให้เป็น `BehaviorIntent`/logical parameter target ก่อนส่งต่อ Character Controller ในอนาคต

แพ็กเกจนี้เป็น **งานขนาบ parallel work packet** ที่:

- **ไม่ขึ้นกับ gate หลักใด** — เป็น pure TypeScript logic ไม่โหลด Live2D ไม่เรียก LLM/network/DB จึงไม่ติด blocker เรื่อง motion ที่สาม (G05) หรือสิทธิ์โมเดล (D08)
- **ไม่ปิดเปิด gate ของแผนหลัก** (`AI_Secretary_Execution_Plan_TH.md`) — P04 Calendar/Notes ยังเป็นงานหลักถัดไปตาม handoff อยู่เหมือนเดิม สองงานทำพร้อมกันได้โดยคนละไฟล์
- **ไม่ wire เข้า UI หรือ CharacterController จริง** — integration จริงเกิดที่ P06 หลัง G05/G06 แพ็กเกจนี้ส่งมอบแค่ module พร้อมใช้ + unit tests

Source of truth ของโมดูลนี้คือ blueprint ที่คัดลอกเข้า repo แล้วที่ระดับ root:

- SHA-256: `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`
- ถ้า blueprint ถูกแก้ขออนุญาตผู้ใช้ก่อน แล้วอัปเดต hash + traceability พร้อมกัน

## 2. สิ่งที่ตรวจพบจริงก่อนร่างแผน

| รายการ | ผลตรวจ | ความหมายต่อการทำงาน |
|---|---|---|
| ตำแหน่ง blueprint ต้นทาง | โหลดจาก browser อยู่ใน `Temp\MicrosoftEdgeDownloads` | คัดลอกเข้า repo root แล้ว; อย่าอ้างถึงไฟล์ใน Temp |
| รูปแบบ workspace | npm workspaces: `apps/api`, `apps/client`, `packages/contracts` | เพิ่ม `packages/behavior-planner` เป็น workspace ใหม่ได้ตามแบบเดิม |
| รูปแบบ test ของ repo | `node --test scripts/*.test.mjs` import `packages/*/dist` หลัง build | unit test ของโมดูลทำแบบเดียวกัน: build แล้ว test จาก `scripts/` |
| รูปแบบ package | `@secretary/contracts`: plain tsc, `dist/`, strict, ESM | ใช้แบบเดียวกัน; ไม่มี runtime dependency |
| Lint/format ของ repo | `eslint` list ทีละ path (`packages/contracts/src scripts`); prettier ครอบ `packages/**/*.ts` อยู่แล้ว | ต้องแก้ root `package.json` script `lint` เพิ่ม `packages/behavior-planner/src` |
| การ consume จาก client | client ผูก workspace package ผ่าน dependency `"@secretary/contracts": "1.0.0"` | wrapper service ใช้วิธีเดียวกันกับ `@secretary/behavior-planner` |
| Client test runner | ไม่มี test runner ฝั่ง client (ไม่มี karma/vitest) | wrapper ตรวจด้วย typecheck/build เท่านั้น; logic test อยู่ใน `scripts/` ทดสอบผ่าน dist |
| Git working tree | มีงาน P03 จำนวนหนึ่ง **ยังไม่ commit** (modified + untracked migration) | ห้าม `git add -A`; stage เฉพาะไฟล์ของแพ็กเกจนี้ |
| ความขัดแย้งกับ blueprint หลัก | blueprint หลัก (section 5) กำหนด CharacterController emotion enum 10 ค่า เท่ากับ `EmotionName` ของ blueprint นี้ | ค่าตรงกัน ไม่ต้องแปลง enum; gesture/motion naming ของโมดูลนี้ (เช่น `thinking_chin`) เป็น logical name ที่ CharacterController จะแมปภายหลังที่ P06 |

## 3. Decision register ของแพ็กเกจนี้

| ID | เรื่อง | Baseline ที่เสนอ | สถานะ |
|---|---|---|---|
| D-BP01 | ที่ตั้งโค้ดหลัก | `packages/behavior-planner/` ชื่อ `@secretary/behavior-planner` (pure TS, ไม่มี Angular/Ionic dependency) ตามข้อเสนอ "แยกเป็น package" ใน blueprint section 3 — core logic ต้องไม่ผูก Ionic UI | ยืนยันแล้ว (แผนนี้) |
| D-BP02 | Angular wrapper | `BehaviorPlannerService` (`providedIn: 'root'`) ที่ `apps/client/src/app/character/behavior/behavior-planner.service.ts` เป็น thin wrapper เรียก pure functions; ห้าม import Live2D/SDK ใน wrapper | ยืนยันแล้ว (แผนนี้) |
| D-BP03 | Test runner | `node --test` ผ่าน `scripts/behavior-planner.test.mjs` import `packages/behavior-planner/dist` ตามธรรมเนียม repo; deterministic ด้วย injected seeded random | ยืนยันแล้ว (แผนนี้) |
| D-BP04 | Dependency | runtime dependency เป็น **0**; devDependency ได้เฉพาะ TypeScript ที่ repo มีอยู่; ห้ามเพิ่ม zod/ngxs ฯลฯ | ยืนยันแล้ว (แผนนี้) |
| D-BP05 | การเข้า CI ของ repo | เพิ่ม `build:behavior`, `typecheck:behavior` เข้า root scripts และใส่ path ใน `lint`; `pretest` ต้อง build ก่อนรัน test | ยืนยันแล้ว (แผนนี้) |
| D-BP06 | UI wiring | **ห้าม** ผูกเข้าหน้าไหนหรือสร้าง debug page ในแพ็กเกจนี้ — รอ P06; ผลตอบแทนคือ `npm run ci` ผ่านโดยไม่แตะพื้นที่ UI | ยืนยันแล้ว (แผนนี้) |
| D-BP07 | Logical ranges ที่ blueprint ไม่ได้ระบุครบ | agent ต้อง define range ครบทุก field ของ `LogicalParameterTarget` ใน `behavior-config.ts` (ครอบคลุมค่าที่ section 11 ยกตัวอย่าง) แล้วบันทึกเป็นตารางใน README ถือเป็นส่วนขยาย config ไม่ใช่การแก้ blueprint | เปิดให้ agent ตัดสินใจแล้วบันทึก |
| D-BP08 | Semantic ที่ blueprint ปล่อยกำกวม | invalid state transition, `holdMs` ค่าเริ่มต้น, ผลของ bias ต่อ field แต่ละชนิด — agent define ให้ consistent + เขียน unit test กำกับ + บันทึกในรายงานว่าเป็น assumption | เปิดให้ agent ตัดสินใจแล้วบันทึก |

## 4. ข้อห้ามเชิงสถาปัตยกรรม (ตรวจรับที่ทุก gate)

1. ห้าม import Cubism/Live2D SDK หรือ hard-code Live2D parameter IDs ใน planner
2. ห้ามเรียก LLM, n8n, Supabase, NestJS, Ollama หรือ network ใด ๆ
3. ห้าม planner ควบคุม mouth open ราย frame — ส่งได้แค่ `speaking: boolean` ใน intent
4. Core logic เป็น pure functions; Angular service เป็น wrapper เท่านั้น
5. Random ต้อง inject ได้ (deterministic เมื่อ seed); ห้ามใช้ `Math.random()` ตรง ๆ ใน pure core
6. Unknown input ทุกชนิดต้อง fallback ปลอดภัยตาม section 25 ห้าม throw ออกนอก API ของ module
7. ห้ามแก้ไฟล์อื่นของแอปนอกเหนือจากที่จำเป็นเพื่อ expose/import โมดูล (root `package.json` scripts, client dependency + โฟลเดอร์ `character/behavior/` ที่สร้างใหม่)
8. ทำตาม D15: ทุก cache/temp/output อยู่บน `D:`; ห้าม install global/เขียน config บน `C:`
9. ทำตามกฎ git ของ handoff: stage เฉพาะไฟล์ของงานนี้ ห้าม `git add -A` (ใน working tree มีงาน P03 ที่ยังไม่ commit อยู่) ห้าม force-push/reset

## 5. โครงสร้างไฟล์เป้าหมาย

```text
packages/behavior-planner/
├─ package.json            # @secretary/behavior-planner, แบบเดียวกับ contracts
├─ tsconfig.json           # คัดลอกแนว strict จาก packages/contracts/tsconfig.json
└─ src/
   ├─ index.ts             # public exports ตาม section 29
   ├─ behavior-types.ts
   ├─ behavior-config.ts   # logical ranges (D-BP07), defaults
   ├─ behavior-defaults.ts
   ├─ behavior-utils.ts
   ├─ emotion-blender.ts
   ├─ behavior-profile.registry.ts
   ├─ behavior-state-machine.ts
   ├─ gesture-selector.ts
   ├─ variation-selector.ts
   ├─ behavior-policy.ts   # BehaviorPolicy abstraction
   ├─ rule-based-behavior-policy.ts
   └─ behavior-planner.ts  # pure core: plan()/buildBehaviorIntent pipeline

apps/client/src/app/character/behavior/
└─ behavior-planner.service.ts   # @Injectable wrapper (D-BP02)

scripts/
└─ behavior-planner.test.mjs     # node --test, import dist

docs/evidence/BP/
└─ report.md                     # gate report เดียวของแพ็กเกจนี้
```

ชื่อไฟล์จริงจัดตาม blueprint section 3 ได้ ขอเพียง pure core แยกจาก wrapper และ public API ออกทาง `index.ts` เดียว

## 6. แผนรายขั้น

### BP01 — Scaffold + Types + Config

งาน:

- สร้าง workspace package `@secretary/behavior-planner` (package.json, tsconfig ตามแบบ contracts)
- Implement `behavior-types.ts` ครบทุก type ของ sections 4–5 (`CharacterAppState`, `EmotionName`, `EmotionVector`, `SemanticBehaviorInput`, `LogicalParameterTarget`, `BehaviorIntent`, `EmotionProfile`)
- Implement `behavior-config.ts` (logical ranges ทุก field — D-BP07), `behavior-utils.ts` (`clamp01` และเพื่อนบ้าน), `behavior-defaults.ts`
- แก้ root `package.json`: เพิ่ม workspace ใน `workspaces`, เพิ่ม `build:behavior`/`typecheck:behavior`, ใส่ path ใน script `lint`
- Test ชุดแรก: clamp/range utils

**GBP01:** `npm run build:behavior`, typecheck, lint, format:check และ unit tests ชุดแรกผ่าน

### BP02 — Core Engine

งาน (pure functions ทั้งหมด):

- `normalizeEmotionInput()` — กฎ priority `emotions` > `emotion`, clamp ตาม section 9
- `emotion-blender.ts` — `blendEmotionProfiles()` weighted sum + clamp ตาม range (section 11)
- `getDominantEmotion()` (section 12)
- `behavior-profile.registry.ts` — `EMOTION_PROFILES` ครบ 10 อารมณ์ตาม section 10
- `behavior-state-machine.ts` — transitions ตาม section 7 + นิยาม invalid transition ให้ชัด (D-BP08)
- `THINKING_LATENCY_PROFILES` + การเลือกตาม `latencyMs` (section 8)
- `gesture-selector.ts` — `GESTURE_POOLS`, AI hint ชนะ random, unknown → default motion (section 13)
- `variation-selector.ts` — recent history ≥ 3, ไม่ซ้ำตัวล่าสุดถ้ามีทางเลือก, injectable random, empty → `undefined` (section 14)
- Personality bias ปรับ output หลัง blend (section 22)
- Priority ตาม section 17
- `BehaviorPolicy` + `RuleBasedBehaviorPolicy` (section 23) — ห้าม train model
- `behavior-planner.ts` — pipeline ตาม section 19 ครบทุกขั้น, `buildBehaviorIntent()`
- Unit tests ครบ test matrix หัวข้อ 7 ทุก ID

**GBP02:** test matrix ทุก ID ผ่านแบบ deterministic (seeded random); ผลลัพธ์ `plan()` ของตัวอย่าง sections 20–21 ตรงตาม conceptual output; ไม่มี dependency ใหม่

### BP03 — Public API + Angular Wrapper + CI

งาน:

- `index.ts` export public API ครบตาม section 29
- README ของ package: วิธีใช้, ตาราง logical ranges (D-BP07), assumptions (D-BP08), แผนภาพ pipeline
- `BehaviorPlannerService` ที่ client (thin wrapper: สถานะปัจจุบัน + delegate ไป pure core + `reset()`)
- เพิ่ม `"@secretary/behavior-planner": "1.0.0"` ใน client dependencies
- เพิ่ม `scripts/behavior-planner.test.mjs` เข้า root script `test` และ build ใน `pretest`/`build` chain
- รัน `npm run ci` ทั้ง repo
- เขียน gate report `docs/evidence/BP/report.md` และอัปเดต `docs/agent-handoff.md` + `docs/requirements-traceability.md` (บรรทัดใหม่แยกจาก gate หลัก ระบุว่าเป็น parallel packet)

**GBP03:** `npm run ci` ผ่านทั้ง repo (รวม 17 tests เดิม + ชุดใหม่); dependency audit: package ไม่มี runtime dep, ไม่มี string `cubism`/`live2d`/`http` call ใน src; ไม่มีหน้า UI ไหนถูกแตะ; client production build ผ่าน

### สิ่งที่ห้ามทำในแพ็กเกจนี้ (defer)

- การ wire เข้า CharacterController/หน้า UI (รอ P06)
- Tiny model / ML (section 23 ระบุ V1 ห้าม)
- Lip sync, physics, render, voice
- การแก้ gate เกณฑ์ของแผนหลัก

## 7. Test matrix ตรวจรับ

| ID | สถานการณ์ | Expected | Gate |
|---|---|---|---|
| EMO01 | `emotion: 'happy', intensity: 1.0` | target ตรง happy profile | BP02 |
| EMO02 | `emotion: 'shy', intensity: 1.0` | `blush > 0` | BP02 |
| EMO03 | `{happy:0.7, shy:0.4}` | blended = weighted sum แล้ว clamp ตาม range | BP02 |
| EMO04 | NaN / Infinity / ค่าที่ <0, >1 | clamp เป็นค่า valid ไม่ crash | BP02 |
| EMO05 | ไม่มี emotion เลย | neutral | BP02 |
| EMO06 | มีทั้ง `emotion` และ `emotions` | `emotions` ชนะ | BP02 |
| STM01 | transition ถูกต้องทุกเส้นตาม section 7 (idle→listening→thinking→speaking→idle, thinking→success/error, any→offline, offline→idle) | state เปลี่ยนตาม trigger | BP02 |
| STM02 | invalid transition (เช่น idle→speaking ตรง ๆ) | ตามนิยามของ D-BP08; ไม่ crash | BP02 |
| OVR01 | AI happy + appState error | primary เป็นฝั่ง worried/annoyed + motion error reaction (section 6) | BP02 |
| LAT01 | `latencyMs < 400` | ไม่มี thinking motion ใหญ่ (intensity ≤ 0.1) | BP02 |
| LAT02 | 400–2000 | `thinking_light` | BP02 |
| LAT03 | 2000–5000 | `thinking` | BP02 |
| LAT04 | > 5000 | `thinking_extended` | BP02 |
| GES01 | มี AI gesture hint | hint ชนะ random pool | BP02 |
| GES02 | unknown gesture | fallback เป็น default motion ของ dominant emotion | BP02 |
| GES03 | เรียกซ้ำหลายครั้ง | ไม่เลือก motion ซ้ำตัวล่าสุดถ้ายังมีตัวอื่น; history เก็บ ≥ 3 | BP02 |
| GES04 | pool ว่าง | `undefined` ไม่ crash | BP02 |
| VAR01 | seeded random เดียวกัน รันสองรอบ | ผลลัพธ์เหมือนกันทุกอันดับ (deterministic) | BP02 |
| BIAS01 | bias ต่างกัน (เช่น expressiveness 0 vs 1) | output ขยับตามทิศทางที่นิยามไว้ใน config | BP02 |
| PRI01 | แต่ละ state/gesture | `priority` ตรงตาราง section 17 | BP02 |
| RES01 | input เป็น `undefined`/object เปล่า | neutral idle intent ไม่ crash | BP02 |
| RES02 | emotion ไม่มี profile | ใช้ neutral profile | BP02 |
| RES03 | speaking + motion ที่รบกวนหน้า | ถูก block ตามกฎ section 13 | BP02 |
| DEP01 | grep src ของ package | ไม่มี import Cubism/Live2D, ไม่มี network/LLM/DB call, runtime deps = 0 | BP03 |
| REPO01 | `npm run ci` ทั้ง repo | ผ่านครบทุกขั้น รวมชุดเดิม | BP03 |
| REPO02 | client production build | ผ่าน, bundle ไม่แตก, ไม่มีหน้าไหน import service ใหม่ | BP03 |
| PERF01 | วัดเวลา `plan()` เฉลี่ยบนเครื่องนี้ | บันทึกตัวเลขจริงเทียบ soft target <2 ms desktop; เกินไม่ fail gate แต่ต้องรายงาน | BP03 |

## 8. กฎ git สำหรับ agent ที่รับงานนี้

- Working tree มี **งาน P03 ที่ยังไม่ commit** อยู่แล้ว — ห้าม stage รวม, ห้าม `git add -A`
- Stage เฉพาะ: `packages/behavior-planner/**`, `apps/client/src/app/character/**`, `scripts/behavior-planner.test.mjs`, `docs/evidence/BP/**`, และส่วนที่แก้ใน root `package.json`, `docs/agent-handoff.md`, `docs/requirements-traceability.md`
- Commit ข้อความเช่น `feat(character): add behavior-planner parallel packet (BP01–BP03)`
- ถ้า push ไม่ได้ ให้รายงาน branch + commit SHA ห้ามอ้างว่า push สำเร็จ

## 9. รูปแบบรายงานตอนปิดแพ็กเกจ

ใช้แม่แบบ gate report ของแผนหลัก (หัวข้อ 18 ใน `AI_Secretary_Execution_Plan_TH.md`) และเพิ่ม:

- Blueprint hash ของ `Behavior_Planner_Implementation_Blueprint.md` ที่ใช้
- ผล test matrix ทุก ID (ผ่าน/ไม่ผ่าน รายตัว)
- Assumptions ที่ตัดสินใจเองตาม D-BP07/D-BP08 พร้อมเหตุผล
- ตัวเลข PERF01
- ของที่ยังไม่ทำ (wiring, tiny model) ระบุชัดว่ารอ P06

## 10. Definition of Done ของแพ็กเกจ

ตาม blueprint section 28 ครบทุกข้อ + `npm run ci` ของ repo ผ่าน + gate report + handoff อัปเดตแล้ว
