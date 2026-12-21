export const FIRST_TEXT_LATENCY_EVENT = "gf:chat-first-text-latency";
const FIRST_TEXT_DELIVERY_SOURCES = new Set(["text.delta", "text.final"]);

export class FirstTextLatencyTracker {
  #startedAtByRunId = new Map();

  start(runId, submittedAtMs) {
    if (
      typeof runId !== "string" ||
      runId.length === 0 ||
      !Number.isFinite(submittedAtMs) ||
      submittedAtMs < 0 ||
      this.#startedAtByRunId.has(runId)
    ) {
      return false;
    }
    this.#startedAtByRunId.set(runId, submittedAtMs);
    return true;
  }

  recordFirstText(runId, receivedAtMs) {
    const submittedAtMs = this.#startedAtByRunId.get(runId);
    if (
      submittedAtMs === undefined ||
      !Number.isFinite(receivedAtMs) ||
      receivedAtMs < submittedAtMs
    ) {
      return null;
    }
    this.#startedAtByRunId.delete(runId);
    return receivedAtMs - submittedAtMs;
  }

  forget(runId) {
    this.#startedAtByRunId.delete(runId);
  }

  clear() {
    this.#startedAtByRunId.clear();
  }
}

export function dispatchFirstTextLatency(target, runId, durationMs, source) {
  if (
    !target ||
    typeof target.dispatchEvent !== "function" ||
    typeof runId !== "string" ||
    runId.length === 0 ||
    !Number.isFinite(durationMs) ||
    durationMs < 0 ||
    !FIRST_TEXT_DELIVERY_SOURCES.has(source)
  ) {
    return false;
  }
  target.dispatchEvent(
    new CustomEvent(FIRST_TEXT_LATENCY_EVENT, {
      detail: { runId, durationMs, source },
    }),
  );
  return true;
}
