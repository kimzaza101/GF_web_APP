export type EmotionVisual = {
  expression: string | null;
  motion: string | null;
  priority: number;
};

export const DEFAULT_PRIORITY: number;
export const MIN_PRIORITY: number;
export const MAX_PRIORITY: number;
export const EMOTION_VISUALS: Readonly<Record<string, EmotionVisual>>;
export const MOTION_GROUPS: Readonly<Record<string, string>>;

export function resolveEmotion(value: unknown): {
  emotion: string;
  visual: EmotionVisual;
  fallback: boolean;
};

export function resolveMotion(
  value: unknown,
  availableGroups: string[],
): { group: string | null; fallback: boolean };

export function clampPriority(value: unknown): number;
export function clampIntensity(value: unknown): number;
export function resolveSpeakingMotion(
  active: boolean,
  emotion: unknown,
): { name: string; priority: number };
export function runWithRequestThinking<T>(
  operation: () => Promise<T>,
  getEmotion: () => string,
  setEmotion: (emotion: string) => Promise<unknown>,
): Promise<T>;
