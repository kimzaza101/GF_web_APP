const MAX_RETRIES = 7;
const BASE_RETRY_DELAY_MS = 250;
const MAX_RETRY_DELAY_MS = 6_000;
const EMPTY_BATCH_DELAY_MS = 350;

export class RunEventBatchStreamError extends Error {
  constructor(message, retryable) {
    super(message);
    this.name = "RunEventBatchStreamError";
    this.retryable = retryable;
  }
}

/**
 * Consume bounded, owner-scoped event pages and deliver each page immediately.
 * No run-sized buffer is created; the caller owns cancellation and validation.
 */
export async function consumeRunEventBatches({
  runId,
  signal,
  requestBatch,
  parseBatch,
  onEvent,
  onComplete,
  onError,
  initialSequence = 0,
  emptyBatchDelayMs = EMPTY_BATCH_DELAY_MS,
}) {
  let cursor = initialSequence;
  let retryAttempt = 0;
  let terminalEventSeen = false;

  while (!signal.aborted) {
    try {
      const response = await requestBatch(cursor, signal);
      if (signal.aborted) return;
      if (!response.ok) {
        const retryable =
          response.status === 408 ||
          response.status === 429 ||
          response.status >= 500;
        throw new RunEventBatchStreamError(
          `Relay event batch failed (HTTP ${response.status})`,
          retryable,
        );
      }

      const raw = await response.json();
      if (signal.aborted) return;
      const parsed = parseBatch(raw);
      if (!parsed?.success || !parsed.data) {
        throw new RunEventBatchStreamError(
          "Relay returned an invalid run event batch",
          false,
        );
      }
      const batch = parsed.data;
      if (batch.runId !== runId || batch.afterSequence !== cursor) {
        throw new RunEventBatchStreamError(
          "Relay event batch does not match this run cursor",
          false,
        );
      }

      for (const item of batch.items) {
        if (signal.aborted) return;
        if (
          item.sequence !== cursor + 1 ||
          item.event?.runId !== runId ||
          item.event?.seq !== item.sequence
        ) {
          throw new RunEventBatchStreamError(
            "Relay event batch has a missing or invalid event sequence",
            false,
          );
        }
        cursor = item.sequence;
        onEvent(item.event);
        if (signal.aborted) return;
        if (
          item.event.type === "run.state" &&
          ["completed", "failed", "cancelled"].includes(item.event.data.state)
        ) {
          terminalEventSeen = true;
        }
      }
      if (batch.nextSequence !== cursor) {
        throw new RunEventBatchStreamError(
          "Relay event batch cursor did not advance to its last event",
          false,
        );
      }

      retryAttempt = 0;
      if (batch.hasMore) continue;
      if (batch.runTerminal) {
        if (!terminalEventSeen) {
          throw new RunEventBatchStreamError(
            "Run is terminal but its terminal event is missing",
            false,
          );
        }
        onComplete();
        return;
      }
      if (batch.items.length > 0) continue;
      await abortableDelay(emptyBatchDelayMs, signal);
    } catch (cause) {
      if (signal.aborted) return;
      const error = cause instanceof Error ? cause : new Error(String(cause));
      if (error instanceof RunEventBatchStreamError && !error.retryable) {
        onError(error);
        return;
      }
      if (retryAttempt >= MAX_RETRIES) {
        onError(error);
        return;
      }
      const retryDelay = Math.min(
        BASE_RETRY_DELAY_MS * 2 ** retryAttempt,
        MAX_RETRY_DELAY_MS,
      );
      retryAttempt += 1;
      await abortableDelay(retryDelay, signal);
    }
  }
}

function abortableDelay(milliseconds, signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    const abort = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      resolve();
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}
