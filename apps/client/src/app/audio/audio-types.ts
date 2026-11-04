/**
 * Audio Queue and Lip Sync Types
 * Follows TTS Service + Audio Queue + Lip Sync Implementation Blueprint
 */

export interface AudioQueueItem {
  id: string;
  /** Audio file URL; empty for on-device speech items. */
  url: string;
  /** When set, speak this text with on-device TTS instead of playing `url`. */
  deviceText?: string;
  text?: string;
  emotion?: string;
  motion?: string;
  durationMs?: number;
}

export type AudioQueueState =
  "idle" | "buffering" | "playing" | "paused" | "error";

export interface LipSyncFrame {
  /** Normalized logical mouth open value between 0.0 and 1.0 */
  mouthOpen: number;
  /** Timestamp of frame computation in ms */
  timestamp: number;
}

export interface LipSyncOptions {
  /** Smoothing factor for previous value (default 0.65) */
  smoothing?: number;
  /** Volume threshold below which mouth remains completely closed (default 0.03) */
  deadZone?: number;
  /** Multiplier to scale normalized RMS amplitude to mouth open (default 2.5) */
  sensitivity?: number;
  /** Update frequency in Hz (default 60) */
  targetFps?: number;
}
