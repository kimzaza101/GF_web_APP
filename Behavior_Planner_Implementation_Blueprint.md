# Behavior Planner Implementation Blueprint

> **Behavior integration:** package `packages/behavior-planner` และ Client adapter/CharacterController มี implementation แล้ว; ข้อความให้รอ P06 ด้านล่างเป็นแผนเดิม ไม่ใช่ integration hold ใหม่

> **Current authority — 2 พฤศจิกายน 2026:** อ่าน [Master plan Revision 2.83](AI_Secretary_Master_Plan_Latest_TH.md) ก่อนใช้เอกสารนี้ ข้อความด้านล่างเป็น design/แผน/คำสั่งส่งต่องานตามวันที่เดิม ไม่ใช่สถานะปัจจุบันหรือการมอบหมายให้เริ่ม P00/P01 ใหม่ เส้นทาง app ปัจจุบันคือ Vercel HTTPS → encrypted Supabase relay → outbound PC worker → NestJS/SQLCipher schema 10; Node Gateway เป็น Core เดียว E160 personal-use round ปิดแล้ว; W04 recovery, STT และบัญชี provider จริงไม่ใช่ required scope งาน resilience/timing ที่ deferred คงเดิม ผลเก่าไม่ยืนยัน runtime วันนี้ ซึ่ง default local API/Gateway/TTS probes ได้ ECONNREFUSED ดู [ภาพรวมปัจจุบัน](docs/project-overview.md) และ [บันทึกตรวจเอกสาร](docs/audits/documentation-refresh-2026-11-02-th.md)


## Purpose

Behavior Planner คือโมดูลที่แปลง **semantic behavior จาก AI** ให้เป็น **พฤติกรรมตัวละครระดับสูง** ก่อนส่งต่อไปยัง Live2D Character Controller

```text
LLM / App State
      ↓
Semantic Behavior
      ↓
Behavior Planner
      ↓
Behavior Intent / Target State
      ↓
Character Controller
      ↓
Parameter Blender / Motion Controller
      ↓
Live2D
```

Behavior Planner **ไม่ควบคุม Live2D parameter ทุกเฟรมโดยตรง** และ **ไม่เรียก LLM เอง**

---

## 1. Goals

Behavior Planner ต้องสามารถ:

- รับ semantic emotion จาก AI
- รับ intensity
- รับ gesture/motion hint
- รับ app state เช่น idle / listening / thinking / speaking / error
- blend หลาย emotion พร้อมกัน
- เลือก behavior profile
- สุ่ม animation variation โดยไม่ซ้ำติดกัน
- สร้าง logical parameter targets
- ไม่ผูกกับ Live2D parameter IDs โดยตรง
- ทำงานได้โดยไม่มี LLM
- ทำงานบนมือถือได้
- deterministic ได้เมื่อกำหนด random seed
- fallback ได้เมื่อข้อมูลไม่ครบ
- ไม่ crash เมื่อเจอ unknown emotion/motion

---

## 2. Non-Goals

โมดูลนี้ไม่รับผิดชอบ:

- Render Live2D
- โหลด `.model3.json`
- อ่าน texture
- ใช้ Cubism SDK โดยตรง
- เรียก Ollama / n8n / Supabase / NestJS
- สร้างข้อความตอบผู้ใช้
- STT / TTS
- Physics simulation
- Lip sync frame-by-frame

---

## 3. Suggested Folder Structure

```text
src/app/character/behavior/
├─ behavior-planner.service.ts
├─ behavior-state-machine.ts
├─ behavior-types.ts
├─ emotion-blender.ts
├─ behavior-profile.registry.ts
├─ gesture-selector.ts
├─ variation-selector.ts
├─ behavior-config.ts
├─ behavior-defaults.ts
├─ behavior-utils.ts
└─ __tests__/
   ├─ behavior-planner.spec.ts
   ├─ emotion-blender.spec.ts
   ├─ state-machine.spec.ts
   └─ variation-selector.spec.ts
```

หรือแยกเป็น package:

```text
packages/behavior-planner/
```

โดย core logic ต้องไม่ผูกกับ Ionic UI

---

## 4. Core Types

```ts
export type CharacterAppState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'success'
  | 'error'
  | 'offline';

export type EmotionName =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'thinking'
  | 'worried'
  | 'annoyed'
  | 'shy'
  | 'sad'
  | 'sleepy'
  | 'surprised';

export interface EmotionVector {
  neutral?: number;
  happy?: number;
  excited?: number;
  thinking?: number;
  worried?: number;
  annoyed?: number;
  shy?: number;
  sad?: number;
  sleepy?: number;
  surprised?: number;
}

export interface SemanticBehaviorInput {
  appState: CharacterAppState;

  emotion?: EmotionName;
  emotions?: EmotionVector;
  intensity?: number;
  gesture?: string;
  speaking?: boolean;
  latencyMs?: number;

  context?: {
    userJustSentMessage?: boolean;
    toolSucceeded?: boolean;
    toolFailed?: boolean;
    isFirstMessage?: boolean;
  };
}
```

---

## 5. Behavior Output

```ts
export interface LogicalParameterTarget {
  headX?: number;
  headY?: number;
  headZ?: number;

  eyeX?: number;
  eyeY?: number;

  eyeOpen?: number;
  mouthForm?: number;

  browY?: number;
  browAngle?: number;

  bodyX?: number;
  bodyY?: number;

  blush?: number;
  tears?: number;
  sweat?: number;

  energy?: number;
}

export interface BehaviorIntent {
  state: CharacterAppState;

  primaryEmotion: EmotionName;
  emotionWeights: Required<EmotionVector>;

  intensity: number;
  gesture?: string;
  motion?: string;

  speaking: boolean;

  target: LogicalParameterTarget;

  transitionMs: number;
  holdMs?: number;
  priority: number;

  metadata?: {
    variationId?: string;
    source?: 'ai' | 'app' | 'fallback';
    reason?: string;
  };
}
```

---

## 6. Input Priority

```text
1. App State Override
2. Tool/Error State
3. AI Emotion Vector
4. AI Primary Emotion
5. Gesture Hint
6. Personality Bias
7. Fallback Neutral
```

ตัวอย่าง:

```text
AI = happy
App State = error

ผลลัพธ์:
primaryEmotion = worried หรือ annoyed
motion = error reaction
```

---

## 7. State Machine

```text
IDLE
  ↓
LISTENING
  ↓
THINKING
  ↓
  ├── SUCCESS
  │     ↓
  │   SPEAKING
  │
  ├── ERROR
  │     ↓
  │   SPEAKING
  │
  └── SPEAKING
        ↓
       IDLE
```

Transitions:

```text
idle -> listening
  trigger: user starts input / mic active

listening -> thinking
  trigger: request sent

thinking -> speaking
  trigger: AI response received

thinking -> success
  trigger: tool succeeded

thinking -> error
  trigger: tool failed / request failed

speaking -> idle
  trigger: TTS/text display completed

any -> offline
  trigger: home AI unavailable

offline -> idle
  trigger: AI restored
```

---

## 8. Thinking Behavior While Waiting for LLM

Behavior Planner ต้องเล่น local thinking behavior โดยไม่รอ AI

```text
0 - 400 ms
  no large thinking animation

400 - 2000 ms
  thinking_light

2000 - 5000 ms
  thinking

5000 ms+
  thinking_extended
```

```ts
export const THINKING_LATENCY_PROFILES = {
  instant: {
    maxMs: 400,
    motion: undefined,
    intensity: 0.1
  },

  short: {
    maxMs: 2000,
    motion: 'thinking_light',
    intensity: 0.35
  },

  normal: {
    maxMs: 5000,
    motion: 'thinking',
    intensity: 0.55
  },

  long: {
    maxMs: Infinity,
    motion: 'thinking_extended',
    intensity: 0.7
  }
};
```

---

## 9. Emotion Normalization

ทุก emotion weight ต้องอยู่ในช่วง:

```text
0.0 - 1.0
```

```ts
function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}
```

ถ้ามีทั้ง:

```ts
emotion: 'happy'
```

และ:

```ts
emotions: {
  happy: 0.6,
  shy: 0.4
}
```

ให้ `emotions` มี priority มากกว่า `emotion`

ถ้ามีแค่:

```ts
emotion = 'happy'
intensity = 0.8
```

แปลงเป็น:

```json
{
  "happy": 0.8
}
```

---

## 10. Emotion Profiles

ใช้ logical parameter profiles เท่านั้น

```ts
export interface EmotionProfile {
  target: LogicalParameterTarget;
  defaultMotion?: string;
  transitionMs?: number;
  priority?: number;
}
```

ตัวอย่าง:

```ts
export const EMOTION_PROFILES: Record<EmotionName, EmotionProfile> = {
  neutral: {
    target: {
      mouthForm: 0,
      eyeOpen: 1,
      headZ: 0,
      energy: 0.3
    },
    transitionMs: 450
  },

  happy: {
    target: {
      mouthForm: 0.7,
      eyeOpen: 0.9,
      browY: 0.2,
      headZ: 2,
      energy: 0.7
    },
    defaultMotion: 'happy_idle',
    transitionMs: 350
  },

  shy: {
    target: {
      mouthForm: 0.3,
      eyeOpen: 0.8,
      eyeX: -0.25,
      headX: -6,
      headZ: -3,
      blush: 0.8,
      energy: 0.35
    },
    defaultMotion: 'look_away',
    transitionMs: 500
  },

  annoyed: {
    target: {
      mouthForm: -0.35,
      eyeOpen: 0.75,
      browY: -0.3,
      browAngle: -0.4,
      headX: 4,
      energy: 0.45
    },
    defaultMotion: 'arms_crossed',
    transitionMs: 300
  },

  worried: {
    target: {
      mouthForm: -0.15,
      eyeOpen: 1.05,
      browY: 0.35,
      browAngle: 0.25,
      headZ: -2,
      energy: 0.3
    },
    transitionMs: 450
  },

  sad: {
    target: {
      mouthForm: -0.45,
      eyeOpen: 0.7,
      browY: -0.15,
      headY: -3,
      energy: 0.15
    },
    transitionMs: 600
  },

  sleepy: {
    target: {
      eyeOpen: 0.45,
      mouthForm: -0.05,
      headZ: 3,
      energy: 0.08
    },
    transitionMs: 700
  },

  excited: {
    target: {
      mouthForm: 0.85,
      eyeOpen: 1.1,
      browY: 0.35,
      energy: 1.0
    },
    defaultMotion: 'cheer',
    transitionMs: 200
  },

  surprised: {
    target: {
      mouthForm: 0.15,
      eyeOpen: 1.2,
      browY: 0.6,
      energy: 0.8
    },
    defaultMotion: 'surprised',
    transitionMs: 150
  },

  thinking: {
    target: {
      eyeX: 0.2,
      eyeY: 0.35,
      mouthForm: 0,
      headZ: 4,
      energy: 0.25
    },
    defaultMotion: 'thinking',
    transitionMs: 450
  }
};
```

ค่าทั้งหมดนี้เป็น **logical values** ไม่ใช่ Live2D parameter จริง

---

## 11. Emotion Blending

ตัวอย่าง:

```json
{
  "happy": 0.7,
  "shy": 0.4
}
```

ให้ blend parameter target:

```ts
blendedValue =
  happyValue * 0.7 +
  shyValue * 0.4
```

หลัง blend ต้อง clamp ตาม logical range

ตัวอย่างช่วง:

```text
mouthForm: -1..1
eyeOpen: 0..1.2
headX: -30..30
blush: 0..1
```

Function:

```ts
export function blendEmotionProfiles(
  weights: Required<EmotionVector>,
  profiles: Record<EmotionName, EmotionProfile>
): LogicalParameterTarget;
```

---

## 12. Dominant Emotion

```ts
export function getDominantEmotion(
  weights: Required<EmotionVector>
): EmotionName;
```

ใช้ dominant emotion สำหรับ:

- default motion
- priority
- metadata
- fallback behavior

แต่ parameter target ยังคงมาจาก emotion blend

---

## 13. Gesture Pools

```ts
export const GESTURE_POOLS = {
  thinking: [
    'thinking_chin',
    'thinking_up',
    'thinking_side'
  ],

  happy: [
    'nod',
    'small_wave',
    'happy_bounce'
  ],

  shy: [
    'look_away',
    'small_head_turn'
  ],

  annoyed: [
    'arms_crossed',
    'look_side'
  ]
};
```

Rules:

- หลีกเลี่ยง motion เดิมติดกัน
- AI gesture hint มี priority กว่า random
- unknown gesture -> default emotion motion
- no valid motion -> `undefined`
- speaking state สามารถ block motion ที่รบกวนหน้าได้

---

## 14. Variation Selector

```ts
export interface VariationHistory {
  lastMotion?: string;
  lastEmotion?: EmotionName;
  recentMotions: string[];
}

export function selectVariation(
  candidates: string[],
  history: VariationHistory,
  random: () => number
): string | undefined;
```

Requirements:

- เก็บ recent motion อย่างน้อย 3 ตัว
- ไม่เลือกตัวล่าสุดถ้ายังมีตัวอื่น
- deterministic เมื่อ inject seeded random
- empty candidates -> undefined

---

## 15. Speaking Behavior

Behavior Planner ไม่ควบคุม mouth open ทุก frame

```ts
{
  state: 'speaking',
  primaryEmotion: 'happy',
  speaking: true,
  motion: 'talk_soft',
  target: { ... }
}
```

Character Controller / Lip Sync Layer จัดการปากเอง

---

## 16. App-State Overrides

### Listening

```ts
{
  eyeOpen: 1,
  headX: 0,
  headY: 0,
  energy: 0.4
}
```

### Thinking

```ts
{
  eyeY: 0.25,
  headZ: 3,
  energy: 0.25
}
```

### Error

```ts
{
  mouthForm: -0.25,
  browY: 0.2,
  energy: 0.2
}
```

### Offline

```ts
{
  eyeOpen: 0.7,
  energy: 0.1
}
```

---

## 17. Priority System

```text
0 = idle
1 = ambient behavior
2 = emotion
3 = gesture
4 = app state
5 = speaking
6 = success/error reaction
7 = emergency/manual override
```

Behavior Planner ต้องคืน:

```ts
priority: number
```

---

## 18. Suggested Service API

```ts
@Injectable({
  providedIn: 'root'
})
export class BehaviorPlannerService {

  plan(
    input: SemanticBehaviorInput,
    current?: BehaviorIntent
  ): BehaviorIntent;

  setState(state: CharacterAppState): BehaviorIntent;

  reset(): BehaviorIntent;

  getCurrentState(): CharacterAppState;

  getCurrentIntent(): BehaviorIntent;
}
```

Core logic ควรเป็น pure functions:

```ts
normalizeEmotionInput()
blendEmotionProfiles()
getDominantEmotion()
selectGesture()
resolveStateOverride()
buildBehaviorIntent()
```

Angular Service เป็น wrapper เท่านั้น

---

## 19. Planning Pipeline

```text
Input
 ↓
Validate
 ↓
Normalize Emotion
 ↓
Resolve App State
 ↓
Apply State Override
 ↓
Blend Emotion Profiles
 ↓
Determine Dominant Emotion
 ↓
Resolve Gesture Hint
 ↓
Select Variation
 ↓
Calculate Transition / Hold
 ↓
Assign Priority
 ↓
Build BehaviorIntent
```

---

## 20. Example: Happy + Shy

Input:

```json
{
  "appState": "speaking",
  "emotions": {
    "happy": 0.7,
    "shy": 0.4
  },
  "gesture": "look_away",
  "speaking": true
}
```

Conceptual output:

```json
{
  "state": "speaking",
  "primaryEmotion": "happy",
  "intensity": 0.7,
  "gesture": "look_away",
  "motion": "look_away",
  "speaking": true,
  "target": {
    "mouthForm": 0.6,
    "eyeOpen": 0.85,
    "eyeX": -0.1,
    "headX": -2.4,
    "blush": 0.32
  },
  "transitionMs": 400,
  "priority": 5
}
```

---

## 21. Example: Waiting for LLM

Immediately after send:

```ts
planner.setState('thinking');
```

ถ้ารอ 600 ms:

```text
thinking_light
```

ถ้ารอเกิน 2 วินาที:

```text
thinking
```

ถ้ารอเกิน 5 วินาที:

```text
thinking_extended
```

เมื่อ response มา:

```ts
planner.plan({
  appState: 'speaking',
  emotions: response.emotions,
  gesture: response.gesture,
  speaking: true,
  latencyMs
});
```

---

## 22. Personality Bias

```ts
export interface PersonalityBehaviorBias {
  expressiveness: number;   // 0..1
  shyness: number;          // 0..1
  energy: number;           // 0..1
  gestureFrequency: number; // 0..1
  headMovement: number;     // 0..1
}
```

ตัวอย่าง:

```ts
const secretaryGirlfriendBias = {
  expressiveness: 0.7,
  shyness: 0.35,
  energy: 0.55,
  gestureFrequency: 0.5,
  headMovement: 0.4
};
```

Bias ใช้ปรับ output หลัง emotion blend

---

## 23. Future Tiny Behavior Model

V1 **ห้าม train model ก่อน**

ใช้ Rule-Based Planner ก่อน

อนาคตสามารถเพิ่ม abstraction:

```ts
export interface BehaviorPolicy {
  predict(input: SemanticBehaviorInput): BehaviorIntent;
}
```

Implementations:

```text
RuleBasedBehaviorPolicy
TinyModelBehaviorPolicy
```

Default:

```text
RuleBasedBehaviorPolicy
```

Future Tiny Model Input:

```text
emotion vector
app state
previous behavior
speaking flag
latency
personality bias
context features
```

Future Output:

```text
gesture probability
logical parameter targets
motion class
transition speed
```

---

## 24. Performance Requirements

Target:

```text
Desktop execution < 2 ms
Mid-range mobile < 5 ms
Memory < 10 MB
No GPU required
No network required
```

Sampling:

```text
LLM: per user message
Behavior Planner: event-driven / 2–10 Hz if needed
Animation Engine: 30–60 FPS
```

Behavior Planner ไม่ควร run ทุก frame

---

## 25. Error Handling

```text
Unknown emotion -> neutral
Unknown gesture -> default motion
NaN / Infinity -> default value
intensity < 0 -> 0
intensity > 1 -> 1
empty input -> neutral idle
missing profile -> neutral profile
empty motion pool -> undefined
```

---

## 26. Unit Tests

### Emotion

- [ ] happy 1.0 -> happy target
- [ ] shy 1.0 -> blush > 0
- [ ] happy + shy blend
- [ ] invalid weights clamp
- [ ] no emotion -> neutral

### State

- [ ] idle -> listening
- [ ] listening -> thinking
- [ ] thinking -> speaking
- [ ] thinking -> error
- [ ] offline override

### Gesture

- [ ] AI gesture > random
- [ ] unknown gesture fallback
- [ ] motion ไม่ซ้ำติดกัน

### Latency

- [ ] < 400ms -> no large thinking
- [ ] 400–2000ms -> light
- [ ] 2–5s -> normal
- [ ] >5s -> extended

### Resilience

- [ ] undefined input ไม่ crash
- [ ] NaN ไม่ crash
- [ ] missing profile fallback
- [ ] empty motion pool ไม่ crash

---

## 27. Integration Contract with Character Controller

Behavior Planner ส่ง `BehaviorIntent`

Character Controller map logical parameters:

```text
logical.headX
   ↓
ParamAngleX

logical.eyeX
   ↓
ParamEyeBallX

logical.mouthForm
   ↓
ParamMouthForm

logical.blush
   ↓
Custom ParamBlush
```

Behavior Planner **ห้าม import Cubism SDK**

---

## 28. Definition of Done

- [ ] Core Types ครบ
- [ ] Rule-Based Planner
- [ ] Emotion Profiles
- [ ] Emotion blending
- [ ] State Machine
- [ ] Thinking latency behavior
- [ ] Gesture selector
- [ ] Variation history
- [ ] Personality bias
- [ ] Safe fallback
- [ ] ไม่มี dependency กับ Live2D SDK
- [ ] ไม่มี dependency กับ LLM
- [ ] ไม่มี dependency กับ network
- [ ] Unit tests ผ่าน
- [ ] มี README
- [ ] Export public API พร้อมใช้

---

## 29. Public Exports

```ts
export * from './behavior-types';
export * from './behavior-planner.service';
export * from './behavior-profile.registry';
export * from './emotion-blender';
export * from './behavior-state-machine';
export * from './behavior-config';
```

---

# 30. Master Prompt for Agent

```text
Implement the Behavior Planner module strictly according to this blueprint.

Rules:

1. Do NOT integrate with Live2D Cubism SDK directly.
2. Do NOT call LLM, n8n, Supabase, NestJS, Ollama, or any network service.
3. Keep core logic in pure TypeScript functions.
4. Angular service may wrap the core logic.
5. Use logical character parameters only.
6. Do not hard-code Live2D parameter IDs inside the planner.
7. Implement emotion blending.
8. Implement the state machine.
9. Implement thinking latency variants.
10. Implement gesture selection with recent-motion avoidance.
11. Implement personality bias.
12. Clamp and validate all numeric input.
13. Unknown input must fall back safely.
14. Add complete unit tests.
15. Keep a BehaviorPolicy abstraction so a Tiny Model can replace the
    rule-based policy in the future.
16. Do NOT train or add a machine-learning model in V1.
17. The module must be independently testable.
18. Report:
    - files created
    - public interfaces
    - tests added
    - test results
    - unresolved assumptions

Do not modify the rest of the AI Personal Secretary application unless
required only to expose/import this module.

The final module should be ready to connect later to CharacterController.
```

---

# Final Design Rule

```text
LLM
  ↓
Semantic Emotion / Gesture
  ↓
Behavior Planner
  ↓
Logical Parameter Target
  ↓
Character Controller
  ↓
Live2D Parameters / Motions
```

**LLM คิดความหมาย**

**Behavior Planner คิดพฤติกรรม**

**Character Controller คิดวิธีขยับโมเดล**

**Live2D Render**
