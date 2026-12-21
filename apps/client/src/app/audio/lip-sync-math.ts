/**
 * Pure mathematical functions for Amplitude-based Lip Sync
 * Section 14, 15, 16 of Blueprint:
 * - RMS amplitude calculation
 * - Dead zone threshold: volume < 0.03 -> 0
 * - Smoothing: smoothed = previous * 0.65 + current * 0.35
 * - Clamp: 0.0 .. 1.0
 */

export const DEFAULT_LIP_SYNC_SMOOTHING = 0.65;
export const DEFAULT_LIP_SYNC_DEAD_ZONE = 0.03;
// The controlled Thai output is commonly around 6–12% RMS. Keep silence gated,
// but use enough of Sparks' mouth range for speech to be visible at Chat size.
export const DEFAULT_LIP_SYNC_SENSITIVITY = 8;

/**
 * Calculate Root Mean Square (RMS) volume from time-domain PCM samples.
 */
export function calculateRms(samples: Float32Array | number[]): number {
  if (!samples || samples.length === 0) {
    return 0;
  }
  let sumSquares = 0;
  for (let i = 0; i < samples.length; i++) {
    const val = samples[i];
    sumSquares += val * val;
  }
  return Math.sqrt(sumSquares / samples.length);
}

/**
 * Calculate RMS volume from Web Audio byte time-domain data (Uint8Array, centered at 128).
 */
export function calculateByteRms(byteSamples: Uint8Array): number {
  if (!byteSamples || byteSamples.length === 0) {
    return 0;
  }
  let sumSquares = 0;
  for (let i = 0; i < byteSamples.length; i++) {
    // Convert 0..255 byte sample to -1.0..1.0
    const normalized = (byteSamples[i] - 128) / 128.0;
    sumSquares += normalized * normalized;
  }
  return Math.sqrt(sumSquares / byteSamples.length);
}

/**
 * Apply dead-zone filter and sensitivity scaling to raw volume.
 */
export function applyDeadZoneAndScale(
  rawVolume: number,
  deadZone = DEFAULT_LIP_SYNC_DEAD_ZONE,
  sensitivity = DEFAULT_LIP_SYNC_SENSITIVITY,
): number {
  if (rawVolume < deadZone) {
    return 0;
  }
  const scaled = (rawVolume - deadZone) * sensitivity;
  return Math.max(0, Math.min(1.0, scaled));
}

/**
 * Apply exponential moving average smoothing per Blueprint Section 16:
 * smoothed = previous * 0.65 + current * 0.35
 */
export function applySmoothing(
  previousMouth: number,
  targetMouth: number,
  smoothingFactor = DEFAULT_LIP_SYNC_SMOOTHING,
): number {
  const currentWeight = 1.0 - smoothingFactor;
  const smoothed =
    previousMouth * smoothingFactor + targetMouth * currentWeight;
  return Math.max(0, Math.min(1.0, smoothed));
}

/**
 * Single step lip-sync update combining dead-zone, scaling, and smoothing.
 */
export function computeNextMouthOpen(
  previousMouth: number,
  rawRms: number,
  deadZone = DEFAULT_LIP_SYNC_DEAD_ZONE,
  smoothing = DEFAULT_LIP_SYNC_SMOOTHING,
  sensitivity = DEFAULT_LIP_SYNC_SENSITIVITY,
): number {
  const targetMouth = applyDeadZoneAndScale(rawRms, deadZone, sensitivity);
  if (targetMouth === 0 && previousMouth < 0.01) {
    return 0;
  }
  return applySmoothing(previousMouth, targetMouth, smoothing);
}
