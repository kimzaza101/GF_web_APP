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
  private hasError = false;
  private toolProposalCount = 0;

  constructor(
    private readonly expectedRunId: string,
    private readonly expectedEpoch: number,
  ) {}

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
        "Gateway event run, epoch, or sequence does not match the active run.",
      );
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
    if (event.type === "audio.chunk" || event.type === "memory.candidate") {
      throw new Rev4EventStreamError(
        "Gateway emitted a capability that is disabled in R4-IPC v0.1.",
      );
    }

    if (
      this.hasTextFinal &&
      !(event.type === "run.state" && event.data.state === "completed")
    ) {
      throw new Rev4EventStreamError(
        "Gateway emitted an event after text.final.",
      );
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
          this.toolProposalCount >= 1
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
      if (!this.hasStarted || !this.hasTextFinal) {
        throw new Rev4EventStreamError(
          "Gateway completed before running or without emitting text.final.",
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
