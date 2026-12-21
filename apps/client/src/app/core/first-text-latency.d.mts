export const FIRST_TEXT_LATENCY_EVENT: "gf:chat-first-text-latency";

export type FirstTextLatencySource = "text.delta" | "text.final";

export class FirstTextLatencyTracker {
  start(runId: string, submittedAtMs: number): boolean;
  recordFirstText(runId: string, receivedAtMs: number): number | null;
  forget(runId: string): void;
  clear(): void;
}

export function dispatchFirstTextLatency(
  target: Pick<EventTarget, "dispatchEvent"> | null | undefined,
  runId: string,
  durationMs: number,
  source: FirstTextLatencySource,
): boolean;
