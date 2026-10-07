import {
  EMOTION_NAMES,
  EmotionName,
  EmotionProfile,
  LogicalParameterField,
  LogicalParameterTarget,
  PersonalityBehaviorBias,
  RequiredEmotionVector,
  SemanticBehaviorInput,
} from "./behavior-types.js";
import {
  DEFAULT_PERSONALITY_BIAS,
  DEFAULT_SINGLE_EMOTION_INTENSITY,
  LOGICAL_PARAMETER_RANGES,
} from "./behavior-config.js";
import {
  NEUTRAL_EMOTION_WEIGHTS,
  ZERO_EMOTION_WEIGHTS,
} from "./behavior-defaults.js";
import { clamp, clamp01, sanitizeNumber } from "./behavior-utils.js";
import { EMOTION_PROFILES } from "./behavior-profile.registry.js";

export function isEmotionName(value: unknown): value is EmotionName {
  return (
    typeof value === "string" &&
    (EMOTION_NAMES as readonly string[]).includes(value)
  );
}

export function getEmotionProfile(
  name: EmotionName | string,
  profiles: Record<EmotionName, EmotionProfile> = EMOTION_PROFILES,
): EmotionProfile {
  if (
    typeof name === "string" &&
    Object.prototype.hasOwnProperty.call(profiles, name)
  ) {
    return profiles[name as EmotionName];
  }
  return profiles.neutral;
}

export interface NormalizedEmotionInput {
  weights: RequiredEmotionVector;
  primaryEmotion: EmotionName;
  intensity: number;
  hasEmotionInput: boolean;
}

function normalizeWeight(raw: unknown): number {
  if (typeof raw !== "number" || Number.isNaN(raw)) {
    return 0;
  }
  return clamp01(raw);
}

// Blueprint section 9: `emotions` wins over `emotion`; everything is clamped
// into 0..1; non-numeric weights are dropped; empty input falls back to neutral.
export function normalizeEmotionInput(
  input: SemanticBehaviorInput | null | undefined,
): NormalizedEmotionInput {
  const weights: RequiredEmotionVector = { ...ZERO_EMOTION_WEIGHTS };
  let hasEmotionInput = false;

  if (input && typeof input === "object") {
    const vector = (input as { emotions?: unknown }).emotions;
    if (vector && typeof vector === "object") {
      for (const name of EMOTION_NAMES) {
        const raw = (vector as Record<string, unknown>)[name];
        if (raw === undefined) {
          continue;
        }
        weights[name] = normalizeWeight(raw);
        if (weights[name] > 0) {
          hasEmotionInput = true;
        }
      }
    }
    if (
      !hasEmotionInput &&
      isEmotionName(input.emotion) &&
      input.emotion !== "neutral"
    ) {
      const intensity = clamp01(
        sanitizeNumber(input.intensity, DEFAULT_SINGLE_EMOTION_INTENSITY),
      );
      weights[input.emotion] = intensity;
      if (intensity > 0) {
        hasEmotionInput = true;
      }
    }
  }

  if (!hasEmotionInput) {
    return {
      weights: { ...NEUTRAL_EMOTION_WEIGHTS },
      primaryEmotion: "neutral",
      intensity: 0,
      hasEmotionInput: false,
    };
  }

  const primaryEmotion = getDominantEmotion(weights);
  return {
    weights,
    primaryEmotion,
    intensity: weights[primaryEmotion],
    hasEmotionInput: true,
  };
}

export function getDominantEmotion(
  weights: RequiredEmotionVector,
): EmotionName {
  let dominant: EmotionName = "neutral";
  let best = -1;
  for (const name of EMOTION_NAMES) {
    const weight = sanitizeNumber(weights[name], 0);
    if (weight > best) {
      best = weight;
      dominant = name;
    }
  }
  return best <= 0 ? "neutral" : dominant;
}

function clampField(field: LogicalParameterField, value: number): number {
  const range = LOGICAL_PARAMETER_RANGES[field];
  return clamp(value, range.min, range.max);
}

// Blueprint section 11: weighted sum over emotion profiles; missing values
// contribute zero; the sum is clamped to the logical range of each field.
export function blendEmotionProfiles(
  weights: RequiredEmotionVector,
  profiles: Record<EmotionName, EmotionProfile> = EMOTION_PROFILES,
): LogicalParameterTarget {
  const target: LogicalParameterTarget = {};
  for (const field of Object.keys(
    LOGICAL_PARAMETER_RANGES,
  ) as LogicalParameterField[]) {
    let sum = 0;
    let defined = false;
    for (const name of EMOTION_NAMES) {
      const weight = sanitizeNumber(weights[name], 0);
      if (weight <= 0) {
        continue;
      }
      const value = getEmotionProfile(name, profiles).target[field];
      if (value === undefined) {
        continue;
      }
      sum += weight * sanitizeNumber(value, 0);
      defined = true;
    }
    if (defined) {
      target[field] = clampField(field, sum);
    }
  }
  return target;
}

// Blueprint section 22: bias adjusts the blended output. Identity bias leaves
// every field untouched; documented in the package README.
export function applyPersonalityBias(
  target: LogicalParameterTarget,
  bias: PersonalityBehaviorBias,
): LogicalParameterTarget {
  const expressiveness = clamp01(
    sanitizeNumber(
      bias.expressiveness,
      DEFAULT_PERSONALITY_BIAS.expressiveness,
    ),
  );
  const shyness = clamp01(
    sanitizeNumber(bias.shyness, DEFAULT_PERSONALITY_BIAS.shyness),
  );
  const energyBias = clamp01(
    sanitizeNumber(bias.energy, DEFAULT_PERSONALITY_BIAS.energy),
  );
  const headMovement = clamp01(
    sanitizeNumber(bias.headMovement, DEFAULT_PERSONALITY_BIAS.headMovement),
  );
  const expressiveScale = 0.5 + 0.5 * expressiveness;
  const headScale = 0.5 + 0.5 * headMovement;
  const energyScale = 0.6 + 0.4 * energyBias;

  const out: LogicalParameterTarget = { ...target };
  const scaleField = (field: LogicalParameterField, scale: number): void => {
    const value = out[field];
    if (value !== undefined) {
      out[field] = clampField(field, value * scale);
    }
  };

  scaleField("mouthForm", expressiveScale);
  scaleField("browY", expressiveScale);
  scaleField("browAngle", expressiveScale);
  scaleField("headX", headScale);
  scaleField("headY", headScale);
  scaleField("headZ", headScale);

  if (out.blush !== undefined) {
    out.blush = clamp01(out.blush + shyness * 0.25);
  }
  if (out.eyeX !== undefined) {
    out.eyeX = clampField("eyeX", out.eyeX - shyness * 0.15);
  }
  if (out.energy !== undefined) {
    out.energy = clamp01(out.energy * energyScale);
  }
  return out;
}
