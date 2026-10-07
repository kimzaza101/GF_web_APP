export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function sanitizeNumber(value: unknown, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

export function sanitize01(value: unknown, fallback: number): number {
  return isFiniteNumber(value) ? clamp01(value) : clamp01(fallback);
}

export function pickIndex(length: number, random: () => number): number {
  if (length <= 0) {
    return -1;
  }
  const draw = random();
  if (!isFiniteNumber(draw)) {
    return 0;
  }
  const normalized = Math.abs(draw) % 1;
  return Math.min(length - 1, Math.floor(normalized * length));
}
