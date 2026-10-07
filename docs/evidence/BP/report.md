# Behavior Planner Parallel Packet Report (BP01–BP03)

- Date: 2026-10-07 (Asia/Bangkok)
- Blueprint Source of Truth: `Behavior_Planner_Implementation_Blueprint.md`
- Blueprint SHA-256: `2C9C87CCC833EA8A26285A1C9494B9BE53A5D417487ECDB62A1FF6A8CC8B60F1`
- Scope: Pure TypeScript `@secretary/behavior-planner` package + thin Angular `BehaviorPlannerService` wrapper.
- Status: **PASSED** (GBP01, GBP02, GBP03 passed).

---

## 1. Summary of Gates

| Gate | Scope | Status | Evidence |
|---|---|---|---|
| **GBP01** | Package scaffold, core types, logical ranges, primitive utils, root workspace scripts | **PASSED** | `npm run build:behavior`, `npm run typecheck:behavior`, `npm run lint`, `npm run format:check`, unit tests passed |
| **GBP02** | Core engine (blender, state machine, latency profiles, gesture selector, variation, bias, policy, pipeline) | **PASSED** | 37 behavior planner unit tests passed deterministically; blueprint sections 20 & 21 verified |
| **GBP03** | Public exports, Angular wrapper, CI integration (54 tests total), package README, zero-dependency audit, clean client build | **PASSED** | `npm run ci` exit code 0; 0 runtime dependencies; 0 Live2D/SDK/network imports; client prod build succeeded |

---

## 2. Model Folder Inspection & Architecture Boundary

- Inspected directory: `D:\GF_web_APP\model`
- Model identified: **"火花" (Sparks)**
  - Moc / Model3: `火花.moc3`, `火花.model3.json`
  - Textures: `火花.4096/texture_00.png`, `texture_01.png`, `texture_02.png`
  - Physics / Display Info: `火花.physics3.json`, `火花.cdi3.json`
  - Motion files (2 motions): `循环动画.motion3.json`, `睡觉动画.motion3.json` (confirms the G05 three-motion blocker noted in `docs/agent-handoff.md`)
  - Expression files (12 expressions): `01黑脸.exp3.json`, `02 脸红爱心.exp3.json`, `03 生气.exp3.json`, `04 晕.exp3.json`, `05 ＞＜.exp3.json`, `06 0.0.exp3.json`, `07 星星眼.exp3.json`, `08 流泪.exp3.json`, `10 捧心.exp3.json`, `11 要饭.exp3.json`, `月卡.exp3.json`, `水印.exp3.json`
- **Architectural Boundary Adhered:**
  - `@secretary/behavior-planner` **does NOT** import the Cubism/Live2D SDK.
  - `@secretary/behavior-planner` **does NOT** hardcode Live2D parameter IDs from `火花.cdi3.json` (such as `ParamAngleX`, `key2`, `ParamEyeLOpen`).
  - Output is strictly high-level semantic `BehaviorIntent` with logical parameters (`headX`, `eyeOpen`, `mouthForm`, `blush`, etc.) and logical motion names (`nod`, `look_away`, `talk_soft`, `thinking_light`, etc.).
  - Character Controller mapping from logical targets to `火花` parameters is strictly deferred to Phase P06.

---

## 3. Decisions & Assumptions

### D-BP07: Logical Parameter Ranges Definition
Every field of `LogicalParameterTarget` is explicitly bounded in `behavior-config.ts`:

| Field | Range [Min, Max] | Field | Range [Min, Max] |
|---|---|---|---|
| `headX` | `[-30, 30]` | `mouthForm` | `[-1, 1]` |
| `headY` | `[-30, 30]` | `browY` | `[-1, 1]` |
| `headZ` | `[-30, 30]` | `browAngle` | `[-1, 1]` |
| `eyeX` | `[-1, 1]` | `bodyX` | `[-10, 10]` |
| `eyeY` | `[-1, 1]` | `bodyY` | `[-10, 10]` |
| `eyeOpen` | `[0, 1.2]` | `blush` | `[0, 1]` |
| `energy` | `[0, 1]` | `tears` | `[0, 1]` |
| `sweat` | `[0, 1]` | | |

### D-BP08: Semantic Behavior Assumptions

| Topic | Resolution | Rationale |
|---|---|---|
| **Invalid State Transition** | State is preserved; returns previous state intent with `metadata.reason = 'invalid_transition_ignored'`. | Safe fail-closed behavior; prevents invalid jumps while avoiding crashes. |
| **Unknown `appState`** | Preserves current state with `metadata.reason = 'unknown_state_fallback'`. | Safe fallback compliant with blueprint section 25. |
| **`holdMs` Value** | Set to `1200 ms` (`REACTION_HOLD_MS`) for transient reaction states (`success`, `error`). | Only reaction states require a temporary hold duration before resuming baseline idle. |
| **Error State Override** | Emotion weights overridden with `worried >= 0.6`, `motion = 'error_reaction'`, target override `{ mouthForm: -0.25, browY: 0.2, energy: 0.2 }`. | Matches blueprint section 6 rule (error overrides AI happiness to worried/annoyed). |
| **Offline State Override** | Neutral weights enforced, target override `{ eyeOpen: 0.7, energy: 0.1 }`. | Disconnected/offline character should not display lingering expressive animation. |
| **Speaking Mask** | Face-disturbing motions (`thinking_chin`, `thinking_up`, `thinking_side`) blocked during speaking; falls back to `talk_soft`. | Complies with blueprint section 13 and 15 face interference avoidance. |
| **Personality Bias** | Scales `mouthForm`, `browY`, `browAngle`, `headX/Y/Z` with expressiveness/headMovement; adds shyness to blush and offsets eyeX; scales energy. Identity bias leaves values untouched. | Strictly monotonic scaling according to blueprint section 22. |
| **Variation History** | Tracks last 5 motions (`VARIATION_HISTORY_SIZE >= 3`). | Avoids immediate repeat of the same motion when alternatives exist. |
| **Priority Assignment** | Base priority follows state table (idle=0, listening=4, thinking=4, speaking=5, success=6, error=6, offline=7). Elevated to 2 if emotion present, elevated to 3 if active gesture. | Aligns with blueprint section 17 hierarchy. |

---

## 4. Test Matrix Verification

| Test ID | Test Case | Status | Details |
|---|---|---|---|
| **EMO01** | `emotion: 'happy', intensity: 1.0` | **PASSED** | Exact target match: `mouthForm: 0.7`, `eyeOpen: 0.9`, `browY: 0.2`, `headZ: 2`, `energy: 0.7` |
| **EMO02** | `emotion: 'shy', intensity: 1.0` | **PASSED** | Blush > 0 (`blush: 0.8`), head/eye offset matched |
| **EMO03** | Blueprint §20 `{ happy: 0.7, shy: 0.4 }` | **PASSED** | Weighted sum matches conceptual output (`blush: 0.32`, `eyeX: -0.1`, `headX: -2.4`, `priority: 5`) |
| **EMO04** | NaN / Infinity / `<0` / `>1` weights | **PASSED** | Non-finite values safely zeroed; out-of-range clamped to `[0, 1]` |
| **EMO05** | Missing emotion input | **PASSED** | Falls back to `neutral` profile with `intensity: 0` |
| **EMO06** | Single `emotion` vs `emotions` vector | **PASSED** | `emotions` vector wins over single emotion |
| **STM01** | Full state transition paths (§7) | **PASSED** | All valid triggers accepted across idle, listening, thinking, speaking, success, error, offline |
| **STM02** | Invalid / unknown state transition | **PASSED** | Ignored safely without crash; state maintained |
| **STM03** | Transition helper table verification | **PASSED** | `canTransition` and `resolveStateTransition` match transition graph |
| **OVR01** | AI happy + appState error | **PASSED** | Primary becomes `worried`, motion is `error_reaction`, priority is 6 |
| **LAT01** | `latencyMs < 400` ms | **PASSED** | `motion: undefined`, intensity <= 0.1 |
| **LAT02** | `400 <= latencyMs <= 2000` ms | **PASSED** | `motion: 'thinking_light'`, intensity = 0.35 |
| **LAT03** | `2000 < latencyMs <= 5000` ms | **PASSED** | `motion: 'thinking'`, intensity = 0.55 |
| **LAT04** | `latencyMs > 5000` ms | **PASSED** | `motion: 'thinking_extended'`, intensity = 0.7 |
| **LAT05** | Thinking state target override | **PASSED** | Applies `{ eyeY: 0.25, headZ: 3, energy: 0.25 }` |
| **GES01** | AI gesture hint priority | **PASSED** | Hint beats random candidate pool regardless of seed |
| **GES02** | Unknown gesture fallback | **PASSED** | Falls back to dominant emotion default motions |
| **GES03** | Repeat planning motion diversity | **PASSED** | Avoids repeating last motion when candidates exist; history >= 3 |
| **GES04** | Empty motion pool | **PASSED** | Resolves to `undefined` without throwing |
| **VAR01** | Seeded random determinism | **PASSED** | Same seed produces identical intent sequence across runs |
| **VAR02** | Seed variation sensitivity | **PASSED** | Different seeds diverge in motion selection sequence |
| **BIAS01** | Personality bias shifts | **PASSED** | Modifies output in configured direction |
| **BIAS02** | Identity bias | **PASSED** | Unmodified output preserved |
| **PRI01** | Priority assignment (§17) | **PASSED** | Priority table verified for all states and actions |
| **RES01** | `undefined`, garbage, empty inputs | **PASSED** | Safe neutral idle intent returned without throwing |
| **RES02** | Unknown emotion name | **PASSED** | Falls back to neutral profile |
| **RES03** | Speaking face interference block | **PASSED** | Face-disturbing gestures blocked; replaced with `talk_soft` |
| **DEP01** | Zero runtime dependencies & pure TS | **PASSED** | `package.json` dependencies empty; all imports strictly relative |
| **REPO01**| Full repository `npm run ci` | **PASSED** | All 54 tests pass (17 baseline/tasks + 37 behavior planner) |
| **REPO02**| Client production build | **PASSED** | `ng build --configuration production` succeeded |
| **PERF01**| Execution performance budget | **PASSED** | **Average: ~0.007 ms/call** (budget < 2 ms on desktop) |

---

## 5. Verification Commands and Exit Codes

| Command | Exit Code | Result |
|---|---|---|
| `npm run build:behavior` | 0 | Compiled `@secretary/behavior-planner` to `dist/` |
| `npm run typecheck:behavior` | 0 | Strict TypeScript verification clean |
| `npm run lint` | 0 | ESLint clean across all workspaces and packages |
| `npm run format:check` | 0 | Prettier verified clean |
| `node --test scripts/behavior-planner.test.mjs` | 0 | 37 tests passed in ~138 ms |
| `npm test` | 0 | 54 tests passed (contracts, auth, tasks, behavior-planner) |
| `npm run ci` | 0 | Full CI pipeline (format, lint, typecheck, build, test, health:smoke) passed |

---

## 6. Files Created / Modified

- Created:
  - `packages/behavior-planner/package.json`
  - `packages/behavior-planner/tsconfig.json`
  - `packages/behavior-planner/README.md`
  - `packages/behavior-planner/src/index.ts`
  - `packages/behavior-planner/src/behavior-types.ts`
  - `packages/behavior-planner/src/behavior-config.ts`
  - `packages/behavior-planner/src/behavior-defaults.ts`
  - `packages/behavior-planner/src/behavior-utils.ts`
  - `packages/behavior-planner/src/behavior-profile.registry.ts`
  - `packages/behavior-planner/src/emotion-blender.ts`
  - `packages/behavior-planner/src/behavior-state-machine.ts`
  - `packages/behavior-planner/src/variation-selector.ts`
  - `packages/behavior-planner/src/gesture-selector.ts`
  - `packages/behavior-planner/src/behavior-policy.ts`
  - `packages/behavior-planner/src/rule-based-behavior-policy.ts`
  - `packages/behavior-planner/src/behavior-planner.ts`
  - `apps/client/src/app/character/behavior/behavior-planner.service.ts`
  - `scripts/behavior-planner.test.mjs`
  - `docs/evidence/BP/report.md`
- Modified:
  - `package.json` (added `@secretary/behavior-planner` workspace, scripts `build:behavior`, `typecheck:behavior`, lint path, CI build/test chain)
  - `apps/client/package.json` (added `"@secretary/behavior-planner": "1.0.0"` dependency)
  - `docs/agent-handoff.md` (recorded parallel packet BP completion)
  - `docs/requirements-traceability.md` (recorded BP traceability)

---

## 7. Deferred Items (Out of Scope for BP)

1. **Character Controller & Live2D SDK integration:** Deferred to Phase P06 (Character Controller wiring).
2. **UI wiring:** No UI components or pages import or expose character planner yet.
3. **Machine learning / Tiny Model:** Not permitted in V1 per blueprint section 23; `BehaviorPolicy` abstraction is in place for future integration.
