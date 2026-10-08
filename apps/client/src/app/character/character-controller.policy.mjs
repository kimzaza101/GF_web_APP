export const DEFAULT_PRIORITY = 2;
export const MIN_PRIORITY = 1;
export const MAX_PRIORITY = 3;

export const EMOTION_VISUALS = Object.freeze({
  neutral: Object.freeze({ expression: null, motion: "idle", priority: 1 }),
  happy: Object.freeze({ expression: null, motion: "cheer", priority: 2 }),
  excited: Object.freeze({ expression: null, motion: "cheer", priority: 3 }),
  thinking: Object.freeze({ expression: null, motion: "thinking", priority: 2 }),
  annoyed: Object.freeze({ expression: "03_angry", motion: "idle", priority: 2 }),
  sleepy: Object.freeze({ expression: null, motion: "sleep", priority: 2 }),
});

export const MOTION_GROUPS = Object.freeze({
  idle: "Idle",
  talk: "TalkSoft",
  cheer: "HappyBounce",
  thinking: "ThinkingChin",
  sleep: "Sleep",
  nod: "Nod",
  lookAway: "LookAway",
  surprised: "Surprised",
});

export function resolveEmotion(value) {
  if (
    typeof value === "string" &&
    Object.hasOwn(EMOTION_VISUALS, value)
  ) {
    return { emotion: value, visual: EMOTION_VISUALS[value], fallback: false };
  }

  return {
    emotion: "neutral",
    visual: EMOTION_VISUALS.neutral,
    fallback: true,
  };
}

export function resolveMotion(value, availableGroups) {
  if (typeof value === "string" && availableGroups.includes(value)) {
    return { group: value, fallback: false };
  }

  const alias = typeof value === "string" ? MOTION_GROUPS[value] : undefined;
  if (alias && availableGroups.includes(alias)) {
    return { group: alias, fallback: false };
  }

  return {
    group: availableGroups.includes(MOTION_GROUPS.idle)
      ? MOTION_GROUPS.idle
      : null,
    fallback: true,
  };
}

export function clampPriority(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_PRIORITY;
  }
  return Math.max(MIN_PRIORITY, Math.min(MAX_PRIORITY, Math.trunc(value)));
}

export function clampIntensity(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 1;
  }
  return Math.max(0, Math.min(1, value));
}

export function resolveSpeakingMotion(active, emotion) {
  if (active) {
    return { name: "talk", priority: 2 };
  }
  const visual = resolveEmotion(emotion).visual;
  return { name: visual.motion ?? "idle", priority: MAX_PRIORITY };
}

export async function runWithRequestThinking(
  operation,
  getEmotion,
  setEmotion,
) {
  const previousEmotion = getEmotion();
  await setEmotion("thinking");
  try {
    return await operation();
  } finally {
    if (getEmotion() === "thinking") {
      await setEmotion(previousEmotion);
    }
  }
}
