type ParsedBatch<T> = {
  runId: string;
  afterSequence: number;
  nextSequence: number;
  hasMore: boolean;
  items: Array<{ sequence: number; event: T }>;
};

type ParseResult<T> =
  { success: true; data: T } | { success: false; data?: undefined };

export function replayRunEventBatches<T>(options: {
  runId: string;
  throughSequence: number;
  signal?: AbortSignal;
  requestBatch: (
    afterSequence: number,
    signal?: AbortSignal,
  ) => Promise<Pick<Response, "ok" | "status" | "json">>;
  parseBatch: (value: unknown) => ParseResult<ParsedBatch<T>>;
  onEvent: (event: T) => void;
  maxSequence?: number;
  maxPages?: number;
}): Promise<number>;
