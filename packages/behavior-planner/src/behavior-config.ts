import {
  EmotionName,
  LogicalParameterField,
  LogicalRange,
  PersonalityBehaviorBias,
} from "./behavior-types.js";
import { isFiniteNumber } from "./behavior-utils.js";

export const LOGICAL_PARAMETER_RANGES: Record<
  LogicalParameterField,
  LogicalRange
> = {
  headX: { min: -30, max: 30 },
  headY: { min: -30, max: 30 },
  headZ: { min: -30, max: 30 },
  eyeX: { min: -1, max: 1 },
  eyeY: { min: -1, max: 1 },
  eyeOpen: { min: 0, max: 1.2 },
  mouthForm: { min: -1, max: 1 },
  browY: { min: -1, max: 1 },
  browAngle: { min: -1, max: 1 },
  bodyX: { min: -10, max: 10 },
  bodyY: { min: -10, max: 10 },
  blush: { min: 0, max: 1 },
  tears: { min: 0, max: 1 },
  sweat: { min: 0, max: 1 },
  energy: { min: 0, max: 1 },
};

export const GESTURE_POOLS: Partial<Record<EmotionName, readonly string[]>> = {
  thinking: ["thinking_chin", "thinking_up", "thinking_side"],
  happy: ["nod", "small_wave", "happy_bounce"],
  shy: ["look_away", "small_head_turn"],
  annoyed: ["arms_crossed", "look_side"],
};

export type ThinkingLatencyProfileName =
  "instant" | "short" | "normal" | "long";

export interface ThinkingLatencyProfile {
  name: ThinkingLatencyProfileName;
  maxMs: number;
  motion?: string;
  intensity: number;
}

export const THINKING_LATENCY_PROFILES: Record<
  ThinkingLatencyProfileName,
  ThinkingLatencyProfile
> = {
  instant: { name: "instant", maxMs: 400, intensity: 0.1 },
  short: {
    name: "short",
    maxMs: 2000,
    motion: "thinking_light",
    intensity: 0.35,
  },
  normal: { name: "normal", maxMs: 5000, motion: "thinking", intensity: 0.55 },
  long: {
    name: "long",
    maxMs: Number.POSITIVE_INFINITY,
    motion: "thinking_extended",
    intensity: 0.7,
  },
};

const THINKING_LATENCY_ORDER: readonly ThinkingLatencyProfile[] = [
  THINKING_LATENCY_PROFILES.instant,
  THINKING_LATENCY_PROFILES.short,
  THINKING_LATENCY_PROFILES.normal,
  THINKING_LATENCY_PROFILES.long,
];

export function resolveThinkingLatencyProfile(
  latencyMs?: number,
): ThinkingLatencyProfile {
  const elapsed = isFiniteNumber(latencyMs) ? Math.max(0, latencyMs) : 0;
  const match = THINKING_LATENCY_ORDER.find(
    (profile) => elapsed <= profile.maxMs,
  );
  return match ?? THINKING_LATENCY_PROFILES.long;
}

// Motions that put a hand in front of the face; blocked while speaking.
export const FACE_DISTURBING_MOTIONS: readonly string[] = [
  "thinking_chin",
  "thinking_up",
  "thinking_side",
];

export const SPEAKING_DEFAULT_MOTION = "talk_soft";
export const ERROR_REACTION_MOTION = "error_reaction";
export const REACTION_HOLD_MS = 1200;
export const VARIATION_HISTORY_SIZE = 5;
export const DEFAULT_SINGLE_EMOTION_INTENSITY = 1;
export const DEFAULT_TRANSITION_MS = 450;
export const ERROR_MIN_INTENSITY = 0.6;

export const DEFAULT_PERSONALITY_BIAS: PersonalityBehaviorBias = {
  expressiveness: 0.7,
  shyness: 0.35,
  energy: 0.55,
  gestureFrequency: 0.5,
  headMovement: 0.4,
};
