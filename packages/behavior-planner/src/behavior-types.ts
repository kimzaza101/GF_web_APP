export const EMOTION_NAMES = [
  "neutral",
  "happy",
  "excited",
  "thinking",
  "worried",
  "annoyed",
  "shy",
  "sad",
  "sleepy",
  "surprised",
] as const;

export type EmotionName = (typeof EMOTION_NAMES)[number];

export const CHARACTER_APP_STATES = [
  "idle",
  "listening",
  "thinking",
  "speaking",
  "success",
  "error",
  "offline",
] as const;

export type CharacterAppState = (typeof CHARACTER_APP_STATES)[number];

export type EmotionVector = Partial<Record<EmotionName, number>>;

export type RequiredEmotionVector = Required<EmotionVector>;

export interface SemanticBehaviorContext {
  userJustSentMessage?: boolean;
  toolSucceeded?: boolean;
  toolFailed?: boolean;
  isFirstMessage?: boolean;
}

export interface SemanticBehaviorInput {
  appState: CharacterAppState;
  emotion?: EmotionName;
  emotions?: EmotionVector;
  intensity?: number;
  gesture?: string;
  speaking?: boolean;
  latencyMs?: number;
  context?: SemanticBehaviorContext;
}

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

export type LogicalParameterField = keyof LogicalParameterTarget;

export const LOGICAL_PARAMETER_FIELDS = [
  "headX",
  "headY",
  "headZ",
  "eyeX",
  "eyeY",
  "eyeOpen",
  "mouthForm",
  "browY",
  "browAngle",
  "bodyX",
  "bodyY",
  "blush",
  "tears",
  "sweat",
  "energy",
] as const satisfies readonly LogicalParameterField[];

export interface LogicalRange {
  min: number;
  max: number;
}

export interface BehaviorIntentMetadata {
  variationId?: string;
  source?: "ai" | "app" | "fallback";
  reason?: string;
}

export interface BehaviorIntent {
  state: CharacterAppState;
  primaryEmotion: EmotionName;
  emotionWeights: RequiredEmotionVector;
  intensity: number;
  gesture?: string;
  motion?: string;
  speaking: boolean;
  target: LogicalParameterTarget;
  transitionMs: number;
  holdMs?: number;
  priority: number;
  metadata?: BehaviorIntentMetadata;
}

export interface EmotionProfile {
  target: LogicalParameterTarget;
  defaultMotion?: string;
  transitionMs?: number;
  priority?: number;
}

export interface PersonalityBehaviorBias {
  expressiveness: number;
  shyness: number;
  energy: number;
  gestureFrequency: number;
  headMovement: number;
}

export interface VariationHistory {
  lastMotion?: string;
  lastEmotion?: EmotionName;
  recentMotions: string[];
}
