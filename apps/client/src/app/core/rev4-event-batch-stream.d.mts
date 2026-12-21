export interface RunEventBatchStreamOptions<TEvent> {
  runId: string;
  signal: AbortSignal;
  requestBatch: (
    afterSequence: number,
    signal: AbortSignal,
  ) => Promise<Response>;
  parseBatch: (
    value: unknown,
  ) => { success: true; data: RunEventBatch<TEvent> } | { success: false };
  onEvent: (event: TEvent) => void;
  onComplete: () => void;
  onError: (error: Error) => void;
  initialSequence?: number;
  emptyBatchDelayMs?: number;
}

export interface RunEventBatch<TEvent> {
  runId: string;
  afterSequence: number;
  nextSequence: number;
  hasMore: boolean;
  runTerminal: boolean;
  items: Array<{ sequence: number; event: TEvent }>;
}

export class RunEventBatchStreamError extends Error {
  constructor(message: string, retryable: boolean);
  readonly retryable: boolean;
}

export function consumeRunEventBatches<TEvent>(
  options: RunEventBatchStreamOptions<TEvent>,
): Promise<void>;
