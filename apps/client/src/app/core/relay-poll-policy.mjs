export const RELAY_FAST_START_WINDOW_MS = 3000;

const FAST_START_DELAYS_MS = [150, 250, 400];
const NORMAL_BACKOFF_DELAYS_MS = [1000, 2000, 4000, 6000];

export function relayStatusPollDelayMs({ attempt, elapsedMs, normalAttempt }) {
  if (
    !Number.isSafeInteger(attempt) ||
    attempt < 0 ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs < 0 ||
    !Number.isSafeInteger(normalAttempt) ||
    normalAttempt < 0
  ) {
    throw new TypeError("Relay polling schedule inputs are invalid.");
  }

  if (elapsedMs < RELAY_FAST_START_WINDOW_MS) {
    return FAST_START_DELAYS_MS[
      Math.min(attempt, FAST_START_DELAYS_MS.length - 1)
    ];
  }
  return NORMAL_BACKOFF_DELAYS_MS[
    Math.min(normalAttempt, NORMAL_BACKOFF_DELAYS_MS.length - 1)
  ];
}
