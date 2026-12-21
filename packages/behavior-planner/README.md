# @secretary/behavior-planner

> Source/documentation review: 2 November 2026. See [master plan Revision 2.83](../../AI_Secretary_Master_Plan_Latest_TH.md) for current scope and dated acceptance. Performance figures below are historical measurements, not a fresh benchmark.

แปลง **semantic behavior จาก AI/app state** เป็น **`BehaviorIntent` + logical parameter target** สำหรับส่งต่อ Character Controller (Live2D) — ตาม `Behavior_Planner_Implementation_Blueprint.md` (repo root)

```text
LLM / App State → SemanticBehaviorInput → Behavior Planner → BehaviorIntent → CharacterController
```

- Pure TypeScript **ไม่มี runtime dependency**, ไม่ import Cubism/Live2D SDK, ไม่เรียก network/LLM/DB
- Core เป็น pure functions (`buildBehaviorIntent`) + stateful wrapper (`RuleBasedBehaviorPolicy`)
- Deterministic เมื่อ inject random ที่ seed ไว้; wrapper บน Angular ใช้ `Math.random` เอง
- Unknown input ทุกชนิด fallback ปลอดภัย (unknown emotion → neutral, unknown gesture → default motion, NaN → clamp)

## ใช้งาน

```ts
import { RuleBasedBehaviorPolicy } from "@secretary/behavior-planner";

const planner = new RuleBasedBehaviorPolicy(); // random = deterministic default

planner.predict({ appState: "listening" });
planner.predict({ appState: "thinking", latencyMs: 800 }); // thinking_light
const intent = planner.predict({
  appState: "speaking",
  emotions: { happy: 0.7, shy: 0.4 },
  gesture: "look_away",
  speaking: true,
});
// intent.motion === "look_away", intent.target คือ blended logical values

planner.getState(); // CharacterAppState ปัจจุบัน
planner.reset(); // กลับ idle + ล้าง variation history
```

ฝั่ง Angular ใช้ `BehaviorPlannerService` (`apps/client/src/app/character/behavior/behavior-planner.service.ts`) ซึ่งเป็น thin wrapper บน policy เดียวกัน

## Pipeline (blueprint section 19)

validate → normalize emotion (`emotions` ชนะ `emotion`) → resolve state machine → app-state handling (thinking latency / error / offline override) → blend profiles (weighted sum) → personality bias → gesture/variation selection → priority → `BehaviorIntent`

## Logical parameter ranges (D-BP07)

ค่าทั้งหมดเป็น **logical values** ไม่ใช่ Live2D parameter IDs — Character Controller เป็นคนแมป (เช่น `headX → ParamAngleX`) ตอน P06

| Field   | Min | Max | Field     | Min | Max |
| ------- | --: | --: | --------- | --: | --: |
| headX   | -30 |  30 | mouthForm |  -1 |   1 |
| headY   | -30 |  30 | browY     |  -1 |   1 |
| headZ   | -30 |  30 | browAngle |  -1 |   1 |
| eyeX    |  -1 |   1 | bodyX     | -10 |  10 |
| eyeY    |  -1 |   1 | bodyY     | -10 |  10 |
| eyeOpen |   0 | 1.2 | blush     |   0 |   1 |
| energy  |   0 |   1 | tears     |   0 |   1 |
| sweat   |   0 |   1 |           |     |     |

ช่วงที่ blueprint ระบุเอง (section 11): mouthForm, eyeOpen, headX, blush — ที่เหลือ define เพิ่มให้สอดคล้อง (D-BP07)

## Assumptions (D-BP08 — blueprint ไม่ได้ระบุ เรานิยามเอง)

| เรื่อง                            | นิยามที่ใช้                                                                                                                    | เหตุผล                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Invalid state transition          | ไม่เปลี่ยน state คืน intent ของ state เดิม + `metadata.reason = "invalid_transition_ignored"`                                  | ปลอดภัยกว่า force state; state machine ตาราง section 7 ยังครบ |
| Unknown `appState`                | เหมือนกัน แต่ reason = `"unknown_state_fallback"`                                                                              | ไม่ crash ตาม section 25                                      |
| `holdMs`                          | ใช้เฉพาะ reaction states: success/error = 1200 ms (`REACTION_HOLD_MS`)                                                         | "hold" มีความหมายเฉพาะ reaction ชั่วคราว                      |
| Error state                       | weights ถูกแทนด้วย `worried ≥ 0.6` + motion `error_reaction` + override ตาม section 16                                         | ตามตัวอย่าง section 6 (ผลลัพธ์เป็น worried/annoyed)           |
| Offline state                     | บังคับ neutral + override eyeOpen 0.7, energy 0.1                                                                              | ไม่มี AI ไม่ควรแสดงอารมณ์ค้าง                                 |
| Speaking + face-disturbing motion | `thinking_chin/up/side` ถูก block ใน speaking → `talk_soft`                                                                    | section 13/15                                                 |
| Bias (`expressiveness` ฯลฯ)       | scale 0.5–1.0 บน mouthForm/brow/head, shyness เพิ่ม blush/ลด eyeX, energy scale 0.6–1.0; identity bias = ไม่แต่ต้องเป็นค่า 1/0 | ทิศทางตรงตาม section 22 โดยไม่กลับทิศ                         |
| Variation history                 | เก็บล่าสุด 5 (`VARIATION_HISTORY_SIZE` ≥ 3 ตาม blueprint)                                                                      | เพิ่มโอกาสไม่ซ้ำ                                              |
| Gesture ที่รู้จัก                 | = รวม gesture pools + default motions ทุกอารมณ์ + talk_soft + error_reaction                                                   | unknown hint จึง fallback ได้                                 |
| Priority                          | base ตาม state (section 17) + ยกเป็น 2 ถ้ามี emotion input, 3 ถ้ามี active gesture                                             | อนุรักษ์ตาราง section 17                                      |

## Performance

PERF01 (เครื่องนี้, Node 24.18.0): `predict()` เฉลี่ย ≈ 0.006 ms/call — ต่ำกว่า soft target 2 ms (desktop) / 5 ms (mobile)

## Integration และสิ่งที่อยู่นอก pure package

- Client integration มี Angular adapter ที่ `apps/client/src/app/character/behavior/behavior-planner.service.ts` แล้ว; source/evidence ฝั่ง Client แยกจาก pure package tests
- Tiny model behavior policy — V1 ห้ามตาม blueprint section 23
- Lip sync/physics/render — นอกขอบเขตโมดูล
