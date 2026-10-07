import {
  EMOTION_NAMES,
  PersonalityBehaviorBias,
  RequiredEmotionVector,
  VariationHistory,
} from "./behavior-types.js";
import { DEFAULT_PERSONALITY_BIAS } from "./behavior-config.js";

export const ZERO_EMOTION_WEIGHTS: RequiredEmotionVector = Object.fromEntries(
  EMOTION_NAMES.map((name) => [name, 0]),
) as RequiredEmotionVector;

export const NEUTRAL_EMOTION_WEIGHTS: RequiredEmotionVector = {
  ...ZERO_EMOTION_WEIGHTS,
  neutral: 1,
};

export function emptyVariationHistory(): VariationHistory {
  return { recentMotions: [] };
}

// Deterministic default draw so the pure core never touches Math.random();
// production callers inject Math.random through the policy options.
export const DEFAULT_RANDOM = (): number => 0.5;

export const IDENTITY_PERSONALITY_BIAS: PersonalityBehaviorBias = {
  expressiveness: 1,
  shyness: 0,
  energy: 1,
  gestureFrequency: 1,
  headMovement: 1,
};

export const SECRETARY_GIRLFRIEND_BIAS: PersonalityBehaviorBias =
  DEFAULT_PERSONALITY_BIAS;
