import { EmotionName, VariationHistory } from "./behavior-types.js";
import { VARIATION_HISTORY_SIZE } from "./behavior-config.js";
import { pickIndex } from "./behavior-utils.js";

export function recordMotion(
  history: VariationHistory,
  motion: string | undefined,
  emotion: EmotionName,
): VariationHistory {
  const recentMotions = [...history.recentMotions];
  if (motion !== undefined) {
    recentMotions.push(motion);
    while (recentMotions.length > VARIATION_HISTORY_SIZE) {
      recentMotions.shift();
    }
  }
  return { lastMotion: motion, lastEmotion: emotion, recentMotions };
}

// Blueprint section 14: deterministic given the injected random, avoids the
// last motion (and recent ones) whenever an alternative candidate exists.
export function selectVariation(
  candidates: readonly string[],
  history: VariationHistory,
  random: () => number,
): string | undefined {
  if (candidates.length === 0) {
    return undefined;
  }
  const unique = [...new Set(candidates)];
  const preferred = unique.filter(
    (motion) =>
      motion !== history.lastMotion && !history.recentMotions.includes(motion),
  );
  const notLast = unique.filter((motion) => motion !== history.lastMotion);
  const pool =
    preferred.length > 0 ? preferred : notLast.length > 0 ? notLast : unique;
  return pool[pickIndex(pool.length, random)];
}
