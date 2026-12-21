/** Replay a bounded prefix of persisted run events without buffering the run. */
export async function replayRunEventBatches({
  runId,
  throughSequence,
  signal,
  requestBatch,
  parseBatch,
  onEvent,
  maxSequence = 32_768,
  maxPages = Math.floor(maxSequence / 2),
}) {
  if (
    !Number.isSafeInteger(throughSequence) ||
    throughSequence < 0 ||
    throughSequence > maxSequence
  ) {
    throw new Error("Run event replay cursor is outside the supported bound.");
  }

  let cursor = 0;
  let pageCount = 0;
  while (cursor < throughSequence) {
    if (signal?.aborted) return cursor;
    if (pageCount >= maxPages) {
      throw new Error("Run event replay exceeded its bounded page count.");
    }
    pageCount += 1;

    const response = await requestBatch(cursor, signal);
    if (signal?.aborted) return cursor;
    if (!response.ok) {
      throw new Error(`Run event replay failed (HTTP ${response.status}).`);
    }
    const raw = await response.json();
    if (signal?.aborted) return cursor;
    const parsed = parseBatch(raw);
    if (
      !parsed?.success ||
      !parsed.data ||
      parsed.data.runId !== runId ||
      parsed.data.afterSequence !== cursor ||
      parsed.data.nextSequence <= cursor
    ) {
      throw new Error("System returned an invalid run event replay cursor.");
    }

    // Validate the whole page before rendering even its first event.
    for (const item of parsed.data.items) {
      if (item.event?.runId !== runId || item.event.seq !== item.sequence) {
        throw new Error(
          "System run event replay contains an invalid event binding.",
        );
      }
    }
    for (const item of parsed.data.items) {
      if (signal?.aborted) return cursor;
      if (item.sequence > throughSequence) break;
      if (item.sequence !== cursor + 1) {
        throw new Error("System run event replay contains a sequence gap.");
      }
      onEvent(item.event);
      cursor = item.sequence;
    }
    if (cursor < throughSequence && !parsed.data.hasMore) {
      throw new Error(
        "System run event replay ended before its target cursor.",
      );
    }
  }

  return cursor;
}
