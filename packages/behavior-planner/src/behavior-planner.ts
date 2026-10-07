import {
  BehaviorIntent,
  CharacterAppState,
  LogicalParameterTarget,
  PersonalityBehaviorBias,
  SemanticBehaviorInput,
  VariationHistory,
} from "./behavior-types.js";
import {
  DEFAULT_TRANSITION_MS,
  ERROR_MIN_INTENSITY,
  ERROR_REACTION_MOTION,
  REACTION_HOLD_MS,
  resolveThinkingLatencyProfile,
} from "./behavior-config.js";
import {
  DEFAULT_RANDOM,
  NEUTRAL_EMOTION_WEIGHTS,
  ZERO_EMOTION_WEIGHTS,
} from "./behavior-defaults.js";
import { sanitizeNumber } from "./behavior-utils.js";
import {
  applyPersonalityBias,
  blendEmotionProfiles,
  getDominantEmotion,
  getEmotionProfile,
  normalizeEmotionInput,
} from "./emotion-blender.js";
import { resolveStateTransition } from "./behavior-state-machine.js";
import { GestureSource, selectGesture } from "./gesture-selector.js";
import { recordMotion } from "./variation-selector.js";

// Blueprint section 17 mapping: the state supplies the base priority and
// emotion/gesture activity raises it when the base is lower.
export const STATE_BASE_PRIORITY_MAP: Record<CharacterAppState, number> = {
  idle: 0,
  listening: 4,
  thinking: 4,
  speaking: 5,
  success: 6,
  error: 6,
  offline: 7,
};

// Blueprint section 16: partial app-state overrides applied on top of the
// blended emotion target (app state beats AI emotion per section 6).
const LISTENING_OVERRIDE: LogicalParameterTarget = {
  eyeOpen: 1,
  headX: 0,
  headY: 0,
  energy: 0.4,
};

const THINKING_OVERRIDE: LogicalParameterTarget = {
  eyeY: 0.25,
  headZ: 3,
  energy: 0.25,
};

const ERROR_OVERRIDE: LogicalParameterTarget = {
  mouthForm: -0.25,
  browY: 0.2,
  energy: 0.2,
};

const OFFLINE_OVERRIDE: LogicalParameterTarget = {
  eyeOpen: 0.7,
  energy: 0.1,
};

export interface PlannerContext {
  currentState: CharacterAppState;
  history: VariationHistory;
  random: () => number;
  bias: PersonalityBehaviorBias;
}

export interface PlannerResult {
  intent: BehaviorIntent;
  nextState: CharacterAppState;
  nextHistory: VariationHistory;
}

// Blueprint section 19 pipeline as a pure function: validate, resolve state,
// normalize emotions, apply app-state handling, blend, bias, override, select
// motion, then assemble the intent. Never touches Math.random or the network.
export function buildBehaviorIntent(
  input: SemanticBehaviorInput | null | undefined,
  context: PlannerContext,
): PlannerResult {
  const random =
    typeof context.random === "function" ? context.random : DEFAULT_RANDOM;
  const bias = context.bias;
  const safeInput: SemanticBehaviorInput | null =
    input && typeof input === "object" ? input : null;

  const transition = resolveStateTransition(
    context.currentState,
    safeInput ? safeInput.appState : undefined,
  );
  const state = transition.state;

  const normalized = normalizeEmotionInput(safeInput);
  let weights = normalized.weights;
  let primaryEmotion = normalized.primaryEmotion;
  let intensity = normalized.intensity;
  let motion: string | undefined;
  let holdMs: number | undefined;
  let stateOverride: LogicalParameterTarget | undefined;
  let thinkingIntensity: number | undefined;

  if (safeInput) {
    if (state === "thinking") {
      const latencyProfile = resolveThinkingLatencyProfile(safeInput.latencyMs);
      motion = latencyProfile.motion;
      thinkingIntensity = latencyProfile.intensity;
      stateOverride = THINKING_OVERRIDE;
    } else if (state === "error") {
      const worryWeight = Math.max(intensity, ERROR_MIN_INTENSITY);
      weights = { ...ZERO_EMOTION_WEIGHTS, worried: worryWeight };
      primaryEmotion = "worried";
      intensity = worryWeight;
      motion = ERROR_REACTION_MOTION;
      holdMs = REACTION_HOLD_MS;
      stateOverride = ERROR_OVERRIDE;
    } else if (state === "success") {
      holdMs = REACTION_HOLD_MS;
    } else if (state === "offline") {
      weights = { ...NEUTRAL_EMOTION_WEIGHTS };
      primaryEmotion = "neutral";
      intensity = 0;
      stateOverride = OFFLINE_OVERRIDE;
    } else if (state === "listening") {
      stateOverride = LISTENING_OVERRIDE;
    }
  }

  const speaking = state === "speaking" || Boolean(safeInput?.speaking);

  let target = blendEmotionProfiles(weights);
  target = applyPersonalityBias(target, bias);
  if (stateOverride) {
    target = { ...target, ...stateOverride };
  }

  const dominant = getDominantEmotion(weights);

  let gestureSource: GestureSource = "none";
  if (
    safeInput &&
    state !== "thinking" &&
    state !== "error" &&
    state !== "offline"
  ) {
    const selection = selectGesture({
      hint: safeInput.gesture,
      dominant,
      speaking,
      history: context.history,
      random,
      gestureFrequency: bias.gestureFrequency,
    });
    motion = selection.motion;
    gestureSource = selection.source;
  }

  if (state === "thinking" && thinkingIntensity !== undefined) {
    intensity = thinkingIntensity;
  }

  const transitionMs = sanitizeNumber(
    getEmotionProfile(dominant).transitionMs,
    DEFAULT_TRANSITION_MS,
  );

  let priority = STATE_BASE_PRIORITY_MAP[state];
  if (priority < 2 && normalized.hasEmotionInput) {
    priority = 2;
  }
  if (
    priority < 3 &&
    (gestureSource === "hint" || gestureSource === "variation")
  ) {
    priority = 3;
  }

  const source =
    !safeInput || !normalized.hasEmotionInput
      ? gestureSource === "hint" || gestureSource === "variation"
        ? "ai"
        : "app"
      : "ai";

  const intent: BehaviorIntent = {
    state,
    primaryEmotion,
    emotionWeights: { ...weights },
    intensity: Math.max(0, Math.min(1, intensity)),
    gesture:
      safeInput &&
      typeof safeInput.gesture === "string" &&
      safeInput.gesture.length > 0
        ? safeInput.gesture
        : undefined,
    motion,
    speaking,
    target,
    transitionMs,
    holdMs,
    priority,
    metadata: {
      variationId: motion,
      source: !safeInput ? "fallback" : source,
      reason: transition.reason,
    },
  };

  const nextHistory = recordMotion(context.history, motion, dominant);
  return { intent, nextState: state, nextHistory };
}
