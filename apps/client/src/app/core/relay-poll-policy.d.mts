export const RELAY_FAST_START_WINDOW_MS: number;

export function relayStatusPollDelayMs(args: {
  attempt: number;
  elapsedMs: number;
  normalAttempt: number;
}): number;
