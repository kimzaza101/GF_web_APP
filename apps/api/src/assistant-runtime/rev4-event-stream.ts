import { Rev4CoreEventSchema, type Rev4CoreEvent } from "@secretary/contracts";

export class Rev4EventStreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Rev4EventStreamError";
  }
}

export class Rev4EventStreamValidator {
  private nextSequence = 1;
  private hasAccepted = false;
  private hasStarted = false;
  private hasTerminalState = false;
  private hasTextFinal = false;
  private hasResponseCompleted = false;
  private hasError = false;
  private toolProposalCount = 0;
  private memoryCandidateCount = 0;
  private audioChunkCount = 0;
  private readonly behaviorByChunkId = new Map<
    string,
    { utteranceId: string; chunkIndex: number }
  >();

  constructor(
    private readonly expectedRunId: string,
    private readonly expectedEpoch: number,
    private readonly maxToolProposals = 1,
    private readonly options: {
      memoryAutoStoreAllowed?: boolean;
      memorySaveAllowed?: boolean;
      audioPublishAllowed?: boolean;
      expectedMessageId?: string;
    } = {},
  ) {
    if (
      !Number.isSafeInteger(maxToolProposals) ||
      maxToolProposals < 1 ||
      maxToolProposals > 8
    ) {
      throw new TypeError("maxToolProposals must be between 1 and 8.");
    }
  }

  accept(value: unknown): Rev4CoreEvent {
    const parsed = Rev4CoreEventSchema.safeParse(value);
    if (!parsed.success) {
      throw new Rev4EventStreamError(
        "Gateway emitted an invalid Rev4 CoreEvent payload.",
      );
    }

    const event = parsed.data;
    if (
      event.runId !== this.expectedRunId ||
      event.epoch !== this.expectedEpoch ||
      event.seq !== this.nextSequence
    ) {
      throw new Rev4EventStreamError(
        `Gateway event run, epoch, or sequence does not match the active run (expected ${this.expectedRunId}/${this.expectedEpoch}/${this.nextSequence}; received ${event.runId}/${event.epoch}/${event.seq}).`,
      );
    }
    if (event.type === "behavior.intent") {
      const { utteranceId, chunkId, chunkIndex } = event.data;
      const hasAnyCorrelation =
        utteranceId !== undefined ||
        chunkId !== undefined ||
        chunkIndex !== undefined;
      const hasCompleteCorrelation =
        utteranceId !== undefined &&
        chunkId !== undefined &&
        chunkIndex !== undefined;
      if (hasAnyCorrelation && !hasCompleteCorrelation) {
        throw new Rev4EventStreamError(
          "Gateway emitted incomplete behavior/audio correlation metadata.",
        );
      }
      if (hasCompleteCorrelation) {
        if (
          (this.options.expectedMessageId !== undefined &&
            utteranceId !== this.options.expectedMessageId) ||
          this.behaviorByChunkId.has(chunkId)
        ) {
          throw new Rev4EventStreamError(
            "Gateway emitted behavior metadata for an unexpected or duplicate utterance chunk.",
          );
        }
        this.behaviorByChunkId.set(chunkId, { utteranceId, chunkIndex });
      }
    }
    if (this.hasTerminalState) {
      throw new Rev4EventStreamError(
        "Gateway emitted an event after the run reached a terminal state.",
      );
    }
    if (
      this.hasError &&
      !(event.type === "run.state" && event.data.state === "failed")
    ) {
      throw new Rev4EventStreamError(
        "Gateway emitted an event after the run entered its error path.",
      );
    }
    if (event.type === "audio.chunk") {
      if (
        this.options.audioPublishAllowed !== true ||
        this.hasTextFinal ||
        this.audioChunkCount >= 20 ||
        event.data.chunkIndex !== this.audioChunkCount ||
        (this.options.expectedMessageId !== undefined &&
          event.data.utteranceId !== this.options.expectedMessageId) ||
        (() => {
          const behavior = this.behaviorByChunkId.get(event.data.chunkId);
          return (
            behavior === undefined ||
            behavior.utteranceId !== event.data.utteranceId ||
            behavior.chunkIndex !== event.data.chunkIndex
          );
        })()
      ) {
        throw new Rev4EventStreamError(
          "Gateway emitted an unauthorized, late, or out-of-order audio chunk.",
        );
      }
      this.audioChunkCount += 1;
    }
    if (
      this.hasTextFinal &&
      !(
        (!this.hasResponseCompleted && event.type === "response.completed") ||
        (this.hasResponseCompleted &&
          event.type === "memory.candidate" &&
          this.memoryResultAllowed() &&
          this.memoryCandidateCount === 0) ||
        (this.hasResponseCompleted &&
          event.type === "run.state" &&
          ["completed", "cancelled"].includes(event.data.state))
      )
    ) {
      throw new Rev4EventStreamError(
        "Gateway emitted an invalid post-response event.",
      );
    }

    if (event.type === "memory.candidate") {
      if (
        !this.hasResponseCompleted ||
        !this.memoryResultAllowed() ||
        this.memoryCandidateCount !== 0
      ) {
        throw new Rev4EventStreamError(
          "Gateway emitted an unauthorized or duplicate Memory policy result.",
        );
      }
      this.memoryCandidateCount += 1;
    } else if (event.type === "response.completed") {
      if (
        !this.hasTextFinal ||
        this.hasResponseCompleted ||
        (this.options.expectedMessageId !== undefined &&
          event.data.messageId !== this.options.expectedMessageId)
      ) {
        throw new Rev4EventStreamError(
          "Gateway emitted an invalid response.completed event.",
        );
      }
      this.hasResponseCompleted = true;
    }

    if (event.type === "run.state") {
      this.acceptState(event.data.state);
    } else if (event.type === "run.error") {
      if (!this.hasStarted || this.hasError) {
        throw new Rev4EventStreamError(
          "Gateway emitted an invalid run.error transition.",
        );
      }
      this.hasError = true;
    } else {
      if (!this.hasStarted) {
        throw new Rev4EventStreamError(
          "Gateway emitted run content before entering the running state.",
        );
      }

      if (event.type === "text.final") {
        if (this.hasTextFinal) {
          throw new Rev4EventStreamError(
            "Gateway emitted more than one text.final event.",
          );
        }
        this.hasTextFinal = true;
      } else if (event.type === "tool.proposal") {
        if (
          event.data.runId !== event.runId ||
          event.data.epoch !== event.epoch ||
          this.toolProposalCount >= this.maxToolProposals
        ) {
          throw new Rev4EventStreamError(
            "Gateway emitted an out-of-run or additional tool proposal.",
          );
        }
        this.toolProposalCount += 1;
      }
    }

    this.nextSequence += 1;
    return event;
  }

  private memoryResultAllowed(): boolean {
    return (
      this.options.memoryAutoStoreAllowed === true ||
      this.options.memorySaveAllowed === true
    );
  }

  assertComplete(): void {
    if (!this.hasAccepted || !this.hasTerminalState) {
      throw new Rev4EventStreamError(
        "Gateway stream ended before an accepted and terminal run state.",
      );
    }
  }

  private acceptState(
    state: "accepted" | "running" | "completed" | "failed" | "cancelled",
  ): void {
    if (state === "accepted") {
      if (this.nextSequence !== 1 || this.hasAccepted) {
        throw new Rev4EventStreamError(
          "Gateway emitted an invalid accepted state.",
        );
      }
      this.hasAccepted = true;
      return;
    }

    if (!this.hasAccepted) {
      throw new Rev4EventStreamError(
        "Gateway emitted a run state before accepted.",
      );
    }

    if (state === "running") {
      if (this.hasStarted) {
        throw new Rev4EventStreamError(
          "Gateway emitted a duplicate running state.",
        );
      }
      this.hasStarted = true;
      return;
    }

    if (state === "completed") {
      if (
        !this.hasStarted ||
        !this.hasTextFinal ||
        !this.hasResponseCompleted
      ) {
        throw new Rev4EventStreamError(
          "Gateway completed without running, text.final, and response.completed.",
        );
      }
    } else if (state === "failed" && (!this.hasStarted || !this.hasError)) {
      throw new Rev4EventStreamError(
        "Gateway failed before running or without emitting a run.error event.",
      );
    }

    this.hasTerminalState = true;
  }
}
