import { EmotionName, VariationHistory } from "./behavior-types.js";
import {
  ERROR_REACTION_MOTION,
  GESTURE_POOLS,
  SPEAKING_DEFAULT_MOTION,
} from "./behavior-config.js";
import { EMOTION_PROFILES } from "./behavior-profile.registry.js";
import { getEmotionProfile } from "./emotion-blender.js";
import { sanitize01 } from "./behavior-utils.js";
import { selectVariation } from "./variation-selector.js";
import { EMOTION_NAMES } from "./behavior-types.js";

const poolMotions = Object.values(GESTURE_POOLS).flatMap((pool) => pool ?? []);
const defaultMotions = EMOTION_NAMES.map(
  (name) => EMOTION_PROFILES[name].defaultMotion,
).filter((motion): motion is string => typeof motion === "string");

// A gesture hint is honored only when it is a known logical motion name.
export const KNOWN_GESTURES: readonly string[] = [
  ...new Set([
    ...poolMotions,
    ...defaultMotions,
    SPEAKING_DEFAULT_MOTION,
    ERROR_REACTION_MOTION,
  ]),
];

export function isKnownGesture(gesture: unknown): boolean {
  return typeof gesture === "string" && KNOWN_GESTURES.includes(gesture);
}

export function isFaceDisturbingMotion(motion: string): boolean {
  return (
    motion === "thinking_chin" ||
    motion === "thinking_up" ||
    motion === "thinking_side"
  );
}

export type GestureSource =
  "hint" | "variation" | "default" | "speaking" | "none";

export interface GestureSelection {
  motion?: string;
  variationId?: string;
  source: GestureSource;
}

export interface GestureSelectionParams {
  hint: unknown;
  dominant: EmotionName;
  speaking: boolean;
  history: VariationHistory;
  random: () => number;
  gestureFrequency: number;
}

const speakingMotion = (): GestureSelection => ({
  motion: SPEAKING_DEFAULT_MOTION,
  variationId: SPEAKING_DEFAULT_MOTION,
  source: "speaking",
});

// Blueprint sections 13 and 15: the AI hint wins over random selection,
// unknown hints fall back to the dominant emotion's motions, variation avoids
// repeats, and speaking can block motions that disturb the face.
export function selectGesture(
  params: GestureSelectionParams,
): GestureSelection {
  const { dominant, speaking, history, random } = params;
  const frequency = sanitize01(params.gestureFrequency, 0.5);
  const profile = getEmotionProfile(dominant);
  const pool = GESTURE_POOLS[dominant] ?? [];
  const candidates = [
    ...new Set([
      ...(profile.defaultMotion ? [profile.defaultMotion] : []),
      ...pool,
    ]),
  ];

  if (isKnownGesture(params.hint)) {
    const hint = params.hint as string;
    if (speaking && isFaceDisturbingMotion(hint)) {
      return speakingMotion();
    }
    return { motion: hint, variationId: hint, source: "hint" };
  }

  const speakable = speaking
    ? candidates.filter((motion) => !isFaceDisturbingMotion(motion))
    : candidates;

  if (random() >= frequency) {
    const restMotion = profile.defaultMotion;
    if (
      restMotion !== undefined &&
      !(speaking && isFaceDisturbingMotion(restMotion))
    ) {
      return {
        motion: restMotion,
        variationId: restMotion,
        source: "default",
      };
    }
    return speaking ? speakingMotion() : { source: "none" };
  }

  if (speakable.length === 0) {
    return speaking ? speakingMotion() : { source: "none" };
  }

  const motion = selectVariation(speakable, history, random);
  if (motion === undefined) {
    return speaking ? speakingMotion() : { source: "none" };
  }
  return { motion, variationId: motion, source: "variation" };
}
